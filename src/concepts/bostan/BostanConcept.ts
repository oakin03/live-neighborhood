import type { Concept, ConceptContext, ConceptStore, RoleDef, SceneState } from '../Concept.js';
import type { Player } from '../../core/PlayerRegistry.js';
import {
  CROPS,
  F_BADGE,
  F_FERT,
  F_FRESH,
  F_GLOW,
  F_SPECIAL,
  F_WET,
  SPECIALS,
  cropFor,
  isSulaCommand,
  specialFor,
  stageFor,
  stagePct,
  type BostanPlant,
  type BostanPlayerData,
  type BostanSceneState,
} from './shared.js';
import defaults from './bostan.json' with { type: 'json' };

/**
 * Mahalle Bostanı (Mahalle'nin ortak, kalıcı sebze/çiçek bahçesi).
 * Her katılan izleyicinin küçük bir tarhı olur. Bitki türü RASTGELE DEĞİL: oyuncu anahtarının özetinden çıkar ve kalıcı
 * veride saklanır (aynı kişi hep aynı fide). Büyüme deterministiktir: tohum → filiz → çiçek → ürün.
 *
 * Büyüme kaynakları (hepsi sabit, önceden yazılı):
 *  - kişisel beğeni: her beğeni +1 (K2 gübre etkinken ×2)
 *  - topluluk beğenisi: her 40 beğeni sahnedeki HER tarha +1
 *  - "sula" yazmak: +1 (kişi başı 20 sn bekleme, puansız)
 *  - K1 can suyu: +4 · K2 gübre: sonraki evreye atlar
 * Hasat: her 5 dk'da ürün evresindeki her tarh 1 sepet verir (+1 ortak tarla sepeti); tarh çiçek evresine döner,
 * mahalle sepet sayacı KALICIDIR (yayınlar arası). Beğeni hedeflerinde bahçeye kalıcı süsler açılır (çit → … → pazar tezgâhı).
 *
 * Kalıcı (ctx.store): oyuncu: bitki, büyüme, hasat sayısı, takip rozeti, özel çiçek · genel: süsler, hedef sayısı, hasat sayacı.
 *
 * Hediyeler: K1 can suyu · K2 gübre · K3 kalıcı özel çiçek · K4 kelebek şenliği (20 sn) · K5 Bostan Ağası (10 dk)
 *
 * Klip/efekt adları: bostanGoal, bostanBuyume, bostanHasat, bostanSula, bostanCanSuyu, bostanGubre, bostanCicek,
 * bostanSenlik, bostanAga, bostanRozet, bostanHatirla (+ çekirdek HUD için goal, combo, share, ribbon).
 */

export type BostanData = typeof defaults;

/** Sunucu açılış kimliği: aynı yayın içinde konsept değişse de sessionLikes iki kez sayılmasın. */
const BOOT_ID = `b${Date.now().toString(36)}`;

export function mergeOptions(base: BostanData, opts: Readonly<Record<string, unknown>>): BostanData {
  const out: Record<string, unknown> = { ...base };
  for (const [k, v] of Object.entries(opts)) {
    const b = (base as Record<string, unknown>)[k];
    out[k] = b && typeof b === 'object' && !Array.isArray(b) && v && typeof v === 'object' && !Array.isArray(v) ? { ...b, ...v } : v;
  }
  return out as BostanData;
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

type Tier = '1' | '2' | '3' | '4' | '5';

export class BostanConcept implements Concept {
  readonly id = 'bostan';
  displayName = defaults.displayName;
  cornerName = defaults.cornerName;
  joinKeywords = defaults.joinKeywords;
  roles: RoleDef[] = defaults.roles;
  leadRoleName = defaults.leadRoleName;
  /** Beğeni zaten bu köşenin kendi mekaniği (sulama); düello kartı bahçeyi örter. */
  readonly suppressCoreDuel = true;
  rankNames: Record<string, string> = defaults.rankNames;
  ctaTexts: string[] = [...defaults.ctaTexts];
  giftLegend: string[] = [];

  private data: BostanData = defaults;
  private ctx!: ConceptContext;
  private store!: ConceptStore;
  private readonly bootId: string;
  private readonly recs = new Map<string, BostanPlayerData>();
  private readonly dirty = new Set<string>();
  private readonly wet = new Map<string, number>();
  private readonly fert = new Map<string, number>();
  private readonly glow = new Map<string, number>();
  private readonly waterCd = new Map<string, number>();
  private guests: { id: number; until: number }[] = [];
  private guestSeq = 0;
  private fest: { n: string; until: number } | null = null;
  private goals = 0;
  private upgrades: string[] = [];
  private total = 0;
  private harvestMs = 0;
  private rate = 0;
  private water = 0;
  private likeBase: number | null = null;
  private commLikes = 0;
  private pendingGrow = 0;
  private pollAcc = 0;
  private saveAcc = 0;
  private viewAcc = 1e9;
  private plantView: BostanPlant[] = [];

  constructor(opts: { bootId?: string } = {}) {
    this.bootId = opts.bootId ?? BOOT_ID;
  }

  async setup(ctx: ConceptContext): Promise<void> {
    this.ctx = ctx;
    this.store = (ctx as Partial<ConceptContext>).store ?? memoryStore();
    if (!(ctx as Partial<ConceptContext>).store) ctx.log.warn('ConceptStore yok: bostan verisi bellek içi (kalıcı değil)');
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
    const h = this.store.get<{ t: number; ms: number }>('harvest');
    this.total = h && Number.isFinite(h.t) && h.t > 0 ? Math.floor(h.t) : 0;
    this.harvestMs = h && Number.isFinite(h.ms) && h.ms > 0 ? Math.min(h.ms, this.everyMs() - 1000) : 0;
    this.likeBase = null;
    this.refreshCta();
  }

  private everyMs(): number {
    return Math.max(10_000, this.data.harvest.everyMinutes * 60_000);
  }

  private get stages(): readonly number[] {
    return this.data.growth.stages;
  }

  private get ripeAt(): number {
    return this.stages[this.stages.length - 1] as number;
  }

  // ---------- kalıcı tarh kaydı ----------

  private nextUpgrade(): { id: string; name: string } | null {
    const done = new Set(this.upgrades);
    return this.data.upgrades.find((u) => !done.has(u.id)) ?? null;
  }

  private refreshCta(): void {
    const next = this.nextUpgrade();
    this.ctaTexts = this.data.ctaTexts.map((t) => (t.includes('{sus}') ? (next ? t.replaceAll('{sus}', next.name) : this.data.ctaAllDone) : t));
  }

  /** Tarhı yükle / oluştur. `fromPreviousStream` = kalıcı veride önceki bir yayından kayıt vardı. */
  private plant(p: Player): { d: BostanPlayerData; fromPreviousStream: boolean } {
    const have = this.recs.get(p.key);
    if (have) return { d: have, fromPreviousStream: false };
    const stored = this.store.getPlayer<BostanPlayerData>(p.key);
    const valid = !!stored && stored.v === 1 && typeof stored.c === 'number' && typeof stored.g === 'number';
    const d: BostanPlayerData = valid
      ? {
          ...stored,
          c: Math.max(0, Math.min(CROPS.length - 1, stored.c | 0)),
          g: Math.max(0, Math.min(this.ripeAt, stored.g || 0)),
          h: Math.max(0, stored.h || 0),
          j: stored.j || 0,
        }
      : { v: 1, c: cropFor(p.key), g: 0, h: 0, j: 0, n: p.nick };
    const fromPreviousStream = valid && d.bt !== this.bootId;
    if (d.bt !== this.bootId) {
      d.bt = this.bootId;
      d.sl = p.sessionLikes; // bu açılışta daha önce verilmiş beğeniler sayılmasın (başka köşede olabilir)
      d.j++;
    }
    d.n = p.nick;
    if (p.follower) d.fl = 1;
    this.recs.set(p.key, d);
    this.dirty.add(p.key);
    this.viewAcc = 1e9;
    return { d, fromPreviousStream };
  }

  /** Büyüme ekle; evre değiştiyse yeni evreyi döndürür. */
  private grow(key: string, d: BostanPlayerData, amount: number): number | null {
    if (amount <= 0 || d.g >= this.ripeAt) return null;
    const before = stageFor(d.g, this.stages);
    d.g = Math.min(this.ripeAt, d.g + amount);
    this.dirty.add(key);
    this.viewAcc = 1e9;
    const after = stageFor(d.g, this.stages);
    return after !== before ? after : null;
  }

  private stageUp(p: Player, stage: number): void {
    this.ctx.effect({ name: 'bostanBuyume', k: p.key, n: p.nick, data: { stage } });
  }

  /** Kişisel beğeniler (Player.sessionLikes farkı) + nick/takip senkronu + topluluk sulaması. */
  private pollPersonal(): void {
    const G = this.data.growth;
    const now = this.ctx.now();
    let emitted = 0;
    const comm = this.pendingGrow;
    this.pendingGrow = 0;
    for (const [key, d] of this.recs) {
      const p = this.ctx.player(key);
      if (!p) continue;
      if (p.nick !== d.n) {
        d.n = p.nick;
        this.dirty.add(key);
      }
      if (p.follower && !d.fl) {
        d.fl = 1;
        this.dirty.add(key);
        this.viewAcc = 1e9;
      }
      let add = 0;
      const sl = d.sl ?? 0;
      if (p.sessionLikes > sl) {
        add += (p.sessionLikes - sl) * G.likesPerGrowth * ((this.fert.get(key) ?? 0) > now ? G.fertilizerMultiplier : 1);
        d.sl = p.sessionLikes;
        this.dirty.add(key);
      }
      if (comm > 0 && p.onStage) add += comm;
      if (add > 0) {
        const up = this.grow(key, d, add);
        if (up !== null && emitted < 3) {
          emitted++;
          this.stageUp(p, up);
        }
      }
    }
  }

  private flush(): void {
    for (const k of this.dirty) {
      const d = this.recs.get(k);
      if (d) this.store.setPlayer(k, d);
    }
    this.dirty.clear();
    this.store.set('harvest', { t: this.total, ms: Math.floor(this.harvestMs) });
  }

  // ---------- hasat ----------

  private doHarvest(): void {
    const ripe: { key: string; d: BostanPlayerData }[] = [];
    for (const p of this.ctx.stage()) {
      const d = this.recs.get(p.key) ?? this.plant(p).d;
      if (d.g >= this.ripeAt) ripe.push({ key: p.key, d });
    }
    const baskets = ripe.length + this.data.harvest.commonBeds;
    for (const r of ripe) {
      r.d.h++;
      r.d.g = Math.min(this.ripeAt, this.data.growth.regrowTo);
      this.dirty.add(r.key);
    }
    this.total += baskets;
    this.viewAcc = 1e9;
    this.store.set('harvest', { t: this.total, ms: 0 });
    this.ctx.effect({
      name: 'bostanHasat',
      data: { n: baskets, total: this.total, keys: ripe.slice(0, 12).map((r) => r.key), crops: ripe.slice(0, 12).map((r) => r.d.c) },
    });
    this.ctx.announce(fill(this.data.texts.harvest, { n: String(baskets), toplam: String(this.total) }));
  }

  // ---------- olaylar ----------

  onJoin(p: Player): void {
    const { fromPreviousStream } = this.plant(p);
    if (fromPreviousStream) this.ctx.effect({ name: 'bostanHatirla', k: p.key, n: p.nick, text: fill(this.data.texts.remember, { nick: p.nick }) });
  }

  onLikeBurst(total: number, rate: number): void {
    this.rate = Math.max(0, rate);
    this.water = Math.max(0, Math.min(1, this.rate / Math.max(1, this.data.water.fullAtLikesPerSec)));
    // topluluk sulaması: taban + tik başına sınırlı fark (platform taban senkronu büyük sıçrama yapabilir)
    if (this.likeBase === null || total < this.likeBase) {
      this.likeBase = total;
      return;
    }
    const diff = Math.min(this.data.growth.maxLikesPerTick, total - this.likeBase);
    this.likeBase = total;
    if (diff <= 0) return;
    this.commLikes += diff;
    const per = Math.max(1, this.data.growth.communityLikesPerGrowth);
    const n = Math.floor(this.commLikes / per);
    if (n > 0) {
      this.commLikes -= n * per;
      this.pendingGrow += n;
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
      this.ctx.effect({ name: 'bostanGoal', data: { goalIndex, id: next.id, name: next.name, index: this.upgrades.length - 1 } });
      this.ctx.announce(fill(this.data.texts.upgrade, { ad: next.name }));
    } else {
      this.ctx.effect({ name: 'bostanGoal', data: { goalIndex, id: null, name: null, index: -1 } });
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

  onGift(p: Player, tier: number, _units: number): void {
    const now = this.ctx.now();
    const { d } = this.plant(p);
    const T = this.data.texts;
    switch (Math.max(1, Math.min(5, tier | 0))) {
      case 1: {
        const g = this.data.gifts['1'];
        this.wet.set(p.key, now + g.seconds * 1000);
        const up = this.grow(p.key, d, g.growth);
        this.ctx.effect({ name: 'bostanCanSuyu', k: p.key, n: p.nick, tier });
        if (up !== null) this.stageUp(p, up);
        break;
      }
      case 2: {
        const cur = stageFor(d.g, this.stages);
        const nextAt = this.stages[cur + 1];
        let up: number | null = null;
        if (nextAt !== undefined) up = this.grow(p.key, d, nextAt - d.g);
        this.fert.set(p.key, now + this.gift('2').seconds * 1000);
        this.viewAcc = 1e9;
        this.ctx.effect({ name: 'bostanGubre', k: p.key, n: p.nick, tier });
        this.ctx.announce(fill(T.fert, { nick: p.nick }));
        if (up !== null) this.stageUp(p, up);
        break;
      }
      case 3: {
        d.sp = 1;
        this.dirty.add(p.key);
        const name = this.data.specialNames[SPECIALS[specialFor(p.key)] as keyof BostanData['specialNames']];
        this.ctx.effect({ name: 'bostanCicek', k: p.key, n: p.nick, tier, data: { sp: specialFor(p.key) } });
        this.ctx.announce(fill(T.special, { nick: p.nick, cicek: name }));
        break;
      }
      case 4:
        this.fest = { n: p.nick, until: now + this.gift('4').seconds * 1000 };
        this.ctx.effect({ name: 'bostanSenlik', k: p.key, n: p.nick, tier });
        this.ctx.announce(fill(T.fest, { nick: p.nick }));
        break;
      case 5:
        this.ctx.lockLead(p.key, this.gift('5').seconds * 1000);
        this.ctx.effect({ name: 'bostanAga', k: p.key, n: p.nick, tier });
        this.ctx.announce(fill(T.aga, { nick: p.nick }));
        break;
    }
    this.viewAcc = 1e9;
  }

  /** Sohbet komutu: yalnız "sula" (kendi tarhı +1 büyüme; kişi başı bekleme süresi). Metin ekrana gitmez. */
  onChat(p: Player, text: string): boolean | undefined {
    if (!isSulaCommand(text)) return undefined;
    const now = this.ctx.now();
    const { d } = this.plant(p);
    if ((this.waterCd.get(p.key) ?? 0) <= now) {
      const c = this.data.chat;
      this.waterCd.set(p.key, now + c.waterCooldownSeconds * 1000);
      this.wet.set(p.key, Math.max(this.wet.get(p.key) ?? 0, now + c.waterSeconds * 1000));
      const up = this.grow(p.key, d, c.waterGrowth);
      this.ctx.effect({ name: 'bostanSula', k: p.key, n: p.nick });
      if (up !== null) this.stageUp(p, up);
    }
    return true;
  }

  onFollow(p: Player): void {
    const { d } = this.plant(p);
    d.fl = 1;
    this.dirty.add(p.key);
    this.viewAcc = 1e9;
    this.ctx.effect({ name: 'ribbon', k: p.key, n: p.nick });
    this.ctx.effect({ name: 'bostanRozet', k: p.key, n: p.nick, text: fill(this.data.texts.badge, { nick: p.nick }) });
  }

  onShare(p: Player): void {
    const now = this.ctx.now();
    const s = this.data.share;
    this.plant(p);
    this.glow.set(p.key, now + s.glowSeconds * 1000);
    for (let i = 0; i < s.guestCount; i++) this.guests.push({ id: ++this.guestSeq, until: now + s.guestSeconds * 1000 });
    if (this.guests.length > 9) this.guests.splice(0, this.guests.length - 9);
    this.viewAcc = 1e9;
    this.ctx.effect({ name: 'share', k: p.key, n: p.nick, data: { guests: s.guestCount } });
  }

  // ---------- durum ----------

  private buildPlants(now: number): void {
    const out: BostanPlant[] = [];
    for (const p of this.ctx.stage()) {
      const d = this.recs.get(p.key) ?? this.plant(p).d;
      let f = 0;
      if ((this.wet.get(p.key) ?? 0) > now) f |= F_WET;
      if (d.sp) f |= F_SPECIAL;
      if (d.fl || p.follower) f |= F_BADGE;
      if ((this.glow.get(p.key) ?? 0) > now) f |= F_GLOW;
      if ((this.fert.get(p.key) ?? 0) > now) f |= F_FERT;
      if (d.j <= 1 && d.g < 3) f |= F_FRESH;
      out.push([p.key, d.c, stageFor(d.g, this.stages), f, stagePct(d.g, this.stages)]);
    }
    this.plantView = out;
  }

  tick(dtMs: number): SceneState {
    const now = this.ctx.now();
    const P = this.data.personal;
    this.pollAcc += dtMs;
    if (this.pollAcc >= P.pollMs || this.pendingGrow > 0) {
      this.pollAcc = 0;
      this.pollPersonal();
    }
    this.saveAcc += dtMs;
    if (this.saveAcc >= P.saveEveryMs) {
      this.saveAcc = 0;
      this.flush();
    }
    for (const m of [this.wet, this.fert, this.glow, this.waterCd]) for (const [k, u] of m) if (u <= now) m.delete(k);
    if (this.fest && this.fest.until <= now) this.fest = null;
    if (this.guests.length && this.guests.some((g) => g.until <= now)) this.guests = this.guests.filter((g) => g.until > now);
    // hasat sayacı yalnız köşe aktifken ilerler (tick yalnız o zaman çağrılır)
    this.harvestMs += dtMs;
    if (this.harvestMs >= this.everyMs()) {
      this.harvestMs = 0;
      this.doHarvest();
    }
    this.viewAcc += dtMs;
    if (this.viewAcc >= 250) {
      this.viewAcc = 0;
      this.buildPlants(now);
    }
    const next = this.nextUpgrade();
    const state: BostanSceneState = {
      v: 1,
      plants: this.plantView,
      upgrades: this.upgrades,
      next: next?.name ?? null,
      total: this.total,
      harvestIn: Math.max(0, Math.ceil((this.everyMs() - this.harvestMs) / 1000)),
      harvestEvery: Math.round(this.everyMs() / 1000),
      water: Math.round(this.water * 100) / 100,
      fest: this.fest,
      guests: this.guests,
      mn: this.ctx.mahalle()?.name ?? '',
    };
    return state as unknown as SceneState;
  }

  /** test/teşhis: oyuncunun kalıcı kaydı */
  record(key: string): BostanPlayerData | undefined {
    return this.recs.get(key) ?? this.store?.getPlayer<BostanPlayerData>(key);
  }

  async teardown(): Promise<void> {
    this.pollPersonal();
    this.flush();
    this.wet.clear();
    this.fert.clear();
    this.glow.clear();
    this.waterCd.clear();
    this.guests = [];
    this.fest = null;
    this.recs.clear();
    this.rate = 0;
    this.water = 0;
    this.likeBase = null;
    this.commLikes = 0;
    this.pendingGrow = 0;
  }
}
