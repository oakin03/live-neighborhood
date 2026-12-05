import { afterEach, describe, expect, it } from 'vitest';
import { ConfigError, validateConfig } from '../src/config/loadConfig.js';
import { Persistence } from '../src/core/Persistence.js';
import { StatsService, autoGranularity, conceptInfoResolver } from '../src/core/stats/api.js';
import { csvCell, toCsv } from '../src/core/stats/csv.js';
import { bestWindow, buildInsights } from '../src/core/stats/insights.js';
import { type StatsCtx, corners, gifts, hourOfDay, hours, sessions, summary, trend, voteSplit, votes } from '../src/core/stats/queries.js';
import { estimate, estimateRows, revenueRates } from '../src/core/stats/revenue.js';
import { StatsRecorder } from '../src/core/stats/recorder.js';
import { Clock, chat, fakeConcept, feed, gift, like, makeCore, testConfig, user } from './helpers.js';

const open: Persistence[] = [];
afterEach(() => {
  for (const p of open.splice(0)) p.close();
});
async function mem() {
  const p = await Persistence.open(':memory:');
  open.push(p);
  return p;
}

const RATES = { diamondPerCoin: 0.5, usdPerDiamond: 0.005, tryPerUsd: 40, youtubeCreatorShare: 0.7, youtubeUnitsPerTry: 1 };
const info = conceptInfoResolver({ displayName: (id) => id.toUpperCase(), cornerName: (id) => `${id}-köşe`, color: () => undefined });
function ctx(db: Persistence, now = Date.UTC(2030, 0, 1)): StatsCtx {
  return { db, rates: RATES, now, concept: info };
}
const ALL = { from: 0, to: Number.MAX_SAFE_INTEGER };

describe('Tahmini kazanç (revenue)', () => {
  it('TikTok: jeton → elmas → $ → ₺; mock TikTok gibi', () => {
    expect(estimate('tiktok', 1000, RATES)).toEqual({ coins: 1000, diamonds: 500, youtubeGrossTry: 0, usd: 2.5, try: 100 });
    expect(estimate('mock', 1000, RATES).try).toBe(100);
  });
  it('YouTube: birim ÷ çarpan = brüt ₺, × yayıncı payı = net', () => {
    const r = estimate('youtube', 200, { ...RATES, youtubeUnitsPerTry: 2 });
    expect(r.youtubeGrossTry).toBe(100);
    expect(r.try).toBeCloseTo(70);
    expect(r.usd).toBeCloseTo(1.75);
    expect(r.coins).toBe(0);
  });
  it('oran yoksa (revenue bloğu yok) yalnızca jeton sayılır, para 0', () => {
    expect(revenueRates({ youtubeSuperChatTRYToUnits: 1 })).toBeNull();
    expect(estimate('tiktok', 50, null)).toMatchObject({ coins: 50, diamonds: 0, try: 0 });
    expect(
      estimateRows(
        [
          { platform: 'tiktok', units: 10 },
          { platform: 'youtube', units: 100 },
        ],
        RATES,
      ).try,
    ).toBeCloseTo(1 + 70);
  });
  it('config: economy.revenue doğrulanır, varsayılan dosyada var', () => {
    const c = testConfig();
    expect(c.economy.revenue?.diamondPerCoin).toBeGreaterThan(0);
    const bad = structuredClone(c) as unknown as Record<string, Record<string, unknown>>;
    (bad.economy as Record<string, unknown>).revenue = { diamondPerCoin: 2, usdPerDiamond: 0.005, tryPerUsd: 40, youtubeCreatorShare: 0.7 };
    expect(() => validateConfig(bad)).toThrow(ConfigError);
  });
});

describe('Veri toplama (GameCore → SQLite)', () => {
  it('hediye serisi istatistikte bir kez sayılır (giftCombo yazılmaz)', async () => {
    const p = await mem();
    const clock = new Clock();
    const { core } = await makeCore({ persistence: p, clock, concepts: [fakeConcept('alfa')] });
    const u = user('g1', 'Cömert');
    for (let i = 1; i <= 4; i++) feed(core, { kind: 'giftCombo', platform: 'mock', ts: 0, user: u, tier: 1, rawName: 'Gül', repeat: i });
    feed(core, { ...gift(u, 1, 5, 5), rawName: 'Gül' } as Parameters<typeof feed>[1]);
    core.tick(clock.advance(11_000));
    const rows = p.all<{ units: number; repeat: number; gift_name: string; concept_id: string }>(
      'SELECT units, repeat, gift_name, concept_id FROM gift_events',
    );
    expect(rows).toEqual([{ units: 5, repeat: 5, gift_name: 'Gül', concept_id: 'alfa' }]);
    expect(gifts(ctx(p), ALL).byName[0]).toMatchObject({ name: 'Gül', count: 1, items: 5, units: 5 });
  });

  it('dakika kovası, köşe turu ve özet: beğeni, takip, paylaşım, izleyici, yeni oyuncu, 5. dk tutma', async () => {
    const p = await mem();
    const clock = new Clock();
    const { core } = await makeCore({ persistence: p, clock, concepts: [fakeConcept('alfa')] });
    const a = user('a1');
    const b = user('b1');
    feed(core, { kind: 'viewers', platform: 'mock', ts: 0, count: 40 });
    feed(core, like(a, 120), chat(b, 'merhaba'), { kind: 'follow', platform: 'mock', ts: 0, user: a }, { kind: 'share', platform: 'mock', ts: 0, user: b });
    feed(core, gift(a, 2, 30));
    clock.advance(5 * 60_000 + 1000);
    feed(core, { kind: 'viewers', platform: 'mock', ts: 0, count: 50 });
    core.tick(clock.advance(11_000));
    await core.shutdown();
    const s = summary(ctx(p, clock.t + 1), ALL);
    expect(s).toMatchObject({ likes: 120, follows: 1, shares: 1, chats: 1, newPlayers: 2, peakViewers: 50, giftCount: 1, sessions: 1, supporters: 1 });
    expect(s.revenue.coins).toBe(30);
    expect(s.revenue.try).toBeCloseTo(3);
    expect(s.avgViewers).toBeGreaterThanOrEqual(40);
    const run = p.get<Record<string, number>>('SELECT viewers_start, viewers_5m, peak_viewers, follows, shares, new_players, gift_count FROM concept_runs');
    expect(run).toEqual({ viewers_start: 40, viewers_5m: 50, peak_viewers: 50, follows: 1, shares: 1, new_players: 2, gift_count: 1 });
    const c = corners(ctx(p, clock.t + 1), ALL);
    expect(c).toHaveLength(1);
    expect(c[0]).toMatchObject({ id: 'alfa', corner: 'alfa-köşe', likes: 120, retention: 1.25, runs: 1 });
    expect(c[0]!.playedMs).toBeGreaterThan(5 * 60_000);
  });

  it('oylama: aday bazında yorum/beğeni/hediye oyu ve oy veren sayısı yazılır', async () => {
    const p = await mem();
    const { core, clock } = await makeCore({
      persistence: p,
      concepts: [fakeConcept('alfa'), fakeConcept('beta')],
      mut: (c) => (c.economy.duel.enabled = false),
    });
    expect(core.command('vote.start')).toBe(true);
    for (let i = 0; i < 6; i++) feed(core, chat(user(`v${i}`), '1'));
    core.tick(clock.advance(61_000));
    const v = votes(ctx(p), ALL);
    expect(v.total).toBe(1);
    expect(v.list[0]).toMatchObject({ winner: 'beta', voters: 6, detailed: true });
    expect(v.list[0]!.candidates[0]).toMatchObject({ id: 'beta', chat: 6, share: 1, chatPct: 1 });
  });
});

describe('Toplama sorguları', () => {
  it('oy yüzdeleri: pay ve yığılı parçalar toplamı 1', () => {
    const s = voteSplit([
      { id: 'a', chat: 6, like: 2, gift: 2 },
      { id: 'b', chat: 8, like: 0, gift: 2 },
    ]);
    expect(s.map((x) => x.share)).toEqual([0.5, 0.5]);
    expect(s[0]).toMatchObject({ chatPct: 0.3, likePct: 0.1, giftPct: 0.1 });
    expect(s.reduce((a, x) => a + x.chatPct + x.likePct + x.giftPct, 0)).toBeCloseTo(1);
    expect(voteSplit([{ id: 'x', chat: 0, like: 0, gift: 0 }])[0]!.share).toBe(0);
  });

  it('oylama toplamı: rakipli kazanma oranı ve ortalama pay; aday ayrıntısı olmayan eski kayıt', async () => {
    const p = await mem();
    const rec = new StatsRecorder(p);
    const v1 = p.recordVote(1, 1000, ['a', 'b'], 'a', 10);
    rec.vote(v1, { candidates: ['a', 'b'], tally: { chat: [6, 2], like: [1, 1], gift: [0, 0], total: [7, 3] }, voters: 8 });
    const v2 = p.recordVote(1, 2000, ['a', 'b'], 'b', 10);
    rec.vote(v2, { candidates: ['a', 'b'], tally: { chat: [4, 6], like: [0, 0], gift: [0, 0], total: [4, 6] }, voters: 10 });
    p.recordVote(1, 3000, ['a'], null, 1); // eski biçim (ayrıntısız), tek aday
    const r = votes(ctx(p), ALL);
    expect(r.total).toBe(3);
    expect(r.decided).toBe(2);
    const a = r.byConcept.find((x) => x.id === 'a')!;
    expect(a).toMatchObject({ appearances: 3, wins: 1, contested: 2, contestedWins: 1, contestedWinRate: 0.5 });
    expect(a.avgShare).toBeCloseTo((0.7 + 0.4) / 2);
    expect(r.list[0]).toMatchObject({ detailed: false, candidates: [{ id: 'a', share: 0 }] });
  });

  it('ısı haritası: dakikalar yerel saate göre kovalanır; oy payı saate yazılır', async () => {
    const p = await mem();
    const base = Date.UTC(2026, 10, 20, 18, 0, 0); // yerel saat ne olursa olsun hourOfDay ile karşılaştırılır
    const ins = (m: number, c: string, likes: number, v: number) =>
      p.run(
        'INSERT INTO stat_minutes (minute, session_id, concept_id, likes, viewers_sum, viewers_n, viewers_max) VALUES (?, 1, ?, ?, ?, 1, ?)',
        m,
        c,
        likes,
        v,
        v,
      );
    for (let i = 0; i < 30; i++) ins(base + i * 60_000, 'a', 10, 20);
    for (let i = 0; i < 30; i++) ins(base + 3_600_000 + i * 60_000, 'b', 30, 40);
    p.run(
      "INSERT INTO gift_events (ts, session_id, concept_id, platform, player_key, tier, units) VALUES (?, 1, 'b', 'tiktok', 'k', 1, 100)",
      base + 3_600_000 + 5000,
    );
    const vid = p.recordVote(1, base + 10 * 60_000, ['a', 'b'], 'a', 10);
    new StatsRecorder(p).vote(vid, { candidates: ['a', 'b'], tally: { chat: [3, 1], like: [0, 0], gift: [0, 0], total: [3, 1] } });
    const h = hours(ctx(p), ALL);
    const ha = hourOfDay(base);
    const hb = hourOfDay(base + 3_600_000);
    expect(h.cells.a![ha]).toMatchObject({ minutes: 30, avgViewers: 20, likesPerMin: 10, voteShare: 0.75, votes: 1 });
    expect(h.cells.b![hb]).toMatchObject({ minutes: 30, avgViewers: 40, likesPerMin: 30, coins: 100, coinsPerHour: 200, revenueTry: 10 });
    expect(h.cells.b![ha]!.voteShare).toBe(0.25);
    expect(h.overall[ha]!.minutes).toBe(30);
    expect(h.overall.reduce((s, c) => s + c.minutes, 0)).toBe(60);
    const t = trend(ctx(p), ALL, 'hour');
    expect(t.map((x) => x.likes)).toEqual([300, 900]);
    expect(trend(ctx(p), ALL, 'day').reduce((s, x) => s + x.coins, 0)).toBe(100);
  });

  it('köşe karşılaştırma: saat başına jeton, oynanan süre aralığa kırpılır; yayın listesi', async () => {
    const p = await mem();
    const t0 = Date.UTC(2026, 10, 20, 18);
    const sid = p.startSession('tiktok', t0);
    p.updateSession(sid, { endedAt: t0 + 3 * 3_600_000, peakViewers: 10, totalLikes: 0, totalGiftUnits: 0 });
    const r1 = p.startConceptRun(sid, 'a', t0);
    p.endConceptRun(r1, { endedAt: t0 + 3_600_000, likes: 0, giftUnits: 0, joins: 0, avgViewers: 0 });
    const r2 = p.startConceptRun(sid, 'b', t0 + 3_600_000);
    p.endConceptRun(r2, { endedAt: t0 + 3 * 3_600_000, likes: 0, giftUnits: 0, joins: 0, avgViewers: 0 });
    const g = (ts: number, c: string, units: number, key = 'k1') =>
      p.run(
        "INSERT INTO gift_events (ts, session_id, concept_id, platform, player_key, nick, tier, units) VALUES (?, ?, ?, 'tiktok', ?, 'N', 1, ?)",
        ts,
        sid,
        c,
        key,
        units,
      );
    g(t0 + 1000, 'a', 600);
    g(t0 + 3_700_000, 'b', 600, 'k2');
    g(t0 + 3_800_000, 'b', 200, 'k2');
    const c = corners(ctx(p), ALL);
    expect(c.map((x) => [x.id, x.coinsPerHour, Math.round(x.playedMs / 60_000)])).toEqual([
      ['a', 600, 60],
      ['b', 400, 120],
    ]);
    expect(c[0]!.tryPerHour).toBeCloseTo(60);
    // aralık ikinci köşenin ortasından başlarsa süre kırpılır
    const half = corners(ctx(p), { from: t0 + 2 * 3_600_000, to: t0 + 3 * 3_600_000 });
    expect(half.find((x) => x.id === 'b')!.playedMs).toBe(3_600_000);
    const s = sessions(ctx(p), ALL);
    expect(s[0]).toMatchObject({ id: sid, durationMs: 3 * 3_600_000, giftCount: 3, corners: ['a', 'b'] });
    expect(s[0]!.revenue.coins).toBe(1400);
    const gs = gifts(ctx(p), ALL);
    expect(gs.supporters[0]).toMatchObject({ key: 'k2', units: 800, topConcept: 'b' });
    expect(gs.byTier[0]!.share).toBeCloseTo(1);
  });

  it('otomatik kova: kısa aralık saatlik, ay günlük, uzun haftalık', () => {
    expect(autoGranularity({ from: 0, to: 86_400_000 })).toBe('hour');
    expect(autoGranularity({ from: 0, to: 30 * 86_400_000 })).toBe('day');
    expect(autoGranularity({ from: 0, to: 200 * 86_400_000 })).toBe('week');
    expect(autoGranularity({ from: 0, to: 1, sessionId: 3 })).toBe('hour');
  });
});

describe('Öneriler', () => {
  it('3 saatlik pencere dairesel (23→01 geçer)', () => {
    const v = Array.from({ length: 24 }, () => 0);
    v[23] = 5;
    v[0] = 5;
    v[1] = 5;
    expect(bestWindow(v, 3)).toEqual({ start: 23, sum: 15 });
  });

  it('kural tabanlı öneriler sayılardan türetilir', async () => {
    const p = await mem();
    const svc = new StatsService({ db: p, rates: () => RATES, concept: info, now: () => Date.UTC(2030, 0, 1) });
    const d = svc.dashboard({ from: 0, to: Date.UTC(2030, 0, 1) });
    expect(d.insights).toEqual([]);
    const base = d.summary;
    const mk = (id: string, coinsPerHour: number) =>
      ({
        ...info(id),
        playedMs: 3_600_000,
        coinsPerHour,
        tryPerHour: coinsPerHour / 10,
        likesPerMin: 0,
        retention: null,
        retentionRuns: 0,
      }) as unknown as Parameters<typeof buildInsights>[0]['corners'][number];
    const list = buildInsights({ ...d, summary: base, corners: [mk('a', 100), mk('b', 400)] });
    expect(list[0]).toMatchObject({ id: 'best-earning-corner', title: 'b-köşe saat başına en çok kazandıran köşe' });
    expect(list[0]!.detail).toContain('%300');
  });
});

describe('CSV', () => {
  it('; ayırıcı, ondalık virgül, tırnaklama, formül koruması, BOM', () => {
    expect(csvCell(12.5)).toBe('12,5');
    expect(csvCell('a;b')).toBe('"a;b"');
    expect(csvCell('say "x"')).toBe('"say ""x"""');
    expect(csvCell('x"; y')).toBe('"x""; y"');
    expect(csvCell('=HYPERLINK()')).toBe("'=HYPERLINK()");
    expect(csvCell(null)).toBe('');
    const out = toCsv(
      [
        { label: 'Ad', value: (r: { n: string; v: number }) => r.n },
        { label: 'Değer', value: (r) => r.v },
      ],
      [{ n: 'Gül', v: 1.25 }],
    );
    expect(out).toBe('﻿Ad;Değer\r\nGül;1,25\r\n');
  });

  it('StatsService.csv: köşe, destekçi ve bilinmeyen tür', async () => {
    const p = await mem();
    p.run(
      "INSERT INTO gift_events (ts, session_id, concept_id, platform, player_key, nick, tier, units, gift_name) VALUES (1000, 1, 'a', 'tiktok', 'k', 'Ali;Veli', 1, 50, 'Gül')",
    );
    const svc = new StatsService({ db: p, rates: () => RATES, concept: info });
    const c = svc.csv('corners', svc.range({}))!;
    expect(c.name).toBe('koseler');
    expect(c.body.split('\r\n')[1]).toMatch(/^a-köşe;a;0;0;50;25;5;0,13;/);
    const s = svc.csv('supporters', svc.range({}))!;
    expect(s.body).toContain('"Ali;Veli";tiktok;1;50;5;0,13;1;a-köşe;');
    expect(svc.csv('events', svc.range({}))!.body).toContain('Gül');
    expect(svc.csv('nope', svc.range({}))).toBeNull();
  });

  it('range: from/to, session ve varsayılan', async () => {
    const p = await mem();
    const sid = p.startSession('tiktok', 5000);
    p.updateSession(sid, { endedAt: 9000, peakViewers: 0, totalLikes: 0, totalGiftUnits: 0 });
    const svc = new StatsService({ db: p, rates: () => null, concept: info, now: () => 100_000 });
    expect(svc.range({ from: '10', to: '20' })).toEqual({ from: 10, to: 20 });
    expect(svc.range({ session: String(sid) })).toEqual({ from: 5000, to: 9001, sessionId: sid });
    expect(svc.range({})).toEqual({ from: 0, to: 100_001 });
    expect(svc.dashboard(svc.range({})).revenue.configured).toBe(false);
  });
});
