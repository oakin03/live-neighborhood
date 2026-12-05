import type { Concept, ConceptContext, ConceptStore, RoleDef, SceneState } from '../Concept.js';
import type { Player } from '../../core/PlayerRegistry.js';
import {
  BREED_NAMES,
  BREEDS,
  F_ASK_BREED,
  F_BELL,
  F_FRESH,
  F_GLOW,
  F_RIBBON,
  F_YUMAK,
  breedFor,
  collarFor,
  parseBreedCommand,
  toklukLevel,
  type KediCat,
  type KediPlayerData,
  type KediSceneState,
} from './shared.js';
import defaults from './kedi.json' with { type: 'json' };

/**
 * Kedi Sokağı (Mahalle'nin ikinci köşesi).
 * Her katılan izleyici bir sokak kedisi olur (nick tasmadaki küçük etikette). Kedinin görünüşü RASTGELE DEĞİL:
 * cins ve tasma rengi oyuncu anahtarının özetinden çıkar ve kalıcı veride saklanır.
 *
 * Kalıcı (yayınlar arası, ctx.store):
 *  - oyuncu: cins, tasma, altın çan (K3), kurdele (takip), toplam kişisel beğeni → tokluk 1..5 (kedi tombullaşır)
 *    YouTube'da kişi bazlı beğeni yok → kedi sohbet katılımıyla büyür (her ≥30 sn arayla katılım = 30 puan, kedi.json)
 *  - sokak: topluluk hedefleriyle açılan süslemeler (su kabı → mama kapları → kedi evleri → …), K2 kedi evleri (en çok 12)
 *
 * Hediyeler (sabit, ekranda yazılı): K1 yumak · K2 adına kedi evi · K3 cins seçimi + altın çan · K4 kedi parkı · K5 Sokağın Reisi
 */

export type KediData = typeof defaults;
type Tier = '1' | '2' | '3' | '4' | '5';

/** Sunucu açılış kimliği: aynı yayın içinde konsept değişse de sessionLikes iki kez sayılmasın. */
const BOOT_ID = `b${Date.now().toString(36)}`;

export function mergeOptions(base: KediData, opts: Readonly<Record<string, unknown>>): KediData {
  const out: Record<string, unknown> = { ...base };
  for (const [k, v] of Object.entries(opts)) {
    const b = (base as Record<string, unknown>)[k];
    out[k] = b && typeof b === 'object' && !Array.isArray(b) && v && typeof v === 'object' && !Array.isArray(v) ? { ...b, ...v } : v;
  }
  return out as KediData;
}

const fill = (tpl: string, vars: Record<string, string>) => tpl.replace(/\{(\w+)\}/g, (m, k: string) => vars[k] ?? m);

/** ctx.store yoksa (eski çekirdek) bellek içi yedek — yayın bitince silinir. */
export function memoryStore(): ConceptStore {
  const players = new Map<string, string>();
  const kv = new Map<string, string>();
  return {
    getPlayer: <T>(k: string) => (players.has(k) ? (JSON.parse(players.get(k) as string) as T) : undefined),
    setPlayer: <T>(k: string, d: T) => void players.set(k, JSON.stringify(d)),
    get: <T>(k: string) => (kv.has(k) ? (JSON.parse(kv.get(k) as string) as T) : undefined),
    set: <T>(k: string, v: T) => void kv.set(k, JSON.stringify(v)),
  };
}

interface CatRec {
  d: KediPlayerData;
  level: number;
  platform: Player['platform'];
}

interface House {
  k: string;
  n: string;
}

export class KediConcept implements Concept {
  readonly id = 'kedi';
  displayName = defaults.displayName;
  cornerName = defaults.cornerName;
  joinKeywords = defaults.joinKeywords;
  roles: RoleDef[] = defaults.roles;
  leadRoleName = defaults.leadRoleName;
  rankNames: Record<string, string> = defaults.rankNames;
  ctaTexts: string[] = [...defaults.ctaTexts];
  giftLegend: string[] = [];

  private data: KediData = defaults;
  private ctx!: ConceptContext;
  private store!: ConceptStore;
  private readonly bootId: string;
  private readonly cats = new Map<string, CatRec>();
  private readonly dirty = new Set<string>();
  private readonly yumak = new Map<string, number>();
  private readonly askBreed = new Map<string, number>();
  private readonly glow = new Map<string, number>();
  private readonly freshHouses = new Set<string>();
  private guests: { id: number; until: number }[] = [];
  private guestSeq = 0;
  private park: { n: string; until: number } | null = null;
  private appetite = 0;
  private targetAppetite = 0;
  private rain = false;
  private upgrades: string[] = [];
  private houses: House[] = [];
  private pollAcc = 0;
  private saveAcc = 0;
  private viewAcc = 1e9;
  private catView: KediCat[] = [];

  constructor(opts: { bootId?: string } = {}) {
    this.bootId = opts.bootId ?? BOOT_ID;
  }

  async setup(ctx: ConceptContext): Promise<void> {
    this.ctx = ctx;
    this.store = (ctx as Partial<ConceptContext>).store ?? memoryStore();
    if (!(ctx as Partial<ConceptContext>).store) ctx.log.warn('ConceptStore yok: kedi verisi bellek içi (kalıcı değil)');
    this.data = mergeOptions(defaults, ctx.options);
    const d = this.data;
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
    const ev = this.store.get<House[]>('evler');
    this.houses = Array.isArray(ev) ? ev.filter((h) => h && typeof h.k === 'string' && typeof h.n === 'string').slice(-d.houses.max) : [];
    this.refreshCta();
  }

  // ---------- kalıcı kedi kaydı ----------

  private nextUpgrade(): { id: string; name: string } | null {
    const done = new Set(this.upgrades);
    return this.data.upgrades.find((u) => !done.has(u.id)) ?? null;
  }

  private refreshCta(): void {
    const next = this.nextUpgrade();
    this.ctaTexts = this.data.ctaTexts.map((t) => (t.includes('{sus}') ? (next ? t.replaceAll('{sus}', next.name) : this.data.ctaAllDone) : t));
  }

  private points(r: CatRec): number {
    const t = this.data.tokluk;
    return r.platform === 'youtube' ? r.d.lk + r.d.ch * t.youtubeChatPoints : r.d.lk;
  }

  /** Kediyi yükle / oluştur. `fromPreviousStream` = kalıcı veride önceki bir yayından kayıt vardı. */
  private cat(p: Player): { rec: CatRec; fromPreviousStream: boolean } {
    const have = this.cats.get(p.key);
    if (have) return { rec: have, fromPreviousStream: false };
    const stored = this.store.getPlayer<KediPlayerData>(p.key);
    const valid = stored && stored.v === 1 && typeof stored.b === 'number';
    const d: KediPlayerData = valid
      ? { ...stored, b: Math.max(0, Math.min(BREEDS.length - 1, stored.b | 0)), lk: Math.max(0, stored.lk || 0), ch: Math.max(0, stored.ch || 0), j: stored.j || 0 }
      : { v: 1, b: breedFor(p.key, this.data.breeds.weights), c: collarFor(p.key), lk: 0, ch: 0, j: 0, n: p.nick };
    const fromPreviousStream = !!valid && d.bt !== this.bootId;
    if (d.bt !== this.bootId) {
      d.bt = this.bootId;
      d.sl = 0;
      d.j++;
    }
    d.n = p.nick;
    if (p.follower) d.rib = 1;
    const rec: CatRec = { d, level: 1, platform: p.platform };
    rec.level = toklukLevel(this.points(rec), this.data.tokluk.thresholds);
    this.cats.set(p.key, rec);
    this.dirty.add(p.key);
    this.viewAcc = 1e9;
    return { rec, fromPreviousStream };
  }

  /** Kişisel beğeniler (TikTok) / sohbet katılımı (YouTube) → tokluk. Çekirdekteki Player alanlarından okunur. */
  private pollGrowth(): void {
    const t = this.data.tokluk;
    for (const [key, rec] of this.cats) {
      const p = this.ctx.player(key);
      if (!p) continue;
      const d = rec.d;
      let changed = false;
      if (p.nick !== d.n) {
        d.n = p.nick;
        changed = true;
      }
      if (p.follower && !d.rib) {
        d.rib = 1;
        changed = true;
      }
      const sl = p.sessionLikes;
      if (sl > (d.sl ?? 0)) {
        d.lk += sl - (d.sl ?? 0);
        d.sl = sl;
        changed = true;
      }
      if (p.platform === 'youtube' && p.lastActiveAt > 0 && p.lastActiveAt >= (d.la ?? 0) + t.youtubeChatGapSeconds * 1000) {
        d.ch++;
        d.la = p.lastActiveAt;
        changed = true;
      }
      if (!changed) continue;
      this.dirty.add(key);
      const lv = toklukLevel(this.points(rec), t.thresholds);
      if (lv > rec.level) {
        rec.level = lv;
        this.viewAcc = 1e9;
        this.ctx.effect({ name: 'grow', k: key, n: d.n, data: { level: lv } });
        if (lv >= 4) this.ctx.announce(fill(this.data.texts.grow, { nick: d.n, seviye: String(lv) }));
      } else rec.level = lv;
    }
  }

  private flush(): void {
    for (const k of this.dirty) {
      const r = this.cats.get(k);
      if (r) this.store.setPlayer(k, r.d);
    }
    this.dirty.clear();
  }

  // ---------- olaylar ----------

  onJoin(p: Player): void {
    const { rec, fromPreviousStream } = this.cat(p);
    if (fromPreviousStream) this.ctx.effect({ name: 'remember', k: p.key, n: p.nick, text: fill(this.data.texts.remember, { nick: p.nick }), data: { level: rec.level } });
  }

  onLikeBurst(_total: number, rate: number): void {
    this.targetAppetite = Math.max(0, Math.min(1, rate / Math.max(1, this.data.appetite.fullAtLikesPerSec)));
  }

  onRainChange(active: boolean): void {
    this.rain = active;
    if (active) {
      this.ctx.effect({ name: 'mamaRain', text: this.data.texts.rain });
      this.ctx.announce(this.data.texts.rain);
    }
  }

  onLikeGoal(goalIndex: number): void {
    const next = this.nextUpgrade();
    this.ctx.effect({ name: 'goal', data: { goalIndex, figure: next?.name ?? '' } }); // HUD çubuğu kutlaması + ses
    if (next) {
      this.upgrades.push(next.id);
      this.store.set('upgrades', this.upgrades);
      this.ctx.effect({ name: 'upgrade', data: { goalIndex, id: next.id, name: next.name, index: this.upgrades.length - 1 } });
      this.ctx.announce(fill(this.data.texts.upgrade, { ad: next.name }));
    } else {
      this.ctx.effect({ name: 'upgrade', data: { goalIndex, id: null, name: null, index: -1 } });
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
    const { rec } = this.cat(p);
    const T = this.data.texts;
    switch (tier) {
      case 1:
        this.yumak.set(p.key, now + this.gift('1').seconds * 1000);
        this.ctx.effect({ name: 'yumak', k: p.key, n: p.nick, tier });
        break;
      case 2: {
        const i = this.houses.findIndex((h) => h.k === p.key);
        if (i >= 0) this.houses.splice(i, 1);
        this.houses.push({ k: p.key, n: p.nick });
        if (this.houses.length > this.data.houses.max) this.houses.splice(0, this.houses.length - this.data.houses.max);
        this.freshHouses.add(p.key);
        this.store.set('evler', this.houses);
        this.ctx.effect({ name: 'house', k: p.key, n: p.nick, tier });
        this.ctx.announce(fill(T.house, { nick: p.nick }));
        break;
      }
      case 3:
        rec.d.bell = 1;
        this.dirty.add(p.key);
        this.askBreed.set(p.key, now + this.gift('3').seconds * 1000);
        this.ctx.effect({ name: 'bell', k: p.key, n: p.nick, tier });
        this.ctx.announce(fill(T.breedAsk, { nick: p.nick }));
        break;
      case 4:
        this.park = { n: p.nick, until: now + this.gift('4').seconds * 1000 };
        this.ctx.effect({ name: 'park', k: p.key, n: p.nick, tier });
        this.ctx.announce(fill(T.park, { nick: p.nick }));
        break;
      case 5:
        this.ctx.lockLead(p.key, this.gift('5').seconds * 1000);
        this.ctx.effect({ name: 'reis', k: p.key, n: p.nick, tier });
        this.ctx.announce(fill(T.reis, { nick: p.nick }));
        break;
    }
    this.viewAcc = 1e9;
  }

  /**
   * Sohbet komutu (çekirdek kancası: GameCore chat → concept.onChat?.(p, text)). Sadece "cins <ad>" işlenir;
   * metnin kendisi asla ekrana gitmez, sadece seçilen cinsin sabit adı duyurulur.
   */
  onChat(p: Player, text: string): void {
    const b = parseBreedCommand(text);
    if (b === null) return;
    const until = this.askBreed.get(p.key);
    if (!until || until <= this.ctx.now()) return;
    this.askBreed.delete(p.key);
    const { rec } = this.cat(p);
    rec.d.b = b;
    rec.d.cb = 1;
    this.dirty.add(p.key);
    this.viewAcc = 1e9;
    const name = BREED_NAMES[BREEDS[b] as (typeof BREEDS)[number]];
    this.ctx.effect({ name: 'breed', k: p.key, n: p.nick, data: { breed: b, name } });
    this.ctx.announce(fill(this.data.texts.breedSet, { nick: p.nick, cins: name }));
  }

  onFollow(p: Player): void {
    const { rec } = this.cat(p);
    rec.d.rib = 1;
    this.dirty.add(p.key);
    this.viewAcc = 1e9;
    this.ctx.effect({ name: 'ribbon', k: p.key, n: p.nick });
  }

  onShare(p: Player): void {
    const now = this.ctx.now();
    const s = this.data.share;
    this.glow.set(p.key, now + s.glowSeconds * 1000);
    for (let i = 0; i < s.guestCount; i++) this.guests.push({ id: ++this.guestSeq, until: now + s.guestSeconds * 1000 });
    if (this.guests.length > 9) this.guests.splice(0, this.guests.length - 9);
    this.ctx.effect({ name: 'share', k: p.key, n: p.nick });
  }

  // ---------- durum ----------

  private buildCats(now: number): void {
    const out: KediCat[] = [];
    for (const p of this.ctx.stage()) {
      const { rec } = this.cat(p);
      const d = rec.d;
      let f = 0;
      if (d.bell) f |= F_BELL;
      if (d.rib || p.follower) f |= F_RIBBON;
      if ((this.yumak.get(p.key) ?? 0) > now) f |= F_YUMAK;
      if ((this.askBreed.get(p.key) ?? 0) > now) f |= F_ASK_BREED;
      if ((this.glow.get(p.key) ?? 0) > now) f |= F_GLOW;
      if (d.j <= 1 && d.lk < 5 && d.ch < 1) f |= F_FRESH;
      out.push([p.key, d.b, rec.level, d.c, f]);
    }
    this.catView = out;
  }

  tick(dtMs: number): SceneState {
    const now = this.ctx.now();
    const t = this.data.tokluk;
    this.appetite += (this.targetAppetite - this.appetite) * 0.06;
    this.pollAcc += dtMs;
    if (this.pollAcc >= t.pollMs) {
      this.pollAcc = 0;
      this.pollGrowth();
    }
    this.saveAcc += dtMs;
    if (this.saveAcc >= t.saveEveryMs) {
      this.saveAcc = 0;
      this.flush();
    }
    for (const m of [this.yumak, this.askBreed, this.glow]) for (const [k, u] of m) if (u <= now) m.delete(k);
    if (this.park && this.park.until <= now) this.park = null;
    if (this.guests.length && (this.guests[0] as { until: number }).until <= now) this.guests = this.guests.filter((g) => g.until > now);
    this.viewAcc += dtMs;
    if (this.viewAcc >= 250) {
      this.viewAcc = 0;
      this.buildCats(now);
    }
    const next = this.nextUpgrade();
    const state: KediSceneState = {
      v: 1,
      appetite: Math.round(this.appetite * 100) / 100,
      rain: this.rain,
      park: this.park,
      cats: this.catView,
      guests: this.guests,
      upgrades: this.upgrades,
      evler: this.houses.map((h) => ({ n: h.n, f: this.freshHouses.has(h.k) ? 1 : 0 })),
      next: next?.name ?? null,
    };
    return state as unknown as SceneState;
  }

  /** test/teşhis: oyuncunun kalıcı kaydı */
  record(key: string): KediPlayerData | undefined {
    return this.cats.get(key)?.d ?? this.store?.getPlayer<KediPlayerData>(key);
  }

  levelOf(key: string): number {
    return this.cats.get(key)?.level ?? 1;
  }

  async teardown(): Promise<void> {
    this.pollGrowth();
    this.flush();
    this.yumak.clear();
    this.askBreed.clear();
    this.glow.clear();
    this.guests = [];
    this.park = null;
  }
}
