import type { FastifyInstance } from 'fastify';
import type { Persistence } from '../Persistence.js';
import { type CsvColumn, csvDate, toCsv } from './csv.js';
import { buildInsights } from './insights.js';
import {
  type ConceptInfo,
  type Granularity,
  type Range,
  type StatsCtx,
  corners,
  giftEvents,
  gifts,
  hours,
  sessionDetail,
  sessions,
  summary,
  trend,
  votes,
} from './queries.js';
import type { RevenueRates } from './revenue.js';

/**
 * Komuta Merkezi HTTP API'si (`/api/stats/*`). Sorgu parametreleri:
 *   from, to  — ms (yerel gün sınırlarını tarayıcı hesaplar); yoksa tüm zamanlar
 *   session   — tek yayın (from/to yok sayılır)
 *   by        — hour | day | week | session (zaman serisi kovası; yoksa aralığa göre otomatik)
 */

export interface StatsServiceOptions {
  db: Persistence;
  rates: () => RevenueRates | null;
  concept: (id: string) => ConceptInfo;
  /** Şu an açık köşeler (boş veride bile tabloda görünsün diye) */
  enabled?: () => string[];
  now?: () => number;
}

const DAY = 86_400_000;

export function autoGranularity(r: Range): Granularity {
  if (r.sessionId != null) return 'hour';
  const span = r.to - r.from;
  if (span <= 2 * DAY) return 'hour';
  if (span <= 62 * DAY) return 'day';
  return 'week';
}

export class StatsService {
  constructor(private readonly o: StatsServiceOptions) {}

  ctx(): StatsCtx {
    return { db: this.o.db, rates: this.o.rates(), now: (this.o.now ?? Date.now)(), concept: this.o.concept };
  }

  /** Sorgu nesnesinden aralık. */
  range(q: Record<string, unknown>): Range {
    const now = (this.o.now ?? Date.now)();
    const sid = Number(q.session);
    if (q.session !== undefined && q.session !== '' && Number.isInteger(sid)) {
      const s = this.o.db.get<{ started_at: number; ended_at: number | null }>('SELECT started_at, ended_at FROM sessions WHERE id = ?', sid);
      return { from: s ? Number(s.started_at) : 0, to: s?.ended_at ? Number(s.ended_at) + 1 : now + 1, sessionId: sid };
    }
    const from = Number(q.from);
    const to = Number(q.to);
    return { from: Number.isFinite(from) && from > 0 ? from : 0, to: Number.isFinite(to) && to > 0 ? to : now + 1 };
  }

  /** Tüm bölümler tek seferde (sayfa açılışı). */
  dashboard(r: Range, by?: Granularity) {
    const c = this.ctx();
    const v = votes(c, r);
    const cs = corners(c, r, v.byConcept);
    for (const id of this.o.enabled?.() ?? []) {
      if (!cs.some((x) => x.id === id)) cs.push(emptyCorner(c.concept(id)));
    }
    const s = summary(c, r);
    const g = gifts(c, r);
    const h = hours(c, r, v.list.length === v.total ? v.list : undefined);
    const span = r.to - r.from;
    // "Tümü": kova seçimi için verinin gerçek başlangıcı
    const first = r.from > 0 ? r.from : Number(this.o.db.get<{ t: number | null }>('SELECT MIN(started_at) AS t FROM sessions')?.t ?? 0);
    const gran = by ?? autoGranularity({ ...r, from: first || r.from });
    const prevRange: Range | null = r.sessionId == null && r.from > 0 ? { from: r.from - span, to: r.from } : null;
    return {
      generatedAt: c.now,
      range: r,
      granularity: gran,
      revenue: { configured: c.rates !== null, rates: c.rates },
      summary: s,
      prev: prevRange ? summary(c, prevRange) : null,
      corners: cs,
      gifts: g,
      votes: v,
      hours: h,
      trend: trend(c, r, gran),
      sessions: sessions(c, r.sessionId != null ? { from: 0, to: Number.MAX_SAFE_INTEGER } : r, 60),
      insights: buildInsights({ summary: s, corners: cs, hours: h, votes: v, gifts: g }),
    };
  }

  csv(kind: string, r: Range): { name: string; body: string } | null {
    const c = this.ctx();
    const rev = [
      { label: 'Tahmini ₺', value: (x: { revenue: { try: number } }) => x.revenue.try },
      { label: 'Tahmini $', value: (x: { revenue: { usd: number } }) => x.revenue.usd },
    ];
    switch (kind) {
      case 'corners': {
        type R = ReturnType<typeof corners>[number];
        const cols: CsvColumn<R>[] = [
          { label: 'Köşe', value: (x) => x.corner },
          { label: 'Konsept', value: (x) => x.id },
          { label: 'Tur', value: (x) => x.runs },
          { label: 'Oynanan dk', value: (x) => Math.round(x.playedMs / 60_000) },
          { label: 'Jeton', value: (x) => x.revenue.coins },
          { label: 'Elmas (tahmini)', value: (x) => x.revenue.diamonds },
          ...rev,
          { label: 'Tahmini ₺/saat', value: (x) => x.tryPerHour },
          { label: 'Hediye adedi', value: (x) => x.giftCount },
          { label: 'Beğeni', value: (x) => x.likes },
          { label: 'Beğeni/dk', value: (x) => x.likesPerMin },
          { label: 'Paylaşım', value: (x) => x.shares },
          { label: 'Takip', value: (x) => x.follows },
          { label: 'Yeni izleyici', value: (x) => x.newPlayers },
          { label: 'Ort. izleyici', value: (x) => x.avgViewers },
          { label: 'Zirve izleyici', value: (x) => x.peakViewers },
          { label: '5. dk tutma oranı', value: (x) => x.retention },
          { label: 'Oylama kazanma', value: (x) => x.votes.wins },
          { label: 'Oylamada aday', value: (x) => x.votes.appearances },
        ];
        return { name: 'koseler', body: toCsv(cols, corners(c, r)) };
      }
      case 'gifts': {
        type R = ReturnType<typeof gifts>['byName'][number];
        const cols: CsvColumn<R>[] = [
          { label: 'Hediye', value: (x) => x.name },
          { label: 'Platform', value: (x) => x.platform },
          { label: 'Kademe', value: (x) => x.tier },
          { label: 'Gönderim', value: (x) => x.count },
          { label: 'Adet', value: (x) => x.items },
          { label: 'Birim (jeton)', value: (x) => x.units },
          ...rev,
        ];
        return { name: 'hediyeler', body: toCsv(cols, gifts(c, r).byName) };
      }
      case 'supporters': {
        type R = ReturnType<typeof gifts>['supporters'][number];
        const cols: CsvColumn<R>[] = [
          { label: 'Nick', value: (x) => x.nick },
          { label: 'Platform', value: (x) => x.platform },
          { label: 'Hediye', value: (x) => x.count },
          { label: 'Birim (jeton)', value: (x) => x.units },
          ...rev,
          { label: 'Pay', value: (x) => x.share },
          { label: 'En çok verdiği köşe', value: (x) => x.topCorner },
          { label: 'Son hediye', value: (x) => csvDate(x.lastAt) },
        ];
        return { name: 'destekciler', body: toCsv(cols, gifts(c, r, 500).supporters) };
      }
      case 'votes': {
        type R = { at: number; winner: string; name: string; chat: number; like: number; gift: number; total: number; share: number; voters: number | null };
        const rows: R[] = votes(c, r, 100_000).list.flatMap((v) =>
          v.candidates.map((x) => ({
            at: v.at,
            winner: v.winner === x.id ? 'evet' : '',
            name: x.name,
            chat: x.chat,
            like: x.like,
            gift: x.gift,
            total: x.total,
            share: x.share,
            voters: v.voters,
          })),
        );
        const cols: CsvColumn<R>[] = [
          { label: 'Zaman', value: (x) => csvDate(x.at) },
          { label: 'Aday', value: (x) => x.name },
          { label: 'Kazandı', value: (x) => x.winner },
          { label: 'Yorum oyu', value: (x) => x.chat },
          { label: 'Beğeni oyu', value: (x) => x.like },
          { label: 'Hediye oyu', value: (x) => x.gift },
          { label: 'Toplam', value: (x) => x.total },
          { label: 'Pay', value: (x) => x.share },
          { label: 'Oy veren kişi', value: (x) => x.voters },
        ];
        return { name: 'oylamalar', body: toCsv(cols, rows) };
      }
      case 'sessions': {
        type R = ReturnType<typeof sessions>[number];
        const cols: CsvColumn<R>[] = [
          { label: 'No', value: (x) => x.id },
          { label: 'Platform', value: (x) => x.platform },
          { label: 'Başlangıç', value: (x) => csvDate(x.startedAt) },
          { label: 'Süre dk', value: (x) => Math.round(x.durationMs / 60_000) },
          ...rev,
          { label: 'Tahmini ₺/saat', value: (x) => x.tryPerHour },
          { label: 'Hediye', value: (x) => x.giftCount },
          { label: 'Beğeni', value: (x) => x.likes },
          { label: 'Takip', value: (x) => x.follows },
          { label: 'Paylaşım', value: (x) => x.shares },
          { label: 'Yeni izleyici', value: (x) => x.newPlayers },
          { label: 'Ort. izleyici', value: (x) => x.avgViewers },
          { label: 'Zirve izleyici', value: (x) => x.peakViewers },
          { label: 'Köşeler', value: (x) => x.corners.map((id) => c.concept(id).corner).join(', ') },
        ];
        return { name: 'yayinlar', body: toCsv(cols, sessions(c, r, 100_000)) };
      }
      case 'hours': {
        const h = hours(c, r);
        type R = { corner: string; hour: number } & (typeof h.overall)[number];
        const rows: R[] = [
          ...h.overall.map((x) => ({ ...x, corner: 'Tümü' })),
          ...h.concepts.flatMap((ci) => (h.cells[ci.id] ?? []).map((x) => ({ ...x, corner: ci.corner }))),
        ];
        const cols: CsvColumn<R>[] = [
          { label: 'Köşe', value: (x) => x.corner },
          { label: 'Saat', value: (x) => `${String(x.hour).padStart(2, '0')}:00` },
          { label: 'Dakika', value: (x) => x.minutes },
          { label: 'Ort. izleyici', value: (x) => x.avgViewers },
          { label: 'Beğeni/dk', value: (x) => x.likesPerMin },
          { label: 'Tahmini ₺', value: (x) => x.revenueTry },
          { label: 'Tahmini ₺/saat', value: (x) => x.tryPerHour },
          { label: 'Hediye', value: (x) => x.giftCount },
          { label: 'Oy payı', value: (x) => x.voteShare },
        ];
        return { name: 'saatler', body: toCsv(cols, rows) };
      }
      case 'events': {
        type R = ReturnType<typeof giftEvents>[number];
        const cols: CsvColumn<R>[] = [
          { label: 'Zaman', value: (x) => csvDate(x.ts) },
          { label: 'Yayın', value: (x) => x.session_id },
          { label: 'Köşe', value: (x) => (x.concept_id ? c.concept(x.concept_id).corner : '') },
          { label: 'Platform', value: (x) => x.platform },
          { label: 'Nick', value: (x) => x.nick },
          { label: 'Hediye', value: (x) => x.gift_name },
          { label: 'Kademe', value: (x) => x.tier },
          { label: 'Adet', value: (x) => x.repeat },
          { label: 'Birim (jeton)', value: (x) => x.units },
          ...rev,
        ];
        return { name: 'hediye-olaylari', body: toCsv(cols, giftEvents(c, r)) };
      }
      default:
        return null;
    }
  }
}

function emptyCorner(ci: ConceptInfo): ReturnType<typeof corners>[number] {
  return {
    ...ci,
    runs: 0,
    playedMs: 0,
    revenue: { coins: 0, diamonds: 0, youtubeGrossTry: 0, usd: 0, try: 0 },
    giftCount: 0,
    likes: 0,
    likesPerMin: 0,
    shares: 0,
    follows: 0,
    chats: 0,
    newPlayers: 0,
    avgViewers: 0,
    peakViewers: 0,
    tryPerHour: 0,
    coinsPerHour: 0,
    retention: null,
    retentionRuns: 0,
    votes: { appearances: 0, wins: 0, winRate: 0, avgShare: 0, contested: 0, contestedWins: 0, contestedWinRate: 0 },
  };
}

const GRAN = new Set(['hour', 'day', 'week', 'session']);
const granOf = (q: Record<string, unknown>): Granularity | undefined => (GRAN.has(String(q.by)) ? (String(q.by) as Granularity) : undefined);

export function registerStatsRoutes(app: FastifyInstance, svc: StatsService | null): void {
  const need = (reply: { code(n: number): { send(b: unknown): unknown } }) => reply.code(503).send({ error: 'Kalıcılık (SQLite) kapalı: istatistik yok' });
  type Q = { Querystring: Record<string, unknown> };
  app.get<Q>('/api/stats/dashboard', (req, reply) => (svc ? svc.dashboard(svc.range(req.query), granOf(req.query)) : need(reply)));
  app.get<Q>('/api/stats/summary', (req, reply) => {
    if (!svc) return need(reply);
    const c = svc.ctx();
    return summary(c, svc.range(req.query));
  });
  app.get<Q>('/api/stats/corners', (req, reply) => (svc ? corners(svc.ctx(), svc.range(req.query)) : need(reply)));
  app.get<Q>('/api/stats/gifts', (req, reply) => (svc ? gifts(svc.ctx(), svc.range(req.query)) : need(reply)));
  app.get<Q>('/api/stats/votes', (req, reply) => (svc ? votes(svc.ctx(), svc.range(req.query)) : need(reply)));
  app.get<Q>('/api/stats/hours', (req, reply) => (svc ? hours(svc.ctx(), svc.range(req.query)) : need(reply)));
  app.get<Q>('/api/stats/sessions', (req, reply) => (svc ? sessions(svc.ctx(), svc.range(req.query)) : need(reply)));
  app.get<Q>('/api/stats/trend', (req, reply) => {
    if (!svc) return need(reply);
    const r = svc.range(req.query);
    return trend(svc.ctx(), r, granOf(req.query) ?? autoGranularity(r));
  });
  app.get<{ Params: { id: string } }>('/api/stats/sessions/:id', (req, reply) => {
    if (!svc) return need(reply);
    const d = sessionDetail(svc.ctx(), Number(req.params.id));
    return d ?? reply.code(404).send({ error: 'Yayın bulunamadı' });
  });
  app.get<Q>('/api/stats/export.csv', (req, reply) => {
    if (!svc) return need(reply);
    const out = svc.csv(String(req.query.kind ?? ''), svc.range(req.query));
    if (!out) return reply.code(400).send({ error: 'Bilinmeyen kind (corners|gifts|supporters|votes|sessions|hours|events)' });
    const day = csvDate(Date.now()).slice(0, 10);
    return reply.type('text/csv; charset=utf-8').header('content-disposition', `attachment; filename="merkez-${out.name}-${day}.csv"`).send(out.body);
  });
}

/** Rengi config'de olmayan köşeler için sabit (id'ye bağlı, sıraya değil) yedek renkler. */
const FALLBACK_COLORS = ['#338ced', '#00a888', '#d28e05', '#e24d8b', '#0aac23', '#9887ef', '#eb6263', '#e76624'];

export function conceptInfoResolver(d: {
  displayName: (id: string) => string;
  cornerName: (id: string) => string;
  color: (id: string) => string | undefined;
}): (id: string) => ConceptInfo {
  const cache = new Map<string, ConceptInfo>();
  return (id) => {
    const hit = cache.get(id);
    if (hit) return hit;
    let h = 0;
    for (const ch of id) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
    const info: ConceptInfo = {
      id,
      name: d.displayName(id) || id,
      corner: d.cornerName(id) || d.displayName(id) || id,
      color: d.color(id) ?? (FALLBACK_COLORS[h % FALLBACK_COLORS.length] as string),
    };
    cache.set(id, info);
    return info;
  };
}
