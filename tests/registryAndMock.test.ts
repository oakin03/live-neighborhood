import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MockAdapter } from '../src/adapters/MockAdapter.js';
import { discoverConcepts } from '../src/concepts/registry.js';
import { PROJECT_ROOT } from '../src/config/loadConfig.js';
import type { RawEvent } from '../src/types.js';
import { createLogger, setLogLevel, silentLogger } from '../src/util/log.js';
import { randomTurkishNick } from '../src/util/nickGen.js';
import { pick, poisson, seededRng, weightedIndex } from '../src/util/random.js';
import { testConfig } from './helpers.js';

describe('Konsept keşfi (registry)', () => {
  it('src/concepts altında sadece kararlaştırılan konseptler var (halay, kedi, canavar)', async () => {
    const m = await discoverConcepts(join(PROJECT_ROOT, 'src', 'concepts'));
    expect([...m.keys()]).toContain('halay');
    for (const k of m.keys()) expect(['halay', 'kedi', 'canavar', 'mac', 'guvercin', 'yilbasi', 'simitci', 'kurbaga', 'bostan']).toContain(k);
    expect(m.get('halay')?.displayName).toBe('Halay');
    expect(m.get('halay')?.cornerName).toBe('Meydan');
  });

  it('geçersiz / hatalı / _gizli klasörler atlanır, id uyuşmazlığı uyarılır', async () => {
    const d = mkdtempSync(join(tmpdir(), 'halay-reg-'));
    try {
      const mk = (name: string, body: string) => {
        mkdirSync(join(d, name));
        writeFileSync(join(d, name, 'index.mjs'), body);
      };
      mk('iyi', "export default { id: 'iyi', displayName: 'İyi', create: () => ({}) };");
      mk('farkli', "export default { id: 'baska', displayName: 'B', create: () => ({}) };");
      mk('gecersiz', 'export default { foo: 1 };');
      mk('bozuk', "throw new Error('patladı');");
      mk('_taslak', "export default { id: '_taslak', displayName: 'x', create: () => ({}) };");
      mkdirSync(join(d, 'bos'));
      writeFileSync(join(d, 'dosya.txt'), 'x');
      const logs: string[] = [];
      const log = { ...silentLogger, warn: (s: string) => void logs.push(s), error: (s: string) => void logs.push(s) };
      const m = await discoverConcepts(d, log);
      expect([...m.keys()].sort()).toEqual(['baska', 'iyi']);
      expect(logs.length).toBe(3);
      expect((await discoverConcepts(join(d, 'yok'))).size).toBe(0);
    } finally {
      rmSync(d, { recursive: true, force: true });
    }
  });
});

describe('MockAdapter', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  function mock() {
    const cfg = testConfig();
    const events: RawEvent[] = [];
    const m = new MockAdapter(cfg.app.mock, cfg.economy.giftTiers, { event: (e) => events.push(e), status: () => {} }, () => 'halay', seededRng(3));
    return { m, events, cfg };
  }

  it('panel butonları: katıl, beğeni (dağıtılmış), hediye serisi, takip, paylaşım, oy, takım', async () => {
    const { m, events } = mock();
    m.joinMany(10);
    expect(events.filter((e) => e.kind === 'chat' && e.text === 'halay')).toHaveLength(10);
    events.length = 0;
    m.like(1000, true);
    const likes = events.filter((e) => e.kind === 'like');
    expect(likes.reduce((a, e) => a + (e.kind === 'like' ? e.count : 0), 0)).toBe(1000);
    expect(likes.length).toBeGreaterThan(1);
    events.length = 0;
    m.gift(3, 4);
    await vi.advanceTimersByTimeAsync(2000);
    expect(events.map((e) => e.kind)).toEqual(['giftCombo', 'giftCombo', 'giftCombo', 'gift']);
    expect(events[3]).toMatchObject({ tier: 3, units: 400, repeat: 4 });
    events.length = 0;
    m.follow();
    m.share();
    m.votes(5, 3);
    m.teams(4, ['a', 'b']);
    expect(events.filter((e) => e.kind === 'chat' && /^[123]$/.test(e.text))).toHaveLength(5);
    expect(events.filter((e) => e.kind === 'chat' && /^[ab]$/.test(e.text))).toHaveLength(4);
  });

  it('otomatik üretim ve kopma simülasyonu', async () => {
    const { m, events } = mock();
    await m.start();
    expect(m.status().state).toBe('connected');
    await vi.advanceTimersByTimeAsync(10_000);
    expect(events.length).toBeGreaterThan(20);
    expect(events.some((e) => e.kind === 'viewers')).toBe(true);
    m.simulateDisconnect(1000);
    expect(m.status().state).toBe('reconnecting');
    await vi.advanceTimersByTimeAsync(1000);
    expect(m.status().state).toBe('connected');
    m.auto = false;
    events.length = 0;
    await vi.advanceTimersByTimeAsync(5000);
    expect(events).toHaveLength(0);
    await m.stop();
    expect(m.status().state).toBe('idle');
  });

  it('kullanıcı havuzu sınırı', () => {
    const { m, cfg } = mock();
    for (let i = 0; i < cfg.app.mock.maxMockUsers + 50; i++) m.newUser();
    const ids = new Set<string>();
    for (let i = 0; i < 2000; i++) ids.add(m.randomUser().id);
    expect(ids.size).toBeLessThanOrEqual(cfg.app.mock.maxMockUsers);
  });
});

describe('util', () => {
  it('rastgele yardımcılar', () => {
    const r = seededRng(1);
    const r2 = seededRng(1);
    expect(r()).toBe(r2());
    expect(() => pick([], r)).toThrow();
    expect(weightedIndex([0, 0, 0], r)).toBeLessThan(3);
    expect(weightedIndex([0, 5, 0], r)).toBe(1);
    expect(poisson(0, 1, r)).toBe(0);
    let s = 0;
    for (let i = 0; i < 2000; i++) s += poisson(2, 1, r);
    expect(s / 2000).toBeGreaterThan(1.7);
    expect(s / 2000).toBeLessThan(2.3);
    expect(poisson(100, 1, r)).toBeGreaterThan(80);
    expect(randomTurkishNick(r).length).toBeGreaterThan(2);
  });

  it('logger seviyeleri', () => {
    const spy = vi.spyOn(console, 'log').mockImplementation(() => {});
    const w = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const e = vi.spyOn(console, 'error').mockImplementation(() => {});
    const log = createLogger('t').child('c');
    setLogLevel('warn');
    log.info('gizli');
    log.debug('gizli');
    log.warn('görünür');
    log.error('hata');
    expect(spy).not.toHaveBeenCalled();
    expect(w.mock.calls[0]?.[0]).toContain('[t:c] görünür');
    expect(e).toHaveBeenCalledTimes(1);
    setLogLevel('info');
    log.info('bilgi');
    expect(spy).toHaveBeenCalledTimes(1);
    silentLogger.child('x').info('x');
    spy.mockRestore();
    w.mockRestore();
    e.mockRestore();
  });
});
