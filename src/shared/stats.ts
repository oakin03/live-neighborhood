/**
 * Komuta Merkezi API yanıt tipleri (sunucu `src/core/stats/*` ↔ tarayıcı `web/panel/src/merkez`). Sadece tip; eklemeli değiştir.
 */

export interface Range {
  from: number;
  to: number;
  sessionId?: number | null;
}

export interface ConceptInfo {
  id: string;
  name: string;
  corner: string;
  color: string;
}

export interface Summary {
  revenue: Revenue;
  giftCount: number;
  supporters: number;
  likes: number;
  shares: number;
  follows: number;
  joins: number;
  chats: number;
  newPlayers: number;
  avgViewers: number;
  peakViewers: number;
  streamMs: number;
  sessions: number;
  activeMinutes: number;
  /** Yayın saati başına tahmini ₺ */
  tryPerHour: number;
  likesPerMin: number;
}

export interface VoteCandidate {
  id: string;
  name: string;
  chat: number;
  like: number;
  gift: number;
  total: number;
  /** Toplam oy içindeki pay (0–1) */
  share: number;
  /** Yığılı çubuk parçaları: tüm oylamanın toplamına göre (0–1) */
  chatPct: number;
  likePct: number;
  giftPct: number;
}

export interface VoteRow {
  id: number;
  at: number;
  sessionId: number;
  winner: string | null;
  totalVotes: number;
  voters: number | null;
  candidates: VoteCandidate[];
  /** Aday ayrıntısı yoksa (eski kayıt) false */
  detailed: boolean;
}

export interface VoteAgg {
  id: string;
  name: string;
  appearances: number;
  wins: number;
  winRate: number;
  avgShare: number;
  /** Rakipli (≥ 2 adaylı) oylamalardaki aday olma / kazanma — tek adaylı oylama "devam mı geçiş mi" demektir */
  contested: number;
  contestedWins: number;
  contestedWinRate: number;
}

export interface VotesResult {
  total: number;
  decided: number;
  list: VoteRow[];
  byConcept: VoteAgg[];
}

export interface CornerRow extends ConceptInfo {
  runs: number;
  playedMs: number;
  revenue: Revenue;
  giftCount: number;
  likes: number;
  likesPerMin: number;
  shares: number;
  follows: number;
  chats: number;
  newPlayers: number;
  avgViewers: number;
  peakViewers: number;
  /** Oynanan saat başına tahmini ₺ (kilit metrik) */
  tryPerHour: number;
  coinsPerHour: number;
  /** 5. dakika izleyici / açılış izleyici (ortalama oran), örnek yoksa null */
  retention: number | null;
  retentionRuns: number;
  votes: { appearances: number; wins: number; winRate: number; avgShare: number; contested: number; contestedWins: number; contestedWinRate: number };
}

export interface GiftsResult {
  byTier: { tier: number; count: number; items: number; units: number; revenue: Revenue; share: number }[];
  byName: { name: string; tier: number; count: number; items: number; units: number; revenue: Revenue; platform: string }[];
  supporters: {
    key: string;
    nick: string;
    platform: string;
    count: number;
    units: number;
    revenue: Revenue;
    share: number;
    topConcept: string;
    topCorner: string;
    lastAt: number;
  }[];
  /** İlk 5 destekçinin tahmini kazanç payı (0–1) */
  top5Share: number;
  totalRevenue: Revenue;
}

export interface HourCell {
  hour: number;
  minutes: number;
  avgViewers: number;
  likesPerMin: number;
  /** Bu saatte oynanan saat başına tahmini ₺ */
  tryPerHour: number;
  revenueTry: number;
  /** TikTok jetonu (ana para birimi) */
  coins: number;
  coinsPerHour: number;
  giftCount: number;
  /** Bu saatteki oylamalarda ortalama oy payı (0–1); oylama yoksa null */
  voteShare: number | null;
  votes: number;
}

export interface HoursResult {
  concepts: ConceptInfo[];
  cells: Record<string, HourCell[]>;
  overall: HourCell[];
}

export interface TrendPoint {
  key: string;
  start: number;
  label: string;
  revenueTry: number;
  coins: number;
  likes: number;
  follows: number;
  avgViewers: number;
  minutes: number;
}

export interface SessionRow {
  id: number;
  platform: string;
  startedAt: number;
  endedAt: number | null;
  durationMs: number;
  live: boolean;
  peakViewers: number;
  avgViewers: number;
  likes: number;
  follows: number;
  shares: number;
  newPlayers: number;
  giftCount: number;
  revenue: Revenue;
  tryPerHour: number;
  corners: string[];
  votes: number;
}

export interface SessionDetail {
  session: SessionRow;
  runs: {
    id: number;
    conceptId: string;
    corner: string;
    color: string;
    startedAt: number;
    endedAt: number;
    durationMs: number;
    likes: number;
    follows: number;
    shares: number;
    newPlayers: number;
    giftCount: number;
    revenue: Revenue;
    peakViewers: number;
    viewersStart: number | null;
    viewers5m: number | null;
  }[];
  timeline: { t: number; viewers: number | null; likes: number; revenueTry: number; coins: number }[];
  gifts: GiftsResult;
  votes: VoteRow[];
}

export type Granularity = 'hour' | 'day' | 'week' | 'session';

export interface Insight {
  id: string;
  tone: 'good' | 'info' | 'warn';
  title: string;
  detail: string;
  basis: string;
}

export interface Revenue {
  /** TikTok (+mock) jeton toplamı */
  coins: number;
  /** Yayıncıya düşen tahmini elmas */
  diamonds: number;
  /** YouTube Super Chat brüt ₺ */
  youtubeGrossTry: number;
  /** Tahmini net $ */
  usd: number;
  /** Tahmini net ₺ */
  try: number;
}

export interface Dashboard {
  generatedAt: number;
  range: Range;
  granularity: Granularity;
  revenue: {
    configured: boolean;
    rates: { diamondPerCoin: number; usdPerDiamond: number; tryPerUsd: number; youtubeCreatorShare: number; youtubeUnitsPerTry: number } | null;
  };
  summary: Summary;
  prev: Summary | null;
  corners: CornerRow[];
  gifts: GiftsResult;
  votes: VotesResult;
  hours: HoursResult;
  trend: TrendPoint[];
  sessions: SessionRow[];
  insights: Insight[];
}
