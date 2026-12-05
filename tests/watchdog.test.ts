import { describe, expect, it } from 'vitest';
import { Backoff, parseArgs } from '../tools/watchdog.js';

describe('watchdog üstel bekleme', () => {
  it('1 → 2 → 4 … en fazla üst sınır', () => {
    const b = new Backoff({ initialMs: 1000, maxMs: 10_000, factor: 2, stableMs: 60_000 });
    expect([b.next(100), b.next(100), b.next(100), b.next(100), b.next(100), b.next(100)]).toEqual([1000, 2000, 4000, 8000, 10_000, 10_000]);
    expect(b.attempts).toBe(6);
  });

  it('kararlı çalışmadan sonra bekleme sıfırlanır', () => {
    const b = new Backoff({ initialMs: 500, maxMs: 60_000, factor: 3, stableMs: 60_000 });
    b.next(10);
    b.next(10);
    expect(b.next(10)).toBe(4500);
    expect(b.next(60_000)).toBe(500);
    expect(b.next(5)).toBe(1500);
    b.reset();
    expect(b.next(5)).toBe(500);
  });

  it('argümanlar', () => {
    expect(parseArgs([], {})).toEqual({ mock: false, build: true, port: null, healthEveryMs: 15_000, healthFailLimit: 3 });
    expect(parseArgs(['--mock', '--no-build', '--port', '3800', '--health-every', '1'], {})).toMatchObject({
      mock: true,
      build: false,
      port: 3800,
      healthEveryMs: 2000,
    });
    expect(parseArgs([], { HALAY_PORT: '4000' }).port).toBe(4000);
  });
});
