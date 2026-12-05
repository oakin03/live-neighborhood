import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { createRequire } from 'node:module';
import type { Logger } from '../util/log.js';
import { applyStatsSchema } from './stats/schema.js';

/**
 * SQLite kalıcılık (şartname §13). Önce `better-sqlite3` denenir; kurulamadıysa
 * Node'un yerleşik `node:sqlite` modülüne (Node ≥ 22.5) düşülür. İkisi de aynı küçük
 * arayüzle (exec / prepare().run|get|all) kullanılır.
 */

interface Stmt {
  run(...params: unknown[]): { lastInsertRowid: number | bigint; changes: number | bigint };
  get(...params: unknown[]): unknown;
  all(...params: unknown[]): unknown[];
}
interface Db {
  exec(sql: string): void;
  prepare(sql: string): Stmt;
  close(): void;
}

export const SCHEMA = `
CREATE TABLE IF NOT EXISTS players (
  key TEXT PRIMARY KEY, platform TEXT, nick TEXT,
  first_seen INTEGER, last_seen INTEGER,
  total_points INTEGER DEFAULT 0, total_likes INTEGER DEFAULT 0,
  total_gift_units INTEGER DEFAULT 0, banned INTEGER DEFAULT 0,
  follower INTEGER DEFAULT 0, badges TEXT DEFAULT '[]'
);
CREATE TABLE IF NOT EXISTS sessions (
  id INTEGER PRIMARY KEY, platform TEXT, started_at INTEGER, ended_at INTEGER,
  peak_viewers INTEGER, total_likes INTEGER, total_gift_units INTEGER
);
CREATE TABLE IF NOT EXISTS concept_runs (
  id INTEGER PRIMARY KEY, session_id INTEGER, concept_id TEXT,
  started_at INTEGER, ended_at INTEGER,
  likes INTEGER, gift_units INTEGER, joins INTEGER, avg_viewers REAL
);
CREATE TABLE IF NOT EXISTS votes (
  id INTEGER PRIMARY KEY, session_id INTEGER, at INTEGER,
  candidates TEXT, winner TEXT, total_votes INTEGER
);
CREATE TABLE IF NOT EXISTS daily_stats (
  day TEXT NOT NULL, key TEXT NOT NULL, nick TEXT,
  points INTEGER DEFAULT 0, likes INTEGER DEFAULT 0, gift_units INTEGER DEFAULT 0,
  PRIMARY KEY (day, key)
);
CREATE INDEX IF NOT EXISTS idx_daily_likes ON daily_stats(day, likes DESC);
CREATE INDEX IF NOT EXISTS idx_daily_points ON daily_stats(day, points DESC);
CREATE TABLE IF NOT EXISTS concept_player_data (
  concept_id TEXT NOT NULL, player_key TEXT NOT NULL, data TEXT NOT NULL, updated_at INTEGER,
  PRIMARY KEY (concept_id, player_key)
);
CREATE TABLE IF NOT EXISTS concept_state (
  concept_id TEXT NOT NULL, key TEXT NOT NULL, value TEXT NOT NULL, updated_at INTEGER,
  PRIMARY KEY (concept_id, key)
);
CREATE TABLE IF NOT EXISTS app_state (
  key TEXT PRIMARY KEY, value TEXT NOT NULL, updated_at INTEGER
);
`;

/** ConceptStore toplu yazımı: data/value null ise satır silinir. */
export interface ConceptDataRow {
  kind: 'player' | 'state';
  conceptId: string;
  key: string;
  json: string | null;
}

export interface StoredPlayer {
  key: string;
  nick: string;
  total_points: number;
  total_likes: number;
  total_gift_units: number;
  banned: number;
  follower: number;
  badges: string;
}

export interface PlayerFlush {
  key: string;
  platform: string;
  nick: string;
  points: number;
  likes: number;
  giftUnits: number;
  follower: boolean;
  badges: string[];
}

const require = createRequire(import.meta.url);

async function openDb(file: string, driver: 'auto' | 'better-sqlite3' | 'node:sqlite', log?: Logger): Promise<{ db: Db; driver: string }> {
  if (file !== ':memory:') mkdirSync(dirname(file), { recursive: true });
  if (driver !== 'node:sqlite') {
    try {
      const BetterSqlite = require('better-sqlite3') as new (f: string) => Db & { pragma(s: string): unknown };
      const db = new BetterSqlite(file);
      if (file !== ':memory:') db.pragma('journal_mode = WAL');
      return { db, driver: 'better-sqlite3' };
    } catch (err) {
      if (driver === 'better-sqlite3') throw err;
      log?.warn(`better-sqlite3 açılamadı (${(err as Error).message.split('\n')[0]}); node:sqlite kullanılıyor`);
    }
  }
  const { DatabaseSync } = (await import('node:sqlite')) as unknown as { DatabaseSync: new (f: string) => Db };
  const db = new DatabaseSync(file);
  if (file !== ':memory:') db.exec('PRAGMA journal_mode = WAL');
  return { db, driver: 'node:sqlite' };
}

export class Persistence {
  private constructor(
    private readonly db: Db,
    readonly driver: string,
  ) {}

  static async open(file: string, driver: 'auto' | 'better-sqlite3' | 'node:sqlite' = 'auto', log?: Logger): Promise<Persistence> {
    const { db, driver: used } = await openDb(file, driver, log);
    db.exec(SCHEMA);
    const p = new Persistence(db, used);
    applyStatsSchema(p);
    return p;
  }

  close(): void {
    this.db.close();
  }

  private txDepth = 0;

  /** İç içe çağrılabilir: yalnızca en dıştaki BEGIN/COMMIT yapar. */
  private tx<T>(fn: () => T): T {
    if (this.txDepth > 0) return fn();
    this.db.exec('BEGIN');
    this.txDepth++;
    try {
      const r = fn();
      this.txDepth--;
      this.db.exec('COMMIT');
      return r;
    } catch (err) {
      this.txDepth--;
      this.db.exec('ROLLBACK');
      throw err;
    }
  }

  // ---------- oyuncular ----------

  loadPlayer(key: string): StoredPlayer | undefined {
    return this.db.prepare('SELECT key, nick, total_points, total_likes, total_gift_units, banned, follower, badges FROM players WHERE key = ?').get(key) as
      | StoredPlayer
      | undefined;
  }

  /** Oturum farklarını toplu yazar (players + daily_stats). */
  flushPlayers(rows: PlayerFlush[], now: number, day: string): void {
    if (!rows.length) return;
    const up = this.db.prepare(`
      INSERT INTO players (key, platform, nick, first_seen, last_seen, total_points, total_likes, total_gift_units, follower, badges)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(key) DO UPDATE SET
        nick = excluded.nick, last_seen = excluded.last_seen,
        total_points = players.total_points + excluded.total_points,
        total_likes = players.total_likes + excluded.total_likes,
        total_gift_units = players.total_gift_units + excluded.total_gift_units,
        follower = MAX(players.follower, excluded.follower),
        badges = excluded.badges`);
    const daily = this.db.prepare(`
      INSERT INTO daily_stats (day, key, nick, points, likes, gift_units) VALUES (?, ?, ?, ?, ?, ?)
      ON CONFLICT(day, key) DO UPDATE SET nick = excluded.nick,
        points = daily_stats.points + excluded.points,
        likes = daily_stats.likes + excluded.likes,
        gift_units = daily_stats.gift_units + excluded.gift_units`);
    this.tx(() => {
      for (const r of rows) {
        up.run(r.key, r.platform, r.nick, now, now, Math.round(r.points), r.likes, Math.round(r.giftUnits), r.follower ? 1 : 0, JSON.stringify(r.badges));
        if (r.points || r.likes || r.giftUnits) daily.run(day, r.key, r.nick, Math.round(r.points), r.likes, Math.round(r.giftUnits));
      }
    });
  }

  setBanned(key: string, banned: boolean, nick = '', platform = ''): void {
    this.db
      .prepare(
        `INSERT INTO players (key, platform, nick, first_seen, last_seen, banned) VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT(key) DO UPDATE SET banned = excluded.banned,
           nick = CASE WHEN excluded.nick <> '' THEN excluded.nick ELSE players.nick END,
           platform = CASE WHEN excluded.platform <> '' THEN excluded.platform ELSE players.platform END,
           last_seen = excluded.last_seen`,
      )
      .run(key, platform, nick, Date.now(), Date.now(), banned ? 1 : 0);
  }

  bannedPlayers(): { key: string; nick: string }[] {
    return this.db.prepare('SELECT key, nick FROM players WHERE banned = 1').all() as { key: string; nick: string }[];
  }

  // ---------- liderlik ----------

  topDaily(day: string, by: 'likes' | 'points', n: number): { key: string; nick: string; value: number }[] {
    const col = by === 'likes' ? 'likes' : 'points';
    return this.db.prepare(`SELECT key, nick, ${col} AS value FROM daily_stats WHERE day = ? AND ${col} > 0 ORDER BY ${col} DESC LIMIT ?`).all(day, n) as {
      key: string;
      nick: string;
      value: number;
    }[];
  }

  /** Son 7 günün (dahil) puan toplamı. */
  topWeekly(fromDay: string, toDay: string, n: number): { key: string; nick: string; value: number }[] {
    return this.db
      .prepare(
        `SELECT key, MAX(nick) AS nick, SUM(points) AS value FROM daily_stats WHERE day >= ? AND day <= ?
         GROUP BY key ORDER BY value DESC LIMIT ?`,
      )
      .all(fromDay, toDay, n) as { key: string; nick: string; value: number }[];
  }

  /** Verilen günden önceki, kayıt bulunan en son gün (Günün Kalp Ustası onur turu için). */
  lastDayBefore(day: string): string | null {
    const r = this.db.prepare('SELECT MAX(day) AS d FROM daily_stats WHERE day < ? AND likes > 0').get(day) as { d: string | null } | undefined;
    return r?.d ?? null;
  }

  // ---------- oturum / konsept / oy ----------

  startSession(platform: string, at: number): number {
    return Number(
      this.db.prepare('INSERT INTO sessions (platform, started_at, peak_viewers, total_likes, total_gift_units) VALUES (?, ?, 0, 0, 0)').run(platform, at)
        .lastInsertRowid,
    );
  }

  updateSession(id: number, s: { endedAt?: number; peakViewers: number; totalLikes: number; totalGiftUnits: number }): void {
    this.db
      .prepare('UPDATE sessions SET ended_at = ?, peak_viewers = ?, total_likes = ?, total_gift_units = ? WHERE id = ?')
      .run(s.endedAt ?? null, s.peakViewers, s.totalLikes, Math.round(s.totalGiftUnits), id);
  }

  startConceptRun(sessionId: number, conceptId: string, at: number): number {
    return Number(
      this.db
        .prepare('INSERT INTO concept_runs (session_id, concept_id, started_at, likes, gift_units, joins, avg_viewers) VALUES (?, ?, ?, 0, 0, 0, 0)')
        .run(sessionId, conceptId, at).lastInsertRowid,
    );
  }

  endConceptRun(id: number, s: { endedAt: number; likes: number; giftUnits: number; joins: number; avgViewers: number }): void {
    this.db
      .prepare('UPDATE concept_runs SET ended_at = ?, likes = ?, gift_units = ?, joins = ?, avg_viewers = ? WHERE id = ?')
      .run(s.endedAt, s.likes, Math.round(s.giftUnits), s.joins, s.avgViewers, id);
  }

  /** Oylama sonucunu yazar; satır id'sini döndürür (aday ayrıntısı: stats/vote_candidates). */
  recordVote(sessionId: number, at: number, candidates: string[], winner: string | null, totalVotes: number): number {
    return Number(
      this.db
        .prepare('INSERT INTO votes (session_id, at, candidates, winner, total_votes) VALUES (?, ?, ?, ?, ?)')
        .run(sessionId, at, JSON.stringify(candidates), winner, Math.round(totalVotes)).lastInsertRowid,
    );
  }

  conceptReport(): { concept_id: string; runs: number; likes: number; gift_units: number; joins: number; avg_viewers: number }[] {
    return this.db
      .prepare(
        `SELECT concept_id, COUNT(*) AS runs, SUM(likes) AS likes, SUM(gift_units) AS gift_units, SUM(joins) AS joins, AVG(avg_viewers) AS avg_viewers
         FROM concept_runs GROUP BY concept_id ORDER BY likes DESC`,
      )
      .all() as { concept_id: string; runs: number; likes: number; gift_units: number; joins: number; avg_viewers: number }[];
  }

  // ---------- konsept verisi (ConceptStore) ----------

  loadConceptPlayer(conceptId: string, playerKey: string): string | undefined {
    const r = this.db.prepare('SELECT data FROM concept_player_data WHERE concept_id = ? AND player_key = ?').get(conceptId, playerKey) as
      | { data: string }
      | undefined;
    return r?.data;
  }

  loadConceptState(conceptId: string): { key: string; value: string }[] {
    return this.db.prepare('SELECT key, value FROM concept_state WHERE concept_id = ?').all(conceptId) as { key: string; value: string }[];
  }

  flushConceptData(rows: ConceptDataRow[], now: number): void {
    if (!rows.length) return;
    const upP = this.db.prepare(
      `INSERT INTO concept_player_data (concept_id, player_key, data, updated_at) VALUES (?, ?, ?, ?)
       ON CONFLICT(concept_id, player_key) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at`,
    );
    const delP = this.db.prepare('DELETE FROM concept_player_data WHERE concept_id = ? AND player_key = ?');
    const upS = this.db.prepare(
      `INSERT INTO concept_state (concept_id, key, value, updated_at) VALUES (?, ?, ?, ?)
       ON CONFLICT(concept_id, key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
    );
    const delS = this.db.prepare('DELETE FROM concept_state WHERE concept_id = ? AND key = ?');
    this.tx(() => {
      for (const r of rows) {
        if (r.kind === 'player') {
          if (r.json === null) delP.run(r.conceptId, r.key);
          else upP.run(r.conceptId, r.key, r.json, now);
        } else if (r.json === null) delS.run(r.conceptId, r.key);
        else upS.run(r.conceptId, r.key, r.json, now);
      }
    });
  }

  // ---------- uygulama durumu (ör. mahalle toplam beğenisi) ----------

  getAppState(key: string): string | undefined {
    return (this.db.prepare('SELECT value FROM app_state WHERE key = ?').get(key) as { value: string } | undefined)?.value;
  }

  setAppState(key: string, value: string, now = Date.now()): void {
    this.db
      .prepare('INSERT INTO app_state (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at')
      .run(key, value, now);
  }

  // ---------- ham SQL (Komuta Merkezi istatistikleri: src/core/stats/*) ----------

  exec(sql: string): void {
    this.db.exec(sql);
  }

  all<T = Record<string, unknown>>(sql: string, ...params: unknown[]): T[] {
    return this.db.prepare(sql).all(...params) as T[];
  }

  get<T = Record<string, unknown>>(sql: string, ...params: unknown[]): T | undefined {
    return this.db.prepare(sql).get(...params) as T | undefined;
  }

  run(sql: string, ...params: unknown[]): number {
    return Number(this.db.prepare(sql).run(...params).lastInsertRowid);
  }

  /** Toplu yazım: aynı ifadeyi birçok satırla tek işlemde çalıştırır. */
  runMany(sql: string, rows: unknown[][]): void {
    if (!rows.length) return;
    const st = this.db.prepare(sql);
    this.tx(() => {
      for (const r of rows) st.run(...r);
    });
  }

  transaction<T>(fn: () => T): T {
    return this.tx(fn);
  }

  count(table: 'players' | 'sessions' | 'concept_runs' | 'votes' | 'daily_stats' | 'concept_player_data' | 'concept_state' | 'app_state'): number {
    return Number((this.db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get() as { n: number | bigint }).n);
  }
}
