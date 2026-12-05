import type { Concept, ConceptContext, ConceptStore, RoleDef, SceneState } from '../Concept.js';
import type { Player } from '../../core/PlayerRegistry.js';
import {
  F_FLY,
  F_KOMSU,
  F_RIBBON,
  F_SPARK,
  SHAPES,
  type FisekData,
  type GokData,
  type Phase,
  type RocketView,
  type Shape,
  type YilbasiSceneState,
  encodeLook,
  fmtClock,
  midnightTarget,
  nextSpecial,
  planRoundEnd,
  rocketLook,
  type SyncOpts,
  type ZonedParts,
} from './shared.js';
import defaults from './yilbasi.json' with { type: 'json' };

/**
 * Yılbaşı Gökyüzü (Mahalle köşesi): damlarda fişek rafları, ortada saat kulesi, kar yağıyor.
 *
 * - Katılan her izleyicinin adının yazdığı bir fişeği rafa dizilir. Şekil/renk anahtardan deterministik, ctx.store'da kalıcı.
 * - Tur (round.minutes) = gece yarısına geri sayım. Beğeniler saati hızlandırır (kalp yağmurunda 2×) ve "enerji"yi doldurur;
 *   enerji dolunca mini şov (son beğenenlerin fişekleri önce, sonra sırayla — rastgele değil).
 * - Son 10 sn: hep birlikte 10…1. Sonra "Gece Yarısı" finali: raftaki TÜM fişekler dalgalar hâlinde atılır,
 *   "MUTLU YILLAR!" + mahalle adı; Yılın Komşusu'nun adı havai fişekle yazılır. Sonra yeni tur.
 * - Gerçek tarih: 31 Aralık 23:00 – 1 Ocak 00:10 (Europe/Istanbul) arası tur gerçek gece yarısına senkronlanır.
 * Hediyeler (sabit, ekranda yazılı): K1 maytap · K2 fişeğin hemen · K3 kalıcı özel şekil · K4 gökyüzü şovu · K5 Yılın Komşusu.
 */

export type YilbasiData = typeof defaults;
type Tier = '1' | '2' | '3' | '4' | '5';

export function mergeOptions(base: YilbasiData, opts: Readonly<Record<string, unknown>>): YilbasiData {
  const out: Record<string, unknown> = { ...base };
  for (const [k, v] of Object.entries(opts)) {
    const b = (base as Record<string, unknown>)[k];
    out[k] = b && typeof b === 'object' && !Array.isArray(b) && v && typeof v === 'object' && !Array.isArray(v) ? { ...b, ...v } : v;
  }
  return out as YilbasiData;
}

const fill = (tpl: string, vars: Record<string, string>) => tpl.replace(/\{(\w+)\}/g, (m, k: string) => vars[k] ?? m);

/** ctx.store yoksa bellek içi yedek. */
export function memoryStore(): ConceptStore {
  const players = new Map<string, string>();
  const kv = new Map<string, string>();
  return {
    getPlayer: <T>(k: string) => (players.has(k) ? (JSON.parse(players.get(k) as string) as T) : undefined),
    setPlayer: <T>(k: string, d: T) => void (d === undefined ? players.delete(k) : players.set(k, JSON.stringify(d))),
    get: <T>(k: string) => (kv.has(k) ? (JSON.parse(kv.get(k) as string) as T) : undefined),
    set: <T>(k: string, v: T) => void kv.set(k, JSON.stringify(v)),
  };
}

export interface YilbasiOpts {
  /** test: saat dilimi parçalayıcı (gerçek tarih senkronu) */
  parts?: (ms: number, tz: string) => ZonedParts;
}

export class YilbasiConcept implements Concept {
  readonly id = 'yilbasi';
  displayName = defaults.displayName;
  cornerName = defaults.cornerName;
  joinKeywords = defaults.joinKeywords;
  roles: RoleDef[] = defaults.roles;
  leadRoleName = defaults.leadRoleName;
  rankNames: Record<string, string> = defaults.rankNames;
  ctaTexts: string[] = [...defaults.ctaTexts];
  giftLegend: string[] = [];

  private data: YilbasiData = defaults;
  private ctx!: ConceptContext;
  private store!: ConceptStore;
  private gok!: GokData;
  private readonly recs = new Map<string, FisekData>();
  private readonly dirty = new Set<string>();
  private gokDirty = false;
  private ph: Phase = 'wait';
  private roundStart = 0;
  private ends = 0;
  private dur = 1;
  private fin = 0;
  private synced = false;
  private syncTarget = 0;
  private year = 0;
  private syncAnnounced = 0;
  private syncAcc = 1e9;
  private energy = 0;
  private lastShowAt = -1e12;
  private boostPend = 0;
  private lastTotal: number | null = null;
  private rain = false;
  private readonly flying = new Map<string, number>();
  private readonly spark = new Map<string, number>();
  private guests: [number, string][] = [];
  private guestSeq = 0;
  private show: YilbasiSceneState['show'] = null;
  private yk: YilbasiSceneState['yk'] = null;
  private cursor = 0;
  private rockets: RocketView[] = [];
  private viewAcc = 1e9;
  private saveAcc = 0;
  private ctaSig = '';

  constructor(private readonly opts: YilbasiOpts = {}) {}

  async setup(ctx: ConceptContext): Promise<void> {
    this.ctx = ctx;
    this.store = (ctx as Partial<ConceptContext>).store ?? memoryStore();
    this.data = mergeOptions(defaults, ctx.options);
    const d = this.data;
    this.displayName = d.displayName;
    this.cornerName = d.cornerName;
    this.joinKeywords = d.joinKeywords.map((k) => k.toLocaleLowerCase('tr')).filter((k) => !/\d/.test(k)); // rakamlar oylamanındır
    this.roles = d.roles;
    this.leadRoleName = d.leadRoleName;
    this.rankNames = d.rankNames;
    this.giftLegend = (['1', '2', '3', '4', '5'] as const).map((t) => `K${t} ${d.gifts[t].label}`);
    const saved = this.store.get<GokData>('gok');
    this.gok =
      saved && saved.v === 1 ? { v: 1, rounds: saved.rounds | 0, finales: saved.finales | 0, syncDone: saved.syncDone } : { v: 1, rounds: 0, finales: 0 };
    this.newRound(ctx.now(), true);
  }

  // ---------- yardımcılar ----------

  private get roundMs(): number {
    return this.data.round.minutes * 60_000;
  }
  private get countMs(): number {
    return this.data.round.countSeconds * 1000;
  }
  private get finMs(): number {
    return this.data.round.finaleSeconds * 1000;
  }

  private syncOpts(): SyncOpts {
    const s = this.data.sync;
    return { timeZone: s.timeZone, fromHour: s.fromHour, afterMidnightMinutes: s.afterMidnightMinutes, parts: this.opts.parts };
  }

  /** Henüz kutlanmamış gerçek gece yarısı hedefi (yoksa null). */
  private syncInfo(now: number): { target: number; year: number } | null {
    const t = midnightTarget(now, this.syncOpts());
    if (!t || this.gok.syncDone === t.target) return null;
    return t;
  }

  private newRound(now: number, first = false): void {
    this.ph = 'wait';
    this.roundStart = now;
    this.fin = 0;
    this.energy = 0;
    this.boostPend = 0;
    this.guests = [];
    this.flying.clear();
    this.gok.rounds++;
    this.gokDirty = true;
    const sync = this.syncInfo(now);
    const p = planRoundEnd(now, this.roundMs, this.countMs, sync, this.data.sync.maxRoundFactor);
    this.ends = p.ends;
    this.applySync(p.synced, sync);
    this.dur = Math.max(1, this.ends - now);
    if (!first) this.ctx.effect({ name: 'yilbasiRound', data: { round: this.gok.rounds } });
    this.viewAcc = 1e9;
    this.refreshCta(now);
  }

  private applySync(synced: boolean, sync: { target: number; year: number } | null): void {
    this.synced = synced && !!sync;
    this.syncTarget = this.synced && sync ? sync.target : 0;
    this.year = this.synced && sync ? sync.year : 0;
    if (this.synced && this.syncAnnounced !== this.syncTarget) {
      this.syncAnnounced = this.syncTarget;
      this.ctx.announce(this.data.texts.syncOn);
    }
  }

  /** Bekleme sırasında gerçek gece yarısı penceresi açıldıysa turu hedefe bağla. */
  private checkSync(now: number): void {
    if (this.ph !== 'wait' || this.synced) return;
    const sync = this.syncInfo(now);
    if (!sync) return;
    const rem = sync.target - now;
    if (this.ends >= sync.target || rem <= this.roundMs * this.data.sync.maxRoundFactor) {
      const p = planRoundEnd(now, this.roundMs, this.countMs, sync, this.data.sync.maxRoundFactor);
      this.ends = p.ends;
      this.dur = Math.max(1, this.ends - this.roundStart);
      this.applySync(p.synced, sync);
    }
  }

  private rec(p: Player): FisekData {
    let d = this.recs.get(p.key);
    if (d) return d;
    const stored = this.store.getPlayer<FisekData>(p.key);
    if (stored && stored.v === 1 && typeof stored.s === 'number' && typeof stored.c === 'number') d = { ...stored };
    else {
      const l = rocketLook(p.key);
      d = { v: 1, s: l.s, c: l.c, n: p.nick };
    }
    d.n = p.nick;
    if (p.follower) d.rb = 1;
    this.recs.set(p.key, d);
    this.dirty.add(p.key);
    return d;
  }

  private lookOf(d: FisekData): number {
    return encodeLook(d.sp ?? d.s, d.c);
  }

  private refreshCta(now: number): void {
    const d = this.data;
    const base = this.synced ? [d.ctaSync, ...d.ctaTexts.slice(1)] : [...d.ctaTexts];
    const extra = this.ph === 'wait' ? fill(d.ctaCountdown, { sure: fmtClock(this.ends - now) }) : '';
    const sig = `${this.synced}|${extra}`;
    if (sig === this.ctaSig) return;
    this.ctaSig = sig;
    this.ctaTexts = extra ? [...base, extra] : base;
  }

  private launch(keys: string[], kind: string, now: number, extra: Record<string, unknown> = {}): void {
    for (const k of keys) {
      this.flying.set(k, now + this.data.flightMs);
      const d = this.recs.get(k);
      if (d) {
        d.at = (d.at ?? 0) + 1;
        this.dirty.add(k);
      }
    }
    this.ctx.effect({ name: 'yilbasiLaunch', data: { keys, kind, ...extra } });
    this.viewAcc = 1e9;
  }

  /** Mini şov: önce son 10 sn'de beğenenler, sonra rafta sırayla dönen imleç (deterministik). */
  private miniShow(now: number): void {
    const n = this.data.energy.rockets;
    const stage = this.ctx.stage().filter((p) => !this.flying.has(p.key));
    if (!stage.length) {
      this.energy = 0;
      this.lastShowAt = now;
      this.ctx.effect({ name: 'yilbasiMini', data: { keys: [] } });
      return;
    }
    const picked: string[] = [];
    for (const p of stage) if (picked.length < n && now - p.lastLikeAt < 10_000) picked.push(p.key);
    for (let i = 0; i < stage.length && picked.length < n; i++) {
      const p = stage[(this.cursor + i) % stage.length] as Player;
      if (!picked.includes(p.key)) picked.push(p.key);
    }
    this.cursor = (this.cursor + n) % Math.max(1, stage.length);
    for (const k of picked) this.rec(this.ctx.player(k) ?? ({ key: k, nick: k } as Player));
    this.energy = 0;
    this.lastShowAt = now;
    this.launch(picked, 'mini', now);
    this.ctx.effect({ name: 'yilbasiMini', text: this.data.texts.mini, data: { keys: picked } });
  }

  private startFinale(now: number): void {
    this.ph = 'fin';
    this.fin = now;
    this.gok.finales++;
    if (this.synced) this.gok.syncDone = this.syncTarget;
    this.gokDirty = true;
    const mah = this.ctx.mahalle()?.name ?? '';
    const T = this.data.texts;
    const lead = this.yk && this.yk.until > now ? this.yk.n : null;
    const txt =
      this.synced && this.year
        ? fill(T.finaleYear, { yil: String(this.year), mahalle: mah.toLocaleUpperCase('tr') })
        : fill(T.finale, { mahalle: mah.toLocaleUpperCase('tr') });
    const clean = txt.replace(/\s+!/g, '!').replace(/!\s*!/g, '!');
    this.ctx.effect({
      name: 'yilbasiFinale',
      text: 'Mutlu Yıllar!',
      data: { round: this.gok.rounds, sync: this.synced, year: this.year, rockets: this.ctx.stage().length + this.guests.length, lead, mahalle: mah },
    });
    this.ctx.announce(clean);
    this.save();
  }

  private save(): void {
    for (const k of this.dirty) {
      const d = this.recs.get(k);
      if (d) this.store.setPlayer(k, d);
    }
    this.dirty.clear();
    if (this.gokDirty) this.store.set('gok', this.gok);
    this.gokDirty = false;
  }

  // ---------- olaylar ----------

  onJoin(p: Player): void {
    this.rec(p);
    this.viewAcc = 1e9;
  }

  onLikeBurst(total: number, _rate: number): void {
    if (this.lastTotal === null || total < this.lastTotal) {
      this.lastTotal = total; // ilk çağrı: bu köşeye gelmeden önceki beğeniler sayılmaz
      return;
    }
    const delta = Math.min(this.data.round.maxLikesPerTick, total - this.lastTotal);
    this.lastTotal = total;
    if (delta <= 0) return;
    const mult = this.rain ? this.data.energy.rainMultiplier : 1;
    this.energy = Math.min(1, this.energy + (delta * mult) / Math.max(1, this.data.energy.likesPerShow));
    this.boostPend += delta * this.data.round.likeMs * mult;
  }

  onRainChange(active: boolean): void {
    this.rain = active;
    if (active) {
      this.ctx.effect({ name: 'yilbasiRain', text: this.data.texts.rain });
      this.ctx.announce(this.data.texts.rain);
    }
  }

  onLikeGoal(goalIndex: number): void {
    this.ctx.effect({ name: 'goal', data: { goalIndex } });
  }

  onGiftCombo(p: Player, tier: number, repeat: number): void {
    this.ctx.effect({ name: 'combo', k: p.key, n: p.nick, tier, data: { repeat } });
  }

  onGift(p: Player, tier: number, _units: number): void {
    const now = this.ctx.now();
    const T = this.data.texts;
    const t = String(Math.max(1, Math.min(5, tier | 0))) as Tier;
    const d = this.rec(p);
    switch (t) {
      case '1':
        this.spark.set(p.key, now + this.data.sparkSeconds * 1000);
        this.ctx.effect({ name: 'yilbasiSpark', k: p.key, n: p.nick, tier });
        break;
      case '2':
        this.launch([p.key], 'gift', now, { big: true, nick: p.nick, look: this.lookOf(d) });
        this.ctx.announce(fill(T.launch, { nick: p.nick }));
        break;
      case '3': {
        const k3 = d.k3 ?? 0;
        d.sp = nextSpecial(this.data.special, k3, d.sp ?? d.s);
        d.k3 = k3 + 1;
        this.dirty.add(p.key);
        const shape = SHAPES[d.sp] as Shape;
        const name = (T.shapes as Record<string, string>)[shape] ?? shape;
        this.ctx.effect({ name: 'yilbasiSpecial', k: p.key, n: p.nick, tier, data: { shape, look: this.lookOf(d) } });
        this.ctx.announce(fill(T.special, { nick: p.nick, sekil: name }));
        break;
      }
      case '4': {
        const s = this.data.show;
        this.show = { n: p.nick, at: now, dur: s.seconds * 1000, c: s.rockets, look: this.lookOf(d) };
        this.ctx.effect({ name: 'yilbasiShow', k: p.key, n: p.nick, tier, data: { seconds: s.seconds, rockets: s.rockets, look: this.lookOf(d) } });
        this.ctx.announce(fill(T.show, { nick: p.nick }));
        break;
      }
      case '5': {
        const ms = (this.data.gifts['5'].seconds ?? 600) * 1000;
        this.ctx.lockLead(p.key, ms);
        this.yk = { k: p.key, n: p.nick, until: now + ms };
        this.ctx.effect({ name: 'yilbasiKomsu', k: p.key, n: p.nick, tier });
        this.ctx.announce(fill(T.komsu, { nick: p.nick }));
        break;
      }
    }
    this.viewAcc = 1e9;
  }

  onFollow(p: Player): void {
    const d = this.rec(p);
    d.rb = 1;
    this.dirty.add(p.key);
    this.ctx.effect({ name: 'ribbon', k: p.key, n: p.nick });
    this.viewAcc = 1e9;
  }

  onShare(p: Player): void {
    this.rec(p);
    const g = this.data.guests;
    for (let i = 0; i < g.perShare; i++) this.guests.push([++this.guestSeq, p.nick]);
    if (this.guests.length > g.max) this.guests.splice(0, this.guests.length - g.max);
    this.ctx.effect({ name: 'share', k: p.key, n: p.nick });
  }

  // ---------- durum ----------

  private buildRockets(now: number): void {
    const out: RocketView[] = [];
    for (const p of this.ctx.stage()) {
      const d = this.rec(p);
      if (d.n !== p.nick) {
        d.n = p.nick;
        this.dirty.add(p.key);
      }
      if (p.follower && !d.rb) {
        d.rb = 1;
        this.dirty.add(p.key);
      }
      let f = 0;
      if (d.rb) f |= F_RIBBON;
      if ((this.spark.get(p.key) ?? 0) > now) f |= F_SPARK;
      if ((this.flying.get(p.key) ?? 0) > now) f |= F_FLY;
      if (this.yk && this.yk.k === p.key && this.yk.until > now) f |= F_KOMSU;
      out.push([p.key, this.lookOf(d), f]);
    }
    this.rockets = out;
  }

  tick(dtMs: number): SceneState {
    const now = this.ctx.now();
    this.syncAcc += dtMs;
    if (this.syncAcc >= 1000) {
      this.syncAcc = 0;
      this.checkSync(now);
    }
    if (this.ph === 'wait') {
      if (!this.synced && this.boostPend > 0) {
        const cap = (this.data.round.maxBoostMsPerSec * dtMs) / 1000;
        const floor = Math.max(this.roundStart + this.data.round.minMinutes * 60_000, now + this.countMs + 1000);
        this.ends = Math.min(this.ends, Math.max(floor, this.ends - Math.min(this.boostPend, cap)));
      }
      this.boostPend = 0;
      if (this.energy >= 1 && now - this.lastShowAt >= this.data.energy.minGapSeconds * 1000) this.miniShow(now);
      if (this.ends - now <= this.countMs) {
        this.ph = 'count';
        this.ctx.effect({ name: 'yilbasiCount', data: { ends: this.ends, sync: this.synced } });
        this.ctx.announce(this.data.texts.count);
      }
    } else if (this.ph === 'count') {
      this.boostPend = 0;
      if (now >= this.ends) this.startFinale(now);
    } else if (this.ph === 'fin') {
      this.boostPend = 0;
      if (now >= this.fin + this.finMs) {
        this.newRound(now);
        this.ctx.announce(this.data.texts.newRound);
      }
    }
    for (const [k, u] of this.flying) if (u <= now) this.flying.delete(k);
    for (const [k, u] of this.spark) if (u <= now) this.spark.delete(k);
    if (this.show && this.show.at + this.show.dur <= now) this.show = null;
    if (this.yk && this.yk.until <= now) this.yk = null;
    this.viewAcc += dtMs;
    if (this.viewAcc >= 250) {
      this.viewAcc = 0;
      this.buildRockets(now);
      this.refreshCta(now);
    }
    this.saveAcc += dtMs;
    if (this.saveAcc >= this.data.saveEveryMs) {
      this.saveAcc = 0;
      if (this.gokDirty || this.dirty.size) this.save();
    }
    const f = this.data.finale;
    const state: YilbasiSceneState = {
      v: 1,
      ph: this.ph,
      ends: this.ends,
      dur: this.dur,
      fin: this.fin,
      finMs: this.finMs,
      en: Math.round(this.energy * 100) / 100,
      sync: this.synced ? 1 : 0,
      yr: this.year,
      round: this.gok.rounds,
      r: this.rockets,
      g: this.guests,
      show: this.show,
      yk: this.yk,
      rain: this.rain,
      mah: this.ctx.mahalle()?.name ?? '',
      wave: f.waveMs,
      waves: f.maxWaves,
      nameAt: f.nameAtMs,
    };
    return state as unknown as SceneState;
  }

  // ---------- test / teşhis ----------

  get phase(): Phase {
    return this.ph;
  }
  get roundEnds(): number {
    return this.ends;
  }
  get energyLevel(): number {
    return this.energy;
  }
  get isSynced(): boolean {
    return this.synced;
  }
  get gokData(): Readonly<GokData> {
    return this.gok;
  }
  record(key: string): FisekData | undefined {
    return this.recs.get(key) ?? this.store?.getPlayer<FisekData>(key);
  }

  async teardown(): Promise<void> {
    this.save();
    this.recs.clear();
    this.flying.clear();
    this.spark.clear();
    this.guests = [];
    this.show = null;
    this.lastTotal = null;
  }
}
