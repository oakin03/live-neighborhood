import type { Concept, ConceptContext, ConceptStore, RoleDef, SceneState } from '../Concept.js';
import type { Player } from '../../core/PlayerRegistry.js';
import {
  BREEDS,
  BREED_NAMES,
  F_FANCY,
  F_FRESH,
  F_GLOW,
  F_GOLD,
  F_SOLO,
  F_YEM,
  FORMATIONS,
  FORMATION_NAMES,
  breedFor,
  formationForGoal,
  isTaklaCommand,
  ringFor,
  type FlockMode,
  type GuvercinBird,
  type GuvercinPlayerData,
  type GuvercinSceneState,
} from './shared.js';
import defaults from './guvercin.json' with { type: 'json' };

/**
 * Güvercinlik (Mahalle'nin çatı köşesi).
 * Her katılan izleyici bir güvercin olur (nick ayak halkasındaki küçük etikette). Görünüş RASTGELE DEĞİL:
 * cins ve halka rengi oyuncu anahtarının özetinden çıkar ve kalıcı veride saklanır.
 *
 * Beğeni = yem: beğeni hızı → gagalama; eşiğin üstünde sürü havalanır ve gökte DÜZEN uçar (daire, V, sekiz, yıldız, dalga —
 * her topluluk hedefinde sıradaki düzen); beğeni yağmuru → "büyük uçuş" (sürü girdabı). Enerjisi dolu güvercinler uçarken
 * takla atar (taklacı güvercin geleneği); "takla" yazan izleyicinin güvercini kısa bir takla atar (bekleme süreli, puansız).
 *
 * Kalıcı (yayınlar arası, ctx.store):
 *  - oyuncu: cins, halka, altın halka (takip), Hünkari kuyruk + nazar kolye (K3), toplam kişisel beğeni, katılım sayısı
 *  - genel: topluluk hedefleriyle açılan süsler (tünekler → saksılar → yemlik → fenerler → bayrak → …), hedef sayacı (düzen döngüsü)
 *
 * Hediyeler (sabit, ekranda yazılı): K1 bir avuç yem · K2 taklacı gösterisi · K3 Hünkari kuyruk + kolye (kalıcı) ·
 * K4 sürü gösterisi (gökte kalp + ışık izleri) · K5 Güvercin Ağası (10 dk)
 *
 * Klip/efekt adları: guvercinFormation, guvercinGoal, guvercinBuyukUcus, guvercinTakla, guvercinYem, guvercinTuy,
 * guvercinSuru, guvercinAga, guvercinHalka, guvercinHatirla (+ çekirdek HUD için goal, combo, share, ribbon).
 */

export type GuvercinData = typeof defaults;
type Tier = '1' | '2' | '3' | '4' | '5';

/** Sunucu açılış kimliği: aynı yayın içinde konsept değişse de sessionLikes iki kez sayılmasın. */
const BOOT_ID = `b${Date.now().toString(36)}`;
const KALP = FORMATIONS.indexOf('kalp');

export function mergeOptions(base: GuvercinData, opts: Readonly<Record<string, unknown>>): GuvercinData {
  const out: Record<string, unknown> = { ...base };
  for (const [k, v] of Object.entries(opts)) {
    const b = (base as Record<string, unknown>)[k];
    out[k] = b && typeof b === 'object' && !Array.isArray(b) && v && typeof v === 'object' && !Array.isArray(v) ? { ...b, ...v } : v;
  }
  return out as GuvercinData;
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

interface Solo {
  k: string;
  n: string;
  until: number;
  b: 0 | 1;
}

export class GuvercinConcept implements Concept {
  readonly id = 'guvercin';
  displayName = defaults.displayName;
  cornerName = defaults.cornerName;
  joinKeywords = defaults.joinKeywords;
  roles: RoleDef[] = defaults.roles;
  leadRoleName = defaults.leadRoleName;
  /** Düello kartı gökyüzünü (uçuş düzenleri, K4 kalp) örter; beğeni zaten "yem" olarak bu köşenin kendi mekaniği. */
  readonly suppressCoreDuel = true;
  rankNames: Record<string, string> = defaults.rankNames;
  ctaTexts: string[] = [...defaults.ctaTexts];
  giftLegend: string[] = [];

  private data: GuvercinData = defaults;
  private ctx!: ConceptContext;
  private store!: ConceptStore;
  private readonly bootId: string;
  private readonly recs = new Map<string, GuvercinPlayerData>();
  private readonly dirty = new Set<string>();
  private readonly yem = new Map<string, number>();
  private readonly glow = new Map<string, number>();
  private readonly taklaCd = new Map<string, number>();
  private solo: Solo[] = [];
  private guests: { id: number; until: number }[] = [];
  private guestSeq = 0;
  private show: { n: string; until: number } | null = null;
  private goalShowUntil = 0;
  private goals = 0;
  private form = 0;
  private rate = 0;
  private appetite = 0;
  private rain = false;
  private likeFly = false;
  private flyStart = 0;
  private lastHighAt = 0;
  private mode: FlockMode = 'perch';
  private upgrades: string[] = [];
  private pollAcc = 0;
  private saveAcc = 0;
  private viewAcc = 1e9;
  private birdView: GuvercinBird[] = [];

  constructor(opts: { bootId?: string } = {}) {
    this.bootId = opts.bootId ?? BOOT_ID;
  }

  async setup(ctx: ConceptContext): Promise<void> {
    this.ctx = ctx;
    this.store = (ctx as Partial<ConceptContext>).store ?? memoryStore();
    if (!(ctx as Partial<ConceptContext>).store) ctx.log.warn('ConceptStore yok: güvercin verisi bellek içi (kalıcı değil)');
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
    this.form = formationForGoal(Math.max(0, this.goals - 1));
    this.refreshCta();
  }

  // ---------- kalıcı güvercin kaydı ----------

  private nextUpgrade(): { id: string; name: string } | null {
    const done = new Set(this.upgrades);
    return this.data.upgrades.find((u) => !done.has(u.id)) ?? null;
  }

  private refreshCta(): void {
    const next = this.nextUpgrade();
    this.ctaTexts = this.data.ctaTexts.map((t) => (t.includes('{sus}') ? (next ? t.replaceAll('{sus}', next.name) : this.data.ctaAllDone) : t));
  }

  /** Güvercini yükle / oluştur. `fromPreviousStream` = kalıcı veride önceki bir yayından kayıt vardı. */
  private bird(p: Player): { d: GuvercinPlayerData; fromPreviousStream: boolean } {
    const have = this.recs.get(p.key);
    if (have) return { d: have, fromPreviousStream: false };
    const stored = this.store.getPlayer<GuvercinPlayerData>(p.key);
    const valid = !!stored && stored.v === 1 && typeof stored.b === 'number' && typeof stored.r === 'number';
    const d: GuvercinPlayerData = valid
      ? {
          ...stored,
          b: Math.max(0, Math.min(BREEDS.length - 1, stored.b | 0)),
          r: Math.max(0, stored.r | 0),
          lk: Math.max(0, stored.lk || 0),
          j: stored.j || 0,
        }
      : { v: 1, b: breedFor(p.key, this.data.breeds.weights), r: ringFor(p.key), lk: 0, j: 0, n: p.nick };
    const fromPreviousStream = valid && d.bt !== this.bootId;
    if (d.bt !== this.bootId) {
      d.bt = this.bootId;
      d.sl = 0;
      d.j++;
    }
    d.n = p.nick;
    if (p.follower) d.gr = 1;
    this.recs.set(p.key, d);
    this.dirty.add(p.key);
    this.viewAcc = 1e9;
    return { d, fromPreviousStream };
  }

  /** Kişisel beğeniler (Player.sessionLikes farkı) + nick/takip senkronu. */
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
      if (p.sessionLikes > (d.sl ?? 0)) {
        d.lk += p.sessionLikes - (d.sl ?? 0);
        d.sl = p.sessionLikes;
        changed = true;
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

  // ---------- olaylar ----------

  onJoin(p: Player): void {
    const { fromPreviousStream } = this.bird(p);
    if (fromPreviousStream) this.ctx.effect({ name: 'guvercinHatirla', k: p.key, n: p.nick, text: fill(this.data.texts.remember, { nick: p.nick }) });
  }

  onLikeBurst(_total: number, rate: number): void {
    this.rate = Math.max(0, rate);
    this.appetite = Math.max(0, Math.min(1, this.rate / Math.max(1, this.data.appetite.fullAtLikesPerSec)));
  }

  onRainChange(active: boolean): void {
    this.rain = active;
    if (active) {
      this.ctx.effect({ name: 'guvercinBuyukUcus', text: this.data.texts.rain });
      this.ctx.announce(this.data.texts.rain);
    }
  }

  onLikeGoal(goalIndex: number): void {
    const now = this.ctx.now();
    const next = this.nextUpgrade();
    // HUD çubuğu kutlaması + ses
    this.ctx.effect({ name: 'goal', data: { goalIndex, figure: next?.name ?? '' } });
    // sıradaki düzen: hedef sayacı kalıcı → düzenler yayınlar arası da sırayla döner
    this.form = formationForGoal(this.goals);
    this.goals++;
    this.store.set('goals', this.goals);
    this.goalShowUntil = now + this.data.flight.goalShowSeconds * 1000;
    const fname = FORMATION_NAMES[FORMATIONS[this.form] as (typeof FORMATIONS)[number]];
    this.ctx.effect({ name: 'guvercinFormation', data: { form: this.form, name: fname, reason: 'goal', goalIndex } });
    if (next) {
      this.upgrades.push(next.id);
      this.store.set('upgrades', this.upgrades);
      this.ctx.effect({ name: 'guvercinGoal', data: { goalIndex, id: next.id, name: next.name, index: this.upgrades.length - 1, form: this.form } });
      this.ctx.announce(fill(this.data.texts.upgrade, { ad: next.name }));
    } else {
      this.ctx.effect({ name: 'guvercinGoal', data: { goalIndex, id: null, name: null, index: -1, form: this.form } });
      this.ctx.announce(this.data.texts.allDone);
    }
    this.refreshCta();
  }

  onGiftCombo(p: Player, tier: number, repeat: number): void {
    this.ctx.effect({ name: 'combo', k: p.key, n: p.nick, tier, data: { repeat } });
  }

  private gift(t: Tier) {
    return this.data.gifts[t];
  }

  private addSolo(s: Solo): void {
    this.solo = this.solo.filter((x) => x.k !== s.k);
    this.solo.push(s);
    // en çok 4 aynı anda; önce kısa "takla"lar düşer
    while (this.solo.length > 4) {
      const i = this.solo.findIndex((x) => x.b === 0);
      this.solo.splice(Math.max(0, i), 1);
    }
    this.viewAcc = 1e9;
  }

  onGift(p: Player, tier: number, _units: number): void {
    const now = this.ctx.now();
    const { d } = this.bird(p);
    const T = this.data.texts;
    switch (Math.max(1, Math.min(5, tier | 0))) {
      case 1:
        this.yem.set(p.key, now + this.gift('1').seconds * 1000);
        this.ctx.effect({ name: 'guvercinYem', k: p.key, n: p.nick, tier });
        break;
      case 2:
        d.tk = (d.tk ?? 0) + 1;
        this.dirty.add(p.key);
        this.addSolo({ k: p.key, n: p.nick, until: now + this.gift('2').seconds * 1000, b: 1 });
        this.ctx.effect({ name: 'guvercinTakla', k: p.key, n: p.nick, tier, data: { big: 1 } });
        this.ctx.announce(fill(T.takla, { nick: p.nick }));
        break;
      case 3:
        d.fx = 1;
        this.dirty.add(p.key);
        this.ctx.effect({ name: 'guvercinTuy', k: p.key, n: p.nick, tier });
        this.ctx.announce(fill(T.fancy, { nick: p.nick }));
        break;
      case 4:
        this.show = { n: p.nick, until: now + this.gift('4').seconds * 1000 };
        this.ctx.effect({ name: 'guvercinSuru', k: p.key, n: p.nick, tier, data: { form: KALP } });
        this.ctx.announce(fill(T.show, { nick: p.nick }));
        break;
      case 5:
        this.ctx.lockLead(p.key, this.gift('5').seconds * 1000);
        this.ctx.effect({ name: 'guvercinAga', k: p.key, n: p.nick, tier });
        this.ctx.announce(fill(T.aga, { nick: p.nick }));
        break;
    }
    this.viewAcc = 1e9;
  }

  /** Sohbet komutu: sadece "takla" işlenir (kendi güvercini kısa takla; kişi başı bekleme süresi). Metin ekrana gitmez. */
  onChat(p: Player, text: string): void {
    if (!isTaklaCommand(text)) return;
    const now = this.ctx.now();
    if ((this.taklaCd.get(p.key) ?? 0) > now) return;
    if (this.solo.some((s) => s.k === p.key && s.b === 1)) return;
    this.bird(p);
    const c = this.data.takla;
    this.taklaCd.set(p.key, now + c.cooldownSeconds * 1000);
    this.addSolo({ k: p.key, n: p.nick, until: now + c.seconds * 1000, b: 0 });
    this.ctx.effect({ name: 'guvercinTakla', k: p.key, n: p.nick, data: { big: 0 } });
  }

  onFollow(p: Player): void {
    const { d } = this.bird(p);
    d.gr = 1;
    this.dirty.add(p.key);
    this.viewAcc = 1e9;
    this.ctx.effect({ name: 'ribbon', k: p.key, n: p.nick });
    this.ctx.effect({ name: 'guvercinHalka', k: p.key, n: p.nick, text: fill(this.data.texts.ring, { nick: p.nick }) });
  }

  onShare(p: Player): void {
    const now = this.ctx.now();
    const s = this.data.share;
    this.bird(p);
    this.glow.set(p.key, now + s.glowSeconds * 1000);
    for (let i = 0; i < s.guestCount; i++) this.guests.push({ id: ++this.guestSeq, until: now + s.guestSeconds * 1000 });
    if (this.guests.length > 9) this.guests.splice(0, this.guests.length - 9);
    this.viewAcc = 1e9;
    this.ctx.effect({ name: 'share', k: p.key, n: p.nick, data: { guests: s.guestCount } });
  }

  // ---------- durum ----------

  private updateMode(now: number): void {
    const F = this.data.flight;
    if (this.rate >= F.takeoffAtLikesPerSec) {
      if (!this.likeFly) {
        this.likeFly = true;
        this.flyStart = now;
      }
      this.lastHighAt = now;
    } else if (this.rate >= F.landBelowLikesPerSec) {
      if (this.likeFly) this.lastHighAt = now;
    } else if (this.likeFly && now - this.lastHighAt >= F.landAfterMs && now - this.flyStart >= F.minFlyMs) {
      this.likeFly = false;
    }
    const prev = this.mode;
    const showOn = !!this.show && this.show.until > now;
    let mode: FlockMode = 'perch';
    if (this.rain) mode = 'swirl';
    else if (showOn || this.goalShowUntil > now || this.likeFly) mode = 'fly';
    this.mode = mode;
    if (mode === 'fly' && prev === 'perch' && !showOn && this.goalShowUntil <= now) {
      // beğeniyle havalanış (hedef/K4 kendi efektini zaten verdi)
      const fname = FORMATION_NAMES[FORMATIONS[this.form] as (typeof FORMATIONS)[number]];
      this.ctx.effect({ name: 'guvercinFormation', data: { form: this.form, name: fname, reason: 'likes' } });
    }
  }

  private buildBirds(now: number): void {
    const out: GuvercinBird[] = [];
    const soloKeys = new Set(this.solo.map((s) => s.k));
    for (const p of this.ctx.stage()) {
      const { d } = this.bird(p);
      let f = 0;
      if ((this.yem.get(p.key) ?? 0) > now) f |= F_YEM;
      if (d.fx) f |= F_FANCY;
      if (d.gr || p.follower) f |= F_GOLD;
      if ((this.glow.get(p.key) ?? 0) > now) f |= F_GLOW;
      if (soloKeys.has(p.key)) f |= F_SOLO;
      if (d.j <= 1 && d.lk < 5) f |= F_FRESH;
      out.push([p.key, d.b, d.r, f]);
    }
    this.birdView = out;
  }

  tick(dtMs: number): SceneState {
    const now = this.ctx.now();
    const P = this.data.personal;
    this.pollAcc += dtMs;
    if (this.pollAcc >= P.pollMs) {
      this.pollAcc = 0;
      this.pollPersonal();
    }
    this.saveAcc += dtMs;
    if (this.saveAcc >= P.saveEveryMs) {
      this.saveAcc = 0;
      this.flush();
    }
    for (const m of [this.yem, this.glow, this.taklaCd]) for (const [k, u] of m) if (u <= now) m.delete(k);
    if (this.solo.length && this.solo.some((s) => s.until <= now)) {
      this.solo = this.solo.filter((s) => s.until > now);
      this.viewAcc = 1e9;
    }
    if (this.show && this.show.until <= now) this.show = null;
    if (this.guests.length && (this.guests[0] as { until: number }).until <= now) this.guests = this.guests.filter((g) => g.until > now);
    this.updateMode(now);
    this.viewAcc += dtMs;
    if (this.viewAcc >= 250) {
      this.viewAcc = 0;
      this.buildBirds(now);
    }
    const next = this.nextUpgrade();
    const showOn = !!this.show && this.show.until > now;
    const state: GuvercinSceneState = {
      v: 1,
      mode: this.mode,
      form: showOn ? KALP : this.form,
      appetite: Math.round(this.appetite * 100) / 100,
      show: showOn ? this.show : null,
      solo: this.solo,
      birds: this.birdView,
      guests: this.guests,
      upgrades: this.upgrades,
      next: next?.name ?? null,
      mn: this.ctx.mahalle()?.name ?? '',
    };
    return state as unknown as SceneState;
  }

  /** test/teşhis: oyuncunun kalıcı kaydı */
  record(key: string): GuvercinPlayerData | undefined {
    return this.recs.get(key) ?? this.store?.getPlayer<GuvercinPlayerData>(key);
  }

  breedName(key: string): string | undefined {
    const d = this.record(key);
    return d ? BREED_NAMES[BREEDS[d.b] as (typeof BREEDS)[number]] : undefined;
  }

  async teardown(): Promise<void> {
    this.pollPersonal();
    this.flush();
    this.yem.clear();
    this.glow.clear();
    this.taklaCd.clear();
    this.solo = [];
    this.guests = [];
    this.show = null;
    this.goalShowUntil = 0;
    this.likeFly = false;
    this.mode = 'perch';
  }
}
