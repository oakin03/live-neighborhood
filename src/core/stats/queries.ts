import type { Persistence } from '../Persistence.js';
import type {
  ConceptInfo,
  CornerRow,
  GiftsResult,
  Granularity,
  HourCell,
  HoursResult,
  Range,
  SessionDetail,
  SessionRow,
  Summary,
  TrendPoint,
  VoteAgg,
  VoteCandidate,
  VoteRow,
  VotesResult,
} from '../../shared/stats.js';
export type {
  Range,
  ConceptInfo,
  Summary,
  VoteCandidate,
  VoteRow,
  VoteAgg,
  VotesResult,
  CornerRow,
  GiftsResult,
  HourCell,
  HoursResult,
  TrendPoint,
  SessionRow,
  SessionDetail,
  Granularity,
} from '../../shared/stats.js';
import { type RevenueRates, ZERO_REVENUE, addRevenue, estimate, estimateRows, roundRevenue } from './revenue.js';

/**
 * Komuta Merkezi toplama sorguları (salt okunur). Tüm aralıklar [from, to) ms; `sessionId` verilirse tek yayın.
 * Saat/gün kovaları sunucunun yerel saatine göre (Türkiye: UTC+3, yaz saati yok) JS tarafında yapılır.
 */

export interface StatsCtx {
  db: Persistence;
  rates: RevenueRates | null;
  now: number;
  concept(id: string): ConceptInfo;
}

const HOUR = 3_600_000;
const n = (v: unknown) => {
  const x = Number(v);
  return Number.isFinite(x) ? x : 0;
};
const r2 = (x: number) => Math.round(x * 100) / 100;

/** Yerel saat (0–23). */
export const hourOfDay = (ms: number) => new Date(ms).getHours();

function filt(col: string, r: Range, sessionCol = 'session_id'): { sql: string; p: unknown[] } {
  const parts = [`${col} >= ?`, `${col} < ?`];
  const p: unknown[] = [r.from, r.to];
  if (r.sessionId != null) {
    parts.push(`${sessionCol} = ?`);
    p.push(r.sessionId);
  }
  return { sql: parts.join(' AND '), p };
}

/** Oturum bitişi: ended_at, yoksa (canlı / çökmüş) son dakika kovası. */
const SESSION_END = `COALESCE(s.ended_at, (SELECT MAX(m.minute) + 60000 FROM stat_minutes m WHERE m.session_id = s.id), s.started_at)`;
const RUN_END = `COALESCE(r.ended_at, (SELECT MAX(m.minute) + 60000 FROM stat_minutes m WHERE m.session_id = r.session_id AND m.minute >= r.started_at), r.started_at)`;

// ---------------------------------------------------------------- özet

export function summary(c: StatsCtx, r: Range): Summary {
  const g = filt('ts', r);
  const gifts = c.db.all<{ platform: string; units: number; cnt: number }>(
    `SELECT platform, SUM(units) AS units, COUNT(*) AS cnt FROM gift_events WHERE ${g.sql} GROUP BY platform`,
    ...g.p,
  );
  const sup = c.db.get<{ k: number }>(`SELECT COUNT(DISTINCT player_key) AS k FROM gift_events WHERE ${g.sql}`, ...g.p);
  const m = filt('minute', r);
  const mm = c.db.get<Record<string, number>>(
    `SELECT SUM(likes) AS likes, SUM(shares) AS shares, SUM(follows) AS follows, SUM(joins) AS joins, SUM(chats) AS chats,
            SUM(new_players) AS np, MAX(viewers_max) AS peak, COUNT(DISTINCT minute) AS mins
     FROM stat_minutes WHERE ${m.sql}`,
    ...m.p,
  );
  // Ortalama izleyici: dakika başına ortalamaların ortalaması (dakikada tek değer)
  const av = c.db.get<{ v: number }>(
    `SELECT AVG(v) AS v FROM (SELECT minute, SUM(viewers_sum) * 1.0 / SUM(viewers_n) AS v FROM stat_minutes WHERE ${m.sql} AND viewers_n > 0 GROUP BY session_id, minute)`,
    ...m.p,
  );
  const sp: unknown[] = [Math.min(r.to, c.now), r.from];
  let sw = '';
  if (r.sessionId != null) {
    sw = ' AND s.id = ?';
    sp.push(r.sessionId);
  }
  const ss = c.db.get<{ ms: number; cnt: number; peak: number }>(
    `SELECT SUM(ov) AS ms, COUNT(*) AS cnt, MAX(peak) AS peak FROM (
       SELECT MAX(0, MIN(${SESSION_END}, ?) - MAX(s.started_at, ?)) AS ov, s.peak_viewers AS peak FROM sessions s WHERE 1 = 1${sw}
     ) WHERE ov > 0`,
    ...sp,
  );
  const revenue = estimateRows(gifts, c.rates);
  const streamMs = n(ss?.ms);
  const mins = n(mm?.mins);
  return {
    revenue: roundRevenue(revenue),
    giftCount: gifts.reduce((a, x) => a + n(x.cnt), 0),
    supporters: n(sup?.k),
    likes: n(mm?.likes),
    shares: n(mm?.shares),
    follows: n(mm?.follows),
    joins: n(mm?.joins),
    chats: n(mm?.chats),
    newPlayers: n(mm?.np),
    avgViewers: r2(n(av?.v)),
    peakViewers: Math.max(n(mm?.peak), 0),
    streamMs,
    sessions: n(ss?.cnt),
    activeMinutes: mins,
    tryPerHour: streamMs > 0 ? r2(revenue.try / (streamMs / HOUR)) : 0,
    likesPerMin: mins > 0 ? r2(n(mm?.likes) / mins) : 0,
  };
}

// ---------------------------------------------------------------- oylamalar

/** Aday oylarını yüzde paylarına çevirir (saf). Toplam 0 ise tüm paylar 0. */
export function voteSplit(cands: { id: string; chat: number; like: number; gift: number; total?: number }[]): Omit<VoteCandidate, 'name'>[] {
  const totals = cands.map((x) => x.total ?? x.chat + x.like + x.gift);
  const sum = totals.reduce((a, b) => a + b, 0);
  return cands.map((x, i) => {
    const t = totals[i] as number;
    const f = (v: number) => (sum > 0 ? v / sum : 0);
    return { id: x.id, chat: x.chat, like: x.like, gift: x.gift, total: t, share: f(t), chatPct: f(x.chat), likePct: f(x.like), giftPct: f(x.gift) };
  });
}

function loadVotes(c: StatsCtx, r: Range, limit?: number): VoteRow[] {
  const f = filt('at', r);
  const rows = c.db.all<{ id: number; at: number; session_id: number; candidates: string; winner: string | null; total_votes: number; voters: number | null }>(
    `SELECT id, at, session_id, candidates, winner, total_votes, voters FROM votes WHERE ${f.sql} ORDER BY at DESC${limit ? ` LIMIT ${Math.floor(limit)}` : ''}`,
    ...f.p,
  );
  if (!rows.length) return [];
  const ids = rows.map((x) => x.id);
  const det = new Map<number, { idx: number; concept_id: string; chat: number; likes: number; gifts: number; total: number }[]>();
  for (let i = 0; i < ids.length; i += 500) {
    const chunk = ids.slice(i, i + 500);
    const cr = c.db.all<{ vote_id: number; idx: number; concept_id: string; chat: number; likes: number; gifts: number; total: number }>(
      `SELECT vote_id, idx, concept_id, chat, likes, gifts, total FROM vote_candidates WHERE vote_id IN (${chunk.map(() => '?').join(',')}) ORDER BY vote_id, idx`,
      ...chunk,
    );
    for (const x of cr) {
      const a = det.get(x.vote_id) ?? [];
      a.push(x);
      det.set(x.vote_id, a);
    }
  }
  return rows.map((v) => {
    const d = det.get(v.id);
    let base: { id: string; chat: number; like: number; gift: number; total: number }[];
    if (d?.length) base = d.map((x) => ({ id: x.concept_id, chat: n(x.chat), like: n(x.likes), gift: n(x.gifts), total: n(x.total) }));
    else {
      let ids: string[] = [];
      try {
        ids = JSON.parse(v.candidates || '[]') as string[];
      } catch {
        /* bozuk satır */
      }
      base = ids.map((id) => ({ id, chat: 0, like: 0, gift: 0, total: 0 }));
    }
    return {
      id: v.id,
      at: n(v.at),
      sessionId: n(v.session_id),
      winner: v.winner,
      totalVotes: n(v.total_votes),
      voters: v.voters == null ? null : n(v.voters),
      detailed: !!d?.length,
      candidates: voteSplit(base).map((x) => ({ ...x, name: c.concept(x.id).corner })),
    };
  });
}

export function aggregateVotes(c: StatsCtx, list: VoteRow[]): VoteAgg[] {
  const m = new Map<string, { app: number; wins: number; shareSum: number; shareN: number; con: number; conW: number }>();
  for (const v of list) {
    const sum = v.candidates.reduce((a, x) => a + x.total, 0);
    const contested = v.candidates.length >= 2;
    for (const x of v.candidates) {
      const a = m.get(x.id) ?? { app: 0, wins: 0, shareSum: 0, shareN: 0, con: 0, conW: 0 };
      a.app++;
      if (v.winner === x.id) a.wins++;
      if (contested) {
        a.con++;
        if (v.winner === x.id) a.conW++;
      }
      if (contested && sum > 0) {
        a.shareSum += x.share;
        a.shareN++;
      }
      m.set(x.id, a);
    }
  }
  return [...m.entries()]
    .map(([id, a]) => ({
      id,
      name: c.concept(id).corner,
      appearances: a.app,
      wins: a.wins,
      winRate: a.app ? a.wins / a.app : 0,
      avgShare: a.shareN ? a.shareSum / a.shareN : 0,
      contested: a.con,
      contestedWins: a.conW,
      contestedWinRate: a.con ? a.conW / a.con : 0,
    }))
    .sort((a, b) => b.winRate - a.winRate || b.wins - a.wins);
}

export function votes(c: StatsCtx, r: Range, limit = 100): VotesResult {
  const all = loadVotes(c, r);
  return {
    total: all.length,
    decided: all.filter((v) => v.winner).length,
    list: all.slice(0, limit),
    byConcept: aggregateVotes(c, all),
  };
}

// ---------------------------------------------------------------- köşeler

export function corners(c: StatsCtx, r: Range, voteAgg?: VoteAgg[]): CornerRow[] {
  const rp: unknown[] = [Math.min(r.to, c.now), r.from];
  let rw = '';
  if (r.sessionId != null) {
    rw = ' AND r.session_id = ?';
    rp.push(r.sessionId);
  }
  const runs = c.db.all<{ concept_id: string; runs: number; ms: number; ret: number | null; retn: number; peak: number }>(
    `SELECT concept_id, COUNT(*) AS runs, SUM(ov) AS ms, AVG(ret) AS ret, COUNT(ret) AS retn, MAX(peak) AS peak FROM (
       SELECT r.concept_id, MAX(0, MIN(${RUN_END}, ?) - MAX(r.started_at, ?)) AS ov, r.peak_viewers AS peak,
              CASE WHEN r.viewers_start > 0 AND r.viewers_5m IS NOT NULL THEN r.viewers_5m * 1.0 / r.viewers_start END AS ret
       FROM concept_runs r WHERE 1 = 1${rw}
     ) WHERE ov > 0 GROUP BY concept_id`,
    ...rp,
  );
  const m = filt('minute', r);
  const mins = c.db.all<Record<string, number> & { concept_id: string }>(
    `SELECT concept_id, SUM(likes) AS likes, SUM(shares) AS shares, SUM(follows) AS follows, SUM(chats) AS chats, SUM(new_players) AS np,
            COUNT(DISTINCT minute) AS mins, MAX(viewers_max) AS peak,
            AVG(CASE WHEN viewers_n > 0 THEN viewers_sum * 1.0 / viewers_n END) AS av
     FROM stat_minutes WHERE ${m.sql} AND concept_id <> '' GROUP BY concept_id`,
    ...m.p,
  );
  const g = filt('ts', r);
  const gifts = c.db.all<{ concept_id: string; platform: string; units: number; cnt: number }>(
    `SELECT concept_id, platform, SUM(units) AS units, COUNT(*) AS cnt FROM gift_events WHERE ${g.sql} AND concept_id <> '' GROUP BY concept_id, platform`,
    ...g.p,
  );
  const va = new Map((voteAgg ?? votes(c, r).byConcept).map((v) => [v.id, v]));
  const ids = new Set<string>([...runs.map((x) => x.concept_id), ...mins.map((x) => x.concept_id), ...gifts.map((x) => x.concept_id)]);
  const out: CornerRow[] = [];
  for (const id of ids) {
    const ru = runs.find((x) => x.concept_id === id);
    const mi = mins.find((x) => x.concept_id === id);
    const gs = gifts.filter((x) => x.concept_id === id);
    const rev = estimateRows(gs, c.rates);
    // Oynanan süre: tur kayıtları; yoksa (eski/eksik) dakika kovası sayısı
    const playedMs = n(ru?.ms) || n(mi?.mins) * 60_000;
    const hours = playedMs / HOUR;
    const v = va.get(id);
    out.push({
      ...c.concept(id),
      runs: n(ru?.runs),
      playedMs,
      revenue: roundRevenue(rev),
      giftCount: gs.reduce((a, x) => a + n(x.cnt), 0),
      likes: n(mi?.likes),
      likesPerMin: playedMs > 0 ? r2(n(mi?.likes) / (playedMs / 60_000)) : 0,
      shares: n(mi?.shares),
      follows: n(mi?.follows),
      chats: n(mi?.chats),
      newPlayers: n(mi?.np),
      avgViewers: r2(n(mi?.av)),
      peakViewers: Math.max(n(mi?.peak), n(ru?.peak)),
      tryPerHour: hours > 0 ? r2(rev.try / hours) : 0,
      coinsPerHour: hours > 0 ? Math.round(rev.coins / hours) : 0,
      retention: ru?.ret == null ? null : Math.round(n(ru.ret) * 1000) / 1000,
      retentionRuns: n(ru?.retn),
      votes: {
        appearances: v?.appearances ?? 0,
        wins: v?.wins ?? 0,
        winRate: v?.winRate ?? 0,
        avgShare: v?.avgShare ?? 0,
        contested: v?.contested ?? 0,
        contestedWins: v?.contestedWins ?? 0,
        contestedWinRate: v?.contestedWinRate ?? 0,
      },
    });
  }
  return out.sort((a, b) => b.coinsPerHour - a.coinsPerHour || b.tryPerHour - a.tryPerHour || b.playedMs - a.playedMs);
}

// ---------------------------------------------------------------- hediyeler

export function gifts(c: StatsCtx, r: Range, topN = 20): GiftsResult {
  const g = filt('ts', r);
  const tiers = c.db.all<{ tier: number; platform: string; cnt: number; items: number; units: number }>(
    `SELECT tier, platform, COUNT(*) AS cnt, SUM(repeat) AS items, SUM(units) AS units FROM gift_events WHERE ${g.sql} GROUP BY tier, platform`,
    ...g.p,
  );
  let total = { ...ZERO_REVENUE };
  for (const t of tiers) total = addRevenue(total, estimate(t.platform, n(t.units), c.rates));
  const byTier = [1, 2, 3, 4, 5].map((tier) => {
    const rows = tiers.filter((t) => n(t.tier) === tier);
    const rev = estimateRows(rows, c.rates);
    return {
      tier,
      count: rows.reduce((a, x) => a + n(x.cnt), 0),
      items: rows.reduce((a, x) => a + n(x.items), 0),
      units: rows.reduce((a, x) => a + n(x.units), 0),
      revenue: roundRevenue(rev),
      share: total.try > 0 ? rev.try / total.try : 0,
    };
  });
  const names = c.db.all<{ gift_name: string; platform: string; tier: number; cnt: number; items: number; units: number }>(
    `SELECT COALESCE(gift_name, '') AS gift_name, platform, MAX(tier) AS tier, COUNT(*) AS cnt, SUM(repeat) AS items, SUM(units) AS units
     FROM gift_events WHERE ${g.sql} GROUP BY gift_name, platform`,
    ...g.p,
  );
  const byName = names
    .map((x) => {
      const rev = estimate(x.platform, n(x.units), c.rates);
      return {
        name: x.gift_name || '(adsız)',
        tier: n(x.tier),
        count: n(x.cnt),
        items: n(x.items),
        units: n(x.units),
        revenue: roundRevenue(rev),
        platform: x.platform,
      };
    })
    .sort((a, b) => b.revenue.try - a.revenue.try || b.units - a.units)
    .slice(0, 30);
  const sup = c.db.all<{ player_key: string; nick: string; platform: string; cnt: number; units: number; last: number }>(
    `SELECT player_key, MAX(nick) AS nick, MAX(platform) AS platform, COUNT(*) AS cnt, SUM(units) AS units, MAX(ts) AS last
     FROM gift_events WHERE ${g.sql} GROUP BY player_key`,
    ...g.p,
  );
  const ranked = sup.map((x) => ({ ...x, rev: estimate(x.platform, n(x.units), c.rates) })).sort((a, b) => b.rev.try - a.rev.try || n(b.units) - n(a.units));
  const top = ranked.slice(0, topN);
  const topKeys = top.map((x) => x.player_key);
  const byConcept = new Map<string, { id: string; units: number }>();
  if (topKeys.length) {
    const rows = c.db.all<{ player_key: string; concept_id: string; units: number }>(
      `SELECT player_key, concept_id, SUM(units) AS units FROM gift_events WHERE ${g.sql} AND player_key IN (${topKeys.map(() => '?').join(',')})
       GROUP BY player_key, concept_id`,
      ...g.p,
      ...topKeys,
    );
    for (const x of rows) {
      const cur = byConcept.get(x.player_key);
      if (!cur || n(x.units) > cur.units) byConcept.set(x.player_key, { id: x.concept_id, units: n(x.units) });
    }
  }
  const top5 = ranked.slice(0, 5).reduce((a, x) => a + x.rev.try, 0);
  return {
    byTier,
    byName,
    supporters: top.map((x) => {
      const tc = byConcept.get(x.player_key)?.id ?? '';
      return {
        key: x.player_key,
        nick: x.nick ?? x.player_key,
        platform: x.platform,
        count: n(x.cnt),
        units: n(x.units),
        revenue: roundRevenue(x.rev),
        share: total.try > 0 ? x.rev.try / total.try : 0,
        topConcept: tc,
        topCorner: tc ? c.concept(tc).corner : '—',
        lastAt: n(x.last),
      };
    }),
    top5Share: total.try > 0 ? top5 / total.try : 0,
    totalRevenue: roundRevenue(total),
  };
}

// ---------------------------------------------------------------- saatler (ısı haritası)

interface HourAcc {
  minutes: number;
  vSum: number;
  vN: number;
  likes: number;
  rev: number;
  coins: number;
  gifts: number;
  shareSum: number;
  shareN: number;
}
const emptyAcc = (): HourAcc => ({ minutes: 0, vSum: 0, vN: 0, likes: 0, rev: 0, coins: 0, gifts: 0, shareSum: 0, shareN: 0 });

function cellOf(hour: number, a: HourAcc): HourCell {
  return {
    hour,
    minutes: a.minutes,
    avgViewers: a.vN ? r2(a.vSum / a.vN) : 0,
    likesPerMin: a.minutes ? r2(a.likes / a.minutes) : 0,
    tryPerHour: a.minutes ? r2(a.rev / (a.minutes / 60)) : 0,
    revenueTry: r2(a.rev),
    coins: Math.round(a.coins),
    coinsPerHour: a.minutes ? Math.round(a.coins / (a.minutes / 60)) : 0,
    giftCount: a.gifts,
    voteShare: a.shareN ? Math.round((a.shareSum / a.shareN) * 1000) / 1000 : null,
    votes: a.shareN,
  };
}

/** Mutlak saat kovaları (minute/3600000) → yerel saat-of-day. Isı haritası ve günlük seri ortak kullanır. */
function hourlyRows(c: StatsCtx, r: Range) {
  const m = filt('minute', r);
  const mins = c.db.all<{ h: number; concept_id: string; mins: number; likes: number; vsum: number; vn: number; follows: number; shares: number }>(
    `SELECT minute / 3600000 AS h, concept_id, COUNT(*) AS mins, SUM(likes) AS likes, SUM(follows) AS follows, SUM(shares) AS shares,
            SUM(CASE WHEN viewers_n > 0 THEN viewers_sum * 1.0 / viewers_n ELSE 0 END) AS vsum, SUM(CASE WHEN viewers_n > 0 THEN 1 ELSE 0 END) AS vn
     FROM stat_minutes WHERE ${m.sql} GROUP BY h, concept_id`,
    ...m.p,
  );
  const g = filt('ts', r);
  const gifts = c.db.all<{ h: number; concept_id: string; platform: string; units: number; cnt: number }>(
    `SELECT ts / 3600000 AS h, concept_id, platform, SUM(units) AS units, COUNT(*) AS cnt FROM gift_events WHERE ${g.sql} GROUP BY h, concept_id, platform`,
    ...g.p,
  );
  return { mins, gifts };
}

export function hours(c: StatsCtx, r: Range, voteList?: VoteRow[]): HoursResult {
  const { mins, gifts } = hourlyRows(c, r);
  const acc = new Map<string, HourAcc[]>();
  const overall = Array.from({ length: 24 }, emptyAcc);
  const get = (id: string, h: number): HourAcc => {
    let a = acc.get(id);
    if (!a) acc.set(id, (a = Array.from({ length: 24 }, emptyAcc)));
    return a[h] as HourAcc;
  };
  for (const x of mins) {
    const h = hourOfDay(n(x.h) * HOUR);
    const targets = x.concept_id ? [get(x.concept_id, h), overall[h] as HourAcc] : [overall[h] as HourAcc];
    for (const a of targets) {
      a.minutes += n(x.mins);
      a.likes += n(x.likes);
      a.vSum += n(x.vsum);
      a.vN += n(x.vn);
    }
  }
  for (const x of gifts) {
    const h = hourOfDay(n(x.h) * HOUR);
    const e = estimate(x.platform, n(x.units), c.rates);
    const targets = x.concept_id ? [get(x.concept_id, h), overall[h] as HourAcc] : [overall[h] as HourAcc];
    for (const a of targets) {
      a.rev += e.try;
      a.coins += e.coins;
      a.gifts += n(x.cnt);
    }
  }
  for (const v of voteList ?? loadVotes(c, r)) {
    if (!v.detailed) continue;
    const sum = v.candidates.reduce((a, x) => a + x.total, 0);
    if (sum <= 0) continue;
    const h = hourOfDay(v.at);
    for (const x of v.candidates) {
      const a = get(x.id, h);
      a.shareSum += x.share;
      a.shareN++;
    }
  }
  const ids = [...acc.keys()].sort();
  return {
    concepts: ids.map((id) => c.concept(id)),
    cells: Object.fromEntries(ids.map((id) => [id, (acc.get(id) as HourAcc[]).map((a, h) => cellOf(h, a))])),
    overall: overall.map((a, h) => cellOf(h, a)),
  };
}

// ---------------------------------------------------------------- zaman serisi

const pad = (x: number) => String(x).padStart(2, '0');
export function localDayKey(ms: number): string {
  const d = new Date(ms);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}
/** Haftanın pazartesi 00:00 (yerel) zamanı. */
export function weekStart(ms: number): number {
  const d = new Date(ms);
  d.setHours(0, 0, 0, 0);
  const dow = (d.getDay() + 6) % 7;
  d.setDate(d.getDate() - dow);
  return d.getTime();
}
function dayStart(ms: number): number {
  const d = new Date(ms);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

export function trend(c: StatsCtx, r: Range, by: Granularity): TrendPoint[] {
  if (by === 'session') {
    return sessions(c, r)
      .slice()
      .reverse()
      .map((s) => ({
        key: String(s.id),
        start: s.startedAt,
        label: `#${s.id}`,
        revenueTry: s.revenue.try,
        coins: s.revenue.coins,
        likes: s.likes,
        follows: s.follows,
        avgViewers: s.avgViewers,
        minutes: Math.round(s.durationMs / 60_000),
      }));
  }
  const { mins, gifts } = hourlyRows(c, r);
  const keyOf = (ms: number): number => (by === 'hour' ? ms : by === 'day' ? dayStart(ms) : weekStart(ms));
  const acc = new Map<number, { likes: number; follows: number; vSum: number; vN: number; minutes: number; rev: number; coins: number }>();
  const get = (k: number) => {
    let a = acc.get(k);
    if (!a) acc.set(k, (a = { likes: 0, follows: 0, vSum: 0, vN: 0, minutes: 0, rev: 0, coins: 0 }));
    return a;
  };
  for (const x of mins) {
    const a = get(keyOf(n(x.h) * HOUR));
    a.likes += n(x.likes);
    a.follows += n(x.follows);
    a.vSum += n(x.vsum);
    a.vN += n(x.vn);
    a.minutes += n(x.mins);
  }
  for (const x of gifts) {
    const a = get(keyOf(n(x.h) * HOUR));
    const e = estimate(x.platform, n(x.units), c.rates);
    a.rev += e.try;
    a.coins += e.coins;
  }
  return [...acc.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([k, a]) => {
      const d = new Date(k);
      const label =
        by === 'hour'
          ? `${pad(d.getDate())}.${pad(d.getMonth() + 1)} ${pad(d.getHours())}:00`
          : by === 'day'
            ? `${pad(d.getDate())}.${pad(d.getMonth() + 1)}`
            : `${pad(d.getDate())}.${pad(d.getMonth() + 1)} haftası`;
      return {
        key: by === 'hour' ? String(k) : localDayKey(k),
        start: k,
        label,
        revenueTry: r2(a.rev),
        coins: Math.round(a.coins),
        likes: a.likes,
        follows: a.follows,
        avgViewers: a.vN ? r2(a.vSum / a.vN) : 0,
        minutes: a.minutes,
      };
    });
}

// ---------------------------------------------------------------- yayınlar

export function sessions(c: StatsCtx, r: Range, limit = 200): SessionRow[] {
  const sp: unknown[] = [Math.min(r.to, c.now), r.from];
  let sw = '';
  if (r.sessionId != null) {
    sw = ' AND s.id = ?';
    sp.push(r.sessionId);
  }
  const rows = c.db.all<{ id: number; platform: string; started_at: number; ended_at: number | null; end_at: number; peak: number; ov: number }>(
    `SELECT * FROM (SELECT s.id, s.platform, s.started_at, s.ended_at, ${SESSION_END} AS end_at, s.peak_viewers AS peak,
            MAX(0, MIN(${SESSION_END}, ?) - MAX(s.started_at, ?)) AS ov
       FROM sessions s WHERE 1 = 1${sw})
     WHERE ov > 0 OR (started_at >= ? AND started_at < ?) ORDER BY started_at DESC LIMIT ${Math.floor(limit)}`,
    ...sp,
    r.from,
    r.to,
  );
  if (!rows.length) return [];
  const ids = rows.map((x) => x.id);
  const q = ids.map(() => '?').join(',');
  const mins = c.db.all<{ session_id: number; likes: number; follows: number; shares: number; np: number; peak: number; av: number }>(
    `SELECT session_id, SUM(likes) AS likes, SUM(follows) AS follows, SUM(shares) AS shares, SUM(new_players) AS np, MAX(viewers_max) AS peak,
            AVG(CASE WHEN viewers_n > 0 THEN viewers_sum * 1.0 / viewers_n END) AS av
     FROM stat_minutes WHERE session_id IN (${q}) GROUP BY session_id`,
    ...ids,
  );
  const gifts = c.db.all<{ session_id: number; platform: string; units: number; cnt: number }>(
    `SELECT session_id, platform, SUM(units) AS units, COUNT(*) AS cnt FROM gift_events WHERE session_id IN (${q}) GROUP BY session_id, platform`,
    ...ids,
  );
  const runs = c.db.all<{ session_id: number; concept_id: string; first: number }>(
    `SELECT session_id, concept_id, MIN(started_at) AS first FROM concept_runs WHERE session_id IN (${q}) GROUP BY session_id, concept_id ORDER BY first`,
    ...ids,
  );
  const vc = c.db.all<{ session_id: number; k: number }>(`SELECT session_id, COUNT(*) AS k FROM votes WHERE session_id IN (${q}) GROUP BY session_id`, ...ids);
  return rows.map((s) => {
    const mi = mins.find((x) => x.session_id === s.id);
    const gs = gifts.filter((x) => x.session_id === s.id);
    const rev = estimateRows(gs, c.rates);
    const end = s.ended_at ?? n(s.end_at);
    const dur = Math.max(0, end - n(s.started_at));
    return {
      id: s.id,
      platform: s.platform,
      startedAt: n(s.started_at),
      endedAt: s.ended_at == null ? null : n(s.ended_at),
      durationMs: dur,
      live: s.ended_at == null && c.now - end < 5 * 60_000,
      peakViewers: Math.max(n(s.peak), n(mi?.peak)),
      avgViewers: r2(n(mi?.av)),
      likes: n(mi?.likes),
      follows: n(mi?.follows),
      shares: n(mi?.shares),
      newPlayers: n(mi?.np),
      giftCount: gs.reduce((a, x) => a + n(x.cnt), 0),
      revenue: roundRevenue(rev),
      tryPerHour: dur > 0 ? r2(rev.try / (dur / HOUR)) : 0,
      corners: runs.filter((x) => x.session_id === s.id).map((x) => x.concept_id),
      votes: n(vc.find((x) => x.session_id === s.id)?.k),
    };
  });
}

export function sessionDetail(c: StatsCtx, id: number): SessionDetail | null {
  const all: Range = { from: 0, to: Number.MAX_SAFE_INTEGER, sessionId: id };
  const s = sessions(c, all, 1)[0];
  if (!s) return null;
  const runs = c.db.all<Record<string, number | null> & { concept_id: string }>(
    `SELECT r.id, r.concept_id, r.started_at, ${RUN_END} AS end_at, r.peak_viewers, r.follows, r.shares, r.new_players, r.gift_count, r.viewers_start, r.viewers_5m
     FROM concept_runs r WHERE r.session_id = ? ORDER BY r.started_at`,
    id,
  );
  const mins = c.db.all<{ minute: number; concept_id: string; likes: number; follows: number; shares: number; np: number; vs: number; vn: number }>(
    `SELECT minute, concept_id, likes, follows, shares, new_players AS np, viewers_sum AS vs, viewers_n AS vn FROM stat_minutes WHERE session_id = ? ORDER BY minute`,
    id,
  );
  const gv = c.db.all<{ ts: number; platform: string; units: number }>(`SELECT ts, platform, units FROM gift_events WHERE session_id = ? ORDER BY ts`, id);
  const tl = new Map<number, { vs: number; vn: number; likes: number; rev: number; coins: number }>();
  for (const m of mins) {
    const a = tl.get(m.minute) ?? { vs: 0, vn: 0, likes: 0, rev: 0, coins: 0 };
    a.vs += n(m.vs);
    a.vn += n(m.vn);
    a.likes += n(m.likes);
    tl.set(m.minute, a);
  }
  for (const g of gv) {
    const k = Math.floor(n(g.ts) / 60_000) * 60_000;
    const a = tl.get(k) ?? { vs: 0, vn: 0, likes: 0, rev: 0, coins: 0 };
    const e = estimate(g.platform, n(g.units), c.rates);
    a.rev += e.try;
    a.coins += e.coins;
    tl.set(k, a);
  }
  const runRows = runs.map((r) => {
    const start = n(r.started_at);
    const end = n(r.end_at);
    const inRun = (t: number) => t >= start && t < Math.max(end, start + 1);
    const ms = mins.filter((m) => m.concept_id === r.concept_id && inRun(n(m.minute)));
    const rev = estimateRows(
      gv.filter((g) => inRun(n(g.ts))),
      c.rates,
    );
    const info = c.concept(r.concept_id);
    return {
      id: n(r.id),
      conceptId: r.concept_id,
      corner: info.corner,
      color: info.color,
      startedAt: start,
      endedAt: end,
      durationMs: Math.max(0, end - start),
      likes: ms.reduce((a, x) => a + n(x.likes), 0),
      follows: n(r.follows),
      shares: n(r.shares),
      newPlayers: n(r.new_players),
      giftCount: n(r.gift_count),
      revenue: roundRevenue(rev),
      peakViewers: n(r.peak_viewers),
      viewersStart: r.viewers_start == null ? null : n(r.viewers_start),
      viewers5m: r.viewers_5m == null ? null : n(r.viewers_5m),
    };
  });
  return {
    session: s,
    runs: runRows,
    timeline: [...tl.entries()]
      .sort((a, b) => a[0] - b[0])
      .map(([t, a]) => ({ t, viewers: a.vn ? Math.round(a.vs / a.vn) : null, likes: a.likes, revenueTry: r2(a.rev), coins: Math.round(a.coins) })),
    gifts: gifts(c, all, 10),
    votes: loadVotes(c, all, 50),
  };
}

/** Ham hediye olayları (CSV dışa aktarım). */
export function giftEvents(c: StatsCtx, r: Range, limit = 50_000) {
  const g = filt('ts', r);
  return c.db
    .all<{
      ts: number;
      session_id: number;
      concept_id: string;
      platform: string;
      player_key: string;
      nick: string;
      tier: number;
      units: number;
      repeat: number;
      gift_name: string;
    }>(
      `SELECT ts, session_id, concept_id, platform, player_key, nick, tier, units, repeat, gift_name FROM gift_events WHERE ${g.sql} ORDER BY ts LIMIT ${Math.floor(limit)}`,
      ...g.p,
    )
    .map((x) => ({ ...x, revenue: roundRevenue(estimate(x.platform, n(x.units), c.rates)) }));
}
