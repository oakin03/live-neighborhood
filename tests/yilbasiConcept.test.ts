import { describe, expect, it } from 'vitest';
import yilbasi from '../src/concepts/yilbasi/index.js';
import { YilbasiConcept, memoryStore } from '../src/concepts/yilbasi/YilbasiConcept.js';
import {
  F_FLY,
  F_KOMSU,
  F_RIBBON,
  F_SPARK,
  SHAPES,
  decodeLook,
  finaleOffsets,
  initialOf,
  midnightTarget,
  nextSpecial,
  planRoundEnd,
  rocketLook,
  zonedParts,
  type FisekData,
  type YilbasiSceneState,
  type ZonedParts,
} from '../src/concepts/yilbasi/shared.js';
import data from '../src/concepts/yilbasi/yilbasi.json' with { type: 'json' };
import type { ConceptContext, ConceptStore } from '../src/concepts/Concept.js';
import type { Player } from '../src/core/PlayerRegistry.js';
import type { Effect } from '../src/shared/protocol.js';
import { chat, feed, makeCore, user } from './helpers.js';

/** Yılbaşı Gökyüzü sunucu tarafı — sahte ConceptContext + bellek içi kalıcı depo + enjekte saat. */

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
    lastLikeAt: -1e9,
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

const ROUND = data.round.minutes * 60_000;
const COUNT = data.round.countSeconds * 1000;
const FIN = data.round.finaleSeconds * 1000;
/** Serbest turlar için: Kasım ortası (senkron penceresi dışında) */
const T0 = Date.UTC(2026, 10, 15, 12, 0, 0);

async function setup(
  o: {
    store?: ConceptStore;
    players?: Player[];
    t0?: number;
    options?: Record<string, unknown>;
    parts?: (ms: number, tz: string) => ZonedParts;
    mahalle?: string;
  } = {},
) {
  const env = { t: o.t0 ?? T0 };
  const store = o.store ?? memoryStore();
  const players = new Map((o.players ?? []).map((p) => [p.key, p]));
  const effects: Effect[] = [];
  const announces: string[] = [];
  const locks: { key: string; ms: number }[] = [];
  const ctx: ConceptContext = {
    store,
    mahalle: () => (o.mahalle ? ({ name: o.mahalle } as ReturnType<ConceptContext['mahalle']>) : null),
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
  const c = new YilbasiConcept({ parts: o.parts });
  await c.setup(ctx);
  let likeTotal = 0;
  let last: YilbasiSceneState = c.tick(0) as unknown as YilbasiSceneState;
  const tick = (ms = 250) => {
    env.t += ms;
    last = c.tick(ms) as unknown as YilbasiSceneState;
    return last;
  };
  /** ms boyunca 250 ms'lik tiklerle ilerle */
  const run = (ms: number) => {
    for (let x = 0; x < ms; x += 250) tick(250);
    return last;
  };
  const likes = (n: number) => {
    c.onLikeBurst(likeTotal, 5);
    likeTotal += n;
    c.onLikeBurst(likeTotal, 5);
  };
  const add = (p: Player) => {
    players.set(p.key, p);
    c.onJoin(p);
  };
  for (const p of players.values()) c.onJoin(p);
  return { c, ctx, store, env, effects, announces, locks, tick, run, likes, add, players, state: () => last };
}

const names = (e: Effect[]) => e.map((x) => x.name);

describe('Yılbaşı Gökyüzü — modül ve kurallar', () => {
  it('modül keşfi: id, köşe adı, lider rolü; katılım kelimelerinde rakam yok', () => {
    expect(yilbasi.id).toBe('yilbasi');
    expect(yilbasi.cornerName).toBe('Yılbaşı Gökyüzü');
    const c = yilbasi.create();
    expect(c.leadRoleName).toBe('Yılın Komşusu');
    expect(c.joinKeywords).toEqual(expect.arrayContaining(['yılbaşı', 'yilbasi', 'fişek', 'fisek', 'kutla']));
    for (const k of [...c.joinKeywords, ...data.joinKeywords]) expect(k).not.toMatch(/\d/);
  });

  it('hediye efsanesi 5 kademe, sabit ve uyumlu (kazan/şans/çekiliş yok)', async () => {
    const { c } = await setup();
    expect(c.giftLegend).toHaveLength(5);
    c.giftLegend.forEach((g, i) => {
      expect(g.startsWith(`K${i + 1} `)).toBe(true);
    });
    const all = [...c.giftLegend, ...data.ctaTexts, data.ctaCountdown, data.ctaSync, ...Object.values(data.texts).filter((x) => typeof x === 'string')]
      .join(' ')
      .toLocaleLowerCase('tr');
    for (const bad of ['kazan', 'şans', 'çekiliş', 'hediye at', 'hediye gönder']) expect(all).not.toContain(bad);
    expect(data.ctaTexts).toContain('❤️ Ekrana dokun → geri sayım hızlansın!');
    expect(data.ctaTexts).toContain('💬 "fişek" yaz, fişeğin rafa dizilsin');
  });

  it('fişek görünüşü anahtardan deterministik ve dağılımlı', () => {
    expect(rocketLook('tiktok:ali')).toEqual(rocketLook('tiktok:ali'));
    const shapes = new Set<number>();
    const colors = new Set<number>();
    for (let i = 0; i < 200; i++) {
      const l = rocketLook(`k${i}`);
      expect(l.s).toBeGreaterThanOrEqual(0);
      expect(l.s).toBeLessThan(6);
      shapes.add(l.s);
      colors.add(l.c);
    }
    expect(shapes.size).toBe(6);
    expect(colors.size).toBe(8);
    expect(initialOf('ışık')).toBe('I');
    expect(initialOf('irem')).toBe('İ');
    expect(initialOf('__')).toBe('★');
  });

  it('görünüş ctx.store içinde kalıcı; yeni yayında aynı fişek', async () => {
    const store = memoryStore();
    const a = await setup({ store, players: [mkPlayer('p1', 'Ayşe')] });
    a.run(4500); // kayıt aralığı
    const saved = store.getPlayer<FisekData>('p1');
    expect(saved).toMatchObject({ v: 1, ...rocketLook('p1'), n: 'Ayşe' });
    // depoyu elle değiştir: ikinci açılış depodakini kullanmalı (hash'i değil)
    store.setPlayer('p1', { ...saved, s: 2, c: 5 });
    const b = await setup({ store, players: [mkPlayer('p1', 'Ayşe')] });
    const r = b.tick().r.find((x) => x[0] === 'p1');
    expect(r && decodeLook(r[1])).toMatchObject({ shape: 'ring', color: 5 });
  });
});

describe('Yılbaşı Gökyüzü — tur, geri sayım, final', () => {
  it('bekleme → son 10 sn geri sayım → Gece Yarısı finali → yeni tur', async () => {
    const t = await setup({ players: [mkPlayer('p1', 'Ali'), mkPlayer('p2', 'Can')], mahalle: 'Bizim Mahalle' });
    const s0 = t.state();
    expect(s0.ph).toBe('wait');
    expect(s0.ends - T0).toBe(ROUND);
    expect(s0.r).toHaveLength(2);
    t.run(ROUND - COUNT - 500);
    expect(t.c.phase).toBe('wait');
    t.run(750);
    expect(t.c.phase).toBe('count');
    expect(names(t.effects)).toContain('yilbasiCount');
    t.run(COUNT);
    expect(t.c.phase).toBe('fin');
    const fe = t.effects.find((e) => e.name === 'yilbasiFinale');
    expect(fe?.data).toMatchObject({ rockets: 2, mahalle: 'Bizim Mahalle', sync: false });
    expect(t.announces.some((a) => a.includes('MUTLU YILLAR') && a.includes('BİZİM MAHALLE'))).toBe(true);
    expect(t.state().fin).toBeGreaterThan(0);
    expect(t.c.gokData.finales).toBe(1);
    t.run(FIN + 250);
    expect(t.c.phase).toBe('wait');
    expect(t.c.gokData.rounds).toBe(2);
    expect(names(t.effects)).toContain('yilbasiRound');
  });

  it('beğeniler saati hızlandırır (yağmurda 2×), ama en kısa tur süresinin altına inmez', async () => {
    const t = await setup({ players: [mkPlayer('p1', 'Ali')] });
    const e0 = t.c.roundEnds;
    t.likes(50); // 50 × 40 ms = 2 sn
    t.tick(1000);
    expect(e0 - t.c.roundEnds).toBe(2000);
    t.c.onRainChange(true);
    t.likes(20); // 20 × 40 × 2 = 1,6 sn
    t.tick(1000);
    expect(e0 - t.c.roundEnds).toBe(3600);
    // sel: saniyede en çok maxBoostMsPerSec
    t.likes(300);
    t.tick(1000);
    expect(e0 - t.c.roundEnds).toBeLessThanOrEqual(3600 + data.round.maxBoostMsPerSec);
    for (let i = 0; i < 400; i++) {
      t.likes(300);
      t.tick(250);
    }
    expect(t.c.roundEnds - T0).toBeGreaterThanOrEqual(data.round.minMinutes * 60_000);
  });

  it('enerji dolunca mini şov: önce son beğenenler, deterministik; arada en az minGap', async () => {
    const ps = Array.from({ length: 10 }, (_, i) => mkPlayer(`p${i}`, `N${i}`));
    const t = await setup({ players: ps });
    (ps[7] as Player).lastLikeAt = T0;
    t.likes(data.energy.likesPerShow);
    t.tick();
    const ev = t.effects.find((e) => e.name === 'yilbasiLaunch');
    const keys = ev?.data?.keys as string[];
    expect(keys).toHaveLength(data.energy.rockets);
    expect(keys[0]).toBe('p7');
    expect(t.state().r.filter((r) => r[2] & F_FLY)).toHaveLength(data.energy.rockets);
    expect(t.c.energyLevel).toBe(0);
    // hemen tekrar dolsa da minGap beklenir
    t.likes(data.energy.likesPerShow);
    t.tick();
    expect(t.effects.filter((e) => e.name === 'yilbasiLaunch')).toHaveLength(1);
    t.run(data.energy.minGapSeconds * 1000);
    expect(t.effects.filter((e) => e.name === 'yilbasiLaunch')).toHaveLength(2);
    // uçuş bitince raflara geri döner
    t.run(data.flightMs + 500);
    expect(t.state().r.filter((r) => r[2] & F_FLY)).toHaveLength(0);
  });

  it('final dalgaları: sıralı, en çok maxWaves dalga', () => {
    const o = finaleOffsets(60, 1300, 14);
    expect(o).toHaveLength(60);
    for (let i = 1; i < o.length; i++) expect(o[i]).toBeGreaterThanOrEqual(o[i - 1] as number);
    expect(Math.max(...o)).toBeLessThan(14 * 1300);
    expect(finaleOffsets(0, 1300, 14)).toEqual([]);
    expect(new Set(finaleOffsets(3, 1300, 14)).size).toBe(3);
  });
});

describe('Yılbaşı Gökyüzü — gerçek gece yarısı senkronu (Europe/Istanbul)', () => {
  const opts = { timeZone: 'Europe/Istanbul', fromHour: 23, afterMidnightMinutes: 10 };
  const ist = (y: number, mo: number, d: number, h: number, mi: number, s = 0) => Date.UTC(y, mo - 1, d, h - 3, mi, s); // TRT = UTC+3
  const MIDNIGHT = ist(2027, 1, 1, 0, 0);

  it('zonedParts: İstanbul saati', () => {
    expect(zonedParts(ist(2026, 12, 31, 23, 30), 'Europe/Istanbul')).toMatchObject({ year: 2026, month: 12, day: 31, hour: 23, minute: 30 });
  });

  it('31 Aralık 23:00–00:10 penceresi; dışında null', () => {
    expect(midnightTarget(ist(2026, 12, 31, 22, 59, 59), opts)).toBeNull();
    expect(midnightTarget(ist(2026, 12, 31, 23, 0), opts)).toEqual({ target: MIDNIGHT, year: 2027 });
    expect(midnightTarget(ist(2026, 12, 31, 23, 59, 59) + 500, opts)).toEqual({ target: MIDNIGHT, year: 2027 });
    expect(midnightTarget(ist(2027, 1, 1, 0, 5), opts)).toEqual({ target: MIDNIGHT, year: 2027 });
    expect(midnightTarget(ist(2027, 1, 1, 0, 10), opts)).toBeNull();
    expect(midnightTarget(ist(2026, 6, 1, 23, 30), opts)).toBeNull();
  });

  it('saat dilimi parçalayıcısı enjekte edilebilir (saf fonksiyon)', () => {
    const fake = (): ZonedParts => ({ year: 2030, month: 12, day: 31, hour: 23, minute: 59, second: 50 });
    const now = 1_000_000_000_000; // ms kısmı 0
    expect(midnightTarget(now, { ...opts, parts: fake })).toEqual({ target: now + 10_000, year: 2031 });
  });

  it('planRoundEnd: serbest / hedefe kilit / ara tur / geçmiş hedef', () => {
    const R = 240_000;
    expect(planRoundEnd(0, R, 10_000, null)).toEqual({ ends: R, synced: false });
    expect(planRoundEnd(0, R, 10_000, { target: 300_000 }, 1.6)).toEqual({ ends: 300_000, synced: true });
    // 30 dk uzak: kısaltılmamış ara tur (sonraki tur hedefe denk gelebilsin)
    expect(planRoundEnd(0, R, 10_000, { target: 1_800_000 }, 1.6)).toEqual({ ends: R, synced: false });
    // 7 dk uzak (> 1.6 × 4 dk): ara tur = 7 − 4 = 3 dk
    expect(planRoundEnd(0, R, 10_000, { target: 420_000 }, 1.6)).toEqual({ ends: 180_000, synced: false });
    // hedef geçti (00:05'te açıldı): hemen geri sayım
    expect(planRoundEnd(1000, R, 10_000, { target: 0 })).toEqual({ ends: 12_000, synced: true });
  });

  it("konsept: 23:58'de açılırsa final tam gece yarısında; aynı gece yarısı iki kez kutlanmaz", async () => {
    const t0 = ist(2026, 12, 31, 23, 58);
    const t = await setup({ t0, players: [mkPlayer('p1', 'Ali')] });
    expect(t.c.isSynced).toBe(true);
    expect(t.c.roundEnds).toBe(MIDNIGHT);
    expect(t.state().sync).toBe(1);
    expect(t.state().yr).toBe(2027);
    expect(t.announces.some((a) => a.includes('00:00'))).toBe(true);
    // beğeniler senkron turu hızlandırmaz
    t.likes(500);
    t.tick(1000);
    expect(t.c.roundEnds).toBe(MIDNIGHT);
    // 00:00 → final
    t.run(MIDNIGHT - t.env.t);
    t.tick(250);
    expect(t.c.phase).toBe('fin');
    expect(t.effects.find((e) => e.name === 'yilbasiFinale')?.data).toMatchObject({ sync: true, year: 2027 });
    expect(t.announces.some((a) => a.includes('2027'))).toBe(true);
    t.run(FIN + 500);
    // 00:00:27: pencere hâlâ açık ama bu gece yarısı kutlandı → serbest tur
    expect(t.c.phase).toBe('wait');
    expect(t.c.isSynced).toBe(false);
    expect(t.c.roundEnds - t.env.t).toBeGreaterThan(ROUND - 1000);
  });

  it('konsept: serbest tur sürerken pencere açılırsa tur gece yarısına bağlanır', async () => {
    const t0 = ist(2026, 12, 31, 22, 58);
    const t = await setup({ t0 });
    expect(t.c.isSynced).toBe(false);
    t.run(3 * 60_000); // 23:01 — tur 23:02'de bitecekti; hedef 59 dk uzak → henüz bağlanmaz
    expect(t.c.isSynced).toBe(false);
    // ileri sar: 23:57'de yeni tur açılınca hedefe kilitlenir
    t.env.t = ist(2026, 12, 31, 23, 57);
    t.run(2000);
    // ya bu tur ya da sonraki tur gece yarısına bağlı olmalı
    for (let i = 0; i < 40 && !t.c.isSynced; i++) t.run(15_000);
    expect(t.c.isSynced).toBe(true);
    expect(t.c.roundEnds).toBe(MIDNIGHT);
  });
});

describe('Yılbaşı Gökyüzü — hediyeler, takip, paylaşım', () => {
  it('K1 maytap süreli; K2 hemen fırlatır; K5 Yılın Komşusu kilitler', async () => {
    const p = mkPlayer('p1', 'Zeynep');
    const t = await setup({ players: [p, mkPlayer('p2', 'Can')] });
    t.c.onGift(p, 1, 1);
    expect(t.tick().r.find((r) => r[0] === 'p1')?.[2]).toBe(F_SPARK);
    t.run(data.sparkSeconds * 1000 + 300);
    expect((t.state().r.find((r) => r[0] === 'p1')?.[2] ?? 0) & F_SPARK).toBe(0);
    t.c.onGift(p, 2, 1);
    const l = t.effects.find((e) => e.name === 'yilbasiLaunch' && e.data?.kind === 'gift');
    expect(l?.data).toMatchObject({ keys: ['p1'], big: true, nick: 'Zeynep' });
    expect((t.tick().r.find((r) => r[0] === 'p1')?.[2] ?? 0) & F_FLY).toBe(F_FLY);
    t.c.onGift(p, 5, 1);
    expect(t.locks).toEqual([{ key: 'p1', ms: 600_000 }]);
    const s = t.tick();
    expect(s.yk).toMatchObject({ k: 'p1', n: 'Zeynep' });
    expect((s.r.find((r) => r[0] === 'p1')?.[2] ?? 0) & F_KOMSU).toBe(F_KOMSU);
    // finalde adı gökyüzüne yazılsın diye final efektinde
    t.run(ROUND);
    expect(t.effects.find((e) => e.name === 'yilbasiFinale')?.data?.lead).toBe('Zeynep');
  });

  it('K3 kalıcı özel şekil döngüsü: kalp → yıldız → baş harf (mevcutla aynıysa atlar)', async () => {
    const store = memoryStore();
    // taban şekli kalp olan bir anahtar bul → ilk K3 yıldıza atlamalı
    let key = 'x0';
    for (let i = 0; i < 500 && rocketLook(key).s !== SHAPES.indexOf('heart'); i++) key = `x${i}`;
    const p = mkPlayer(key, 'Kalpli');
    const t = await setup({ store, players: [p] });
    t.c.onGift(p, 3, 1);
    expect(SHAPES[t.c.record(key)?.sp as number]).toBe('star');
    t.c.onGift(p, 3, 1);
    expect(SHAPES[t.c.record(key)?.sp as number]).toBe('initial');
    t.c.onGift(p, 3, 1);
    expect(SHAPES[t.c.record(key)?.sp as number]).toBe('heart');
    expect(t.effects.filter((e) => e.name === 'yilbasiSpecial').map((e) => e.data?.shape)).toEqual(['star', 'initial', 'heart']);
    await t.c.teardown();
    // yeni yayın: özel şekil sürer
    const b = await setup({ store, players: [p] });
    const r = b.tick().r[0];
    expect(r && decodeLook(r[1]).shape).toBe('heart');
    expect(nextSpecial(['heart', 'star', 'initial'], 0, 0)).toBe(SHAPES.indexOf('heart'));
  });

  it('K4 gökyüzü şovu: 20 sn, 30 fişek, sonra biter', async () => {
    const p = mkPlayer('p1', 'Mert');
    const t = await setup({ players: [p] });
    t.c.onGift(p, 4, 1);
    const s = t.tick();
    expect(s.show).toMatchObject({ n: 'Mert', dur: 20_000, c: 30 });
    expect(names(t.effects)).toContain('yilbasiShow');
    t.run(20_500);
    expect(t.state().show).toBeNull();
  });

  it('takip: kalıcı kurdele; paylaşım: 3 misafir fişek (en çok 9), finalden sonra temizlenir', async () => {
    const store = memoryStore();
    const p = mkPlayer('p1', 'Elif');
    const t = await setup({ store, players: [p] });
    t.c.onFollow(p);
    expect(names(t.effects)).toContain('ribbon');
    expect((t.tick().r[0]?.[2] ?? 0) & F_RIBBON).toBe(F_RIBBON);
    t.run(4500);
    expect(store.getPlayer<FisekData>('p1')?.rb).toBe(1);
    t.c.onShare(p);
    expect(t.tick().g).toHaveLength(3);
    for (let i = 0; i < 4; i++) t.c.onShare(p);
    expect(t.tick().g).toHaveLength(9);
    t.run(ROUND + FIN);
    expect(t.state().g).toHaveLength(0);
  });

  it('sahne durumu küçük: 60 fişek + 9 misafir < 5 KB', async () => {
    const ps = Array.from({ length: 60 }, (_, i) => mkPlayer(`tiktok:${100000000 + i}`, `uzunbirnick_${i}`));
    const t = await setup({ players: ps });
    for (let i = 0; i < 3; i++) t.c.onShare(ps[i] as Player);
    t.c.onGift(ps[0] as Player, 4, 1);
    t.c.onGift(ps[1] as Player, 5, 1);
    const s = t.tick();
    expect(s.r).toHaveLength(60);
    expect(JSON.stringify(s).length).toBeLessThan(5000);
  });
});

describe('Yılbaşı Gökyüzü — GameCore üzerinden', () => {
  it('"fişek" / "kutla" katılır, rakam katılmaz; anlık görüntü sahne durumu taşır', async () => {
    const { core, clock } = await makeCore({ concepts: [yilbasi] });
    feed(core, chat(user('y1', 'Aslı'), 'fişek'), chat(user('y2', 'Baran'), 'kutla'), chat(user('y3', 'Cem'), '1'));
    expect(core.registry.joinedCount()).toBe(2);
    for (let i = 0; i < 12; i++) core.tick(clock.advance(300));
    const snap = core.snapshot();
    expect(snap.leadRoleName).toBe('Yılın Komşusu');
    expect(snap.giftLegend).toHaveLength(5);
    const st = snap.scene as YilbasiSceneState;
    expect(st.v).toBe(1);
    expect(st.r.length).toBe(2);
  });
});
