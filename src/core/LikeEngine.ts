import type { EconomyConfig } from '../config/types.js';
import type { DuelView, LikeView } from '../shared/protocol.js';
import { likeGoalAt } from './Economy.js';
import type { Player } from './PlayerRegistry.js';

/**
 * Beğeni mekanikleri (şartname §7) — projenin kalbi.
 * 1) Topluluk beğeni çubuğu + kademeli hedefler
 * 2) Kalp yağmuru (son N sn hızı eşiği geçince; histerezisli)
 * 3) Kişisel enerji (beğeniyle dolar, 30 sn sonra yavaşça boşalır)
 * 4) Beğeni düellosu (periyodik, iki nötr takım)
 * 5) Günün kalp ustası (günlük beğeni sayacı; kalıcılık katmanına yazılır)
 * 6) Dönüşümlü çağrı metni
 */

export interface LikeEngineEvents {
  onGoal?(goalIndex: number, goal: number): void;
  onRainChange?(active: boolean): void;
  onDuelStart?(): void;
  onDuelEnd?(winner: 0 | 1 | null, scores: [number, number]): void;
}

type EcoSlice = Pick<
  EconomyConfig,
  | 'communityLikeGoals'
  | 'goalAfterLastMultiplier'
  | 'likeRateWindowSeconds'
  | 'likeRainThresholdPerSec'
  | 'likeRainReleasePerSec'
  | 'energy'
  | 'duel'
  | 'ctaRotateSeconds'
>;

export class LikeEngine {
  total = 0;
  /** İlk platform senkronunda (taban) eklenen beğeniler — bağlanmadan önce sayılmış olabilir (Mahalle bunları saymaz) */
  baselineLikes = 0;
  goalIndex = 0;
  rain = false;
  /** saniye kovaları (halka tampon) */
  private readonly buckets: number[];
  private bucketSec = 0;
  /** Platform başına bu yayında sayılan beğeni (toplam senkronu platformlar arası karışmasın) */
  private readonly perSource = new Map<string, number>();
  private readonly synced = new Set<string>();
  /** gün → (oyuncu → beğeni) — Günün Kalp Ustası için */
  private readonly daily = new Map<string, Map<string, number>>();

  // Düello
  duel: {
    phase: 'running' | 'result';
    scores: [number, number];
    endsAt: number;
    resultUntil: number;
    winner: 0 | 1 | null;
    members: [Set<string>, Set<string>];
  } | null = null;
  nextDuelAt = 0;

  // CTA
  private ctaIndex = 0;
  private ctaChangedAt = 0;

  constructor(
    private readonly eco: EcoSlice,
    private readonly events: LikeEngineEvents = {},
    now = Date.now(),
  ) {
    this.buckets = new Array(eco.likeRateWindowSeconds).fill(0);
    this.bucketSec = Math.floor(now / 1000);
    this.nextDuelAt = now + eco.duel.intervalMinutes * 60_000;
    this.ctaChangedAt = now;
  }

  // ---------- Topluluk sayacı ----------

  /** Bir beğeni paketi işler. `player` yoksa anonim (YouTube) beğenidir. `source` = platform. */
  addLikes(count: number, now: number, player?: Player, source = 'default'): void {
    if (count <= 0) return;
    this.total += count;
    this.perSource.set(source, (this.perSource.get(source) ?? 0) + count);
    this.addRate(count, now);
    if (player) {
      this.applyEnergy(player, count, now);
      const day = dayKey(now);
      let m = this.daily.get(day);
      if (!m) {
        m = new Map();
        this.daily.set(day, m);
        // eski günleri bırak
        for (const k of this.daily.keys()) if (k < dayKey(now - 2 * 86_400_000)) this.daily.delete(k);
      }
      m.set(player.key, (m.get(player.key) ?? 0) + count);
      if (this.duel?.phase === 'running' && player.team !== null) this.duel.scores[player.team] += count;
    }
    this.checkGoals();
  }

  /**
   * Platformun bildirdiği yayın toplamıyla senkronlar (TikTok totalLikeCount, YouTube likeCount).
   * Kalabalık yayında kaçırılan paketler bu sayede topluluk sayacına eklenir; aynı beğeni iki kez
   * sayılmaz (platform başına: sayılan = max(yerel, bildirilen)). Platformlar ayrı tutulur, böylece
   * `both` modunda TikTok ve YouTube toplamları birbirini ezmez.
   *
   * İlk senkron (taban): sunucu yayın ortasında açıldıysa önceki beğeniler topluluk sayacına eklenir
   * ama beğeni hızına yazılmaz (sahte kalp yağmuru olmasın) ve geçilen hedefler için tekrar tekrar
   * "hedef tamam" olayı üretilmez.
   */
  syncTotal(reported: number, now: number, source = 'default'): void {
    if (!Number.isFinite(reported) || reported < 0) return;
    const known = this.perSource.get(source) ?? 0;
    if (!this.synced.has(source)) {
      // taban: bildirilen toplamın yerelde henüz sayılmamış kısmı (bağlanmadan önceki beğeniler)
      this.synced.add(source);
      if (reported <= known) return;
      this.perSource.set(source, reported);
      this.total += reported - known;
      this.baselineLikes += reported - known;
      this.checkGoals(true);
      return;
    }
    if (reported <= known) return;
    const missed = reported - known;
    this.perSource.set(source, reported);
    this.total += missed;
    this.addRate(missed, now);
    this.checkGoals();
  }

  private checkGoals(silent = false): void {
    while (this.total >= likeGoalAt(this.goalIndex, this.eco)) {
      const goal = likeGoalAt(this.goalIndex, this.eco);
      const idx = this.goalIndex;
      this.goalIndex++;
      if (!silent) this.events.onGoal?.(idx, goal);
    }
  }

  private rotate(now: number): void {
    const sec = Math.floor(now / 1000);
    if (sec <= this.bucketSec) return;
    const n = this.buckets.length;
    const steps = Math.min(n, sec - this.bucketSec);
    for (let i = 1; i <= steps; i++) this.buckets[(this.bucketSec + i) % n] = 0;
    this.bucketSec = sec;
  }

  private addRate(count: number, now: number): void {
    this.rotate(now);
    const i = this.bucketSec % this.buckets.length;
    this.buckets[i] = (this.buckets[i] as number) + count;
  }

  /** Son N saniyenin ortalama beğeni/sn değeri. */
  rate(now: number): number {
    this.rotate(now);
    return this.buckets.reduce((a, b) => a + b, 0) / this.buckets.length;
  }

  view(now: number): LikeView {
    const goal = likeGoalAt(this.goalIndex, this.eco);
    const prevGoal = this.goalIndex > 0 ? likeGoalAt(this.goalIndex - 1, this.eco) : 0;
    return {
      total: this.total,
      goal,
      prevGoal,
      goalIndex: this.goalIndex,
      remaining: Math.max(0, goal - this.total),
      rate: Math.round(this.rate(now) * 10) / 10,
      rain: this.rain,
    };
  }

  // ---------- Kişisel enerji ----------

  private applyEnergy(p: Player, count: number, now: number): void {
    p.lastLikeAt = now;
    p.lastActiveAt = now;
    const before = p.energy;
    p.energy = Math.min(1, p.energy + this.eco.energy.perLike * count);
    if (p.energy >= 1 && (before < 1 || p.specialUntil < now)) p.specialUntil = now + this.eco.energy.specialMoveSeconds * 1000;
  }

  /** Enerji azalması: son beğeniden `idleSecondsBeforeDecay` sonra yavaşça boşalır. */
  decayEnergy(players: Iterable<Player>, now: number, dtMs: number): void {
    const idleMs = this.eco.energy.idleSecondsBeforeDecay * 1000;
    const dec = (this.eco.energy.decayPerSec * dtMs) / 1000;
    for (const p of players) {
      if (p.energy > 0 && now - p.lastLikeAt >= idleMs) p.energy = Math.max(0, p.energy - dec);
    }
  }

  // ---------- Periyodik ----------

  tick(now: number): void {
    const r = this.rate(now);
    if (!this.rain && r >= this.eco.likeRainThresholdPerSec) {
      this.rain = true;
      this.events.onRainChange?.(true);
    } else if (this.rain && r < this.eco.likeRainReleasePerSec) {
      this.rain = false;
      this.events.onRainChange?.(false);
    }
  }

  // ---------- Düello ----------

  /** Düello zamanı geldiyse başlatır (oylama sırasında ertelenir). */
  tickDuel(now: number, allowed: boolean, players: Iterable<Player>): void {
    const cfg = this.eco.duel;
    if (!cfg.enabled) return;
    if (this.duel?.phase === 'running' && now >= this.duel.endsAt) this.endDuel(now, players);
    else if (this.duel?.phase === 'result' && now >= this.duel.resultUntil) this.duel = null;
    else if (!this.duel && now >= this.nextDuelAt) {
      if (allowed) this.startDuel(now, players);
      else this.nextDuelAt = now + 30_000;
    }
  }

  startDuel(now: number, players: Iterable<Player>): boolean {
    if (this.duel?.phase === 'running') return false;
    for (const p of players) p.team = null;
    this.duel = {
      phase: 'running',
      scores: [0, 0],
      endsAt: now + this.eco.duel.durationSeconds * 1000,
      resultUntil: 0,
      winner: null,
      members: [new Set(), new Set()],
    };
    this.events.onDuelStart?.();
    return true;
  }

  /** Yorumla takım seçimi ('a' / 'b'). Düello yoksa false. */
  joinTeam(p: Player, text: string): boolean {
    if (this.duel?.phase !== 'running') return false;
    const t = text.trim().toLocaleLowerCase('tr');
    const [a, b] = this.eco.duel.teamCommands.map((c) => c.toLocaleLowerCase('tr'));
    const team: 0 | 1 | null = t === a ? 0 : t === b ? 1 : null;
    if (team === null) return false;
    if (p.team !== null) this.duel.members[p.team].delete(p.key);
    p.team = team;
    this.duel.members[team].add(p.key);
    return true;
  }

  endDuel(now: number, players: Iterable<Player>): void {
    const d = this.duel;
    if (d?.phase !== 'running') return;
    const [s0, s1] = d.scores;
    const winner: 0 | 1 | null = s0 === s1 ? null : s0 > s1 ? 0 : 1;
    d.phase = 'result';
    d.winner = winner;
    d.resultUntil = now + 8000;
    // Not: `players` tek seferlik bir iterator olabilir (registry.all()) — tek geçişte işle.
    for (const p of players) {
      if (winner !== null && p.team === winner) {
        p.badges.add(this.eco.duel.winnerBadge);
        p.dirty.flags = true;
      }
      p.team = null;
    }
    this.nextDuelAt = now + this.eco.duel.intervalMinutes * 60_000;
    this.events.onDuelEnd?.(winner, [s0, s1]);
  }

  duelView(): DuelView | null {
    const d = this.duel;
    if (!d) return null;
    const c = this.eco.duel;
    return {
      phase: d.phase,
      names: c.teamNames,
      colors: c.teamColors,
      scores: [d.scores[0], d.scores[1]],
      members: [d.members[0].size, d.members[1].size],
      endsAt: d.endsAt,
      commands: c.teamCommands,
      winner: d.winner,
    };
  }

  // ---------- Günün Kalp Ustası ----------

  dailyTop(day: string, n: number): { key: string; likes: number }[] {
    const m = this.daily.get(day);
    if (!m) return [];
    return [...m.entries()]
      .map(([key, likes]) => ({ key, likes }))
      .sort((a, b) => b.likes - a.likes)
      .slice(0, n);
  }

  // ---------- Çağrı metni ----------

  /** Dönüşümlü çağrı metni; `{kalan}`, `{hedef}` ve `{toplam}` yer tutucuları doldurulur. */
  cta(texts: readonly string[], now: number): string {
    if (texts.length === 0) return '';
    if (now - this.ctaChangedAt >= this.eco.ctaRotateSeconds * 1000) {
      this.ctaIndex = (this.ctaIndex + 1) % texts.length;
      this.ctaChangedAt = now;
    }
    const v = this.view(now);
    return (texts[this.ctaIndex % texts.length] as string)
      .replaceAll('{kalan}', formatTr(v.remaining))
      .replaceAll('{hedef}', formatTr(v.goal))
      .replaceAll('{toplam}', formatTr(v.total));
  }
}

export function dayKey(ts: number): string {
  // Yerel gün (yayıncının saat dilimi)
  const d = new Date(ts);
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${m}-${day}`;
}

export function formatTr(n: number): string {
  return Math.round(n).toLocaleString('tr-TR');
}
