import type { GameEvent } from '../../types.js';
import type { Persistence } from '../Persistence.js';

/**
 * Komuta Merkezi veri toplayıcısı. GameCore olayları buraya da verir; veriler bellekte birikir ve
 * mevcut flush döngüsüyle (app.persistence.flushSeconds) SQLite'a toplu yazılır.
 *  - Hediye: yalnızca `gift` (seri SONU, repeatEnd) — `giftCombo` ara olayları hiç kaydedilmez → seri bir kez sayılır.
 *  - Dakika kovası: beğeni/paylaşım/takip/giriş/yorum/yeni oyuncu + izleyici örnekleri (dakikada örnek gelmezse son değer taşınır).
 *  - Köşe turu (concept_runs): zirve/başlangıç/5. dakika izleyici, takip, paylaşım, yorum, yeni oyuncu, hediye adedi.
 */

export const MINUTE = 60_000;
export const RETENTION_MS = 5 * MINUTE;

interface MinuteAgg {
  minute: number;
  conceptId: string;
  likes: number;
  shares: number;
  follows: number;
  joins: number;
  chats: number;
  newPlayers: number;
  viewersSum: number;
  viewersN: number;
  viewersMax: number;
}

interface RunAgg {
  id: number;
  conceptId: string;
  startedAt: number;
  peakViewers: number;
  follows: number;
  shares: number;
  chats: number;
  newPlayers: number;
  giftCount: number;
  viewersStart: number | null;
  viewers5m: number | null;
}

export interface VoteDetail {
  candidates: string[];
  tally?: { chat: number[]; like: number[]; gift: number[]; total: number[] };
  voters?: number;
}

export class StatsRecorder {
  private sessionId: number | null = null;
  private gifts: unknown[][] = [];
  private minutes = new Map<string, MinuteAgg>();
  private run: RunAgg | null = null;
  private viewers = 0;
  private lastSampledMinute = -1;

  constructor(private readonly db: Persistence) {}

  setSession(id: number | null): void {
    this.sessionId = id;
  }

  private bucket(now: number, conceptId: string): MinuteAgg {
    const minute = Math.floor(now / MINUTE) * MINUTE;
    const k = `${minute}|${conceptId}`;
    let m = this.minutes.get(k);
    if (!m) {
      m = { minute, conceptId, likes: 0, shares: 0, follows: 0, joins: 0, chats: 0, newPlayers: 0, viewersSum: 0, viewersN: 0, viewersMax: 0 };
      this.minutes.set(k, m);
    }
    return m;
  }

  private sampleViewers(now: number, conceptId: string, count: number): void {
    const m = this.bucket(now, conceptId);
    m.viewersSum += count;
    m.viewersN++;
    m.viewersMax = Math.max(m.viewersMax, count);
    this.lastSampledMinute = m.minute;
    const r = this.run;
    if (r) {
      r.peakViewers = Math.max(r.peakViewers, count);
      if (r.viewersStart === null && count > 0) r.viewersStart = count;
      if (r.viewers5m === null && now - r.startedAt >= RETENTION_MS) r.viewers5m = count;
    }
  }

  /** GameCore.handle başında çağrılır. `conceptId` = o anki aktif köşe. */
  event(ev: GameEvent, conceptId: string | null, now: number): void {
    if (this.sessionId === null) return;
    const c = conceptId ?? '';
    switch (ev.kind) {
      case 'chat':
        this.bucket(now, c).chats++;
        if (this.run) this.run.chats++;
        return;
      case 'like':
        this.bucket(now, c).likes += ev.count;
        return;
      case 'share':
        this.bucket(now, c).shares++;
        if (this.run) this.run.shares++;
        return;
      case 'follow':
        this.bucket(now, c).follows++;
        if (this.run) this.run.follows++;
        return;
      case 'join':
        this.bucket(now, c).joins++;
        return;
      case 'viewers':
        this.viewers = ev.count;
        this.sampleViewers(now, c, ev.count);
        return;
      case 'gift':
        // Seri sonu: units zaten repeatCount × jeton. giftCombo buraya hiç düşmez (ayrı tür).
        this.gifts.push([now, this.sessionId, c, ev.platform, ev.user.key, ev.user.nick, ev.tier, ev.units, Math.max(1, ev.repeat), ev.rawName]);
        if (this.run) this.run.giftCount++;
        return;
      default:
        return;
    }
  }

  /** Veritabanında hiç kaydı olmayan oyuncu ilk kez göründü. */
  newPlayer(conceptId: string | null, now: number): void {
    if (this.sessionId === null) return;
    this.bucket(now, conceptId ?? '').newPlayers++;
    if (this.run) this.run.newPlayers++;
  }

  runStarted(id: number | null, conceptId: string, now: number): void {
    this.run =
      id === null
        ? null
        : {
            id,
            conceptId,
            startedAt: now,
            peakViewers: this.viewers,
            follows: 0,
            shares: 0,
            chats: 0,
            newPlayers: 0,
            giftCount: 0,
            viewersStart: this.viewers > 0 ? this.viewers : null,
            viewers5m: null,
          };
  }

  runEnded(now: number): void {
    this.flush(now);
    this.run = null;
  }

  vote(voteId: number, d: VoteDetail): void {
    const t = d.tally;
    const rows = d.candidates.map((id, i) => [voteId, i, id, t?.chat[i] ?? 0, t?.like[i] ?? 0, t?.gift[i] ?? 0, t?.total[i] ?? 0]);
    this.db.transaction(() => {
      this.db.runMany('INSERT OR REPLACE INTO vote_candidates (vote_id, idx, concept_id, chat, likes, gifts, total) VALUES (?, ?, ?, ?, ?, ?, ?)', rows);
      if (d.voters !== undefined) this.db.run('UPDATE votes SET voters = ? WHERE id = ?', d.voters, voteId);
    });
  }

  /** Bellekteki kovaları yazar (GameCore.flush ile aynı döngü). */
  flush(now: number): void {
    if (this.sessionId === null) return;
    // Bu dakika henüz izleyici örneği yoksa son bilinen değeri taşı (dakika başı en az bir örnek)
    const minute = Math.floor(now / MINUTE) * MINUTE;
    if (this.viewers > 0 && this.lastSampledMinute !== minute) this.sampleViewers(now, this.run?.conceptId ?? '', this.viewers);
    const sid = this.sessionId;
    const mins = [...this.minutes.values()].map((m) => [
      m.minute,
      sid,
      m.conceptId,
      m.likes,
      m.shares,
      m.follows,
      m.joins,
      m.chats,
      m.newPlayers,
      m.viewersSum,
      m.viewersN,
      m.viewersMax,
    ]);
    const gifts = this.gifts;
    this.minutes = new Map();
    this.gifts = [];
    const r = this.run;
    this.db.transaction(() => {
      this.db.runMany(
        `INSERT INTO stat_minutes (minute, session_id, concept_id, likes, shares, follows, joins, chats, new_players, viewers_sum, viewers_n, viewers_max)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(session_id, minute, concept_id) DO UPDATE SET
           likes = likes + excluded.likes, shares = shares + excluded.shares, follows = follows + excluded.follows,
           joins = joins + excluded.joins, chats = chats + excluded.chats, new_players = new_players + excluded.new_players,
           viewers_sum = viewers_sum + excluded.viewers_sum, viewers_n = viewers_n + excluded.viewers_n,
           viewers_max = MAX(viewers_max, excluded.viewers_max)`,
        mins,
      );
      this.db.runMany(
        'INSERT INTO gift_events (ts, session_id, concept_id, platform, player_key, nick, tier, units, repeat, gift_name) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
        gifts,
      );
      if (r)
        this.db.run(
          `UPDATE concept_runs SET peak_viewers = ?, follows = ?, shares = ?, chats = ?, new_players = ?, gift_count = ?, viewers_start = ?, viewers_5m = ?
           WHERE id = ?`,
          r.peakViewers,
          r.follows,
          r.shares,
          r.chats,
          r.newPlayers,
          r.giftCount,
          r.viewersStart,
          r.viewers5m,
          r.id,
        );
    });
  }
}
