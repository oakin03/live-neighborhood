import { describe, expect, it } from 'vitest';
import { makeGenerator, parseArgs, runInProcess } from '../tools/mock-storm.js';

describe('mock-storm', () => {
  it('argümanlar (§16: --rate 200 --duration 600)', () => {
    expect(parseArgs(['--rate', '200', '--duration', '600'])).toMatchObject({ rate: 200, duration: 600, db: true, url: null });
    expect(parseArgs(['--no-db', '--users', '10', '--url', 'ws://x/ws', '--quiet'])).toMatchObject({ db: false, users: 10, url: 'ws://x/ws', quiet: true });
    expect(() => parseArgs(['--rate', '0'])).toThrow();
  });

  it('üretici beğeni ağırlıklı olay karışımı verir', () => {
    const gen = makeGenerator(50, 1);
    const kinds = new Map<string, number>();
    for (let i = 0; i < 2000; i++) {
      const e = gen();
      kinds.set(e.kind, (kinds.get(e.kind) ?? 0) + 1);
    }
    expect((kinds.get('like') ?? 0) / 2000).toBeGreaterThan(0.5);
    expect(kinds.has('gift')).toBe(true);
  });

  it('kısa süreç içi koşu: olaylar işlenir, metrikler üretilir', async () => {
    const r = await runInProcess({ rate: 300, duration: 3, users: 100, db: true, url: null, seed: 2, quiet: true });
    expect(r.processed).toBeGreaterThan(500);
    expect(r.tick.p50).toBeGreaterThanOrEqual(0);
    expect(r.snapshot.bytesAvg).toBeGreaterThan(100);
    expect(r.players).toBeGreaterThan(50);
    expect(r.heap.baseline).toBeGreaterThan(0);
  }, 20_000);
});
