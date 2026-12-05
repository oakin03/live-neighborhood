import type { Concept, ConceptContext, ConceptStore, RoleDef, SceneState } from '../Concept.js';
import type { Player } from '../../core/PlayerRegistry.js';
import {
  F_BADGE,
  F_FRESH,
  F_GLOW,
  F_SPECIAL,
  F_SUSAM,
  F_TEA,
  PRODUCTS,
  apronFor,
  hatFor,
  isCayCommand,
  productForBatch,
  type BatchStage,
  type SimitciBatch,
  type SimitciPerson,
  type SimitciPlayerData,
  type SimitciSceneState,
} from './shared.js';
import defaults from './simitci.json' with { type: 'json' };

/**
 * Simitçi Fırını (Mahalle'nin sabah köşesi): taş fırın + önünde tezgâh. Her katılan izleyici bir fırın çırağı olur
 * (önlük rengi + şapka oyuncu anahtarından DETERMİNİSTİK, ctx.store'da kalıcı).
 *
 * Beğeniler hamuru yoğurur: her `likesPerBatch` beğeni = bir tepsi. Tepsi sabit evrelerden geçer (rastgelelik YOK):
 *   şekil verme (5 sn) → fırın sırası → fırında (10 sn; fırın gözü sayısı kadar tepsi aynı anda) → pişti (3 sn) → mahalleye dağıtılır.
 * Dağıtılan ürün sayısı KALICIDIR. Beğeni hedefleriyle fırına kalıcı yükseltmeler/ürünler açılır (susam kavanozu → poğaça →
 * ikinci fırın gözü → simit arabası → açma → tabela → pide → çay ocağı → tente). Açık ürünler tepsilerde sırayla döner.
 *
 * Hediyeler (sabit, ekranda yazılı): K1 susam serp (sıradaki tepsi +2 simit) · K2 sıcak tepsi hemen pişer ·
 * K3 kalıcı altın önlük + özel simit · K4 fırın şenliği 20 sn (çifte hız) · K5 Usta Simitçi (10 dk).
 * Takip → kalıcı küçük rozet; paylaşım → misafir müşteriler gelir; sohbet "çay" → kendi karakterine çay bardağı (bekleme süreli).
 *
 * Klip/efekt adları: simitGoal, simitDagit, simitMilestone, simitSusam, simitSicak, simitOzel, simitSenlik, simitUsta,
 * simitRozet, simitCay, simitHatirla (+ çekirdek HUD için goal, combo, share, ribbon).
 */

export type SimitciData = typeof defaults;
type Tier = '1' | '2' | '3' | '4' | '5';

const BOOT_ID = `b${Date.now().toString(36)}`;

export function mergeOptions(base: SimitciData, opts: Readonly<Record<string, unknown>>): SimitciData {
  const out: Record<string, unknown> = { ...base };
  for (const [k, v] of Object.entries(opts)) {
    const b = (base as Record<string, unknown>)[k];
    out[k] = b && typeof b === 'object' && !Array.isArray(b) && v && typeof v === 'object' && !Array.isArray(v) ? { ...b, ...v } : v;
  }
  return out as SimitciData;
}

const fill = (tpl: string, vars: Record<string, string>) => tpl.replace(/\{(\w+)\}/g, (m, k: string) => vars[k] ?? m);

/** ctx.store yoksa bellek içi yedek — yayın bitince silinir. */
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

interface Batch {
  id: number;
  /** ürün indeksi (PRODUCTS) */
  pr: number;
  stage: BatchStage;
  /** evrede kalan ms */
  left: number;
  total: number;
  susam: boolean;
  pieces: number;
}

export class SimitciConcept implements Concept {
  readonly id = 'simitci';
  displayName = defaults.displayName;
  cornerName = defaults.cornerName;
  joinKeywords = defaults.joinKeywords;
  roles: RoleDef[] = defaults.roles;
  leadRoleName = defaults.leadRoleName;
  /** Beğeni zaten hamurdur; düello kartı fırını örter. */
  readonly suppressCoreDuel = true;
  rankNames: Record<string, string> = defaults.rankNames;
  ctaTexts: string[] = [...defaults.ctaTexts];
  giftLegend: string[] = [];

  private data: SimitciData = defaults;
  private ctx!: ConceptContext;
  private store!: ConceptStore;
  private readonly bootId: string;
  private readonly recs = new Map<string, SimitciPlayerData>();
  private readonly dirty = new Set<string>();
  private readonly susamUntil = new Map<string, number>();
  private readonly glow = new Map<string, number>();
  private readonly teaUntil = new Map<string, number>();
  private readonly teaCd = new Map<string, number>();
  private batches: Batch[] = [];
  private batchSeq = 0;
  private made = 0;
  private dist = 0;
  private goals = 0;
  private upgrades: string[] = [];
  private doughLikes = 0;
  private lastTotal = -1;
  private rate = 0;
  private pendingSusam = 0;
  private fest: { n: string; until: number } | null = null;
  private guests: { id: number; until: number }[] = [];
  private guestSeq = 0;
  private pollAcc = 0;
  private saveAcc = 0;
  private viewAcc = 1e9;
  private pplView: SimitciPerson[] = [];

  constructor(opts: { bootId?: string } = {}) {
    this.bootId = opts.bootId ?? BOOT_ID;
  }

  async setup(ctx: ConceptContext): Promise<void> {
    this.ctx = ctx;
    this.store = (ctx as Partial<ConceptContext>).store ?? memoryStore();
    if (!(ctx as Partial<ConceptContext>).store) ctx.log.warn('ConceptStore yok: simitçi verisi bellek içi (kalıcı değil)');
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
    const num = (k: string) => {
      const v = this.store.get<number>(k);
      return typeof v === 'number' && Number.isFinite(v) && v > 0 ? Math.floor(v) : 0;
    };
    this.goals = num('goals');
    this.dist = num('dagitilan');
    this.made = num('yapilan');
    this.lastTotal = -1;
    this.refreshCta();
  }

  // ---------- yükseltmeler / menü ----------

  private nextUpgrade(): { id: string; name: string; kind: string } | null {
    const done = new Set(this.upgrades);
    return this.data.upgrades.find((u) => !done.has(u.id)) ?? null;
  }

  private refreshCta(): void {
    const next = this.nextUpgrade();
    this.ctaTexts = this.data.ctaTexts.map((t) => (t.includes('{sus}') ? (next ? t.replaceAll('{sus}', next.name) : this.data.ctaAllDone) : t));
  }

  /** Açık pişen ürünler (simit her zaman açık; sıra PRODUCTS sırası). */
  private unlockedProducts(): number[] {
    const out = [0];
    for (let i = 1; i < PRODUCTS.length; i++) if (this.upgrades.includes(PRODUCTS[i] as string)) out.push(i);
    return out;
  }

  private ovenCount(): number {
    return this.upgrades.includes('goz2') ? 2 : 1;
  }

  private pieces(pr: number): number {
    const p = this.data.pieces as Record<string, number>;
    return Math.max(1, Math.floor(p[PRODUCTS[pr] as string] ?? 4));
  }

  // ---------- kalıcı çırak kaydı ----------

  private person(p: Player): { d: SimitciPlayerData; fromPreviousStream: boolean } {
    const have = this.recs.get(p.key);
    if (have) return { d: have, fromPreviousStream: false };
    const stored = this.store.getPlayer<SimitciPlayerData>(p.key);
    const valid = !!stored && stored.v === 1 && typeof stored.a === 'number' && typeof stored.h === 'number';
    const d: SimitciPlayerData = valid
      ? { ...stored, a: Math.max(0, stored.a | 0), h: Math.max(0, stored.h | 0), lk: Math.max(0, stored.lk || 0), j: stored.j || 0 }
      : { v: 1, a: apronFor(p.key), h: hatFor(p.key), lk: 0, j: 0, n: p.nick };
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
    this.store.set('dagitilan', this.dist);
    this.store.set('yapilan', this.made);
  }

  // ---------- tepsi hattı ----------

  private newBatch(stage: BatchStage, left: number): Batch {
    const un = this.unlockedProducts();
    const pr = un[productForBatch(this.made, un.length)] as number;
    this.made++;
    const b: Batch = { id: ++this.batchSeq, pr, stage, left, total: left, susam: false, pieces: this.pieces(pr) };
    if (this.pendingSusam > 0) {
      this.pendingSusam--;
      b.susam = true;
      b.pieces += 2;
    }
    return b;
  }

  private startBatch(): void {
    this.batches.push(this.newBatch(0, this.data.dough.shapeMs));
  }

  private setStage(b: Batch, stage: BatchStage, ms: number): void {
    b.stage = stage;
    b.left = ms;
    b.total = ms;
  }

  private advance(dtMs: number): void {
    const D = this.data.dough;
    const speed = this.fest ? D.festSpeed : 1;
    const dt = dtMs * speed;
    let inOven = this.batches.filter((b) => b.stage === 2).length;
    const done: Batch[] = [];
    for (const b of this.batches) {
      if (b.stage === 0 || b.stage === 2 || b.stage === 3) b.left -= dt;
      if (b.stage === 0 && b.left <= 0) this.setStage(b, 1, 1);
      if (b.stage === 2 && b.left <= 0) {
        inOven--;
        this.setStage(b, 3, D.outMs);
      }
      if (b.stage === 3 && b.left <= 0) done.push(b);
    }
    // fırın sırası: sırayla (FIFO) boş göze
    for (const b of this.batches) {
      if (inOven >= this.ovenCount()) break;
      if (b.stage === 1) {
        this.setStage(b, 2, D.bakeMs);
        inOven++;
      }
    }
    for (const b of done) this.distribute(b);
    if (done.length) this.batches = this.batches.filter((b) => !done.includes(b));
  }

  private distribute(b: Batch): void {
    const before = this.dist;
    this.dist += b.pieces;
    this.store.set('dagitilan', this.dist);
    this.store.set('yapilan', this.made);
    this.viewAcc = 1e9;
    this.ctx.effect({ name: 'simitDagit', data: { pr: b.pr, n: b.pieces, total: this.dist, susam: b.susam ? 1 : 0 } });
    const every = Math.max(1, this.data.milestoneEvery);
    if (Math.floor(this.dist / every) > Math.floor(before / every)) {
      this.ctx.effect({ name: 'simitMilestone', data: { total: this.dist } });
      this.ctx.announce(fill(this.data.texts.milestone, { n: String(Math.floor(this.dist / every) * every) }));
    }
  }

  // ---------- olaylar ----------

  onJoin(p: Player): void {
    const { fromPreviousStream } = this.person(p);
    if (fromPreviousStream) this.ctx.effect({ name: 'simitHatirla', k: p.key, n: p.nick, text: fill(this.data.texts.remember, { nick: p.nick }) });
  }

  /** Beğeni = hamur. Tik başına artış sınırlı (platform taban senkronu tek tikte sıçrama yapabilir). */
  onLikeBurst(total: number, rate: number): void {
    this.rate = Math.max(0, rate);
    if (this.lastTotal < 0 || total < this.lastTotal) {
      this.lastTotal = total;
      return;
    }
    const diff = Math.min(this.data.dough.maxLikesPerTick, total - this.lastTotal);
    this.lastTotal = total;
    if (diff <= 0) return;
    const D = this.data.dough;
    this.doughLikes += diff;
    while (this.doughLikes >= D.likesPerBatch) {
      if (this.batches.length >= D.maxBatches) {
        this.doughLikes = D.likesPerBatch; // hat dolu: hamur bekler
        break;
      }
      this.doughLikes -= D.likesPerBatch;
      this.startBatch();
    }
  }

  onLikeGoal(goalIndex: number): void {
    const next = this.nextUpgrade();
    this.ctx.effect({ name: 'goal', data: { goalIndex, figure: next?.name ?? '' } });
    this.goals++;
    this.store.set('goals', this.goals);
    if (next) {
      this.upgrades.push(next.id);
      this.store.set('upgrades', this.upgrades);
      this.ctx.effect({ name: 'simitGoal', data: { goalIndex, id: next.id, name: next.name, kind: next.kind, index: this.upgrades.length - 1 } });
      this.ctx.announce(fill(this.data.texts.upgrade, { ad: next.name }));
    } else {
      this.ctx.effect({ name: 'simitGoal', data: { goalIndex, id: null, name: null, kind: '', index: -1 } });
      this.ctx.announce(this.data.texts.allDone);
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

  onGift(p: Player, tier: number, _units: number): void {
    const now = this.ctx.now();
    const { d } = this.person(p);
    const T = this.data.texts;
    switch (Math.max(1, Math.min(5, tier | 0))) {
      case 1: {
        this.susamUntil.set(p.key, now + this.gift('1').seconds * 1000);
        // en eski, henüz fırına girmemiş tepsiye; yoksa sıradaki tepsiye
        const tgt = this.batches.find((b) => b.stage <= 1 && !b.susam);
        if (tgt) {
          tgt.susam = true;
          tgt.pieces += 2;
        } else this.pendingSusam = Math.min(3, this.pendingSusam + 1);
        this.ctx.effect({ name: 'simitSusam', k: p.key, n: p.nick, tier });
        this.ctx.announce(fill(T.susam, { nick: p.nick }));
        break;
      }
      case 2: {
        const b = this.newBatch(3, this.data.dough.hotOutMs);
        this.batches.push(b);
        this.ctx.effect({ name: 'simitSicak', k: p.key, n: p.nick, tier, data: { pr: b.pr } });
        this.ctx.announce(fill(T.hot, { nick: p.nick }));
        break;
      }
      case 3:
        d.sp = 1;
        this.dirty.add(p.key);
        this.ctx.effect({ name: 'simitOzel', k: p.key, n: p.nick, tier });
        this.ctx.announce(fill(T.special, { nick: p.nick }));
        break;
      case 4:
        this.fest = { n: p.nick, until: now + this.gift('4').seconds * 1000 };
        this.ctx.effect({ name: 'simitSenlik', k: p.key, n: p.nick, tier });
        this.ctx.announce(fill(T.fest, { nick: p.nick }));
        break;
      case 5:
        this.ctx.lockLead(p.key, this.gift('5').seconds * 1000);
        this.ctx.effect({ name: 'simitUsta', k: p.key, n: p.nick, tier });
        this.ctx.announce(fill(T.usta, { nick: p.nick }));
        break;
    }
    this.viewAcc = 1e9;
  }

  /** Sohbet komutu: yalnız "çay" (kendi karakterine çay bardağı; kişi başı bekleme süresi). Metin ekrana gitmez. */
  onChat(p: Player, text: string): void {
    if (!isCayCommand(text)) return;
    const now = this.ctx.now();
    if ((this.teaCd.get(p.key) ?? 0) > now) return;
    const { d } = this.person(p);
    const c = this.data.cay;
    this.teaCd.set(p.key, now + c.cooldownSeconds * 1000);
    this.teaUntil.set(p.key, now + c.seconds * 1000);
    d.ct = (d.ct ?? 0) + 1;
    this.dirty.add(p.key);
    this.viewAcc = 1e9;
    this.ctx.effect({ name: 'simitCay', k: p.key, n: p.nick });
  }

  onFollow(p: Player): void {
    const { d } = this.person(p);
    d.gr = 1;
    this.dirty.add(p.key);
    this.viewAcc = 1e9;
    this.ctx.effect({ name: 'ribbon', k: p.key, n: p.nick });
    this.ctx.effect({ name: 'simitRozet', k: p.key, n: p.nick, text: fill(this.data.texts.badge, { nick: p.nick }) });
  }

  onShare(p: Player): void {
    const now = this.ctx.now();
    const s = this.data.share;
    this.person(p);
    this.glow.set(p.key, now + s.glowSeconds * 1000);
    for (let i = 0; i < s.guestCount; i++) this.guests.push({ id: ++this.guestSeq, until: now + s.guestSeconds * 1000 });
    if (this.guests.length > 9) this.guests.splice(0, this.guests.length - 9);
    this.viewAcc = 1e9;
    this.ctx.effect({ name: 'share', k: p.key, n: p.nick, data: { guests: s.guestCount } });
  }

  // ---------- durum ----------

  private buildPeople(now: number): void {
    const out: SimitciPerson[] = [];
    for (const p of this.ctx.stage()) {
      const { d } = this.person(p);
      let f = 0;
      if ((this.susamUntil.get(p.key) ?? 0) > now) f |= F_SUSAM;
      if (d.sp) f |= F_SPECIAL;
      if (d.gr || p.follower) f |= F_BADGE;
      if ((this.glow.get(p.key) ?? 0) > now) f |= F_GLOW;
      if ((this.teaUntil.get(p.key) ?? 0) > now) f |= F_TEA;
      if (d.j <= 1 && d.lk < 5) f |= F_FRESH;
      out.push([p.key, d.a, d.h, f]);
    }
    this.pplView = out;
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
    for (const m of [this.susamUntil, this.glow, this.teaUntil, this.teaCd]) for (const [k, u] of m) if (u <= now) m.delete(k);
    if (this.fest && this.fest.until <= now) this.fest = null;
    if (this.guests.length && this.guests.some((g) => g.until <= now)) this.guests = this.guests.filter((g) => g.until > now);
    this.advance(dtMs);
    this.viewAcc += dtMs;
    if (this.viewAcc >= 250) {
      this.viewAcc = 0;
      this.buildPeople(now);
    }
    const next = this.nextUpgrade();
    const batches: SimitciBatch[] = this.batches.map((b) => [
      b.id,
      b.stage,
      b.stage === 1 ? 0 : Math.max(0, Math.min(100, Math.round((1 - b.left / Math.max(1, b.total)) * 100))),
      b.pr,
      b.susam ? 1 : 0,
    ]);
    const un = this.unlockedProducts();
    const state: SimitciSceneState = {
      v: 1,
      dough: Math.round((this.doughLikes / Math.max(1, this.data.dough.likesPerBatch)) * 100),
      knead: Math.round(Math.max(0, Math.min(1, this.rate / 10)) * 100) / 100,
      batches,
      dist: this.dist,
      menu: un.map((i) => PRODUCTS[i] as string),
      upgrades: this.upgrades,
      next: next?.name ?? null,
      ovens: this.ovenCount(),
      ppl: this.pplView,
      guests: this.guests,
      fest: this.fest,
      now,
      mn: this.ctx.mahalle()?.name ?? '',
    };
    return state as unknown as SceneState;
  }

  /** test/teşhis: oyuncunun kalıcı kaydı */
  record(key: string): SimitciPlayerData | undefined {
    return this.recs.get(key) ?? this.store?.getPlayer<SimitciPlayerData>(key);
  }

  async teardown(): Promise<void> {
    this.pollPersonal();
    this.flush();
    this.susamUntil.clear();
    this.glow.clear();
    this.teaUntil.clear();
    this.teaCd.clear();
    this.batches = [];
    this.guests = [];
    this.fest = null;
    this.pendingSusam = 0;
    this.doughLikes = 0;
    this.lastTotal = -1;
  }
}
