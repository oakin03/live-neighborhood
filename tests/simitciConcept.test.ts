import { describe, expect, it } from 'vitest';
import simitci from '../src/concepts/simitci/index.js';
import { SimitciConcept, memoryStore } from '../src/concepts/simitci/SimitciConcept.js';
import {
  APRONS,
  F_BADGE,
  F_SPECIAL,
  F_SUSAM,
  F_TEA,
  HAT_COUNT,
  apronFor,
  hatFor,
  isCayCommand,
  productForBatch,
  type SimitciSceneState,
} from '../src/concepts/simitci/shared.js';
import data from '../src/concepts/simitci/simitci.json' with { type: 'json' };
import type { ConceptContext, ConceptStore } from '../src/concepts/Concept.js';
import type { Player } from '../src/core/PlayerRegistry.js';
import type { Effect } from '../src/shared/protocol.js';

/** Simitçi Fırını sunucu tarafı — sahte ConceptContext + bellek içi kalıcı depo. */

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
    log: { info() {}, warn() {}, error() {}, debug() {}, child() { return this; } } as unknown as ConceptContext['log'],
    now: () => env.t,
    effect: (e) => void effects.push(e),
    announce: (s) => void announces.push(s),
    lockLead: (key, ms) => void locks.push({ key, ms }),
    stage: () => [...players.values()].filter((p) => p.onStage),
    player: (k) => players.get(k),
  };
  const c = new SimitciConcept({ bootId: o.bootId ?? 'boot1' });
  await c.setup(ctx);
  const tick = (ms = 300) => {
    env.t += ms;
    return c.tick(ms) as unknown as SimitciSceneState;
  };
  /** gerçek tik hızında (250 ms) ilerlet */
  const run = (ms: number) => {
    let s = tick(0);
    for (let t = 0; t < ms; t += 250) s = tick(250);
    return s;
  };
  const add = (p: Player) => {
    players.set(p.key, p);
    c.onJoin(p);
  };
  /** toplam beğeniyi yükselt (tik başına sınırı aşmamak için parça parça) */
  const likes = (n: number) => {
    let total = (likes as unknown as { t: number }).t ?? 0;
    for (let left = n; left > 0; ) {
      const step = Math.min(left, 50);
      total += step;
      left -= step;
      c.onLikeBurst(total, 5);
    }
    (likes as unknown as { t: number }).t = total;
  };
  c.onLikeBurst(0, 0); // taban
  return { c, ctx, store, env, effects, announces, locks, tick, run, add, players, likes };
}

const person = (s: SimitciSceneState, k: string) => s.ppl.find((b) => b[0] === k);

describe('Simitçi Fırını — modül ve kurallar', () => {
  it('modül keşfi, köşe adı, katılım kelimelerinde rakam yok, lider adı kısa', async () => {
    expect(simitci.id).toBe('simitci');
    expect(simitci.cornerName).toBe('Simitçi Fırını');
    const c = simitci.create();
    expect(c.joinKeywords).toEqual(expect.arrayContaining(['simit', 'fırın', 'firin', 'poğaça']));
    for (const k of c.joinKeywords) expect(k).not.toMatch(/\d/);
    expect(c.leadRoleName.length).toBeLessThanOrEqual(14);
  });

  it('hediye efsanesi sabit 5 kademe; yasak ifade yok', async () => {
    const { c } = await setup();
    expect(c.giftLegend).toHaveLength(5);
    for (const [i, g] of c.giftLegend.entries()) expect(g).toMatch(new RegExp(`^K${i + 1} `));
    expect(c.giftLegend[4]).toContain('Usta Simitçi');
    for (const t of [...c.ctaTexts, ...c.giftLegend, ...Object.values(data.texts)])
      expect(t.toLocaleLowerCase('tr')).not.toMatch(/kazan|şans|çekiliş|hediye at|rastgele/);
    expect(c.suppressCoreDuel).toBe(true);
  });

  it('"çay" komutu tanınır, serbest metin tanınmaz', () => {
    expect(isCayCommand('çay')).toBe(true);
    expect(isCayCommand('Cay')).toBe(true);
    expect(isCayCommand('çaaay')).toBe(true);
    expect(isCayCommand('çay içelim mi')).toBe(false);
    expect(isCayCommand('merhaba')).toBe(false);
  });

  it('görünüm deterministik ve çeşitli', () => {
    expect(apronFor('tiktok:ali')).toBe(apronFor('tiktok:ali'));
    expect(hatFor('tiktok:ali')).toBe(hatFor('tiktok:ali'));
    const a = new Set<number>();
    const h = new Set<number>();
    for (let i = 0; i < 300; i++) {
      a.add(apronFor(`tiktok:u${i}`));
      h.add(hatFor(`tiktok:u${i}`));
    }
    expect(a.size).toBe(APRONS.length);
    expect(h.size).toBe(HAT_COUNT);
    expect([0, 1, 2, 3, 4].map((n) => productForBatch(n, 2))).toEqual([0, 1, 0, 1, 0]);
  });
});

describe('Simitçi Fırını — hamur ve fırın hattı', () => {
  it('beğeniler tepsi olur; evreler sırayla ilerler ve pişen ürünler dağıtılır (rastgelelik yok)', async () => {
    const a = await setup();
    a.likes(data.dough.likesPerBatch);
    let s = a.tick(100);
    expect(s.batches).toHaveLength(1);
    expect(s.batches[0]?.[1]).toBe(0);
    s = a.tick(data.dough.shapeMs + 100);
    expect(s.batches[0]?.[1]).toBe(2); // fırında
    s = a.tick(data.dough.bakeMs + 100);
    expect(s.batches[0]?.[1]).toBe(3); // pişti
    s = a.tick(data.dough.outMs + 100);
    expect(s.batches).toHaveLength(0);
    expect(s.dist).toBe(data.pieces.simit);
    expect(a.effects.some((e) => e.name === 'simitDagit')).toBe(true);
  });

  it('tek fırın gözü: ikinci tepsi sırada bekler; ikinci göz açılınca ikisi birden pişer', async () => {
    const a = await setup();
    a.likes(data.dough.likesPerBatch * 2);
    let s = a.tick(100);
    expect(s.batches).toHaveLength(2);
    s = a.tick(data.dough.shapeMs + 100);
    expect(s.batches.map((b) => b[1]).sort()).toEqual([1, 2]);
    const b = await setup();
    b.c.onLikeGoal(0); // susam
    b.c.onLikeGoal(1); // poğaça
    b.c.onLikeGoal(2); // ikinci göz
    b.likes(data.dough.likesPerBatch * 2);
    b.tick(100);
    const s2 = b.tick(data.dough.shapeMs + 100);
    expect(s2.ovens).toBe(2);
    expect(s2.batches.map((x) => x[1])).toEqual([2, 2]);
  });

  it('tik başına beğeni sıçraması sınırlı; hat dolunca hamur bekler', async () => {
    const a = await setup();
    a.c.onLikeBurst(1_000_000, 100); // tek tikte devasa sıçrama
    const s = a.tick(50);
    expect(s.batches.length).toBeLessThanOrEqual(Math.ceil(data.dough.maxLikesPerTick / data.dough.likesPerBatch));
    for (let i = 0; i < 40; i++) a.c.onLikeBurst(1_000_000 + (i + 1) * 60, 50);
    const s2 = a.tick(50);
    expect(s2.batches.length).toBe(data.dough.maxBatches);
    expect(s2.dough).toBeLessThanOrEqual(100);
  });

  it('dağıtılan sayaç ve hedefler kalıcı: yeni yayında devam eder', async () => {
    const store = memoryStore();
    const a = await setup({ store });
    a.likes(data.dough.likesPerBatch);
    a.tick(100);
    a.run(data.dough.shapeMs + data.dough.bakeMs + data.dough.outMs + 500);
    a.c.onLikeGoal(0);
    a.c.onLikeGoal(1);
    await a.c.teardown();
    const b = await setup({ store, bootId: 'boot2' });
    const s = b.tick();
    expect(s.dist).toBe(data.pieces.simit);
    expect(s.upgrades).toEqual([data.upgrades[0]?.id, data.upgrades[1]?.id]);
    expect(s.menu).toEqual(['simit', 'pogaca']);
  });

  it('hedefler yükseltmeleri sırayla açar; ürünler menüye girer ve tepsilerde sırayla döner', async () => {
    const a = await setup();
    for (let i = 0; i < data.upgrades.length; i++) a.c.onLikeGoal(i);
    let s = a.tick();
    expect(s.upgrades).toEqual(data.upgrades.map((u) => u.id));
    expect(s.next).toBeNull();
    expect(s.menu).toEqual(['simit', 'pogaca', 'acma', 'pide']);
    a.likes(data.dough.likesPerBatch * 4);
    s = a.tick(100);
    expect(s.batches.map((b) => b[3])).toEqual([0, 1, 2, 3]);
    expect(a.announces.some((t) => t.includes(data.upgrades[0]?.name ?? '?'))).toBe(true);
  });
});

describe('Simitçi Fırını — hediyeler, takip, paylaşım, sohbet', () => {
  it('K1 susam: sıradaki tepsi +2 simit, çırağa bayrak', async () => {
    const p = mkPlayer('tiktok:a', 'Ayşe');
    const a = await setup({ players: [p] });
    a.c.onJoin(p);
    a.c.onGift(p, 1, 1);
    a.likes(data.dough.likesPerBatch);
    const s = a.tick(300);
    expect(s.batches[0]?.[4]).toBe(1);
    expect((person(s, 'tiktok:a')?.[3] ?? 0) & F_SUSAM).toBe(F_SUSAM);
    a.run(data.dough.shapeMs + data.dough.bakeMs + data.dough.outMs + 500);
    expect(a.tick(100).dist).toBe(data.pieces.simit + 2);
  });

  it('K2 sıcak tepsi hemen pişer (kısa sürede dağıtılır)', async () => {
    const p = mkPlayer('tiktok:b', 'Bora');
    const a = await setup({ players: [p] });
    a.c.onGift(p, 2, 1);
    expect(a.tick(100).batches[0]?.[1]).toBe(3);
    const s = a.tick(data.dough.hotOutMs + 200);
    expect(s.batches).toHaveLength(0);
    expect(s.dist).toBe(data.pieces.simit);
  });

  it('K3 kalıcı altın önlük; K4 şenlik hızı iki katına çıkarır; K5 lider kilidi', async () => {
    const store = memoryStore();
    const p = mkPlayer('tiktok:c', 'Can');
    const a = await setup({ store, players: [p] });
    a.c.onGift(p, 3, 1);
    expect((person(a.tick(300), 'tiktok:c')?.[3] ?? 0) & F_SPECIAL).toBe(F_SPECIAL);
    a.c.onGift(p, 5, 1);
    expect(a.locks).toEqual([{ key: 'tiktok:c', ms: 600_000 }]);
    a.c.onGift(p, 4, 1);
    a.likes(data.dough.likesPerBatch);
    a.tick(100);
    const s = a.tick(data.dough.shapeMs / 2 + 50); // çifte hız: şekil evresi bitti
    expect(s.batches[0]?.[1]).toBe(2);
    expect(s.fest?.n).toBe('Can');
    await a.c.teardown();
    expect(store.getPlayer<{ sp?: 1 }>('tiktok:c')?.sp).toBe(1);
  });

  it('takip kalıcı rozet; paylaşım misafir müşteri getirir (süreli)', async () => {
    const store = memoryStore();
    const p = mkPlayer('tiktok:d', 'Deniz');
    const a = await setup({ store, players: [p] });
    a.c.onFollow(p);
    a.c.onShare(p);
    let s = a.tick(300);
    expect((person(s, 'tiktok:d')?.[3] ?? 0) & F_BADGE).toBe(F_BADGE);
    expect(s.guests).toHaveLength(data.share.guestCount);
    s = a.tick(data.share.guestSeconds * 1000 + 500);
    expect(s.guests).toHaveLength(0);
    await a.c.teardown();
    expect(store.getPlayer<{ gr?: 1 }>('tiktok:d')?.gr).toBe(1);
  });

  it('"çay" bardağı gelir, bekleme süresi var; serbest metin yok sayılır', async () => {
    const p = mkPlayer('tiktok:e', 'Ece');
    const a = await setup({ players: [p] });
    a.c.onChat(p, 'merhaba nasılsınız');
    expect(a.effects.filter((e) => e.name === 'simitCay')).toHaveLength(0);
    a.c.onChat(p, 'çay');
    a.c.onChat(p, 'çay'); // bekleme
    expect(a.effects.filter((e) => e.name === 'simitCay')).toHaveLength(1);
    expect((person(a.tick(300), 'tiktok:e')?.[3] ?? 0) & F_TEA).toBe(F_TEA);
    a.tick(data.cay.seconds * 1000 + 500);
    expect((person(a.tick(300), 'tiktok:e')?.[3] ?? 0) & F_TEA).toBe(0);
    a.tick(data.cay.cooldownSeconds * 1000);
    a.c.onChat(p, 'cay');
    expect(a.effects.filter((e) => e.name === 'simitCay')).toHaveLength(2);
  });

  it('çırak kaydı kalıcı: yeni yayında aynı önlük/şapka + "hatırladı" efekti', async () => {
    const store = memoryStore();
    const a = await setup({ store, bootId: 'b1' });
    a.add(mkPlayer('tiktok:f', 'Fatma'));
    a.tick(5000);
    await a.c.teardown();
    const rec = store.getPlayer<{ a: number; h: number; j: number }>('tiktok:f');
    expect(rec?.a).toBe(apronFor('tiktok:f'));
    const b = await setup({ store, bootId: 'b2' });
    b.add(mkPlayer('tiktok:f', 'Fatma'));
    expect(b.effects.some((e) => e.name === 'simitHatirla')).toBe(true);
    expect(person(b.tick(), 'tiktok:f')?.[1]).toBe(rec?.a);
    expect(b.c.record('tiktok:f')?.j).toBe(2);
  });
});
