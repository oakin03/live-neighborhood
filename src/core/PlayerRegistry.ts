import type { Platform, User } from '../types.js';

/** İzleyici → oyuncu kaydı (şartname §6). Konsept değişse de oyuncu ve puanlar korunur. */
export interface Player {
  key: string;
  platform: Platform;
  nick: string;
  avatarUrl?: string;
  /** Oyuna (sahne + kuyruk) katıldı mı */
  joined: boolean;
  joinedAt: number;
  joinPointsGiven: boolean;
  sessionPoints: number;
  /** Önceki yayınlardan gelen toplam (SQLite) — oturum puanı hariç */
  storedPoints: number;
  sessionLikes: number;
  sessionGiftUnits: number;
  likeRemainder: number;
  energy: number;
  lastLikeAt: number;
  lastGiftAt: number;
  lastGiftTier: number;
  lastActiveAt: number;
  specialUntil: number;
  glowUntil: number;
  follower: boolean;
  member: boolean;
  badges: Set<string>;
  team: 0 | 1 | null;
  onStage: boolean;
  stageSince: number;
  /** Kayan pencere puanları: dakika kovası */
  window: { minute: number; pts: number }[];
  /** Kalıcılığa henüz yazılmamış farklar */
  dirty: { points: number; likes: number; giftUnits: number; flags: boolean };
}

export interface StageOptions {
  maxVisible: number;
  /** Bu süre içinde beğeni/hediye atanlar kuyrukta öne alınır */
  recentActivityMs: number;
  /** Enerji 0 ve bu süre boyunca hareketsiz → yer açılırsa kuyruğa döner */
  idleMs: number;
  maxSwaps: number;
}

export class PlayerRegistry {
  private readonly players = new Map<string, Player>();
  private stage: Player[] = [];

  get size(): number {
    return this.players.size;
  }

  get(key: string): Player | undefined {
    return this.players.get(key);
  }

  all(): IterableIterator<Player> {
    return this.players.values();
  }

  getOrCreate(user: User, platform: Platform, now: number): Player {
    let p = this.players.get(user.key);
    if (!p) {
      p = {
        key: user.key,
        platform,
        nick: user.nick,
        avatarUrl: user.avatarUrl,
        joined: false,
        joinedAt: 0,
        joinPointsGiven: false,
        sessionPoints: 0,
        storedPoints: 0,
        sessionLikes: 0,
        sessionGiftUnits: 0,
        likeRemainder: 0,
        energy: 0,
        lastLikeAt: 0,
        lastGiftAt: 0,
        lastGiftTier: 0,
        lastActiveAt: now,
        specialUntil: 0,
        glowUntil: 0,
        follower: false,
        member: false,
        badges: new Set(),
        team: null,
        onStage: false,
        stageSince: 0,
        window: [],
        dirty: { points: 0, likes: 0, giftUnits: 0, flags: true },
      };
      this.players.set(user.key, p);
    } else {
      if (user.nick && user.nick !== p.nick) {
        p.nick = user.nick;
        p.dirty.flags = true;
      }
      if (user.avatarUrl) p.avatarUrl = user.avatarUrl;
    }
    return p;
  }

  /** Oyuna katıl (sahne veya kuyruk). Yeni katıldıysa true. */
  join(p: Player, now: number): boolean {
    if (p.joined) return false;
    p.joined = true;
    p.joinedAt = now;
    p.lastActiveAt = now;
    return true;
  }

  addPoints(p: Player, pts: number, now: number): void {
    if (pts <= 0) return;
    p.sessionPoints += pts;
    p.dirty.points += pts;
    const minute = Math.floor(now / 60000);
    const last = p.window[p.window.length - 1];
    if (last && last.minute === minute) last.pts += pts;
    else p.window.push({ minute, pts });
    if (p.window.length > 120) p.window.splice(0, p.window.length - 120);
  }

  /** Son `windowMs` içindeki puan (dakika kovası çözünürlüğünde). */
  windowPoints(p: Player, now: number, windowMs: number): number {
    const minMinute = Math.floor((now - windowMs) / 60000);
    let sum = 0;
    for (let i = p.window.length - 1; i >= 0; i--) {
      const b = p.window[i] as { minute: number; pts: number };
      if (b.minute < minMinute) break;
      sum += b.pts;
    }
    return sum;
  }

  /** Kayan penceredeki en yüksek puanlı katılımcı (eşitlikte önce ulaşan / eski katılımcı). */
  topInWindow(now: number, windowMs: number, minPoints: number, exclude?: Set<string>): Player | null {
    let best: Player | null = null;
    let bestPts = -1;
    for (const p of this.players.values()) {
      if (!p.joined || exclude?.has(p.key)) continue;
      const pts = this.windowPoints(p, now, windowMs);
      if (pts < minPoints) continue;
      if (pts > bestPts || (pts === bestPts && best && p.joinedAt < best.joinedAt)) {
        best = p;
        bestPts = pts;
      }
    }
    return best;
  }

  remove(key: string): void {
    const p = this.players.get(key);
    if (!p) return;
    this.players.delete(key);
    this.stage = this.stage.filter((s) => s.key !== key);
  }

  onStage(): readonly Player[] {
    return this.stage;
  }

  joinedCount(): number {
    let n = 0;
    for (const p of this.players.values()) if (p.joined) n++;
    return n;
  }

  queueCount(): number {
    return Math.max(0, this.joinedCount() - this.stage.length);
  }

  /**
   * Sahneyi yeniden hesaplar (şartname §7.3, §10):
   * - Boş yerler kuyruktan doldurulur; beğeni/hediye atanlar öne alınır.
   * - Enerjisi bitmiş ve uzun süredir hareketsiz karakterler, kuyrukta aktif biri varsa
   *   kuyruğa döner (oyundan atılmaz).
   */
  recomputeStage(now: number, o: StageOptions): readonly Player[] {
    const isRecent = (p: Player) => now - Math.max(p.lastLikeAt, p.lastGiftAt) < o.recentActivityMs;
    const isIdle = (p: Player) => p.energy <= 0 && now - p.lastActiveAt >= o.idleMs;
    const priority = (p: Player) =>
      (now - p.lastGiftAt < o.recentActivityMs ? 4e12 + p.lastGiftTier * 1e11 : 0) + (now - p.lastLikeAt < o.recentActivityMs ? 2e12 : 0) + p.lastActiveAt;

    const stage = this.stage.filter((p) => this.players.has(p.key) && p.joined);
    const onStage = new Set(stage.map((p) => p.key));
    const queue: Player[] = [];
    for (const p of this.players.values()) if (p.joined && !onStage.has(p.key)) queue.push(p);
    queue.sort((a, b) => priority(b) - priority(a) || a.joinedAt - b.joinedAt);

    // Boş yerleri doldur
    let qi = 0;
    while (stage.length < o.maxVisible && qi < queue.length) stage.push(queue[qi++] as Player);

    // Aktif bekleyen varsa, hareketsizleri değiştir
    let swaps = 0;
    if (qi < queue.length) {
      const idle = stage.filter(isIdle).sort((a, b) => a.lastActiveAt - b.lastActiveAt);
      for (const out of idle) {
        if (swaps >= o.maxSwaps || qi >= queue.length) break;
        const cand = queue[qi] as Player;
        if (!isRecent(cand) && isIdle(cand)) break;
        const idx = stage.indexOf(out);
        stage[idx] = cand;
        qi++;
        swaps++;
      }
    }

    const newSet = new Set(stage.map((p) => p.key));
    for (const p of this.players.values()) {
      const was = p.onStage;
      p.onStage = newSet.has(p.key);
      if (p.onStage && !was) p.stageSince = now;
    }
    this.stage = stage;
    return stage;
  }

  /** Oturum puanına göre ilk N. */
  leaderboard(n: number): Player[] {
    return [...this.players.values()]
      .filter((p) => p.sessionPoints > 0)
      .sort((a, b) => b.sessionPoints - a.sessionPoints)
      .slice(0, n);
  }

  /** Son N aktif katılımcı (panel moderasyonu için). */
  recent(n: number): Player[] {
    return [...this.players.values()].sort((a, b) => b.lastActiveAt - a.lastActiveAt).slice(0, n);
  }

  /** Kalıcılık için kirli kayıtları döndürür ve sıfırlar. */
  takeDirty(): { player: Player; points: number; likes: number; giftUnits: number }[] {
    const out: { player: Player; points: number; likes: number; giftUnits: number }[] = [];
    for (const p of this.players.values()) {
      const d = p.dirty;
      if (d.points || d.likes || d.giftUnits || d.flags) {
        out.push({ player: p, points: d.points, likes: d.likes, giftUnits: d.giftUnits });
        p.dirty = { points: 0, likes: 0, giftUnits: 0, flags: false };
      }
    }
    return out;
  }
}
