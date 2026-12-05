import type { ModerationConfig } from '../config/types.js';
import type { GameEvent, RawEvent, RawUser, User, Platform } from '../types.js';
import type { Moderation } from './Moderation.js';

/**
 * EventBus (şartname §2): adaptörlerden gelen ham olayları
 *  - normalize eder (kullanıcı anahtarı `${platform}:${id}`, temiz nick),
 *  - yasaklı kullanıcıları düşürür,
 *  - spam/flood korumasını uygular (kişi başı komut aralığı, tekrar mesaj, dakika limiti, global limit),
 *  - beğeni paketlerini kullanıcı başına birleştirir,
 *  - sınırlı bir kuyrukta tutar; GameCore her tick'te `drain` ile işler.
 */

export interface BusStats {
  received: number;
  accepted: number;
  dropped: { banned: number; spam: number; duplicate: number; flood: number; overflow: number; invalid: number };
  queue: number;
  eventsPerSec: number;
}

type Spam = ModerationConfig['spam'];

interface ChatState {
  lastAt: number;
  lastText: string;
  lastTextAt: number;
  minuteStart: number;
  minuteCount: number;
}

export class EventBus {
  private queue: GameEvent[] = [];
  private readonly pendingLikes = new Map<string, Extract<GameEvent, { kind: 'like' }>>();
  private readonly banned = new Set<string>();
  private readonly chat = new Map<string, ChatState>();
  private readonly nickCache = new Map<string, { raw: string; nick: string }>();
  private globalSec = 0;
  private globalCount = 0;
  private readonly rateBuckets = new Array<number>(5).fill(0);
  private rateSec = 0;
  readonly stats: BusStats = {
    received: 0,
    accepted: 0,
    dropped: { banned: 0, spam: 0, duplicate: 0, flood: 0, overflow: 0, invalid: 0 },
    queue: 0,
    eventsPerSec: 0,
  };

  constructor(
    private readonly moderation: Moderation,
    private readonly spam: Spam,
    private readonly maxQueue: number,
    private readonly clock: () => number = Date.now,
  ) {}

  static userKey(platform: Platform, id: string): string {
    return `${platform}:${id}`;
  }

  ban(key: string): void {
    this.banned.add(key);
    this.queue = this.queue.filter((e) => !('user' in e) || e.user?.key !== key);
    this.pendingLikes.delete(key);
  }

  unban(key: string): void {
    this.banned.delete(key);
  }

  isBanned(key: string): boolean {
    return this.banned.has(key);
  }

  bannedKeys(): string[] {
    return [...this.banned];
  }

  private normUser(platform: Platform, u: RawUser): User {
    const key = EventBus.userKey(platform, u.id);
    const cached = this.nickCache.get(key);
    let nick: string;
    if (cached && cached.raw === u.nick) nick = cached.nick;
    else {
      nick = this.moderation.displayNick(u.nick, key);
      this.nickCache.set(key, { raw: u.nick, nick });
      if (this.nickCache.size > 50_000) this.nickCache.clear();
    }
    const out: User = { key, nick };
    if (u.avatarUrl) out.avatarUrl = u.avatarUrl;
    if (u.isMod) out.isMod = true;
    return out;
  }

  private rotateRate(now: number): void {
    const sec = Math.floor(now / 1000);
    if (sec === this.rateSec) return;
    const n = this.rateBuckets.length;
    for (let s = this.rateSec + 1; s <= sec && s - this.rateSec <= n; s++) this.rateBuckets[s % n] = 0;
    this.rateSec = sec;
  }

  private countRate(now: number): void {
    this.rotateRate(now);
    const i = this.rateSec % this.rateBuckets.length;
    this.rateBuckets[i] = (this.rateBuckets[i] as number) + 1;
  }

  eventsPerSec(): number {
    this.rotateRate(this.clock());
    return this.rateBuckets.reduce((a, b) => a + b, 0) / this.rateBuckets.length;
  }

  /** Ham olayı al, filtrele ve kuyruğa ekle. Kabul edildiyse true. */
  push(raw: RawEvent): boolean {
    const now = this.clock();
    this.stats.received++;
    this.countRate(now);

    if (raw.kind === 'viewers') {
      return this.enqueue({ ...raw });
    }
    if (raw.kind === 'like') {
      if (!Number.isFinite(raw.count) || raw.count < 0) return this.drop('invalid');
      const user = raw.user ? this.normUser(raw.platform, raw.user) : undefined;
      if (user && this.banned.has(user.key)) return this.drop('banned');
      const k = user?.key ?? `anon:${raw.platform}`;
      const pending = this.pendingLikes.get(k);
      if (pending) {
        pending.count += raw.count;
        if (raw.total !== undefined) pending.total = Math.max(pending.total ?? 0, raw.total);
        pending.ts = raw.ts;
        this.stats.accepted++;
        return true;
      }
      const ev: Extract<GameEvent, { kind: 'like' }> = { kind: 'like', platform: raw.platform, ts: raw.ts, count: raw.count };
      if (raw.total !== undefined) ev.total = raw.total;
      if (user) ev.user = user;
      this.pendingLikes.set(k, ev);
      this.stats.accepted++;
      return true;
    }

    if (!raw.user || typeof raw.user.id !== 'string' || raw.user.id === '') return this.drop('invalid');
    const user = this.normUser(raw.platform, raw.user);
    if (this.banned.has(user.key)) return this.drop('banned');

    if (raw.kind === 'chat') {
      const text = (raw.text ?? '').trim();
      if (!text) return this.drop('invalid');
      const verdict = this.checkChat(user.key, text, now);
      if (verdict) return this.drop(verdict);
      return this.enqueue({ ...raw, text, user });
    }
    return this.enqueue({ ...raw, user } as GameEvent);
  }

  private checkChat(key: string, text: string, now: number): 'spam' | 'duplicate' | 'flood' | null {
    const sec = Math.floor(now / 1000);
    if (sec !== this.globalSec) {
      this.globalSec = sec;
      this.globalCount = 0;
    }
    if (++this.globalCount > this.spam.globalMaxChatPerSecond) return 'flood';

    const norm = text.toLocaleLowerCase('tr');
    let st = this.chat.get(key);
    if (!st) {
      st = { lastAt: -Infinity, lastText: '', lastTextAt: -Infinity, minuteStart: now, minuteCount: 0 };
      this.chat.set(key, st);
      if (this.chat.size > 50_000) {
        // eski kayıtları temizle
        for (const [k, v] of this.chat) if (now - v.lastAt > 600_000) this.chat.delete(k);
      }
    }
    if (norm === st.lastText && now - st.lastTextAt < this.spam.duplicateWindowMs) return 'duplicate';
    if (now - st.lastAt < this.spam.commandCooldownMs) return 'spam';
    if (now - st.minuteStart >= 60_000) {
      st.minuteStart = now;
      st.minuteCount = 0;
    }
    if (++st.minuteCount > this.spam.maxChatPerUserPerMinute) return 'spam';
    st.lastAt = now;
    st.lastText = norm;
    st.lastTextAt = now;
    return null;
  }

  private drop(reason: keyof BusStats['dropped']): false {
    this.stats.dropped[reason]++;
    return false;
  }

  private enqueue(ev: GameEvent): boolean {
    if (this.queue.length >= this.maxQueue && ev.kind !== 'gift') return this.drop('overflow');
    this.queue.push(ev);
    this.stats.accepted++;
    return true;
  }

  get size(): number {
    return this.queue.length + this.pendingLikes.size;
  }

  /** En fazla `max` olayı işleyiciye verir. Birleştirilmiş beğeniler de bu sırada akar. */
  drain(max: number, handler: (e: GameEvent) => void): number {
    if (this.pendingLikes.size) {
      for (const ev of this.pendingLikes.values()) this.queue.push(ev);
      this.pendingLikes.clear();
    }
    const n = Math.min(max, this.queue.length);
    const batch = this.queue.splice(0, n);
    for (const e of batch) handler(e);
    this.stats.queue = this.queue.length;
    this.stats.eventsPerSec = this.eventsPerSec();
    return n;
  }
}
