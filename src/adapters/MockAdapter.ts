import type { AppConfig, GiftTierDef } from '../config/types.js';
import type { AdapterStatus, RawUser, Tier } from '../types.js';
import { type Adapter, type AdapterSink, StatusHolder } from './Adapter.js';
import { randomTurkishNick } from '../util/nickGen.js';
import { poisson, weightedIndex, pick, type Rng, defaultRng } from '../util/random.js';

/**
 * MockAdapter (şartname §5.4): canlı yayın açmadan geliştirme için sahte olay üreticisi.
 * Oranlar config/app.json → mock.rates. Paneldeki test butonları da bu sınıfı çağırır.
 */

const MOCK_GIFT_NAMES: Record<Tier, string> = { 1: 'Gül', 2: 'Mendil', 3: 'Davul', 4: 'Gelin Tacı', 5: 'Aslan' };

export class MockAdapter implements Adapter {
  readonly platform = 'mock' as const;
  private readonly st: StatusHolder;
  private timer: NodeJS.Timeout | null = null;
  private readonly timeouts = new Set<NodeJS.Timeout>();
  private users: RawUser[] = [];
  private seq = 0;
  private lastTick = 0;
  private sinceViewers = 0;
  private totalLikes = 0;
  auto: boolean;

  constructor(
    private readonly cfg: AppConfig['mock'],
    private readonly tiers: readonly GiftTierDef[],
    private readonly sink: AdapterSink,
    private readonly joinKeyword: () => string = () => 'halay',
    private readonly rng: Rng = defaultRng,
  ) {
    this.st = new StatusHolder('mock', sink);
    this.auto = cfg.autoGenerate;
  }

  status(): AdapterStatus {
    return this.st.get();
  }

  async start(): Promise<void> {
    this.st.set('connected', 'mock');
    this.lastTick = Date.now();
    this.timer = setInterval(() => this.tick(), 100);
  }

  async stop(): Promise<void> {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    for (const t of this.timeouts) clearTimeout(t);
    this.timeouts.clear();
    this.st.set('idle');
  }

  private later(ms: number, fn: () => void): void {
    const t = setTimeout(() => {
      this.timeouts.delete(t);
      fn();
    }, ms);
    this.timeouts.add(t);
  }

  /** Yeni sahte kullanıcı (havuz dolunca var olanı döndürür). */
  newUser(): RawUser {
    if (this.users.length >= this.cfg.maxMockUsers) return pick(this.users, this.rng);
    const u: RawUser = { id: `m${++this.seq}`, nick: randomTurkishNick(this.rng) };
    this.users.push(u);
    return u;
  }

  randomUser(): RawUser {
    if (this.users.length === 0 || this.rng() < 0.05) return this.newUser();
    return pick(this.users, this.rng);
  }

  private tick(): void {
    const now = Date.now();
    const dt = (now - this.lastTick) / 1000;
    this.lastTick = now;
    if (!this.auto || dt <= 0) return;
    const r = this.cfg.rates;
    for (let i = poisson(r.joinPerSec, dt, this.rng); i > 0; i--) this.chat(this.joinKeyword(), this.newUser());
    for (let i = poisson(r.chatPerSec, dt, this.rng); i > 0; i--)
      this.chat(pick(['selam', 'harika', this.joinKeyword(), 'a', 'b', '1', '2', 'çok güzel'], this.rng));
    for (let i = poisson(r.likePerSec, dt, this.rng); i > 0; i--) this.like(1 + Math.floor(this.rng() * r.likeBurstMax));
    for (let i = poisson(r.giftPerSec, dt, this.rng); i > 0; i--) {
      const tier = (weightedIndex(this.cfg.giftTierWeights, this.rng) + 1) as Tier;
      this.gift(tier, this.rng() < this.cfg.giftStreakChance ? 1 + Math.floor(this.rng() * 5) : 1);
    }
    for (let i = poisson(r.followPerSec, dt, this.rng); i > 0; i--) this.follow();
    for (let i = poisson(r.sharePerSec, dt, this.rng); i > 0; i--) this.share();
    this.sinceViewers += dt;
    if (this.sinceViewers >= r.viewersEverySec) {
      this.sinceViewers = 0;
      this.sink.event({ kind: 'viewers', platform: 'mock', ts: now, count: Math.max(1, Math.round(this.users.length * 0.7 + this.rng() * 20)) });
    }
  }

  // ---------- panel / test butonları ----------

  chat(text: string, user: RawUser = this.randomUser()): void {
    this.sink.event({ kind: 'chat', platform: 'mock', ts: Date.now(), user, text });
  }

  /** "10 kişi katıl" */
  joinMany(n: number): void {
    for (let i = 0; i < n; i++) this.chat(this.joinKeyword(), this.newUser());
  }

  /** Beğeni paketi; `spread` true ise birden çok kullanıcıya dağıtılır ("1000 beğeni"). */
  like(count: number, spread = false): void {
    if (spread) {
      let left = count;
      while (left > 0) {
        const c = Math.min(left, 5 + Math.floor(this.rng() * 30));
        left -= c;
        this.emitLike(c, this.randomUser());
      }
      return;
    }
    this.emitLike(count, this.randomUser());
  }

  private emitLike(count: number, user: RawUser): void {
    this.totalLikes += count;
    this.sink.event({ kind: 'like', platform: 'mock', ts: Date.now(), user, count, total: this.totalLikes });
  }

  /** Kademe-N hediye. `repeat` > 1 ise önce ara combo olayları, sonra seri sonu (tek puanlama). */
  gift(tier: Tier, repeat = 1, user: RawUser = this.randomUser()): void {
    const def = this.tiers.find((t) => t.tier === tier);
    const unit = Math.max(1, def?.minUnits ?? 1);
    const rawName = MOCK_GIFT_NAMES[tier];
    for (let i = 1; i < repeat; i++) {
      this.later(i * 250, () => this.sink.event({ kind: 'giftCombo', platform: 'mock', ts: Date.now(), user, tier, rawName, repeat: i }));
    }
    this.later(Math.max(0, repeat - 1) * 250 + 50, () =>
      this.sink.event({ kind: 'gift', platform: 'mock', ts: Date.now(), user, tier, rawName, units: unit * repeat, repeat }),
    );
  }

  follow(user: RawUser = this.randomUser()): void {
    this.sink.event({ kind: 'follow', platform: 'mock', ts: Date.now(), user });
  }

  share(user: RawUser = this.randomUser()): void {
    this.sink.event({ kind: 'share', platform: 'mock', ts: Date.now(), user });
  }

  /** Oylama testi: n kullanıcı rastgele 1..k oy verir */
  votes(n: number, k: number): void {
    for (let i = 0; i < n; i++) this.chat(String(1 + Math.floor(this.rng() * Math.max(1, k))), this.newUser());
  }

  /** Düello testi: n kullanıcı rastgele takım seçer */
  teams(n: number, commands: readonly [string, string]): void {
    for (let i = 0; i < n; i++) this.chat(this.rng() < 0.5 ? commands[0] : commands[1]);
  }

  /** Bağlantı kopması simülasyonu ("bağlantı bekleniyor" ekranını test etmek için) */
  simulateDisconnect(ms: number): void {
    this.st.set('reconnecting', 'mock kopma testi');
    this.later(ms, () => this.st.set('connected', 'mock'));
  }
}
