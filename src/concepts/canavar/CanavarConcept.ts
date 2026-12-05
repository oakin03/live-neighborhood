import type { Concept, ConceptContext, ConceptStore, RoleDef, SceneState } from '../Concept.js';
import type { Player } from '../../core/PlayerRegistry.js';
import {
  K_FEEDING,
  K_FRESH,
  K_GLOW,
  K_SCARF,
  TraitPoll,
  formatAge,
  stageFor,
  type BakiciData,
  type CanavarKid,
  type CanavarSceneState,
  type Mood,
  type PollView,
  type TraitId,
  type YuvaData,
} from './shared.js';
import defaults from './canavar.json' with { type: 'json' };

/**
 * Canavar Yuvası (Mahalle'nin üçüncü köşesi): bütün mahallenin TEK, ortak ve kalıcı canavarı.
 *
 * - Beğeni = mama. Topluluğun TÜM yayınlardaki toplam maması (beğeni + sabit hediye/takip/paylaşım maması) canavarı
 *   7 aşamada büyütür: Yumurta → Yavru → Minik → Genç → Koca → Muhteşem → Efsane (eşikler canavar.json).
 * - Aşama atlayınca bazı aşamalarda 45 sn'lik mini oylama: isim, renk, boynuz, güç (element), kanat. Kazanan kalıcıdır.
 *   Oylama deterministik çoğunluktur (bkz. shared.ts → TraitPoll; eşitlikte o sayıya ilk ulaşan). Serbest metin yok:
 *   sadece sabit seçenek adları ekrana çıkar.
 * - Ruh hâli: beğeni hızı → yemek; kalp yağmuru → ziyafet; uzun süre mama gelmezse surat asar, sonra uyuklar (asla hasta/acı yok).
 * - Yayınlar arası: "seni özledim" karşılaması (ilk katılımda), kalıcı bakıcılar tahtası, kalıcı oyuncaklar.
 * Hediyeler (sabit, ekranda yazılı): K1 meyve · K2 sevgi (sarılma) · K3 adına oyuncak · K4 dev ziyafet · K5 Yuva Bekçisi.
 * Rastgelelik yok: oyuncak türü sabit döngüden, çocuk görünüşü anahtar özetinden gelir.
 */

export type CanavarData = typeof defaults;
type Tier = '1' | '2' | '3' | '4' | '5';
type PollDef = CanavarData['polls'][number];

const BOOT_ID = `b${Date.now().toString(36)}`;

export function mergeOptions(base: CanavarData, opts: Readonly<Record<string, unknown>>): CanavarData {
  const out: Record<string, unknown> = { ...base };
  for (const [k, v] of Object.entries(opts)) {
    const b = (base as Record<string, unknown>)[k];
    out[k] = b && typeof b === 'object' && !Array.isArray(b) && v && typeof v === 'object' && !Array.isArray(v) ? { ...b, ...v } : v;
  }
  return out as CanavarData;
}

const fill = (tpl: string, vars: Record<string, string>) => tpl.replace(/\{(\w+)\}/g, (m, k: string) => vars[k] ?? m);
const fmt = (n: number) => Math.round(n).toLocaleString('tr-TR');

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

interface Rec {
  d: BakiciData;
  /** bu etkinleşmedeki sessionLikes tabanı (başka köşedeki beğeniler sayılmasın) */
  base: number;
  /** bu yayın maması */
  now: number;
}

interface ActivePoll {
  def: PollDef;
  poll: TraitPoll;
  ends: number;
  dur: number;
}

export class CanavarConcept implements Concept {
  readonly id = 'canavar';
  displayName = defaults.displayName;
  cornerName = defaults.cornerName;
  joinKeywords = defaults.joinKeywords;
  roles: RoleDef[] = defaults.roles;
  leadRoleName = defaults.leadRoleName;
  rankNames: Record<string, string> = defaults.rankNames;
  ctaTexts: string[] = [...defaults.ctaTexts];
  giftLegend: string[] = [];

  private data: CanavarData = defaults;
  private ctx!: ConceptContext;
  private store!: ConceptStore;
  private readonly bootId: string;
  private y!: YuvaData;
  private thresholds: number[] = [];
  private readonly recs = new Map<string, Rec>();
  private readonly dirty = new Set<string>();
  private yDirty = false;
  private lastTotal: number | null = null;
  private rate = 0;
  private rain = false;
  private lastFoodAt = 0;
  private full = 0;
  private feast: { n: string; until: number } | null = null;
  private hug: { k: string; n: string; until: number } | null = null;
  private readonly glow = new Map<string, number>();
  private ff: { id: number; until: number }[] = [];
  private ffSeq = 0;
  private poll: ActivePoll | null = null;
  private pollQueue: { trait: TraitId; at: number }[] = [];
  private missed: number | null = null;
  private saveAcc = 0;
  private viewAcc = 1e9;
  private kids: CanavarKid[] = [];
  private streamTop: [string, number][] = [];

  constructor(opts: { bootId?: string } = {}) {
    this.bootId = opts.bootId ?? BOOT_ID;
  }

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
    this.thresholds = d.stages.map((s) => s.food);
    const now = ctx.now();
    const saved = this.store.get<YuvaData>('yuva');
    if (saved && saved.v === 1 && typeof saved.food === 'number') {
      this.y = {
        v: 1,
        food: Math.max(0, saved.food),
        st: 0,
        tr: saved.tr && typeof saved.tr === 'object' ? { ...saved.tr } : {},
        born: saved.born || now,
        last: saved.last || now,
        top: Array.isArray(saved.top) ? saved.top.filter((t) => Array.isArray(t) && t.length === 3).slice(0, d.topFeeders.keep) : [],
        toys: Array.isArray(saved.toys) ? saved.toys.filter((t) => Array.isArray(t) && t.length === 2).slice(-d.toys.max) : [],
        toyN: saved.toyN | 0,
        poll: saved.poll,
        feasts: saved.feasts | 0,
      };
      this.y.st = stageFor(this.y.food, this.thresholds);
      if (now - this.y.last >= d.missedAfterMinutes * 60_000) this.missed = now - this.y.last;
    } else {
      this.y = { v: 1, food: 0, st: 0, tr: {}, born: now, last: now, top: [], toys: [], toyN: 0, feasts: 0 };
      this.yDirty = true;
    }
    // operatör adı (config) → isim oylaması atlanır
    if (typeof d.name === 'string' && d.name.trim()) this.y.tr.isim = d.name.trim().slice(0, 18);
    // yarıda kalan / atlanmış oylamalar (ör. aşama atlarken yayın kapandı) sırayla yeniden açılır
    const pending = this.pendingTraits();
    pending.forEach((t, i) => {
      this.pollQueue.push({ trait: t, at: now + (d.poll.resumeDelaySeconds + i * 2) * 1000 });
    });
    this.y.poll = undefined;
    this.lastFoodAt = now;
    this.refreshCta();
  }

  // ---------- yardımcılar ----------

  private pollDef(trait: TraitId): PollDef | undefined {
    return this.data.polls.find((p) => p.trait === trait);
  }

  /** Ulaşılan aşamaların henüz seçilmemiş özellikleri (aşama sırasıyla). */
  private pendingTraits(): TraitId[] {
    return this.data.polls
      .filter((p) => p.stage <= this.y.st && !this.y.tr[p.trait as TraitId])
      .sort((a, b) => a.stage - b.stage)
      .map((p) => p.trait as TraitId);
  }

  get name(): string {
    const id = this.y.tr.isim;
    if (!id) return this.data.texts.defaultName;
    const o = this.pollDef('isim')?.options.find((x) => x.id === id);
    return o?.name ?? id;
  }

  private stageName(i: number): string {
    return this.data.stages[i]?.name ?? '';
  }

  private refreshCta(): void {
    const next = this.data.stages[this.y.st + 1];
    const extra = next
      ? fill(this.data.ctaNext, { mama: fmt(next.food - this.y.food), asama: next.name.toLocaleUpperCase('tr') })
      : fill(this.data.ctaMax, { ad: this.name });
    this.ctaTexts = [...this.data.ctaTexts, extra];
  }

  private rec(p: Player): Rec {
    let r = this.recs.get(p.key);
    if (r) return r;
    const stored = this.store.getPlayer<BakiciData>(p.key);
    const d: BakiciData = stored && stored.v === 1 ? { ...stored, f: Math.max(0, stored.f || 0), j: stored.j || 0 } : { v: 1, f: 0, n: p.nick, j: 0 };
    if (d.bt !== this.bootId) {
      d.bt = this.bootId;
      d.j++;
    }
    d.n = p.nick;
    if (p.follower) d.sc = 1;
    r = { d, base: p.sessionLikes, now: 0 };
    this.recs.set(p.key, r);
    this.dirty.add(p.key);
    this.viewAcc = 1e9;
    return r;
  }

  /** Mama ekle (topluluk) + isteğe bağlı kişiye yaz. Aşama atlamasını kontrol eder. */
  private addFood(amount: number, p?: Player, personal = true): void {
    if (amount <= 0) return;
    this.y.food += amount;
    this.yDirty = true;
    this.lastFoodAt = this.ctx.now();
    if (p && personal) this.credit(p, amount);
    const st = stageFor(this.y.food, this.thresholds);
    if (st > this.y.st) this.stageUp(st);
  }

  private credit(p: Player, amount: number): void {
    const r = this.rec(p);
    r.d.f += amount;
    r.now += amount;
    this.dirty.add(p.key);
    this.updateTop(p.key, r);
  }

  private updateTop(key: string, r: Rec): void {
    const keep = this.data.topFeeders.keep;
    const top = this.y.top;
    const i = top.findIndex((t) => t[0] === key);
    if (i >= 0) {
      top[i] = [key, r.d.n, r.d.f];
    } else if (top.length < keep || r.d.f > (top[top.length - 1] as [string, string, number])[2]) {
      top.push([key, r.d.n, r.d.f]);
    } else return;
    // azalan; eşitlikte önce ulaşan önde kalır (kararlı sıralama)
    top.sort((a, b) => b[2] - a[2]);
    if (top.length > keep) top.length = keep;
    this.yDirty = true;
  }

  /** Aşama atlama (tek olayda birden çok aşama geçilse de TEK kutlama; aradaki oylamalar sıraya girer). */
  private stageUp(st: number): void {
    const prev = this.y.st;
    this.y.st = st;
    this.yDirty = true;
    const helpers = [...this.recs.values()]
      .filter((r) => r.now > 0)
      .sort((a, b) => b.now - a.now)
      .slice(0, 12)
      .map((r) => r.d.n);
    const T = this.data.texts;
    const txt = prev === 0 && st === 1 ? T.hatch : fill(T.stageUp, { asama: this.stageName(st).toLocaleUpperCase('tr') });
    this.ctx.effect({ name: 'stageUp', text: txt, data: { stage: st, stageName: this.stageName(st), helpers } });
    this.ctx.announce(txt);
    const defs = this.data.polls.filter((p) => p.stage > prev && p.stage <= st).sort((a, b) => a.stage - b.stage);
    for (const def of defs)
      if (!this.y.tr[def.trait as TraitId] && !this.pollQueue.some((q) => q.trait === def.trait) && this.poll?.def.trait !== def.trait)
        this.pollQueue.push({ trait: def.trait as TraitId, at: this.ctx.now() + this.data.poll.startDelaySeconds * 1000 });
    this.refreshCta();
    this.viewAcc = 1e9;
  }

  private startPoll(trait: TraitId): void {
    const def = this.pollDef(trait);
    if (!def || this.y.tr[trait]) return;
    const dur = this.data.poll.seconds * 1000;
    this.poll = { def, poll: new TraitPoll(def.options), ends: this.ctx.now() + dur, dur };
    const list = def.options.map((o) => o.words[0] ?? o.id).join(' / ');
    const txt = fill(this.data.texts.pollStart, { baslik: def.title, secenekler: list });
    this.ctx.effect({ name: 'pollStart', text: txt, data: { trait } });
    this.ctx.announce(txt);
  }

  private endPoll(): void {
    const a = this.poll;
    if (!a) return;
    this.poll = null;
    const w = a.def.options[a.poll.winner()] as PollDef['options'][number];
    const trait = a.def.trait as TraitId;
    this.y.tr[trait] = w.id;
    this.yDirty = true;
    const txt = trait === 'isim' ? fill(this.data.texts.named, { ad: w.name }) : fill(this.data.texts.pollEnd, { secim: w.name.toLocaleUpperCase('tr') });
    this.ctx.effect({ name: 'trait', text: txt, data: { trait, id: w.id, name: w.name, votes: a.poll.counts[a.poll.winner()] ?? 0 } });
    this.ctx.announce(txt);
    this.refreshCta();
    this.save();
  }

  private save(): void {
    for (const k of this.dirty) {
      const r = this.recs.get(k);
      if (r) this.store.setPlayer(k, r.d);
    }
    this.dirty.clear();
    this.y.last = this.ctx.now();
    this.store.set('yuva', this.y);
    this.yDirty = false;
  }

  // ---------- olaylar ----------

  onJoin(p: Player): void {
    this.rec(p);
    if (this.missed !== null) {
      const T = this.data.texts;
      const sure = formatAge(this.missed);
      const txt = this.y.tr.isim ? fill(T.missed, { ad: this.name, sure }) : fill(T.missedNoName, { sure });
      this.ctx.effect({ name: 'missed', k: p.key, n: p.nick, text: txt, data: { ms: this.missed } });
      this.ctx.announce(txt);
      this.missed = null;
    }
  }

  onLikeBurst(total: number, rate: number): void {
    this.rate = rate;
    if (this.lastTotal === null || total < this.lastTotal) {
      this.lastTotal = total; // ilk çağrı: bu köşeye gelmeden önceki beğeniler sayılmaz
      return;
    }
    const delta = Math.min(this.data.food.maxLikesPerTick, total - this.lastTotal);
    this.lastTotal = total;
    if (delta > 0) this.addFood(delta * this.data.food.perLike, undefined, false);
  }

  onRainChange(active: boolean): void {
    this.rain = active;
    if (active) {
      this.ctx.effect({ name: 'mamaRain', text: this.data.texts.rain });
      this.ctx.announce(this.data.texts.rain);
    }
  }

  onLikeGoal(goalIndex: number): void {
    this.ctx.effect({ name: 'goal', data: { goalIndex, figure: this.stageName(this.y.st) } });
  }

  onGiftCombo(p: Player, tier: number, repeat: number): void {
    this.ctx.effect({ name: 'combo', k: p.key, n: p.nick, tier, data: { repeat } });
  }

  onGift(p: Player, tier: number, _units: number): void {
    const now = this.ctx.now();
    const T = this.data.texts;
    const t = String(Math.max(1, Math.min(5, tier | 0))) as Tier;
    const g = this.data.gifts[t];
    this.rec(p);
    switch (t) {
      case '1':
        this.ctx.effect({ name: 'fruit', k: p.key, n: p.nick, tier, data: { fruit: this.y.food % 4 } });
        break;
      case '2':
        this.hug = { k: p.key, n: p.nick, until: now + g.seconds * 1000 };
        this.ctx.effect({ name: 'hug', k: p.key, n: p.nick, tier });
        this.ctx.announce(fill(T.hug, { ad: this.name, nick: p.nick }));
        break;
      case '3': {
        const cycle = this.data.toys.cycle;
        const type = cycle[this.y.toyN % cycle.length] as string;
        this.y.toyN++;
        this.y.toys.push([type, p.nick]);
        if (this.y.toys.length > this.data.toys.max) this.y.toys.splice(0, this.y.toys.length - this.data.toys.max);
        const toyName = (this.data.toys.names as Record<string, string>)[type] ?? type;
        this.ctx.effect({ name: 'toy', k: p.key, n: p.nick, tier, data: { type, name: toyName, index: this.y.toys.length - 1 } });
        this.ctx.announce(fill(T.toy, { nick: p.nick, oyuncak: toyName.toLocaleLowerCase('tr') }));
        this.yDirty = true;
        break;
      }
      case '4':
        this.feast = { n: p.nick, until: now + g.seconds * 1000 };
        this.y.feasts++;
        this.ctx.effect({ name: 'feast', k: p.key, n: p.nick, tier });
        this.ctx.announce(fill(T.feast, { nick: p.nick }));
        break;
      case '5':
        this.ctx.lockLead(p.key, g.seconds * 1000);
        this.ctx.effect({ name: 'bekci', k: p.key, n: p.nick, tier });
        this.ctx.announce(fill(T.bekci, { nick: p.nick }));
        break;
    }
    this.addFood((this.data.food.gifts as Record<string, number>)[t] ?? 0, p);
    this.viewAcc = 1e9;
  }

  /** Sohbet: sadece açık oylamanın seçenek kelimeleri işlenir. Metin ekrana gitmez. */
  onChat(p: Player, text: string): void {
    if (!this.poll || this.poll.ends <= this.ctx.now()) return;
    this.poll.poll.vote(p.key, text);
  }

  onFollow(p: Player): void {
    const r = this.rec(p);
    r.d.sc = 1;
    this.dirty.add(p.key);
    this.ctx.effect({ name: 'scarf', k: p.key, n: p.nick });
    this.addFood(this.data.food.follow, p);
    this.viewAcc = 1e9;
  }

  onShare(p: Player): void {
    const now = this.ctx.now();
    const s = this.data.share;
    this.rec(p);
    this.glow.set(p.key, now + 6000);
    for (let i = 0; i < s.fireflies; i++) this.ff.push({ id: ++this.ffSeq, until: now + s.seconds * 1000 });
    if (this.ff.length > 9) this.ff.splice(0, this.ff.length - 9);
    this.ctx.effect({ name: 'share', k: p.key, n: p.nick });
    this.addFood(this.data.food.share, p);
  }

  // ---------- durum ----------

  /** Kişisel beğeniler → bakıcı maması (topluluk maması onLikeBurst'ten; burada sadece kişiye yazılır). */
  private pollPersonal(): void {
    for (const [key, r] of this.recs) {
      const p = this.ctx.player(key);
      if (!p) continue;
      if (p.nick !== r.d.n) {
        r.d.n = p.nick;
        this.dirty.add(key);
      }
      if (p.follower && !r.d.sc) {
        r.d.sc = 1;
        this.dirty.add(key);
      }
      if (p.sessionLikes > r.base) {
        const add = (p.sessionLikes - r.base) * this.data.food.perLike;
        r.base = p.sessionLikes;
        this.credit(p, add);
      }
    }
  }

  private mood(now: number): Mood {
    if (this.rain || (this.feast && this.feast.until > now)) return 'feast';
    const M = this.data.mood;
    if (this.rate >= M.eatAtLikesPerSec) return 'eat';
    const idle = (now - this.lastFoodAt) / 1000;
    if (this.y.st > 0 && idle >= M.sleepAfterSeconds) return 'sleepy';
    if (this.y.st > 0 && idle >= M.poutAfterSeconds) return 'pout';
    return 'happy';
  }

  private buildKids(now: number): void {
    const out: CanavarKid[] = [];
    for (const p of this.ctx.stage()) {
      const r = this.rec(p);
      let f = 0;
      if (r.d.sc || p.follower) f |= K_SCARF;
      if ((this.glow.get(p.key) ?? 0) > now) f |= K_GLOW;
      if (r.d.j <= 1 && r.d.f < 5) f |= K_FRESH;
      if (now - p.lastLikeAt < 3000) f |= K_FEEDING;
      out.push([p.key, f]);
    }
    this.kids = out;
    this.streamTop = [...this.recs.values()]
      .filter((r) => r.now > 0)
      .sort((a, b) => b.now - a.now)
      .slice(0, this.data.topFeeders.streamShow)
      .map((r) => [r.d.n, Math.round(r.now)]);
  }

  tick(dtMs: number): SceneState {
    const now = this.ctx.now();
    this.pollPersonal();
    // tokluk: beğeni hızına doğru yumuşak
    const target = Math.max(0, Math.min(1, this.rate / Math.max(1, this.data.mood.fullAtLikesPerSec) + (this.feast ? 0.6 : 0)));
    this.full += (target - this.full) * Math.min(1, dtMs / 2500);
    if (this.feast && this.feast.until <= now) this.feast = null;
    if (this.hug && this.hug.until <= now) this.hug = null;
    for (const [k, u] of this.glow) if (u <= now) this.glow.delete(k);
    if (this.ff.length && (this.ff[0] as { until: number }).until <= now) this.ff = this.ff.filter((f) => f.until > now);
    if (this.poll && this.poll.ends <= now) this.endPoll();
    if (!this.poll && this.pollQueue.length && (this.pollQueue[0] as { at: number }).at <= now) {
      const q = this.pollQueue.shift() as { trait: TraitId };
      this.startPoll(q.trait);
    }
    this.saveAcc += dtMs;
    if (this.saveAcc >= this.data.saveEveryMs) {
      this.saveAcc = 0;
      if (this.yDirty || this.dirty.size) this.save();
      this.refreshCta();
    }
    this.viewAcc += dtMs;
    if (this.viewAcc >= 250) {
      this.viewAcc = 0;
      this.buildKids(now);
    }
    const st = this.y.st;
    const next = this.data.stages[st + 1];
    const pv: PollView | null = this.poll
      ? {
          trait: this.poll.def.trait as TraitId,
          title: this.poll.def.title,
          opts: this.poll.def.options.map((o, i) => ({ id: o.id, name: o.name, w: o.words[0] ?? o.id, c: this.poll?.poll.counts[i] ?? 0 })),
          ends: this.poll.ends,
          dur: this.poll.dur,
        }
      : null;
    const state: CanavarSceneState = {
      v: 1,
      st,
      food: Math.floor(this.y.food),
      from: this.data.stages[st]?.food ?? 0,
      to: next?.food ?? null,
      stName: this.stageName(st),
      nextName: next?.name ?? null,
      name: this.name,
      tr: this.y.tr,
      mood: this.mood(now),
      full: Math.round(this.full * 100) / 100,
      rain: this.rain,
      feast: this.feast,
      hug: this.hug,
      poll: pv,
      top: this.y.top.slice(0, this.data.topFeeders.show).map((t) => [t[1], Math.round(t[2])]),
      now: this.streamTop,
      toys: this.y.toys,
      ff: this.ff,
      kids: this.kids,
      born: this.y.born,
    };
    return state as unknown as SceneState;
  }

  // ---------- test / teşhis ----------

  get yuva(): Readonly<YuvaData> {
    return this.y;
  }

  record(key: string): BakiciData | undefined {
    return this.recs.get(key)?.d ?? this.store?.getPlayer<BakiciData>(key);
  }

  get activePoll(): { trait: TraitId; counts: number[] } | null {
    return this.poll ? { trait: this.poll.def.trait as TraitId, counts: [...this.poll.poll.counts] } : null;
  }

  async teardown(): Promise<void> {
    this.pollPersonal();
    // açık / sıradaki oylama sonraki açılışta yeniden başlar (pendingTraits ile)
    this.y.poll = this.poll ? (this.poll.def.trait as TraitId) : this.pollQueue[0]?.trait;
    this.poll = null;
    this.pollQueue = [];
    this.save();
    this.glow.clear();
    this.ff = [];
    this.feast = null;
    this.hug = null;
    this.recs.clear();
    this.lastTotal = null;
  }
}
