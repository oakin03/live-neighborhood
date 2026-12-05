import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { ConceptContext } from '../src/concepts/Concept.js';
import { Persistence } from '../src/core/Persistence.js';
import { TOTAL_KEY, levelFor } from '../src/core/Mahalle.js';
import type { Effect } from '../src/shared/protocol.js';
import { Clock, chat, fakeConcept, feed, like, makeCore, testConfig, user } from './helpers.js';

const dirs: string[] = [];
const open: Persistence[] = [];
afterEach(() => {
  for (const p of open.splice(0)) p.close();
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});
async function fileDb(file?: string): Promise<{ p: Persistence; file: string }> {
  let f = file;
  if (!f) {
    const d = mkdtempSync(join(tmpdir(), 'halay-mahalle-'));
    dirs.push(d);
    f = join(d, 'm.db');
  }
  const p = await Persistence.open(f);
  open.push(p);
  return { p, file: f };
}
function close(p: Persistence): void {
  p.close();
  open.splice(open.indexOf(p), 1);
}

/** Mahalle eşikleri küçük tutulur (testte binlerce beğeni yerine). */
const LEVELS = [
  { name: 'Yeni Sokak', likes: 0 },
  { name: 'Komşular', likes: 100 },
  { name: 'Canlı Mahalle', likes: 300 },
  { name: 'Efsane Mahalle', likes: 1000 },
];

const halay = () => fakeConcept('halay', 'Halay', { cornerName: 'Meydan', joinKeywords: ['halay', '1'] });
const kedi = () => fakeConcept('kedi', 'Kedi', { joinKeywords: ['kedi', 'miyav'] });

describe('Mahalle — seviye', () => {
  it('levelFor: eşikler, son seviyede levelTo = null', () => {
    expect(levelFor(0, LEVELS)).toEqual({ level: 1, name: 'Yeni Sokak', from: 0, to: 100 });
    expect(levelFor(99, LEVELS).level).toBe(1);
    expect(levelFor(100, LEVELS)).toEqual({ level: 2, name: 'Komşular', from: 100, to: 300 });
    expect(levelFor(5000, LEVELS)).toEqual({ level: 4, name: 'Efsane Mahalle', from: 1000, to: null });
  });

  it('depodaki mahalle.json: ~8 seviye, artan eşik', () => {
    const c = testConfig().mahalle;
    expect(c.levels.length).toBeGreaterThanOrEqual(6);
    expect(c.name).toBe('Bizim Mahalle');
    for (let i = 1; i < c.levels.length; i++) expect(c.levels[i]!.likes).toBeGreaterThan(c.levels[i - 1]!.likes);
  });

  it('beğeni (kişisel + YouTube anonim) seviye atlatır → mahalleLevel efekti + duyuru', async () => {
    const { core, clock } = await makeCore({ concepts: [halay(), kedi()], mut: (c) => (c.mahalle.levels = LEVELS) });
    const effects: Effect[] = [];
    core.onEffect((e) => effects.push(e));
    expect(core.snapshot().mahalle).toMatchObject({ name: 'Bizim Mahalle', level: 1, levelName: 'Yeni Sokak', totalLikes: 0, levelFrom: 0, levelTo: 100 });
    feed(core, like(user(), 60));
    core.tick(clock.advance(50));
    expect(effects.some((e) => e.name === 'mahalleLevel')).toBe(false);
    feed(core, like(undefined, 50)); // YouTube anonim beğeni de sayılır
    core.tick(clock.advance(50));
    const lv = effects.filter((e) => e.name === 'mahalleLevel');
    expect(lv).toHaveLength(1);
    expect(lv[0]?.data).toMatchObject({ level: 2, levelName: 'Komşular' });
    expect(effects.some((e) => e.name === 'announce' && e.text === '🏘️ Mahalle seviye atladı: Komşular!')).toBe(true);
    expect(core.snapshot().mahalle).toMatchObject({ level: 2, totalLikes: 110, levelFrom: 100, levelTo: 300 });
    // tek seferde iki seviye atlanırsa tek efekt, son seviye
    feed(core, like(undefined, 2000));
    core.tick(clock.advance(50));
    expect(effects.filter((e) => e.name === 'mahalleLevel').at(-1)?.data).toMatchObject({ level: 4 });
    expect(core.snapshot().mahalle?.levelTo).toBeNull();
    // panel günlüğünde görünür
    expect(core.panelState().log.some((l) => l.kind === 'mahalleLevel')).toBe(true);
    expect(core.panelState().mahalle?.level).toBe(4);
  });

  it('platform toplam senkronu: taban sayılmaz, yeniden bağlanma çift saymaz', async () => {
    const { core, clock } = await makeCore({ mut: (c) => (c.mahalle.levels = LEVELS) });
    // sunucu yayın ortasında açıldı: platform 5000 diyor (önceden sayılmış olabilir) → mahalleye eklenmez
    feed(core, like(user(), 10, 5000));
    core.tick(clock.advance(50));
    expect(core.likes.total).toBe(5000);
    expect(core.snapshot().mahalle?.totalLikes).toBe(10);
    // kaçırılan paketler (5000 → 5050): +40 kaçırılan + 10 paket
    feed(core, like(user(), 10, 5060));
    core.tick(clock.advance(50));
    expect(core.snapshot().mahalle?.totalLikes).toBe(70);
    // yeniden bağlanma: aynı toplam tekrar bildirilir → değişmez
    feed(core, like(undefined, 0, 5060));
    feed(core, like(undefined, 0, 5000));
    core.tick(clock.advance(50));
    expect(core.snapshot().mahalle?.totalLikes).toBe(70);
  });

  it('kalıcı: toplam yayınlar arası saklanır, açılışta seviye-atlama efekti tekrar edilmez', async () => {
    const { p, file } = await fileDb();
    const clock = new Clock();
    const a = await makeCore({ persistence: p, clock, mut: (c) => (c.mahalle.levels = LEVELS) });
    feed(a.core, like(undefined, 150));
    a.core.tick(clock.advance(50));
    await a.core.shutdown();
    expect(p.getAppState(TOTAL_KEY)).toBe('150');
    close(p);

    const { p: p2 } = await fileDb(file);
    const effects: Effect[] = [];
    const b = await makeCore({ persistence: p2, clock, mut: (c) => (c.mahalle.levels = LEVELS) });
    b.core.onEffect((e) => effects.push(e));
    expect(b.core.snapshot().mahalle).toMatchObject({ level: 2, totalLikes: 150 });
    feed(b.core, like(undefined, 100));
    b.core.tick(clock.advance(b.cfg.app.persistence.flushSeconds * 1000 + 1));
    expect(effects.filter((e) => e.name === 'mahalleLevel')).toHaveLength(0);
    expect(p2.getAppState(TOTAL_KEY)).toBe('250'); // flush döngüsüyle yazıldı
    feed(b.core, like(undefined, 60));
    b.core.tick(clock.advance(50));
    expect(effects.filter((e) => e.name === 'mahalleLevel')).toHaveLength(1);
  });

  it('köşeler: config adı → konseptin cornerName → displayName; aktif işareti; yedek konum', async () => {
    let ctx: ConceptContext | null = null;
    const mods = [
      fakeConcept('halay', 'Halay', { cornerName: 'Köy Meydanı', onSetup: (c) => (ctx = c) }),
      fakeConcept('kedi', 'Kedi'),
      fakeConcept('gamma', 'Gama'),
    ];
    mods[2]!.cornerName = 'Gama Çıkmazı';
    const { core } = await makeCore({
      concepts: [...mods, fakeConcept('delta', 'Delta')],
      mut: (c) => {
        c.mahalle.corners = { halay: { x: 0.5, y: 0.4, color: '#ff0000' }, kedi: { name: 'Kedi Sokağı', x: 0.2, y: 0.7, color: '#00ff00' } };
      },
    });
    const m = core.snapshot().mahalle!;
    expect(m.corners.map((c) => [c.id, c.name, c.active])).toEqual([
      ['halay', 'Köy Meydanı', true],
      ['kedi', 'Kedi Sokağı', false],
      ['gamma', 'Gama Çıkmazı', false],
      ['delta', 'Delta', false],
    ]);
    expect(m.corners[1]).toMatchObject({ x: 0.2, y: 0.7, color: '#00ff00' });
    for (const c of m.corners) {
      expect(c.x).toBeGreaterThanOrEqual(0);
      expect(c.x).toBeLessThanOrEqual(1);
      expect(c.color).toMatch(/^#[0-9a-f]{6}$/i);
    }
    expect((ctx as unknown as ConceptContext).mahalle()?.corners).toHaveLength(4);
  });

  it('mahalle kapalı: snapshot.mahalle yok, ctx.mahalle() null', async () => {
    let ctx: ConceptContext | null = null;
    const { core } = await makeCore({ concepts: [fakeConcept('alfa', 'A', { onSetup: (c) => (ctx = c) })], mut: (c) => (c.mahalle.enabled = false) });
    feed(core, like(undefined, 10_000_000));
    core.tick();
    expect(core.snapshot().mahalle).toBeUndefined();
    expect((ctx as unknown as ConceptContext).mahalle()).toBeNull();
  });
});

describe('Mahalle — iki köşe arasında oylama (yorum kuralları)', () => {
  async function twoCorners() {
    const mods = [halay(), kedi()];
    const r = await makeCore({ concepts: mods, mut: (c) => (c.economy.duel.enabled = false) });
    return { ...r, h: mods[0]!, k: mods[1]! };
  }
  async function settle(core: Awaited<ReturnType<typeof makeCore>>['core'], clock: Clock) {
    for (let i = 0; i < 12; i++) {
      core.tick(clock.advance(1000));
      await new Promise((r) => setTimeout(r, 0));
    }
  }

  it('oylama yokken "1" halaya katılım; oylamada çıplak rakam oy (katılım değil)', async () => {
    const { core, clock, h } = await twoCorners();
    expect(core.votes.phase).toBe('idle'); // 2 konsept → oylama açık
    const a = user('a1');
    feed(core, chat(a, '1'));
    expect(h.calls.joins).toEqual(['mock:a1']);

    expect(core.command('vote.start')).toBe(true);
    expect(core.snapshot().vote?.candidates.map((c) => [c.id, c.name])).toEqual([['kedi', 'Kedi']]);
    const b = user('b1');
    feed(core, chat(b, '1')); // oy → kedi
    feed(core, chat(user('b2'), '2')); // aralık dışı çıplak rakam: tüketilir, katılım değil
    feed(core, chat(user('b3'), '1️⃣'));
    expect(h.calls.joins).toEqual(['mock:a1']);
    expect(core.votes.tallies().chat).toEqual([2]);
    // köşe adı / konsept adı ile oy (aksan duyarsız)
    feed(core, chat(user('b4'), 'kedi sokagi'));
    feed(core, chat(user('b5'), 'Kedi Sokağı!'));
    feed(core, chat(user('b6'), 'kedi'));
    expect(core.votes.tallies().chat).toEqual([5]);
    // aktif köşenin adı oy değil, katılım komutu olarak çalışır
    feed(core, chat(user('b7'), 'halay'));
    expect(h.calls.joins).toContain('mock:b7');
    expect(core.votes.tallies().chat).toEqual([5]);

    // kazanan → geçiş → kedi aktif; harita köşesi aktif değişir
    core.tick(clock.advance(61_000));
    expect(core.votes.winner).toBe('kedi');
    core.tick(clock.advance(7000));
    await settle(core, clock);
    expect(core.concepts.active?.id).toBe('kedi');
    expect(core.snapshot().mahalle?.corners.find((c) => c.active)?.id).toBe('kedi');

    // şimdi aday halay: "meydan" (köşe adı) ve "halay" oy sayılır
    expect(core.command('vote.start')).toBe(true);
    expect(core.snapshot().vote?.candidates.map((c) => c.id)).toEqual(['halay']);
    feed(core, chat(user('c1'), 'meydan'), chat(user('c2'), 'halay'), chat(user('c3'), '1'));
    expect(core.votes.tallies().chat).toEqual([3]);
  });
});

describe('Bozuk / eksik konsept', () => {
  it('açık ama yüklenmemiş konsept atlanır: oylama < 2 konseptle kapalı', async () => {
    const { core } = await makeCore({
      concepts: [halay()],
      mut: (c) => {
        c.concepts.enabled = ['halay', 'kedi'];
      },
    });
    expect(core.concepts.enabledIds(0)).toEqual(['halay']);
    expect(core.votes.phase).toBe('disabled');
    expect(core.command('vote.start')).toBe(false);
    expect(core.command('concept.switch', { id: 'kedi' })).toBe(false);
    expect(core.snapshot().mahalle?.corners.map((c) => c.id)).toEqual(['halay']);
  });

  it('kurulumu patlayan konsept: geçişte eskiye dönülür, bozuk işaretlenir, oylama kapanır', async () => {
    const broken = fakeConcept('kedi', 'Kedi', { failSetup: true });
    const { core, clock } = await makeCore({ concepts: [halay(), broken], mut: (c) => (c.economy.duel.enabled = false) });
    expect(core.votes.phase).toBe('idle');
    expect(core.command('concept.switch', { id: 'kedi' })).toBe(true);
    for (let i = 0; i < 12; i++) {
      core.tick(clock.advance(1000));
      await new Promise((r) => setTimeout(r, 0));
    }
    expect(core.concepts.active?.id).toBe('halay');
    expect(core.concepts.broken.has('kedi')).toBe(true);
    expect(core.concepts.enabledIds(clock.t)).toEqual(['halay']);
    core.tick(clock.advance(100));
    expect(core.votes.phase).toBe('disabled');
    expect(core.panelState().concept.broken).toEqual(['kedi']);
  });

  it('başlangıç konsepti bozuksa diğer açık konseptle başlanır', async () => {
    const broken = fakeConcept('halay', 'Halay', { failSetup: true });
    const { core } = await makeCore({ concepts: [broken, kedi()] });
    expect(core.concepts.active?.id).toBe('kedi');
  });
});

describe('Oylama aralığı — operatör ayarı kalıcı (app_state)', () => {
  const two = () => [fakeConcept('alfa', 'A'), fakeConcept('beta', 'B')];

  it('vote.setInterval canlı uygulanır, panelde görünür, yeniden açılışta yeni varsayılan olur', async () => {
    const { p, file } = await fileDb();
    const clock = new Clock();
    const a = await makeCore({ concepts: two(), persistence: p, clock });
    const t0 = clock.now();
    expect(a.core.panelState().vote).toMatchObject({ intervalMinutes: 10, autoRotate: true });
    clock.advance(2 * 60_000);
    expect(a.core.command('vote.setInterval', { minutes: 25 })).toBe(true);
    const pv = a.core.panelState().vote;
    expect(pv.intervalMinutes).toBe(25);
    expect(pv.nextVoteAt).toBe(a.core.votes.cornerStartedAt + 25 * 60_000);
    expect(a.core.votes.cornerStartedAt).toBeLessThanOrEqual(t0);
    // geçersiz değerler reddedilir, kayıt değişmez
    expect(a.core.command('vote.setInterval', { minutes: 0 })).toBe(false);
    expect(a.core.command('vote.setInterval', { minutes: 500 })).toBe(false);
    expect(a.core.command('vote.setInterval', { minutes: 'abc' })).toBe(false);
    expect(p.getAppState('vote.intervalMinutes')).toBe('25');
    expect(a.core.command('vote.autoRotate', { on: false })).toBe(true);
    await a.core.shutdown();
    close(p);

    const { p: p2 } = await fileDb(file);
    const b = await makeCore({ concepts: two(), persistence: p2, clock });
    expect(b.core.votes.intervalMinutes).toBe(25);
    expect(b.core.votes.nextVoteAt).toBe(clock.now() + 25 * 60_000);
    expect(b.core.panelState().vote).toMatchObject({ intervalMinutes: 25, autoRotate: false });
    // tek köşede kal: süre dolsa da oylama açılmaz
    b.core.tick(clock.advance(30 * 60_000));
    expect(b.core.votes.phase).toBe('idle');
    b.core.command('vote.autoRotate', { on: true });
    expect(p2.getAppState('vote.autoRotate')).toBe('1');
  });

  it('kayıt yoksa config varsayılanı (10 dk) kullanılır', async () => {
    const { p } = await fileDb();
    const { core } = await makeCore({ concepts: two(), persistence: p });
    expect(core.votes.intervalMinutes).toBe(10);
    expect(p.getAppState('vote.intervalMinutes')).toBeUndefined();
  });
});
