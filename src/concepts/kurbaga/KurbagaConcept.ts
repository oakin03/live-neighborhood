import type { Concept, ConceptContext, ConceptStore, RoleDef, SceneState } from '../Concept.js';
import type { Player } from '../../core/PlayerRegistry.js';
import {
  F_BADGE,
  F_FRESH,
  F_GLOW,
  F_NECKLACE,
  F_SOLO,
  FROG_COLORS,
  HATS,
  PITCH_COUNT,
  chordPitches,
  colorFor,
  hatFor,
  isViraCommand,
  pitchFor,
  songForGoal,
  type ChoirMode,
  type FrogRow,
  type KurbagaPlayerData,
  type KurbagaSceneState,
  type NoteEffectData,
} from './shared.js';
import defaults from './kurbaga.json' with { type: 'json' };

/**
 * Kurbağa Korosu (Mahalle'nin gece havuz köşesi).
 * Her katılan izleyici bir kurbağa olur: renk, şapka ve ses perdesi oyuncu anahtarından DETERMİNİSTİK (rastgele ödül yok),
 * ctx.store'da kalıcı. Beğeniler koroyu çalıştırır: beğeni hızı → tempo (dakikada vuruş); her vuruşta sıradaki şarkı
 * deseninin notasını perdesi en yakın kurbağa söyler (pentatonik; her 8 vuruşta 3 kurbağalı akor). Beğeni yoksa koro susar.
 * "vırak" yazan kendi kurbağasını tek nota söyletir (kişi başı bekleme süreli, puansız).
 *
 * Müzik bütçesi (kakofoni olmasın): dakikada en çok `music.maxNotesPerMinute` nota (hediye gösterileri `hardMax`'e kadar).
 * Kalıcı: oyuncu (renk/şapka/perde, takip rozeti, K3 kolye), genel (açılmış koro öğeleri, hedef sayacı → sıradaki şarkı).
 *
 * Hediyeler (sabit, ekranda yazılı): K1 solo nota (3 vırak) · K2 kanon dalgası (8 kurbağa) · K3 kalıcı altın nota kolyesi ·
 * K4 büyük konser (20 sn, ateş böceği yağmuru) · K5 Koro Şefi (10 dk)
 *
 * Klip/efekt adları: kurbagaNota (iç), kurbagaGoal, kurbagaSarki, kurbagaSolo, kurbagaDalga, kurbagaKolye,
 * kurbagaKonser, kurbagaSef, kurbagaRozet, kurbagaHatirla (+ çekirdek HUD için goal, combo, share, ribbon).
 */

export type KurbagaData = typeof defaults;
type Tier = '1' | '2' | '3' | '4' | '5';

const BOOT_ID = `b${Date.now().toString(36)}`;

export function mergeOptions(base: KurbagaData, opts: Readonly<Record<string, unknown>>): KurbagaData {
  const out: Record<string, unknown> = { ...base };
  for (const [k, v] of Object.entries(opts)) {
    const b = (base as Record<string, unknown>)[k];
    out[k] = b && typeof b === 'object' && !Array.isArray(b) && v && typeof v === 'object' && !Array.isArray(v) ? { ...b, ...v } : v;
  }
  return out as KurbagaData;
}

const fill = (tpl: string, vars: Record<string, string>) => tpl.replace(/\{(\w+)\}/g, (m, k: string) => vars[k] ?? m);

/** ctx.store yoksa (eski çekirdek) bellek içi yedek — yayın bitince silinir. */
export function memoryStore(): ConceptStore {
  const players = new Map<string, string>();
  const kv = new Map<string, string>();
  return {
    getPlayer: <T>(k: string) => (players.has(k) ? (JSON.parse(players.get(k) as string) as T) : undefined),
    setPlayer: <T>(k: string, d: T) => void (d === undefined ? players.delete(k) : players.set(k, JSON.stringify(d))),
    get: <T>(k: string) => (kv.has(k) ? (JSON.parse(kv.get(k) as string) as T) : undefined),
    set: <T>(k: string, v: T) => void (v === undefined ? kv.delete(k) : kv.set(k, JSON.stringify(v))),
  };
}

interface Queued {
  at: number;
  k: string;
  p: number;
  kind: NoteEffectData['kind'];
}

export class KurbagaConcept implements Concept {
  readonly id = 'kurbaga';
  displayName = defaults.displayName;
  cornerName = defaults.cornerName;
  joinKeywords = defaults.joinKeywords;
  roles: RoleDef[] = defaults.roles;
  leadRoleName = defaults.leadRoleName;
  /** Beğeni zaten koroyu çalıştırır; düello kartı havuz sahnesini örter. */
  readonly suppressCoreDuel = true;
  rankNames: Record<string, string> = defaults.rankNames;
  ctaTexts: string[] = [...defaults.ctaTexts];
  giftLegend: string[] = [];

  private data: KurbagaData = defaults;
  private ctx!: ConceptContext;
  private store!: ConceptStore;
  private readonly bootId: string;
  private readonly recs = new Map<string, KurbagaPlayerData>();
  private readonly dirty = new Set<string>();
  private readonly glow = new Map<string, number>();
  private readonly viraCd = new Map<string, number>();
  private readonly lastSung = new Map<string, number>();
  private queue: Queued[] = [];
  private noteLog: number[] = [];
  private solo: { k: string; n: string; until: number }[] = [];
  private guests: { id: number; until: number }[] = [];
  private guestSeq = 0;
  private concert: { n: string; until: number } | null = null;
  private goals = 0;
  private songIdx = 0;
  private step = -1;
  private beats = 0;
  private bpm = defaults.tempo.baseBpm;
  private rate = 0;
  private lastHighAt = -1e9;
  private nextBeatAt = 0;
  private singing = false;
  private rain = false;
  private mode: ChoirMode = 'rest';
  private upgrades: string[] = [];
  private saveAcc = 0;
  private viewAcc = 1e9;
  private frogView: FrogRow[] = [];

  constructor(opts: { bootId?: string } = {}) {
    this.bootId = opts.bootId ?? BOOT_ID;
  }

  async setup(ctx: ConceptContext): Promise<void> {
    this.ctx = ctx;
    this.store = (ctx as Partial<ConceptContext>).store ?? memoryStore();
    if (!(ctx as Partial<ConceptContext>).store) ctx.log.warn('ConceptStore yok: kurbağa verisi bellek içi (kalıcı değil)');
    const d = mergeOptions(defaults, ctx.options);
    this.data = d;
    this.displayName = d.displayName;
    this.cornerName = d.cornerName;
    // rakam yok: rakamlar oylama içindir
    this.joinKeywords = d.joinKeywords.map((k) => k.toLocaleLowerCase('tr')).filter((k) => !/\d/.test(k));
    this.roles = d.roles;
    this.leadRoleName = d.leadRoleName;
    this.rankNames = d.rankNames;
    this.giftLegend = (['1', '2', '3', '4', '5'] as const).map((t) => `K${t} ${d.gifts[t].label}`);
    const valid = new Set(d.upgrades.map((u) => u.id));
    const saved = this.store.get<string[]>('upgrades');
    this.upgrades = Array.isArray(saved) ? saved.filter((id) => typeof id === 'string' && valid.has(id)) : [];
    const g = this.store.get<number>('goals');
    this.goals = typeof g === 'number' && Number.isFinite(g) && g > 0 ? Math.floor(g) : 0;
    this.songIdx = songForGoal(this.goals, d.songs.length);
    this.bpm = d.tempo.baseBpm;
    this.refreshCta();
  }

  // ---------- kalıcı kayıt ----------

  private nextUpgrade(): { id: string; name: string } | null {
    const done = new Set(this.upgrades);
    return this.data.upgrades.find((u) => !done.has(u.id)) ?? null;
  }

  private nextSongName(): string {
    const n = this.data.songs.length;
    return (this.data.songs[songForGoal(this.goals + 1, n)] ?? this.data.songs[0])?.name ?? '';
  }

  private refreshCta(): void {
    const next = this.nextUpgrade();
    const sarki = this.nextSongName();
    this.ctaTexts = this.data.ctaTexts.map((t) => {
      let s = t.replaceAll('{sarki}', sarki);
      if (s.includes('{oge}')) s = next ? s.replaceAll('{oge}', next.name) : this.data.ctaAllDone;
      return s;
    });
  }

  private frog(p: Player): { d: KurbagaPlayerData; fromPreviousStream: boolean } {
    const have = this.recs.get(p.key);
    if (have) return { d: have, fromPreviousStream: false };
    const stored = this.store.getPlayer<KurbagaPlayerData>(p.key);
    const valid = !!stored && stored.v === 1 && typeof stored.c === 'number' && typeof stored.p === 'number';
    const d: KurbagaPlayerData = valid
      ? {
          ...stored,
          c: Math.max(0, Math.min(FROG_COLORS.length - 1, stored.c | 0)),
          h: Math.max(0, Math.min(HATS.length - 1, (stored.h ?? 0) | 0)),
          p: Math.max(0, Math.min(PITCH_COUNT - 1, stored.p | 0)),
          j: stored.j || 0,
        }
      : { v: 1, c: colorFor(p.key), h: hatFor(p.key), p: pitchFor(p.key), j: 0, n: p.nick };
    const fromPreviousStream = valid && d.bt !== this.bootId;
    if (d.bt !== this.bootId) {
      d.bt = this.bootId;
      d.j++;
    }
    d.n = p.nick;
    if (p.follower) d.gr = 1;
    this.recs.set(p.key, d);
    this.dirty.add(p.key);
    this.viewAcc = 1e9;
    return { d, fromPreviousStream };
  }

  private pollPersonal(): void {
    for (const [key, d] of this.recs) {
      const p = this.ctx.player(key);
      if (!p) continue;
      let changed = false;
      if (p.nick !== d.n) {
        d.n = p.nick;
        changed = true;
      }
      if (p.follower && !d.gr) {
        d.gr = 1;
        changed = true;
        this.viewAcc = 1e9;
      }
      if (changed) this.dirty.add(key);
    }
  }

  private flush(): void {
    for (const k of this.dirty) {
      const d = this.recs.get(k);
      if (d) this.store.setPlayer(k, d);
    }
    this.dirty.clear();
  }

  // ---------- müzik ----------

  /** Dakikalık nota bütçesi; yeterliyse `n` notayı düşer ve true döner. */
  private spend(n: number, hard: boolean): boolean {
    const now = this.ctx.now();
    while (this.noteLog.length && (this.noteLog[0] as number) <= now - 60_000) this.noteLog.shift();
    const M = this.data.music;
    if (this.noteLog.length + n > (hard ? M.hardMaxNotesPerMinute : M.maxNotesPerMinute)) return false;
    for (let i = 0; i < n; i++) this.noteLog.push(now);
    return true;
  }

  /** Hedef perdeye en yakın (eşitse en uzun süredir söylemeyen) sahnedeki kurbağa; yoksa '' (havuzun yerleşik kurbağası). */
  private pickFrog(target: number, used: ReadonlySet<string>): string {
    let best = '';
    let bd = 1e9;
    let bt = 1e18;
    for (const p of this.ctx.stage()) {
      if (used.has(p.key)) continue;
      const d = this.frog(p).d;
      const dist = Math.abs(d.p - target);
      const t = this.lastSung.get(p.key) ?? 0;
      if (dist < bd || (dist === bd && t < bt)) {
        best = p.key;
        bd = dist;
        bt = t;
      }
    }
    return best;
  }

  private enqueue(at: number, k: string, p: number, kind: Queued['kind']): void {
    this.queue.push({ at, k, p, kind });
  }

  /** Vakti gelen notaları tek efekt olarak yayınla (tür başına bir). */
  private flushQueue(now: number): void {
    if (!this.queue.length) return;
    let due: Queued[] | null = null;
    const rest: Queued[] = [];
    for (const q of this.queue) {
      if (q.at <= now) (due ??= []).push(q);
      else rest.push(q);
    }
    if (!due) return;
    this.queue = rest;
    const byKind = new Map<Queued['kind'], Queued[]>();
    for (const q of due) {
      const l = byKind.get(q.kind);
      if (l) l.push(q);
      else byKind.set(q.kind, [q]);
    }
    for (const [kind, list] of byKind) {
      const data: NoteEffectData = { notes: list.map((q) => [q.k, q.p]), kind };
      if (kind === 'step' && list.length > 1) data.chord = 1;
      for (const q of list) if (q.k) this.lastSung.set(q.k, now);
      this.ctx.effect({ name: 'kurbagaNota', data: data as unknown as Record<string, unknown> });
    }
  }

  private beat(now: number): void {
    const song = this.data.songs[this.songIdx] ?? this.data.songs[0];
    if (!song) return;
    this.step = (this.step + 1) % song.steps.length;
    this.beats++;
    const root = song.steps[this.step] ?? -1;
    if (root < 0) return;
    const M = this.data.music;
    const frogs = this.ctx.stage().length;
    const big = !!this.concert || this.rain;
    const chord = frogs >= 3 && (big || this.beats % Math.max(1, M.chordEveryBeats) === 0);
    const pitches = chord ? chordPitches(root).slice(0, Math.max(1, M.maxChordSize)) : [root];
    if (!this.spend(pitches.length, !!this.concert)) return;
    const used = new Set<string>();
    pitches.forEach((p, i) => {
      const k = this.pickFrog(p, used);
      if (k) used.add(k);
      this.enqueue(now + i * 28, k, p, this.concert ? 'concert' : 'step');
    });
  }

  private conduct(now: number): void {
    const T = this.data.tempo;
    const high = this.rate >= T.singAboveLikesPerSec;
    if (high) this.lastHighAt = now;
    const on = !!this.concert || now - this.lastHighAt < T.stopAfterMs;
    if (on && !this.singing) {
      this.singing = true;
      this.nextBeatAt = now + 120;
    } else if (!on && this.singing) {
      this.singing = false;
    }
    this.mode = this.concert ? 'concert' : this.singing ? 'sing' : 'rest';
    if (!this.singing) return;
    if (now < this.nextBeatAt) return;
    let target = Math.min(T.maxBpm, T.baseBpm + Math.max(0, this.rate) * T.bpmPerLikePerSec);
    if (this.concert) target = Math.max(target, 104);
    this.bpm += (target - this.bpm) * 0.35;
    this.nextBeatAt = Math.max(this.nextBeatAt + 60_000 / this.bpm, now + 200);
    this.beat(now);
  }

  // ---------- olaylar ----------

  onJoin(p: Player): void {
    const { fromPreviousStream } = this.frog(p);
    if (fromPreviousStream) this.ctx.effect({ name: 'kurbagaHatirla', k: p.key, n: p.nick, text: fill(this.data.texts.remember, { nick: p.nick }) });
  }

  onLikeBurst(_total: number, rate: number): void {
    this.rate = Math.max(0, rate);
  }

  onRainChange(active: boolean): void {
    this.rain = active;
  }

  onLikeGoal(goalIndex: number): void {
    const now = this.ctx.now();
    const next = this.nextUpgrade();
    this.ctx.effect({ name: 'goal', data: { goalIndex, figure: next?.name ?? '' } });
    // sıradaki şarkı: hedef sayacı kalıcı → şarkılar yayınlar arası da sırayla döner
    this.goals++;
    this.store.set('goals', this.goals);
    this.songIdx = songForGoal(this.goals, this.data.songs.length);
    this.step = -1;
    const song = this.data.songs[this.songIdx]?.name ?? '';
    this.ctx.effect({ name: 'kurbagaSarki', text: fill(this.data.texts.song, { sarki: song }), data: { name: song, index: this.songIdx } });
    if (next) {
      this.upgrades.push(next.id);
      this.store.set('upgrades', this.upgrades);
      this.ctx.effect({ name: 'kurbagaGoal', data: { goalIndex, id: next.id, name: next.name, index: this.upgrades.length - 1 } });
      this.ctx.announce(fill(this.data.texts.upgrade, { ad: next.name }));
    } else {
      this.ctx.effect({ name: 'kurbagaGoal', data: { goalIndex, id: null, name: null, index: -1 } });
      this.ctx.announce(this.data.texts.allDone);
    }
    // kutlama: yükselen üçlü (hedef bir kez; bütçeli)
    if (this.spend(3, true)) {
      const used = new Set<string>();
      [0, 2, 3].forEach((p, i) => {
        const k = this.pickFrog(p + 2, used);
        if (k) used.add(k);
        this.enqueue(now + 200 + i * 220, k, p + 2, 'gift');
      });
    }
    this.refreshCta();
    this.viewAcc = 1e9;
  }

  onGiftCombo(p: Player, tier: number, repeat: number): void {
    this.ctx.effect({ name: 'combo', k: p.key, n: p.nick, tier, data: { repeat } });
  }

  private gift(t: Tier) {
    return this.data.gifts[t];
  }

  private frogsByPitch(): string[] {
    return this.ctx
      .stage()
      .map((p) => ({ k: p.key, p: this.frog(p).d.p }))
      .sort((a, b) => a.p - b.p || (a.k < b.k ? -1 : 1))
      .map((x) => x.k);
  }

  onGift(p: Player, tier: number, _units: number): void {
    const now = this.ctx.now();
    const { d } = this.frog(p);
    const T = this.data.texts;
    switch (Math.max(1, Math.min(5, tier | 0))) {
      case 1: {
        const S = this.data.solo;
        this.solo = this.solo.filter((s) => s.k !== p.key);
        this.solo.push({ k: p.key, n: p.nick, until: now + this.gift('1').seconds * 1000 });
        if (this.solo.length > 3) this.solo.shift();
        const up = d.p + 1 > PITCH_COUNT - 1 ? d.p - 1 : d.p + 1;
        if (this.spend(S.notes, true)) {
          for (const [i, pp] of [d.p, up, d.p].slice(0, S.notes).entries()) this.enqueue(now + 150 + i * S.gapMs, p.key, pp, 'solo');
        }
        this.ctx.effect({ name: 'kurbagaSolo', k: p.key, n: p.nick, tier });
        this.ctx.announce(fill(T.solo, { nick: p.nick }));
        break;
      }
      case 2: {
        const W = this.data.wave;
        const order = this.frogsByPitch().slice(0, W.frogs);
        const list = order.length ? order : ['', '', '', ''];
        let at = now + 150;
        for (let pass = 0; pass < W.passes; pass++) {
          // kanon: ikinci geçiş aynı dizilimi iki kurbağa kaydırarak tekrarlar
          const shift = pass * 2;
          for (let i = 0; i < list.length; i++) {
            const k = list[(i + shift) % list.length] as string;
            const pitch = k ? (this.recs.get(k)?.p ?? i) : Math.min(PITCH_COUNT - 1, i * 2);
            if (!this.spend(1, true)) break;
            this.enqueue(at, k, pitch, 'wave');
            at += W.gapMs;
          }
        }
        this.ctx.effect({ name: 'kurbagaDalga', k: p.key, n: p.nick, tier, data: { frogs: list.length } });
        this.ctx.announce(fill(T.wave, { nick: p.nick }));
        break;
      }
      case 3:
        d.fx = 1;
        this.dirty.add(p.key);
        this.ctx.effect({ name: 'kurbagaKolye', k: p.key, n: p.nick, tier });
        this.ctx.announce(fill(T.fancy, { nick: p.nick }));
        break;
      case 4:
        this.concert = { n: p.nick, until: now + this.gift('4').seconds * 1000 };
        this.lastHighAt = now;
        this.ctx.effect({ name: 'kurbagaKonser', k: p.key, n: p.nick, tier });
        this.ctx.announce(fill(T.concert, { nick: p.nick }));
        break;
      case 5:
        this.ctx.lockLead(p.key, this.gift('5').seconds * 1000);
        this.ctx.effect({ name: 'kurbagaSef', k: p.key, n: p.nick, tier });
        this.ctx.announce(fill(T.sef, { nick: p.nick }));
        break;
    }
    this.viewAcc = 1e9;
  }

  /** Sohbet komutu: yalnız "vırak" (kendi kurbağası tek nota; kişi başı bekleme). Metin ekrana gitmez. `true` → oyuncu katılmış sayılır. */
  onChat(p: Player, text: string): boolean | void {
    if (!isViraCommand(text)) return;
    const now = this.ctx.now();
    const { d } = this.frog(p);
    if ((this.viraCd.get(p.key) ?? 0) > now) return true;
    if (!this.spend(1, false)) return true;
    this.viraCd.set(p.key, now + this.data.virak.cooldownSeconds * 1000);
    d.vk = (d.vk ?? 0) + 1;
    this.dirty.add(p.key);
    this.enqueue(now, p.key, d.p, 'solo');
    return true;
  }

  onFollow(p: Player): void {
    const { d } = this.frog(p);
    d.gr = 1;
    this.dirty.add(p.key);
    this.viewAcc = 1e9;
    this.ctx.effect({ name: 'ribbon', k: p.key, n: p.nick });
    this.ctx.effect({ name: 'kurbagaRozet', k: p.key, n: p.nick, text: fill(this.data.texts.badge, { nick: p.nick }) });
  }

  onShare(p: Player): void {
    const now = this.ctx.now();
    const s = this.data.share;
    this.frog(p);
    this.glow.set(p.key, now + s.glowSeconds * 1000);
    for (let i = 0; i < s.guestCount; i++) this.guests.push({ id: ++this.guestSeq, until: now + s.guestSeconds * 1000 });
    if (this.guests.length > 9) this.guests.splice(0, this.guests.length - 9);
    this.viewAcc = 1e9;
    this.ctx.effect({ name: 'share', k: p.key, n: p.nick, data: { guests: s.guestCount } });
  }

  // ---------- durum ----------

  private buildFrogs(now: number): void {
    const soloKeys = new Set(this.solo.map((s) => s.k));
    const out: FrogRow[] = [];
    for (const p of this.ctx.stage()) {
      const { d } = this.frog(p);
      let f = 0;
      if (soloKeys.has(p.key)) f |= F_SOLO;
      if (d.fx) f |= F_NECKLACE;
      if (d.gr || p.follower) f |= F_BADGE;
      if ((this.glow.get(p.key) ?? 0) > now) f |= F_GLOW;
      if (d.j <= 1 && (d.vk ?? 0) < 2) f |= F_FRESH;
      out.push([p.key, d.c, d.h, d.p, f]);
    }
    this.frogView = out;
  }

  tick(dtMs: number): SceneState {
    const now = this.ctx.now();
    this.saveAcc += dtMs;
    if (this.saveAcc >= this.data.personal.saveEveryMs) {
      this.saveAcc = 0;
      this.pollPersonal();
      this.flush();
    }
    for (const m of [this.glow, this.viraCd]) for (const [k, u] of m) if (u <= now) m.delete(k);
    if (this.solo.length && this.solo.some((s) => s.until <= now)) {
      this.solo = this.solo.filter((s) => s.until > now);
      this.viewAcc = 1e9;
    }
    if (this.concert && this.concert.until <= now) this.concert = null;
    if (this.guests.length && this.guests.some((g) => g.until <= now)) this.guests = this.guests.filter((g) => g.until > now);
    this.conduct(now);
    this.flushQueue(now);
    this.viewAcc += dtMs;
    if (this.viewAcc >= 250) {
      this.viewAcc = 0;
      this.buildFrogs(now);
    }
    const next = this.nextUpgrade();
    const state: KurbagaSceneState = {
      v: 1,
      mode: this.mode,
      bpm: Math.round(this.bpm),
      song: this.data.songs[this.songIdx]?.name ?? '',
      step: this.step,
      concert: this.concert,
      solo: this.solo,
      frogs: this.frogView,
      guests: this.guests,
      upgrades: this.upgrades,
      next: next?.name ?? null,
      nextSong: this.nextSongName(),
      mn: this.ctx.mahalle()?.name ?? '',
    };
    return state as unknown as SceneState;
  }

  /** test/teşhis: oyuncunun kalıcı kaydı */
  record(key: string): KurbagaPlayerData | undefined {
    return this.recs.get(key) ?? this.store?.getPlayer<KurbagaPlayerData>(key);
  }

  async teardown(): Promise<void> {
    this.pollPersonal();
    this.flush();
    this.glow.clear();
    this.viraCd.clear();
    this.queue = [];
    this.solo = [];
    this.guests = [];
    this.concert = null;
    this.singing = false;
    this.mode = 'rest';
    this.step = -1;
  }
}
