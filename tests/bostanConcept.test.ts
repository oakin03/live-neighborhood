import { describe, expect, it } from 'vitest';
import bostan from '../src/concepts/bostan/index.js';
import { BostanConcept, memoryStore } from '../src/concepts/bostan/BostanConcept.js';
import {
  CROPS,
  F_BADGE,
  F_SPECIAL,
  F_WET,
  cropFor,
  isSulaCommand,
  specialFor,
  stageFor,
  stagePct,
  type BostanSceneState,
} from '../src/concepts/bostan/shared.js';
import data from '../src/concepts/bostan/bostan.json' with { type: 'json' };
import type { ConceptContext, ConceptStore } from '../src/concepts/Concept.js';
import type { Player } from '../src/core/PlayerRegistry.js';
import type { Effect } from '../src/shared/protocol.js';

/** Mahalle Bostanı sunucu tarafı — sahte ConceptContext + bellek içi kalıcı depo. */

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

async function setup(o: { store?: ConceptStore; bootId?: string; players?: Player[]; options?: Record<string, unknown> } = {}) {
  const env = { t: 1_000_000 };
  const store = o.store ?? memoryStore();
  const players = new Map((o.players ?? []).map((p) => [p.key, p]));
  const effects: Effect[] = [];
  const announces: string[] = [];
  const locks: { key: string; ms: number }[] = [];
  const ctx: ConceptContext = {
    store,
    mahalle: () => ({ name: 'Bizim Mahalle' }) as unknown as ReturnType<ConceptContext['mahalle']>,
    options: o.options ?? {},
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
  const c = new BostanConcept({ bootId: o.bootId ?? 'boot1' });
  await c.setup(ctx);
  const tick = (ms = 300) => {
    env.t += ms;
    return c.tick(ms) as unknown as BostanSceneState;
  };
  const add = (p: Player) => {
    players.set(p.key, p);
    c.onJoin(p);
  };
  return { c, ctx, store, env, effects, announces, locks, tick, add, players };
}

const plant = (s: BostanSceneState, k: string) => s.plants.find((p) => p[0] === k);

describe('Bostan — modül ve kurallar', () => {
  it('modül keşfi: id, köşe adı, katılım kelimelerinde rakam yok, "sula" katılım kelimesi değil', () => {
    expect(bostan.id).toBe('bostan');
    expect(bostan.cornerName).toBe('Mahalle Bostanı');
    const c = bostan.create();
    expect(c.joinKeywords).toEqual(expect.arrayContaining(['bostan', 'bahçe', 'fide', 'çiçek']));
    expect(c.joinKeywords).not.toContain('sula');
    for (const k of c.joinKeywords) expect(k).not.toMatch(/\d/);
  });

  it('lider adı ≤ 14, hediye efsanesi sabit 5 kademe, yasak sözcük yok', async () => {
    const { c } = await setup();
    expect(c.leadRoleName).toBe('Bostan Ağası');
    expect(c.leadRoleName.length).toBeLessThanOrEqual(14);
    expect(c.giftLegend).toHaveLength(5);
    for (const [i, g] of c.giftLegend.entries()) expect(g).toMatch(new RegExp(`^K${i + 1} `));
    expect(c.giftLegend[4]).toContain('Bostan Ağası');
    for (const t of [...c.ctaTexts, ...c.giftLegend, ...Object.values(data.texts), ...Object.values(data.rankNames)])
      expect(t.toLocaleLowerCase('tr')).not.toMatch(/kazan|şans|çekiliş|hediye at|destek at|hediye atın/);
  });

  it('bitki deterministik ve çeşitli; evre ve ilerleme saf fonksiyonlar', () => {
    expect(cropFor('tiktok:ali')).toBe(cropFor('tiktok:ali'));
    expect(specialFor('tiktok:ali')).toBe(specialFor('tiktok:ali'));
    const seen = new Set<number>();
    for (let i = 0; i < 300; i++) seen.add(cropFor(`tiktok:u${i}`));
    expect(seen.size).toBe(CROPS.length);
    const st = data.growth.stages;
    expect([0, 5, 6, 19, 20, 49, 50, 999].map((g) => stageFor(g, st))).toEqual([0, 0, 1, 1, 2, 2, 3, 3]);
    expect(stagePct(3, st)).toBe(50);
    expect(stagePct(50, st)).toBe(100);
  });

  it('"sula" komutu tanınır, serbest metin tanınmaz', () => {
    expect(isSulaCommand('sula')).toBe(true);
    expect(isSulaCommand('Sula!')).toBe(true);
    expect(isSulaCommand('sulaaa')).toBe(true);
    expect(isSulaCommand('sula bakalım')).toBe(false);
    expect(isSulaCommand('merhaba')).toBe(false);
  });
});

describe('Bostan — büyüme ve hediyeler', () => {
  it('kişisel beğeni büyütür: tohum → filiz → çiçek → ürün (deterministik)', async () => {
    const p = mkPlayer('tiktok:ayse', 'Ayşe');
    const a = await setup({ players: [p] });
    a.c.onJoin(p);
    expect(plant(a.tick(), p.key)?.[2]).toBe(0);
    p.sessionLikes = 6;
    expect(plant(a.tick(1100), p.key)?.[2]).toBe(1);
    p.sessionLikes = 20;
    expect(plant(a.tick(1100), p.key)?.[2]).toBe(2);
    p.sessionLikes = 80;
    expect(plant(a.tick(1100), p.key)?.[2]).toBe(3);
    expect(a.effects.filter((e) => e.name === 'bostanBuyume').map((e) => e.data?.stage)).toEqual([1, 2, 3]);
  });

  it('topluluk beğenisi her 40 beğenide sahnedeki tarhlara +1; ani sıçrama sınırlı', async () => {
    const p = mkPlayer('tiktok:a', 'A');
    const a = await setup({ players: [p] });
    a.c.onJoin(p);
    a.c.onLikeBurst(1000, 0); // taban
    for (let i = 1; i <= 10; i++) a.c.onLikeBurst(1000 + i * 40, 5);
    a.tick(100);
    expect(a.c.record(p.key)?.g).toBe(10);
    a.c.onLikeBurst(1_000_000, 0); // platform sıçraması: tek tikte ≤ 60 → +1
    a.tick(100);
    expect(a.c.record(p.key)?.g).toBe(11);
  });

  it('K1 can suyu +4 ve ıslak bayrak; K2 gübre evre atlatır; K3 kalıcı özel çiçek; K4 şenlik; K5 lider kilidi', async () => {
    const p = mkPlayer('tiktok:b', 'Bora');
    const a = await setup({ players: [p] });
    a.c.onJoin(p);
    a.c.onGift(p, 1, 1);
    let s = a.tick();
    expect(a.c.record(p.key)?.g).toBe(4);
    expect((plant(s, p.key)?.[3] ?? 0) & F_WET).toBe(F_WET);
    a.c.onGift(p, 2, 1);
    expect(a.c.record(p.key)?.g).toBe(data.growth.stages[1]);
    a.c.onGift(p, 2, 1);
    expect(a.c.record(p.key)?.g).toBe(data.growth.stages[2]);
    a.c.onGift(p, 3, 1);
    s = a.tick();
    expect((plant(s, p.key)?.[3] ?? 0) & F_SPECIAL).toBe(F_SPECIAL);
    a.c.onGift(p, 4, 1);
    s = a.tick();
    expect(s.fest?.n).toBe('Bora');
    a.c.onGift(p, 5, 1);
    expect(a.locks).toEqual([{ key: p.key, ms: 600_000 }]);
    s = a.tick(25_000);
    expect(s.fest).toBeNull();
  });

  it('gübre etkinken kişisel beğeni x2', async () => {
    const p = mkPlayer('tiktok:c', 'Can');
    const a = await setup({ players: [p] });
    a.c.onJoin(p);
    a.c.onGift(p, 2, 1); // g = 6
    p.sessionLikes = 3;
    a.tick(1100);
    expect(a.c.record(p.key)?.g).toBe(6 + 3 * data.growth.fertilizerMultiplier);
  });

  it('"sula": +1 büyüme, 20 sn bekleme, katılım için true döner; serbest metin undefined', async () => {
    const p = mkPlayer('tiktok:d', 'Deniz');
    const a = await setup({ players: [p] });
    expect(a.c.onChat(p, 'sula')).toBe(true);
    expect(a.c.record(p.key)?.g).toBe(1);
    expect(a.c.onChat(p, 'sula')).toBe(true);
    expect(a.c.record(p.key)?.g).toBe(1);
    a.tick(21_000);
    a.c.onChat(p, 'sula');
    expect(a.c.record(p.key)?.g).toBe(2);
    expect(a.c.onChat(p, 'bu bir sohbet')).toBeUndefined();
  });

  it('takip → kalıcı rozet; paylaşım → 3 misafir kelebek', async () => {
    const p = mkPlayer('tiktok:e', 'Ece');
    const a = await setup({ players: [p] });
    a.c.onJoin(p);
    a.c.onFollow(p);
    a.c.onShare(p);
    const s = a.tick();
    expect((plant(s, p.key)?.[3] ?? 0) & F_BADGE).toBe(F_BADGE);
    expect(s.guests).toHaveLength(3);
    expect(a.c.record(p.key)?.fl).toBe(1);
  });
});

describe('Bostan — hasat ve kalıcılık', () => {
  it('hasat: ürün evresindeki tarhlar sepet verir, çiçeğe döner, sayaç kalıcı', async () => {
    const store = memoryStore();
    const r = mkPlayer('tiktok:r', 'Ruya');
    const q = mkPlayer('tiktok:q', 'Can');
    const a = await setup({ store, players: [r, q] });
    a.c.onJoin(r);
    a.c.onJoin(q);
    r.sessionLikes = 100;
    a.tick(1100);
    expect(a.c.record(r.key)?.g).toBe(50);
    const s = a.tick(5 * 60_000);
    const h = a.effects.find((e) => e.name === 'bostanHasat');
    expect(h?.data?.n).toBe(2); // 1 ürün + 1 ortak tarla
    expect(s.total).toBe(2);
    expect(a.c.record(r.key)?.g).toBe(data.growth.regrowTo);
    expect(a.c.record(r.key)?.h).toBe(1);
    await a.c.teardown();
    const b = await setup({ store, bootId: 'b2' });
    expect(b.tick().total).toBe(2);
  });

  it('tarh ve süsler kalıcı: yeni yayında aynı bitki, büyüme, rozet + "hatırla" efekti', async () => {
    const store = memoryStore();
    const a = await setup({ store, bootId: 'b1' });
    const p = mkPlayer('tiktok:ayse', 'Ayşe');
    a.add(p);
    a.c.onGift(p, 3, 1);
    a.c.onGift(p, 1, 1);
    a.c.onFollow(p);
    a.c.onLikeGoal(0);
    a.c.onLikeGoal(1);
    await a.c.teardown();
    const b = await setup({ store, bootId: 'b2' });
    b.add(mkPlayer('tiktok:ayse', 'Ayşe'));
    expect(b.effects.some((e) => e.name === 'bostanHatirla')).toBe(true);
    const s = b.tick();
    const v = plant(s, 'tiktok:ayse');
    expect(v?.[1]).toBe(cropFor('tiktok:ayse'));
    expect((v?.[3] ?? 0) & (F_SPECIAL | F_BADGE)).toBe(F_SPECIAL | F_BADGE);
    expect(b.c.record('tiktok:ayse')?.g).toBe(4);
    expect(s.upgrades).toEqual([data.upgrades[0]?.id, data.upgrades[1]?.id]);
  });

  it('hedef: süs sırayla açılır, CTA sıradaki süsü yazar; hepsi açılınca duyuru', async () => {
    const a = await setup();
    expect(a.c.ctaTexts.some((t) => t.includes(data.upgrades[0]?.name ?? '?'))).toBe(true);
    for (let i = 0; i < data.upgrades.length; i++) a.c.onLikeGoal(i);
    const s = a.tick();
    expect(s.upgrades).toHaveLength(data.upgrades.length);
    expect(s.next).toBeNull();
    expect(a.announces.at(-1)).toBe(data.texts.upgrade.replace('{ad}', data.upgrades.at(-1)?.name ?? ''));
    a.c.onLikeGoal(99);
    expect(a.announces.at(-1)).toBe(data.texts.allDone);
  });
});
