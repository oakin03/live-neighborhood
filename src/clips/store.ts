import type { ClipType } from '../config/clips.js';

/** Klip kayıtları (`clips` tablosu, eklemeli şema). Kalıcılık kapalıysa bellek içi. */

export type ClipStatus = 'pending' | 'saving' | 'processing' | 'ready' | 'failed' | 'no_obs' | 'deleted';

export interface ClipRow {
  id: string;
  ts: number;
  type: ClipType;
  corner: string;
  title: string;
  trigger: string;
  status: ClipStatus;
  path: string | null;
  source_path: string | null;
  thumb: string | null;
  duration_sec: number | null;
  error: string | null;
  updated_at: number;
}

export interface SqlLike {
  exec(sql: string): void;
  all<T = Record<string, unknown>>(sql: string, ...params: unknown[]): T[];
  get<T = Record<string, unknown>>(sql: string, ...params: unknown[]): T | undefined;
  run(sql: string, ...params: unknown[]): number;
}

export const CLIPS_SCHEMA = `
CREATE TABLE IF NOT EXISTS clips (
  id TEXT PRIMARY KEY, ts INTEGER NOT NULL, type TEXT NOT NULL, corner TEXT NOT NULL DEFAULT '', title TEXT NOT NULL DEFAULT '',
  trigger TEXT NOT NULL DEFAULT '{}', status TEXT NOT NULL, path TEXT, source_path TEXT, thumb TEXT, duration_sec REAL,
  error TEXT, updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_clips_ts ON clips(ts);
`;

const COLS = ['id', 'ts', 'type', 'corner', 'title', 'trigger', 'status', 'path', 'source_path', 'thumb', 'duration_sec', 'error', 'updated_at'] as const;

export class ClipStore {
  private readonly mem = new Map<string, ClipRow>();

  constructor(private readonly db: SqlLike | null) {
    db?.exec(CLIPS_SCHEMA);
  }

  insert(r: ClipRow): void {
    if (!this.db) {
      this.mem.set(r.id, { ...r });
      return;
    }
    this.db.run(`INSERT OR REPLACE INTO clips (${COLS.join(', ')}) VALUES (${COLS.map(() => '?').join(', ')})`, ...COLS.map((c) => r[c]));
  }

  update(id: string, patch: Partial<Omit<ClipRow, 'id'>>, now = Date.now()): void {
    const p = { ...patch, updated_at: now };
    if (!this.db) {
      const r = this.mem.get(id);
      if (r) Object.assign(r, p);
      return;
    }
    const keys = Object.keys(p) as (keyof typeof p)[];
    this.db.run(`UPDATE clips SET ${keys.map((k) => `${k} = ?`).join(', ')} WHERE id = ?`, ...keys.map((k) => p[k]), id);
  }

  get(id: string): ClipRow | undefined {
    if (!this.db) return this.mem.get(id);
    return this.db.get<ClipRow>('SELECT * FROM clips WHERE id = ?', id);
  }

  list(limit = 60): ClipRow[] {
    if (!this.db)
      return [...this.mem.values()]
        .filter((r) => r.status !== 'deleted')
        .sort((a, b) => b.ts - a.ts)
        .slice(0, limit);
    return this.db.all<ClipRow>("SELECT * FROM clips WHERE status != 'deleted' ORDER BY ts DESC LIMIT ?", limit);
  }

  /** Günlük sınıra sayılan klipler (başarısızlar hariç, istenirse) */
  countSince(ts: number, includeFailed: boolean): number {
    const excluded = includeFailed ? ['deleted'] : ['deleted', 'failed', 'no_obs'];
    if (!this.db) return [...this.mem.values()].filter((r) => r.ts >= ts && !excluded.includes(r.status)).length;
    const r = this.db.get<{ n: number | bigint }>(
      `SELECT COUNT(*) AS n FROM clips WHERE ts >= ? AND status NOT IN (${excluded.map(() => '?').join(', ')})`,
      ts,
      ...excluded,
    );
    return Number(r?.n ?? 0);
  }
}
