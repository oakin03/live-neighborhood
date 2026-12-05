/**
 * Komuta Merkezi istatistik tabloları (eklemeli). `Persistence.open` çağırır.
 *  - gift_events     : her hediye (seri SONU — giftCombo asla yazılmaz), aktif köşe ile
 *  - stat_minutes    : dakika × oturum × köşe kovası (beğeni, paylaşım, takip, giriş, yorum, yeni oyuncu, izleyici örnekleri)
 *  - vote_candidates : her oylamanın aday bazında yorum/beğeni/hediye oyu
 *  - concept_runs / votes : eksik sütunlar ALTER ile eklenir (eski veritabanları bozulmaz)
 */

export interface SqlHandle {
  exec(sql: string): void;
  all<T = Record<string, unknown>>(sql: string, ...params: unknown[]): T[];
}

export const STATS_SCHEMA = `
CREATE TABLE IF NOT EXISTS gift_events (
  id INTEGER PRIMARY KEY, ts INTEGER NOT NULL, session_id INTEGER, concept_id TEXT NOT NULL DEFAULT '',
  platform TEXT NOT NULL, player_key TEXT NOT NULL, nick TEXT, tier INTEGER, units REAL NOT NULL,
  repeat INTEGER DEFAULT 1, gift_name TEXT
);
CREATE INDEX IF NOT EXISTS idx_gift_events_ts ON gift_events(ts);
CREATE INDEX IF NOT EXISTS idx_gift_events_session ON gift_events(session_id);
CREATE TABLE IF NOT EXISTS stat_minutes (
  minute INTEGER NOT NULL, session_id INTEGER NOT NULL, concept_id TEXT NOT NULL,
  likes INTEGER DEFAULT 0, shares INTEGER DEFAULT 0, follows INTEGER DEFAULT 0, joins INTEGER DEFAULT 0,
  chats INTEGER DEFAULT 0, new_players INTEGER DEFAULT 0,
  viewers_sum REAL DEFAULT 0, viewers_n INTEGER DEFAULT 0, viewers_max INTEGER DEFAULT 0,
  PRIMARY KEY (session_id, minute, concept_id)
);
CREATE INDEX IF NOT EXISTS idx_stat_minutes_minute ON stat_minutes(minute);
CREATE TABLE IF NOT EXISTS vote_candidates (
  vote_id INTEGER NOT NULL, idx INTEGER NOT NULL, concept_id TEXT NOT NULL,
  chat REAL DEFAULT 0, likes REAL DEFAULT 0, gifts REAL DEFAULT 0, total REAL DEFAULT 0,
  PRIMARY KEY (vote_id, idx)
);
CREATE INDEX IF NOT EXISTS idx_votes_at ON votes(at);
CREATE INDEX IF NOT EXISTS idx_runs_started ON concept_runs(started_at);
`;

const RUN_COLUMNS: [string, string][] = [
  ['peak_viewers', 'INTEGER DEFAULT 0'],
  ['follows', 'INTEGER DEFAULT 0'],
  ['shares', 'INTEGER DEFAULT 0'],
  ['chats', 'INTEGER DEFAULT 0'],
  ['new_players', 'INTEGER DEFAULT 0'],
  ['gift_count', 'INTEGER DEFAULT 0'],
  ['viewers_start', 'INTEGER'],
  ['viewers_5m', 'INTEGER'],
];
const VOTE_COLUMNS: [string, string][] = [['voters', 'INTEGER']];

function addColumns(h: SqlHandle, table: string, cols: [string, string][]): void {
  const have = new Set(h.all<{ name: string }>(`PRAGMA table_info(${table})`).map((c) => c.name));
  for (const [name, type] of cols) if (!have.has(name)) h.exec(`ALTER TABLE ${table} ADD COLUMN ${name} ${type}`);
}

export function applyStatsSchema(h: SqlHandle): void {
  h.exec(STATS_SCHEMA);
  addColumns(h, 'concept_runs', RUN_COLUMNS);
  addColumns(h, 'votes', VOTE_COLUMNS);
}
