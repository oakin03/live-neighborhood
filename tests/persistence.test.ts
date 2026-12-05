import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { Persistence } from '../src/core/Persistence.js';
import { dayKey } from '../src/core/LikeEngine.js';
import { Clock, chat, fakeConcept, feed, gift, like, makeCore, user } from './helpers.js';

const open: Persistence[] = [];
afterEach(() => {
  for (const p of open.splice(0)) p.close();
});
async function mem(driver: 'auto' | 'node:sqlite' = 'auto') {
  const p = await Persistence.open(':memory:', driver);
  open.push(p);
  return p;
}

describe('Persistence — şema §13', () => {
  it('tablolar oluşur (players, sessions, concept_runs, votes, daily_stats)', async () => {
    const p = await mem();
    for (const t of ['players', 'sessions', 'concept_runs', 'votes', 'daily_stats'] as const) expect(p.count(t)).toBe(0);
    expect(['better-sqlite3', 'node:sqlite']).toContain(p.driver);
  });

  it('node:sqlite yedeği de çalışır', async () => {
    const p = await mem('node:sqlite');
    expect(p.driver).toBe('node:sqlite');
    p.flushPlayers([{ key: 'k', platform: 'mock', nick: 'n', points: 1, likes: 1, giftUnits: 0, follower: false, badges: [] }], 1, '2026-01-01');
    expect(p.loadPlayer('k')?.total_points).toBe(1);
  });

  it('oyuncu farkları birikir, günlük tablo, ban', async () => {
    const p = await mem();
    const row = { key: 'tiktok:1', platform: 'tiktok', nick: 'Ali', points: 10.4, likes: 30, giftUnits: 5, follower: false, badges: ['x'] };
    p.flushPlayers([row], 1000, '2026-11-27');
    p.flushPlayers([{ ...row, nick: 'Ali2', points: 5, follower: true }], 2000, '2026-11-28');
    p.flushPlayers([{ ...row, points: 0, likes: 0, giftUnits: 0 }], 3000, '2026-11-28');
    p.flushPlayers([], 0, 'x');
    const s = p.loadPlayer('tiktok:1');
    expect(s).toMatchObject({ nick: 'Ali', total_points: 15, total_likes: 60, total_gift_units: 10, follower: 1, banned: 0 });
    expect(p.topDaily('2026-11-28', 'likes', 3)).toEqual([{ key: 'tiktok:1', nick: 'Ali2', value: 30 }]);
    expect(p.topDaily('2026-11-28', 'points', 3)[0]?.value).toBe(5);
    expect(p.topWeekly('2026-11-20', '2026-11-28', 3)[0]?.value).toBe(15);
    expect(p.lastDayBefore('2026-11-28')).toBe('2026-11-27');
    expect(p.lastDayBefore('2026-11-01')).toBeNull();
    p.setBanned('tiktok:1', true);
    p.setBanned('tiktok:2', true, 'Kötü', 'tiktok');
    expect(
      p
        .bannedPlayers()
        .map((b) => b.key)
        .sort(),
    ).toEqual(['tiktok:1', 'tiktok:2']);
    p.setBanned('tiktok:2', false);
    expect(p.bannedPlayers()).toHaveLength(1);
  });

  it('oturum, concept_runs, votes ve konsept raporu', async () => {
    const p = await mem();
    const sid = p.startSession('tiktok', 100);
    p.updateSession(sid, { peakViewers: 5, totalLikes: 10, totalGiftUnits: 2.6 });
    p.updateSession(sid, { endedAt: 900, peakViewers: 7, totalLikes: 20, totalGiftUnits: 3 });
    const r1 = p.startConceptRun(sid, 'halay', 100);
    p.endConceptRun(r1, { endedAt: 500, likes: 100, giftUnits: 10, joins: 4, avgViewers: 3.5 });
    const r2 = p.startConceptRun(sid, 'halay', 500);
    p.endConceptRun(r2, { endedAt: 900, likes: 50, giftUnits: 0, joins: 1, avgViewers: 1.5 });
    p.recordVote(sid, 400, ['horon', 'fetih'], null, 2.4);
    expect(p.count('votes')).toBe(1);
    expect(p.conceptReport()).toEqual([{ concept_id: 'halay', runs: 2, likes: 150, gift_units: 10, joins: 5, avg_viewers: 2.5 }]);
  });

  it('dosyaya yazar ve yeniden açınca okur (WAL)', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'halay-db-'));
    try {
      const file = join(dir, 'alt', 'test.db');
      const a = await Persistence.open(file);
      a.flushPlayers([{ key: 'k', platform: 'mock', nick: 'n', points: 3, likes: 0, giftUnits: 0, follower: false, badges: [] }], 1, 'd');
      a.close();
      const b = await Persistence.open(file);
      expect(b.loadPlayer('k')?.total_points).toBe(3);
      b.close();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('GameCore + Persistence', () => {
  it('flush, oturum kaydı, concept_runs, ban kalıcılığı, geri gelen oyuncu', async () => {
    const p = await mem();
    const clock = new Clock();
    const { core } = await makeCore({ persistence: p, clock, concepts: [fakeConcept('alfa')] });
    const u = user('pp', 'Kalıcı');
    feed(core, chat(u, 'alfa'), like(u, 100), gift(u, 2, 10), { kind: 'follow', platform: 'mock', ts: 0, user: u });
    feed(core, { kind: 'viewers', platform: 'mock', ts: 0, count: 9 });
    core.tick(clock.advance(11_000)); // flushSeconds = 10
    expect(p.loadPlayer('mock:pp')).toMatchObject({ total_points: 1 + 10 + 40 + 15, total_likes: 100, follower: 1 });
    core.command('ban', { key: 'mock:zz', nick: 'Kötü' });
    await core.shutdown();
    expect(p.count('sessions')).toBe(1);
    expect(p.count('concept_runs')).toBe(1);
    expect(p.conceptReport()[0]).toMatchObject({ concept_id: 'alfa', likes: 100, gift_units: 10, joins: 1, avg_viewers: 9 });

    // ikinci yayın: ban yüklenir, oyuncunun eski puanı ve kurdelesi gelir, dünün kalp ustası onur turunda
    const clock2 = new Clock(clock.t + 86_400_000);
    const { core: core2 } = await makeCore({ persistence: p, clock: clock2, mut: (c) => (c.economy.rankBasis = 'total') });
    expect(core2.bus.isBanned('mock:zz')).toBe(true);
    expect(core2.snapshot().honor).toEqual(['Kalıcı']);
    feed(core2, like(u, 10));
    const back = core2.registry.get('mock:pp');
    expect(back?.storedPoints).toBe(66);
    expect(back?.follower).toBe(true);
    expect(core2.rankPoints(back!)).toBe(67);
    expect(core2.panelState().banned.map((b) => b.key)).toContain('mock:zz');
    expect(core2.panelState().heartMasters).toEqual([]);
    expect(dayKey(clock2.t)).not.toBe(dayKey(clock.t));
  });
});

describe('Persistence — ban nick güncellemesi', () => {
  it('var olan oyuncuyu yasaklarken nick güncellenir; boş nick eskisini korur', async () => {
    const p = await Persistence.open(':memory:');
    p.flushPlayers([{ key: 'mock:m1', platform: 'mock', nick: 'EskiNick', points: 1, likes: 0, giftUnits: 0, follower: false, badges: [] }], 1, 'd');
    p.setBanned('mock:m1', true, 'YeniNick', 'mock');
    expect(p.bannedPlayers()).toEqual([{ key: 'mock:m1', nick: 'YeniNick' }]);
    p.setBanned('mock:m1', false);
    p.setBanned('mock:m1', true);
    expect(p.bannedPlayers()).toEqual([{ key: 'mock:m1', nick: 'YeniNick' }]);
    expect(p.loadPlayer('mock:m1')?.total_points).toBe(1);
    p.close();
  });
});
