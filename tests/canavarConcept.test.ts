import { describe, expect, it } from 'vitest';
import canavar from '../src/concepts/canavar/index.js';
import { CanavarConcept, memoryStore } from '../src/concepts/canavar/CanavarConcept.js';
import { K_SCARF, TraitPoll, fold, kidLook, stageFor, type CanavarSceneState, type YuvaData } from '../src/concepts/canavar/shared.js';
import data from '../src/concepts/canavar/canavar.json' with { type: 'json' };
import type { ConceptContext, ConceptStore } from '../src/concepts/Concept.js';
import type { Player } from '../src/core/PlayerRegistry.js';
import type { Effect } from '../src/shared/protocol.js';
import { chat, feed, makeCore, user } from './helpers.js';

/** Canavar Yuvası sunucu tarafı — sahte ConceptContext + bellek içi kalıcı depo. */

function mkPlayer(key: string, nick: string): Player {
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
  };
}

const T = data.stages.map((s) => s.food);
const Y = T[1] as number; // Yavru eşiği
const MN = T[2] as number; // Minik eşiği

async function setup(o: { store?: ConceptStore; bootId?: string; players?: Player[]; t0?: number; options?: Record<string, unknown> } = {}) {
  const env = { t: o.t0 ?? 1_000_000 };
  const store = o.store ?? memoryStore();
  const players = new Map((o.players ?? []).map((p) => [p.key, p]));
  const effects: Effect[] = [];
  const announces: string[] = [];
  const locks: { key: string; ms: number }[] = [];
  const ctx: ConceptContext = {
    store,
    mahalle: () => null,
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
  const c = new CanavarConcept({ bootId: o.bootId ?? 'boot1' });
  await c.setup(ctx);
  let likeTotal = 0;
  const tick = (ms = 300) => {
    env.t += ms;
    return c.tick(ms) as unknown as CanavarSceneState;
  };
  /** topluluk beğenisi (çekirdek her tikte onLikeBurst(total, rate) çağırır) */
  const likes = (n: number, rate = 5) => {
    c.onLikeBurst(likeTotal, rate);
    while (n > 0) {
      const k = Math.min(n, data.food.maxLikesPerTick);
      likeTotal += k;
      n -= k;
      c.onLikeBurst(likeTotal, rate);
    }
  };
  const add = (p: Player) => {
    players.set(p.key, p);
    c.onJoin(p);
  };
  return { c, ctx, store, env, effects, announces, locks, tick, likes, add, players };
}

describe('Canavar Yuvası — modül ve kurallar', () => {
  it('modül keşfi: id, köşe adı, katılım kelimelerinde rakam yok', () => {
    expect(canavar.id).toBe('canavar');
    expect(canavar.cornerName).toBe('Canavar Yuvası');
    const c = canavar.create();
    expect(c.joinKeywords).toEqual(expect.arrayContaining(['canavar', 'yuva', 'besle']));
    for (const k of c.joinKeywords) expect(k).not.toMatch(/\d/);
    for (const k of data.joinKeywords) expect(k).not.toMatch(/\d/);
  });

  it('aşama eşikleri artan, 7 aşama, Yumurta → Efsane', () => {
    expect(T).toHaveLength(7);
    for (let i = 1; i < T.length; i++) expect(T[i]).toBeGreaterThan(T[i - 1] as number);
    expect(stageFor(0, T)).toBe(0);
    expect(stageFor((T[1] as number) - 1, T)).toBe(0);
    expect(stageFor(T[1] as number, T)).toBe(1);
    expect(stageFor(1e12, T)).toBe(6);
    expect(data.stages[0]?.name).toBe('Yumurta');
    expect(data.stages[6]?.name).toBe('Efsane');
  });

  it('hediye efsanesi sabit ve 5 kademe yazılı', async () => {
    const { c } = await setup();
    expect(c.giftLegend).toHaveLength(5);
    expect(c.giftLegend[0]).toMatch(/^K1 /);
    expect(c.giftLegend[4]).toContain('Yuva Bekçisi');
  });
});

describe('Canavar Yuvası — büyüme ve kalıcılık', () => {
  it('beğeniler mama: eşikte aşama atlar, kutlama + duyuru', async () => {
    const { tick, likes, effects, announces } = await setup();
    likes(Y - 50);
    expect(tick().st).toBe(0);
    likes(60);
    const s = tick();
    expect(s.st).toBe(1);
    expect(s.food).toBe(Y + 10);
    expect(effects.some((e) => e.name === 'stageUp' && e.data?.stage === 1)).toBe(true);
    expect(announces.some((a) => a.includes('Yumurta çatladı'))).toBe(true);
  });

  it('tek olayda birden çok aşama: TEK kutlama, aradaki oylamalar sırayla açılır', async () => {
    const a = mkPlayer('t:a', 'A');
    const { c, tick, effects, env } = await setup({ players: [a] });
    c.onGift(a, 5, 10000);
    c.onGift(a, 5, 10000);
    c.onGift(a, 4, 1000);
    const st = tick();
    expect(st.st).toBeGreaterThanOrEqual(2);
    expect(effects.filter((e) => e.name === 'stageUp').length).toBeLessThanOrEqual(3);
    env.t += data.poll.startDelaySeconds * 1000;
    expect(tick().poll?.trait).toBe('isim');
    env.t += data.poll.seconds * 1000;
    tick();
    expect(tick().poll?.trait).toBe('renk');
  });

  it('ilk onLikeBurst taban alır (köşeye gelmeden önceki beğeniler sayılmaz), sıçrama sınırlı', async () => {
    const { c, tick } = await setup();
    c.onLikeBurst(50_000, 0);
    expect(tick().food).toBe(0);
    c.onLikeBurst(50_000 + 99_999, 0); // taban senkronu sıçraması
    expect(tick().food).toBe(data.food.maxLikesPerTick);
  });

  it('kalıcılık: aşama, mama, özellikler, oyuncaklar yeni yayında geri gelir', async () => {
    const store = memoryStore();
    const a = mkPlayer('t:1', 'Ayşe');
    const s1 = await setup({ store, players: [a] });
    s1.add(a);
    s1.likes(MN + 100);
    s1.c.onGift(a, 3, 100);
    s1.tick();
    await s1.c.teardown();
    const saved = store.get<YuvaData>('yuva') as YuvaData;
    expect(saved.st).toBe(2);
    expect(saved.toys).toEqual([['top', 'Ayşe']]);
    expect(JSON.stringify(saved).length).toBeLessThan(4096);

    const s2 = await setup({ store, bootId: 'boot2', t0: 2_000_000 });
    const st = s2.tick();
    expect(st.st).toBe(2);
    expect(st.food).toBe(MN + 100 + data.food.gifts['3']);
    expect(st.toys).toEqual([['top', 'Ayşe']]);
  });

  it('durum küçük: 8 bakıcı + 6 oyuncak + tüm özelliklerle < 4 KB', async () => {
    const { c, tick, add, likes } = await setup();
    for (let i = 0; i < 20; i++) {
      const p = mkPlayer(`tiktok:kullanici_uzun_adi_${i}`, `ÇokUzunNickİsmi_${i}_ğüşıöç`);
      add(p);
      c.onGift(p, 3, 100);
    }
    likes(Y);
    tick();
    await c.teardown();
    const y = c.yuva;
    expect(y.top.length).toBe(data.topFeeders.keep);
    expect(y.toys.length).toBe(data.toys.max);
    const json = JSON.stringify({ ...y, tr: { isim: 'pofuduk', renk: 'lila', boynuz: 'kivrik', element: 'ates', kanat: 'kelebek' } });
    expect(json.length).toBeLessThan(4096);
  });
});

describe('Canavar Yuvası — oylama (deterministik çoğunluk)', () => {
  it('TraitPoll: son oy sayılır, çoğunluk kazanır', () => {
    const p = new TraitPoll(data.polls[1]?.options ?? []);
    p.vote('a', 'lila');
    p.vote('b', 'nane');
    p.vote('c', 'nane');
    p.vote('a', 'Nane'); // fikir değiştirdi
    p.vote('d', 'merhaba'); // tanınmayan → oy değil
    expect(p.counts).toEqual([0, 3, 0, 0]);
    expect(p.winner()).toBe(1);
    expect(p.voters).toBe(3);
  });

  it('eşitlik kuralı: o oy sayısına İLK ulaşan kazanır; hiç oy yoksa ilk seçenek', () => {
    const opts = data.polls[3]?.options ?? [];
    const p = new TraitPoll(opts);
    expect(p.winner()).toBe(0);
    p.vote('a', 'orman');
    p.vote('b', 'su');
    p.vote('c', 'su'); // su 2'ye önce ulaştı
    p.vote('d', 'orman');
    expect(p.counts).toEqual([0, 2, 2]);
    expect(opts[p.winner()]?.id).toBe('su');
    // aynı olay sırası → aynı sonuç (deterministik)
    const q = new TraitPoll(opts);
    for (const [v, t] of [
      ['a', 'orman'],
      ['b', 'su'],
      ['c', 'su'],
      ['d', 'orman'],
    ] as const)
      q.vote(v, t);
    expect(q.winner()).toBe(p.winner());
  });

  it('aksan/biçim: "ateş", "ATES", "oy ateş", "#ates" aynı; uzun cümle oy değil', () => {
    const p = new TraitPoll(data.polls[3]?.options ?? []);
    expect(p.parse('ateş')).toBe(0);
    expect(p.parse('ATES')).toBe(0);
    expect(p.parse('oy ateş')).toBe(0);
    expect(p.parse('#ates')).toBe(0);
    expect(p.parse('bence ateş olsun')).toBeNull();
    expect(fold('Fıstık')).toBe('fistik');
  });

  it('aşama atlayınca 45 sn oylama açılır; sohbetle oy, bitişte kalıcı özellik', async () => {
    const a = mkPlayer('t:a', 'A');
    const b = mkPlayer('t:b', 'B');
    const cc = mkPlayer('t:c', 'C');
    const { c, tick, likes, effects, env, store } = await setup({ players: [a, b, cc] });
    likes(Y + 100); // → Yavru: isim oylaması
    tick();
    expect(c.activePoll).toBeNull();
    env.t += data.poll.startDelaySeconds * 1000;
    let s = tick();
    expect(s.poll?.trait).toBe('isim');
    expect(s.poll?.opts.map((o) => o.id)).toEqual(['pofuduk', 'boncuk', 'fistik', 'lokum']);
    c.onChat(a, 'boncuk');
    c.onChat(b, 'lokum');
    c.onChat(cc, 'boncuk');
    s = tick();
    expect(s.poll?.opts[1]?.c).toBe(2);
    env.t += data.poll.seconds * 1000;
    s = tick();
    expect(s.poll).toBeNull();
    expect(s.name).toBe('Boncuk');
    expect(s.tr.isim).toBe('boncuk');
    expect(effects.some((e) => e.name === 'trait' && e.data?.id === 'boncuk')).toBe(true);
    expect((store.get<YuvaData>('yuva') as YuvaData).tr.isim).toBe('boncuk');
    // oylama bitti: artık sohbet oy değil
    c.onChat(b, 'lokum');
    expect(tick().name).toBe('Boncuk');
  });

  it('yarıda kalan oylama sonraki açılışta yeniden açılır', async () => {
    const store = memoryStore();
    const s1 = await setup({ store });
    s1.likes(Y + 100);
    s1.tick();
    s1.env.t += data.poll.startDelaySeconds * 1000;
    expect(s1.tick().poll?.trait).toBe('isim');
    await s1.c.teardown();
    const s2 = await setup({ store, bootId: 'boot2', t0: s1.env.t + 1000 });
    s2.env.t += data.poll.resumeDelaySeconds * 1000;
    expect(s2.tick().poll?.trait).toBe('isim');
  });

  it('operatör adı (options.name) isim oylamasını atlar', async () => {
    const s = await setup({ options: { name: 'Pamuk' } });
    s.likes(Y + 100);
    s.tick();
    s.env.t += 60_000;
    const st = s.tick();
    expect(st.name).toBe('Pamuk');
    expect(st.poll).toBeNull();
  });
});

describe('Canavar Yuvası — hediyeler ve olaylar', () => {
  it('K1–K5 sabit etkiler ve sabit mama', async () => {
    const a = mkPlayer('t:a', 'Ali');
    const { c, tick, effects, locks, add } = await setup({ players: [a] });
    add(a);
    c.onGift(a, 1, 1);
    expect(effects.some((e) => e.name === 'fruit' && e.k === 't:a')).toBe(true);
    c.onGift(a, 2, 10);
    let s = tick();
    expect(s.hug?.k).toBe('t:a');
    c.onGift(a, 3, 100);
    c.onGift(a, 3, 100);
    s = tick();
    expect(s.toys.map((t) => t[0])).toEqual(['top', 'ucurtma']); // sabit döngü, rastgele değil
    c.onGift(a, 4, 1000);
    s = tick();
    expect(s.feast?.n).toBe('Ali');
    expect(s.mood).toBe('feast');
    c.onGift(a, 5, 10000);
    expect(locks).toEqual([{ key: 't:a', ms: 600_000 }]);
    const g = data.food.gifts;
    expect(s.food).toBe(g['1'] + g['2'] + g['3'] * 2 + g['4']);
    expect(tick().food).toBe(g['1'] + g['2'] + g['3'] * 2 + g['4'] + g['5']);
    expect(c.record('t:a')?.f).toBe(g['1'] + g['2'] + g['3'] * 2 + g['4'] + g['5']);
  });

  it('oyuncak sınırı: en eski düşer', async () => {
    const a = mkPlayer('t:a', 'A');
    const { c, tick } = await setup({ players: [a] });
    for (let i = 0; i < data.toys.max + 2; i++) c.onGift(a, 3, 100);
    expect(tick().toys).toHaveLength(data.toys.max);
    expect(c.yuva.toyN).toBe(data.toys.max + 2);
  });

  it('takip: kalıcı atkı; paylaşım: 3 ateşböceği', async () => {
    const store = memoryStore();
    const a = mkPlayer('t:a', 'A');
    const s = await setup({ store, players: [a] });
    s.add(a);
    s.c.onFollow(a);
    s.c.onShare(a);
    const st = s.tick(300);
    expect(st.ff).toHaveLength(3);
    expect(((st.kids.find((k) => k[0] === 't:a')?.[1] ?? 0) & K_SCARF) !== 0).toBe(true);
    await s.c.teardown();
    expect(store.getPlayer<{ sc?: 1 }>('t:a')?.sc).toBe(1);
  });

  it('ruh hâli: yemek → surat asma → uyku; asla hasta değil', async () => {
    const { c, tick, likes, env } = await setup();
    likes(Y + 100);
    c.onLikeBurst(Y + 100, 5);
    expect(tick().mood).toBe('eat');
    c.onLikeBurst(Y + 100, 0);
    expect(tick().mood).toBe('happy');
    env.t += data.mood.poutAfterSeconds * 1000;
    expect(tick().mood).toBe('pout');
    env.t += data.mood.sleepAfterSeconds * 1000;
    expect(tick().mood).toBe('sleepy');
    c.onRainChange(true);
    expect(tick().mood).toBe('feast');
  });

  it('"seni özledim": uzun aradan sonra ilk katılımda bir kez', async () => {
    const store = memoryStore();
    const s1 = await setup({ store });
    s1.likes(10);
    s1.tick();
    await s1.c.teardown();
    const a = mkPlayer('t:a', 'A');
    const b = mkPlayer('t:b', 'B');
    const s2 = await setup({ store, bootId: 'b2', t0: s1.env.t + 3 * 3600_000, players: [a, b] });
    s2.add(a);
    s2.add(b);
    const missed = s2.effects.filter((e) => e.name === 'missed');
    expect(missed).toHaveLength(1);
    expect(missed[0]?.k).toBe('t:a');
    expect(s2.announces.some((x) => x.includes('buluştuk') && x.includes('3 saat'))).toBe(true);
    // kısa arada karşılama yok
    await s2.c.teardown();
    const s3 = await setup({ store, bootId: 'b3', t0: s2.env.t + 60_000, players: [a] });
    s3.add(a);
    expect(s3.effects.some((e) => e.name === 'missed')).toBe(false);
  });

  it('bakıcılar: tüm zamanlar azalan sıralı, yayınlar arası birikir; bu yayın ayrı', async () => {
    const store = memoryStore();
    const a = mkPlayer('t:a', 'Ayşe');
    const b = mkPlayer('t:b', 'Bora');
    const cc = mkPlayer('t:c', 'Cem');
    const s1 = await setup({ store, players: [a, b, cc] });
    for (const p of [a, b, cc]) s1.add(p);
    a.sessionLikes = 50;
    b.sessionLikes = 120;
    cc.sessionLikes = 80;
    let st = s1.tick(300);
    expect(st.top).toEqual([
      ['Bora', 120],
      ['Cem', 80],
      ['Ayşe', 50],
    ]);
    expect(st.now[0]).toEqual(['Bora', 120]);
    await s1.c.teardown();
    // yeni yayın: Ayşe K4 → tüm zamanlarda öne geçer
    const a2 = mkPlayer('t:a', 'Ayşe');
    const s2 = await setup({ store, bootId: 'b2', players: [a2] });
    s2.add(a2);
    s2.c.onGift(a2, 4, 1000);
    st = s2.tick(300);
    expect(st.top[0]).toEqual(['Ayşe', 50 + data.food.gifts['4']]);
    expect(st.top.map((t) => t[0])).toEqual(['Ayşe', 'Bora', 'Cem']);
    expect(st.now).toEqual([['Ayşe', data.food.gifts['4']]]);
  });

  it('çocuk görünüşü anahtardan deterministik', () => {
    expect(kidLook('t:abc')).toEqual(kidLook('t:abc'));
  });
});

describe('Canavar Yuvası — GameCore üzerinden', () => {
  it('"canavar" yazan katılır, rakam katılım değildir, sohbet oyu onChat ile gelir', async () => {
    const { core, clock } = await makeCore({ concepts: [canavar] });
    feed(core, chat(user('c1', 'Canan'), 'canavar'), chat(user('c2', 'Deniz'), '1'), chat(user('c3', 'Ece'), 'yuvaya geldim'));
    expect(core.registry.joinedCount()).toBe(2);
    core.tick(clock.advance(100));
    const snap = core.snapshot();
    expect(snap.leadRoleName).toBe('Yuva Bekçisi');
    expect(snap.giftLegend).toHaveLength(5);
    expect((snap.scene as CanavarSceneState).v).toBe(1);
  });
});
