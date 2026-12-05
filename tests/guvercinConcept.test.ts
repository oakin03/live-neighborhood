import { describe, expect, it } from 'vitest';
import guvercin from '../src/concepts/guvercin/index.js';
import { GuvercinConcept, memoryStore } from '../src/concepts/guvercin/GuvercinConcept.js';
import {
  BREEDS,
  CYCLE_FORMATIONS,
  F_FANCY,
  F_GOLD,
  F_SOLO,
  F_YEM,
  FORMATIONS,
  breedFor,
  formationForGoal,
  formationPoint,
  isTaklaCommand,
  ringFor,
  type GuvercinSceneState,
} from '../src/concepts/guvercin/shared.js';
import data from '../src/concepts/guvercin/guvercin.json' with { type: 'json' };
import type { ConceptContext, ConceptStore } from '../src/concepts/Concept.js';
import type { Player } from '../src/core/PlayerRegistry.js';
import type { Effect } from '../src/shared/protocol.js';

/** Güvercinlik sunucu tarafı — sahte ConceptContext + bellek içi kalıcı depo. */

function mkPlayer(key: string, nick: string, o: Partial<Player> = {}): Player {
  return {
    key,
    platform: 'tiktok',
    nick,
    joined: true,
    joinedAt: 0,
    joinPointsGiven: true,
    sessionPoints: 0,
    storedPoints: 0,
    sessionLikes: 0,
    sessionGiftUnits: 0,
    likeRemainder: 0,
    energy: 0,
    lastLikeAt: 0,
    lastGiftAt: 0,
    lastGiftTier: 0,
    lastActiveAt: 0,
    specialUntil: 0,
    glowUntil: 0,
    follower: false,
    member: false,
    badges: new Set(),
    team: null,
    onStage: true,
    stageSince: 0,
    window: [],
    dirty: { points: 0, likes: 0, giftUnits: 0, flags: false },
    ...o,
  };
}

async function setup(o: { store?: ConceptStore; bootId?: string; players?: Player[] } = {}) {
  const env = { t: 1_000_000 };
  const store = o.store ?? memoryStore();
  const players = new Map((o.players ?? []).map((p) => [p.key, p]));
  const effects: Effect[] = [];
  const announces: string[] = [];
  const locks: { key: string; ms: number }[] = [];
  const ctx: ConceptContext = {
    store,
    mahalle: () => ({ name: 'Bizim Mahalle' }) as unknown as ReturnType<ConceptContext['mahalle']>,
    options: {},
    log: {
      info() {},
      warn() {},
      error() {},
      debug() {},
      child() {
        return this;
      },
    } as unknown as ConceptContext['log'],
    now: () => env.t,
    effect: (e) => void effects.push(e),
    announce: (s) => void announces.push(s),
    lockLead: (key, ms) => void locks.push({ key, ms }),
    stage: () => [...players.values()].filter((p) => p.onStage),
    player: (k) => players.get(k),
  };
  const c = new GuvercinConcept({ bootId: o.bootId ?? 'boot1' });
  await c.setup(ctx);
  const tick = (ms = 300) => {
    env.t += ms;
    return c.tick(ms) as unknown as GuvercinSceneState;
  };
  const add = (p: Player) => {
    players.set(p.key, p);
    c.onJoin(p);
  };
  return { c, ctx, store, env, effects, announces, locks, tick, add, players };
}

const bird = (s: GuvercinSceneState, k: string) => s.birds.find((b) => b[0] === k);

describe('Güvercinlik — modül ve kurallar', () => {
  it('modül keşfi: id, köşe adı, katılım kelimelerinde rakam yok', () => {
    expect(guvercin.id).toBe('guvercin');
    expect(guvercin.cornerName).toBe('Güvercinlik');
    const c = guvercin.create();
    expect(c.joinKeywords).toEqual(expect.arrayContaining(['güvercin', 'guvercin', 'kuş', 'yem']));
    for (const k of c.joinKeywords) expect(k).not.toMatch(/\d/);
    for (const k of data.joinKeywords) expect(k).not.toMatch(/\d/);
  });

  it('lider adı HUD rozetine sığar (≤ 16), hediye efsanesi sabit 5 kademe, CTA uyumlu', async () => {
    const { c } = await setup();
    expect(c.leadRoleName.length).toBeLessThanOrEqual(16);
    expect(c.giftLegend).toHaveLength(5);
    expect(c.giftLegend[0]).toMatch(/^K1 /);
    expect(c.giftLegend[4]).toContain('Güvercin Ağası');
    for (const t of [...c.ctaTexts, ...c.giftLegend, ...Object.values(data.texts)])
      expect(t.toLocaleLowerCase('tr')).not.toMatch(/kazan|şans|çekiliş|hediye at/);
    expect(c.ctaTexts).toContain('❤️ Ekrana dokun → güvercinlere yem!');
  });

  it('görünüm deterministik: aynı anahtar → aynı cins/halka; farklı anahtarlar çeşitli', () => {
    expect(breedFor('tiktok:ali')).toBe(breedFor('tiktok:ali'));
    expect(ringFor('tiktok:ali')).toBe(ringFor('tiktok:ali'));
    const seen = new Set<number>();
    for (let i = 0; i < 300; i++) seen.add(breedFor(`tiktok:u${i}`, data.breeds.weights));
    expect(seen.size).toBe(BREEDS.length);
  });

  it('düzen noktaları sonlu ve yaklaşık birim alanda; düzenler hedeflerle döner (kalp hariç)', () => {
    for (let f = 0; f < FORMATIONS.length; f++)
      for (let i = 0; i < 40; i++) {
        const p = formationPoint(f, i, 40, 3.7);
        expect(Number.isFinite(p.x) && Number.isFinite(p.y)).toBe(true);
        expect(Math.abs(p.x)).toBeLessThan(1.6);
        expect(Math.abs(p.y)).toBeLessThan(1.6);
      }
    const seq = [0, 1, 2, 3, 4, 5, 6].map(formationForGoal);
    expect(seq).toEqual([0, 1, 2, 3, 4, 0, 1]);
    expect(seq.every((x) => x < CYCLE_FORMATIONS)).toBe(true);
    expect(FORMATIONS[CYCLE_FORMATIONS]).toBe('kalp');
  });

  it('"takla" komutu tanınır, serbest metin tanınmaz', () => {
    expect(isTaklaCommand('takla')).toBe(true);
    expect(isTaklaCommand('Takla at')).toBe(true);
    expect(isTaklaCommand('taklaaa')).toBe(true);
    expect(isTaklaCommand('takla atmayı seviyorum')).toBe(false);
    expect(isTaklaCommand('merhaba')).toBe(false);
  });
});

describe('Güvercinlik — kalıcılık', () => {
  it('güvercin kaydı kalıcı: yeni yayında aynı cins/halka + "hatırladı" efekti', async () => {
    const store = memoryStore();
    const a = await setup({ store, bootId: 'b1' });
    const p = mkPlayer('tiktok:ayse', 'Ayşe');
    a.add(p);
    a.c.onGift(p, 3, 100);
    a.c.onFollow(p);
    a.tick(5000);
    await a.c.teardown();
    const rec = store.getPlayer<{ b: number; r: number; fx?: 1; gr?: 1; j: number }>('tiktok:ayse');
    expect(rec?.fx).toBe(1);
    expect(rec?.gr).toBe(1);
    expect(rec?.b).toBe(breedFor('tiktok:ayse', data.breeds.weights));
    const b = await setup({ store, bootId: 'b2', players: [] });
    b.add(mkPlayer('tiktok:ayse', 'Ayşe'));
    expect(b.effects.some((e) => e.name === 'guvercinHatirla')).toBe(true);
    const s = b.tick();
    const v = bird(s, 'tiktok:ayse');
    expect(v?.[1]).toBe(rec?.b);
    expect((v?.[3] ?? 0) & F_FANCY).toBe(F_FANCY);
    expect((v?.[3] ?? 0) & F_GOLD).toBe(F_GOLD);
    expect(b.c.record('tiktok:ayse')?.j).toBe(2);
  });

  it('kişisel beğeniler kaydedilir, aynı açılışta çift sayılmaz', async () => {
    const store = memoryStore();
    const p = mkPlayer('tiktok:can', 'Can');
    const a = await setup({ store, bootId: 'x', players: [p] });
    a.c.onJoin(p);
    p.sessionLikes = 40;
    a.tick(1100);
    await a.c.teardown();
    const b = await setup({ store, bootId: 'x', players: [p] });
    b.c.onJoin(p);
    p.sessionLikes = 50;
    b.tick(1100);
    expect(b.c.record('tiktok:can')?.lk).toBe(50);
  });

  it('hedefler: süsler sırayla açılır ve kalıcı; düzen sayacı yayınlar arası sürer', async () => {
    const store = memoryStore();
    const a = await setup({ store });
    a.c.onLikeGoal(0);
    a.c.onLikeGoal(1);
    let s = a.tick();
    expect(s.upgrades).toEqual([data.upgrades[0]?.id, data.upgrades[1]?.id]);
    expect(s.mode).toBe('fly');
    expect(s.form).toBe(1);
    expect(a.effects.filter((e) => e.name === 'guvercinGoal')).toHaveLength(2);
    expect(a.effects.filter((e) => e.name === 'guvercinFormation').map((e) => e.data?.form)).toEqual([0, 1]);
    expect(a.effects.some((e) => e.name === 'goal')).toBe(true);
    await a.c.teardown();
    const b = await setup({ store });
    s = b.tick();
    expect(s.upgrades).toHaveLength(2);
    b.c.onLikeGoal(2);
    s = b.tick();
    expect(s.form).toBe(2);
    expect(store.get<string[]>('upgrades')).toHaveLength(3);
    // gösteri bitince sürü konar
    s = b.tick(data.flight.goalShowSeconds * 1000 + 100);
    expect(s.mode).toBe('perch');
  });

  it('bütün süsler açılınca şenlik duyurusu, liste taşmaz', async () => {
    const a = await setup();
    for (let i = 0; i < data.upgrades.length + 2; i++) a.c.onLikeGoal(i);
    const s = a.tick();
    expect(s.upgrades).toHaveLength(data.upgrades.length);
    expect(s.next).toBeNull();
    expect(a.announces.at(-1)).toBe(data.texts.allDone);
  });
});

describe('Güvercinlik — beğeni ve uçuş', () => {
  it('beğeni hızı eşiği: havalanır, düşünce gecikmeyle konar; yağmur = büyük uçuş', async () => {
    const a = await setup();
    a.c.onLikeBurst(0, 2);
    expect(a.tick().mode).toBe('perch');
    a.c.onLikeBurst(100, data.flight.takeoffAtLikesPerSec + 1);
    let s = a.tick();
    expect(s.mode).toBe('fly');
    expect(s.appetite).toBe(1);
    expect(a.effects.some((e) => e.name === 'guvercinFormation' && e.data?.reason === 'likes')).toBe(true);
    a.c.onLikeBurst(100, 0);
    s = a.tick(500);
    expect(s.mode).toBe('fly');
    s = a.tick(Math.max(data.flight.landAfterMs, data.flight.minFlyMs) + 100);
    expect(s.mode).toBe('perch');
    a.c.onRainChange(true);
    expect(a.tick().mode).toBe('swirl');
    expect(a.effects.some((e) => e.name === 'guvercinBuyukUcus')).toBe(true);
    a.c.onRainChange(false);
    expect(a.tick().mode).toBe('perch');
  });
});

describe('Güvercinlik — hediyeler (sabit etkiler)', () => {
  it('K1 yem · K2 taklacı · K3 kuyruk · K4 kalp · K5 ağa', async () => {
    const p = mkPlayer('tiktok:veli', 'Veli');
    const a = await setup({ players: [p] });
    a.c.onJoin(p);
    a.c.onGift(p, 1, 1);
    let s = a.tick();
    expect((bird(s, p.key)?.[3] ?? 0) & F_YEM).toBe(F_YEM);
    a.c.onGift(p, 2, 10);
    s = a.tick();
    expect(s.solo).toEqual([expect.objectContaining({ k: p.key, b: 1 })]);
    expect((bird(s, p.key)?.[3] ?? 0) & F_SOLO).toBe(F_SOLO);
    a.c.onGift(p, 3, 100);
    s = a.tick();
    expect((bird(s, p.key)?.[3] ?? 0) & F_FANCY).toBe(F_FANCY);
    a.c.onGift(p, 4, 1000);
    s = a.tick();
    expect(s.show?.n).toBe('Veli');
    expect(s.mode).toBe('fly');
    expect(FORMATIONS[s.form]).toBe('kalp');
    a.c.onGift(p, 5, 10000);
    expect(a.locks).toEqual([{ key: p.key, ms: data.gifts['5'].seconds * 1000 }]);
    const names = a.effects.map((e) => e.name);
    for (const n of ['guvercinYem', 'guvercinTakla', 'guvercinTuy', 'guvercinSuru', 'guvercinAga']) expect(names).toContain(n);
    // süreler dolunca etkiler biter
    s = a.tick(30_000);
    expect(s.show).toBeNull();
    expect(s.solo).toEqual([]);
    expect((bird(s, p.key)?.[3] ?? 0) & F_YEM).toBe(0);
    expect((bird(s, p.key)?.[3] ?? 0) & F_FANCY).toBe(F_FANCY); // K3 kalıcı
  });

  it('"takla" sohbet komutu bekleme süreli; paylaşım misafir getirir; takip altın halka', async () => {
    const p = mkPlayer('tiktok:zeyno', 'Zeyno');
    const a = await setup({ players: [p] });
    a.c.onJoin(p);
    a.c.onChat(p, 'takla');
    a.c.onChat(p, 'takla');
    expect(a.effects.filter((e) => e.name === 'guvercinTakla')).toHaveLength(1);
    let s = a.tick();
    expect(s.solo[0]?.b).toBe(0);
    a.tick(data.takla.cooldownSeconds * 1000 + 10);
    a.c.onChat(p, 'takla at');
    expect(a.effects.filter((e) => e.name === 'guvercinTakla')).toHaveLength(2);
    a.c.onShare(p);
    s = a.tick();
    expect(s.guests).toHaveLength(data.share.guestCount);
    a.c.onFollow(p);
    s = a.tick();
    expect((bird(s, p.key)?.[3] ?? 0) & F_GOLD).toBe(F_GOLD);
    expect(a.effects.some((e) => e.name === 'guvercinHalka')).toBe(true);
  });

  it('sahne durumu küçük (60 güvercin < 6 KB)', async () => {
    const players = Array.from({ length: 60 }, (_, i) => mkPlayer(`tiktok:kullanici_${i}`, `Kullanıcı ${i}`));
    const a = await setup({ players });
    for (const p of players) a.c.onJoin(p);
    for (const p of players.slice(0, 4)) a.c.onGift(p, 2, 10);
    const s = a.tick();
    expect(s.birds).toHaveLength(60);
    expect(JSON.stringify(s).length).toBeLessThan(6000);
  });
});
