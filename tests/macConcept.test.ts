import { describe, expect, it } from 'vitest';
import mac from '../src/concepts/mac/index.js';
import { MacConcept, memoryStore } from '../src/concepts/mac/MacConcept.js';
import {
  F_CAP,
  footballMinute,
  penaltyScore,
  pressure,
  shorterTeam,
  shotIsGoal,
  teamForText,
  type MacLeague,
  type MacSceneState,
} from '../src/concepts/mac/shared.js';
import data from '../src/concepts/mac/mac.json' with { type: 'json' };
import type { ConceptContext, ConceptStore } from '../src/concepts/Concept.js';
import type { Player } from '../src/core/PlayerRegistry.js';
import type { Effect } from '../src/shared/protocol.js';
import { chat, feed, like, makeCore, user } from './helpers.js';

/** Sokak Maçı sunucu tarafı — sahte ConceptContext + bellek içi kalıcı depo. */

function mkPlayer(key: string, nick: string, platform: Player['platform'] = 'tiktok'): Player {
  return {
    key,
    platform,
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

const M = data.match;

async function setup(o: { store?: ConceptStore; options?: Record<string, unknown> } = {}) {
  let t = 1_000_000;
  const store = o.store ?? memoryStore();
  const players = new Map<string, Player>();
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
    now: () => t,
    effect: (e) => void effects.push(e),
    announce: (s) => void announces.push(s),
    lockLead: (key, ms) => void locks.push({ key, ms }),
    stage: () => [...players.values()].filter((p) => p.onStage),
    player: (k) => players.get(k),
  };
  const c = new MacConcept();
  await c.setup(ctx);
  let st = c.tick(0) as unknown as MacSceneState;
  const step = 50;
  /** `sec` saniye 50 ms adımlarla ilerle; her adımda `each` (ör. beğeni ver) */
  const run = (sec: number, each?: () => void) => {
    const n = Math.round((sec * 1000) / step);
    for (let i = 0; i < n; i++) {
      each?.();
      t += step;
      st = c.tick(step) as unknown as MacSceneState;
    }
    return st;
  };
  /** belirli aşamaya gelene kadar (en çok `max` sn) */
  const until = (ph: MacSceneState['ph'], max = 600, each?: () => void) => {
    const n = Math.round((max * 1000) / step);
    for (let i = 0; i < n && st.ph !== ph; i++) {
      each?.();
      t += step;
      st = c.tick(step) as unknown as MacSceneState;
    }
    return st;
  };
  const add = (key: string, nick = key) => {
    const p = mkPlayer(key, nick);
    players.set(key, p);
    c.onJoin(p);
    return p;
  };
  return { c, ctx, store, effects, announces, locks, run, until, add, players, state: () => st };
}

describe('Sokak Maçı — saf formüller', () => {
  it('baskı, şut, penaltı, dakika deterministik', () => {
    expect(pressure(0, 0, 6)).toBe(0);
    expect(pressure(10, 0, 6)).toBeCloseTo(10 / 16);
    expect(pressure(0, 10, 6)).toBeCloseTo(-10 / 16);
    expect(pressure(5, 5, 6)).toBe(0);
    const k = { saveFactor: 1.25, saveBias: 1 };
    expect(shotIsGoal(10, 0, k)).toBe(true);
    expect(shotIsGoal(10, 7, k)).toBe(true); // 7×1.25+1 = 9.75
    expect(shotIsGoal(10, 8, k)).toBe(false); // 11
    const g = data.gifts['3'];
    expect(penaltyScore(10, 20, g)).toEqual({ sut: 20, kaleci: 20, goal: true });
    expect(penaltyScore(10, 21, g)).toEqual({ sut: 20, kaleci: 21, goal: false });
    expect(footballMinute(0, 180)).toBe(1);
    expect(footballMinute(90, 180)).toBe(46);
    expect(footballMinute(179.9, 180)).toBe(90);
    expect(shorterTeam([3, 2])).toBe(1);
    expect(shorterTeam([2, 2], [50, 10])).toBe(1);
    expect(shorterTeam([2, 2])).toBe(0);
  });

  it('takım kelimeleri: aksan duyarsız, ilk kelime; rakam yok', () => {
    const kw = data.teams.map((t) => t.keywords);
    expect(teamForText('turuncu', kw)).toBe(0);
    expect(teamForText('TURUNCU!!', kw)).toBe(0);
    expect(teamForText('Mor', kw)).toBe(1);
    expect(teamForText('şimşekler', kw)).toBe(1);
    expect(teamForText('simsek', kw)).toBe(1);
    expect(teamForText('mor takım', kw)).toBe(1);
    expect(teamForText('kaplan geliyor', kw)).toBe(0);
    expect(teamForText('merhaba', kw)).toBeNull();
    expect(teamForText('', kw)).toBeNull();
    for (const t of data.teams) expect(t.keywords.some((k) => /\d/.test(k))).toBe(false);
  });
});

describe('Sokak Maçı — konsept', () => {
  it('modül tanımı, katılım komutlarında rakam yok, hediye tablosu ve rütbeler', async () => {
    const { c } = await setup();
    expect(mac.id).toBe('mac');
    expect(mac.cornerName).toBe('Sokak Maçı');
    expect(c.joinKeywords).toEqual(expect.arrayContaining(['maç', 'mac', 'top']));
    expect(c.joinKeywords.some((k) => /\d/.test(k))).toBe(false);
    // takım kelimeleri katılım komutu değil (onChat'te takım değiştirebilsin)
    expect(c.joinKeywords).not.toContain('turuncu');
    expect(c.leadRoleName).toBe('Maçın Adamı');
    expect(c.rankNames).toMatchObject({ seyirci: 'Yedek', oyuncu: 'Oyuncu', usta: 'As oyuncu', aday: 'Kaptan adayı', lider: 'Efsane' });
    expect(c.giftLegend).toHaveLength(5);
    expect(c.giftLegend[2]).toMatch(/^K3 Penaltı/);
    // uyum: ekran metinlerinde yasaklı kelimeler yok
    const all = JSON.stringify([data.texts, data.ctaTexts, c.giftLegend, data.roles]).toLocaleLowerCase('tr');
    for (const bad of ['kazan', 'şans', 'çekiliş', 'hediye at', 'gül at']) expect(all).not.toContain(bad);
  });

  it('takım seçimi ve denge: "maç" kısa takıma, "mor" tercih/değiştirme (30 sn bekleme)', async () => {
    const s = await setup();
    const a = s.add('a');
    s.add('b');
    s.add('c');
    s.add('d');
    expect([s.c.teamOf('a'), s.c.teamOf('b'), s.c.teamOf('c'), s.c.teamOf('d')]).toEqual([0, 1, 0, 1]);
    // katılmamış izleyici "mor" yazar → tercih saklanır, onChat true döner (çekirdek oyuna alır), katılınca Mor
    const e = mkPlayer('e', 'E');
    e.joined = false;
    s.players.set('e', e);
    expect(s.c.onChat(e, 'mor')).toBe(true);
    expect(s.c.teamOf('e')).toBeNull();
    e.joined = true;
    s.c.onJoin(e);
    expect(s.c.teamOf('e')).toBe(1);
    // oyuncu takım değiştirir, hemen tekrar değiştiremez
    s.c.onChat(a, 'mor');
    expect(s.c.teamOf('a')).toBe(1);
    s.c.onChat(a, 'turuncu');
    expect(s.c.teamOf('a')).toBe(1);
    s.run(31);
    s.c.onChat(a, 'turuncu');
    expect(s.c.teamOf('a')).toBe(0);
    s.c.onChat(a, 'selam'); // takım komutu değil → yok sayılır
    expect(s.c.teamOf('a')).toBe(0);
  });

  it('baskı → top deterministik: aynı girdi aynı top yolu; tek taraflı beğeni rakip kaleye götürür ve gol olur', async () => {
    const trace = async () => {
      const s = await setup();
      const a = s.add('a');
      const b = s.add('b');
      s.until('play');
      const us: number[] = [];
      let i = 0;
      s.run(6, () => {
        a.sessionLikes += i % 3 === 0 ? 2 : 0; // ~13 beğeni/sn
        b.sessionLikes += i % 7 === 0 ? 1 : 0; // ~3 beğeni/sn
        i++;
        us.push(s.state().b[0]);
      });
      return { s, us, a, b };
    };
    const x = await trace();
    const y = await trace();
    expect(x.us).toEqual(y.us);
    expect(x.s.state().b[0]).toBeGreaterThan(0.1);
    expect(x.s.state().P).toBeGreaterThan(0);
    // devam: sadece Turuncu → kutuya girip şut, savunma yok → gol
    const s = x.s;
    s.until('shot', 60, () => {
      x.a.sessionLikes += 1;
    });
    expect(s.state().shot).toMatchObject({ t: 0, goal: true, kind: 'acik', n: 'a' });
    s.until('goal', 5);
    expect(s.state().sc).toEqual([1, 0]);
    expect(s.effects.find((e) => e.name === 'macGoal')).toMatchObject({ k: 'a', data: { t: 0, sc: [1, 0] } });
    expect(s.state().last).toMatchObject({ t: 0, n: 'a' });
    s.until('ko', 10);
    expect(s.state().b[0]).toBe(0);
  });

  it('kaleci kurtarışı: savunma beğenisi şut anında yeterliyse gol olmaz', async () => {
    const s = await setup();
    const a = s.add('a');
    const b = s.add('b');
    s.until('play');
    // Turuncu baskıyla kutuya kadar gelir
    s.until('shot', 120, () => {
      a.sessionLikes += 1;
      // son bölümde Mor da beğeniye yüklenir (ama top artık kutuya yakın)
      if (s.state().b[0] > 0.7) b.sessionLikes += 1;
    });
    const sh = s.state().shot;
    expect(sh?.t).toBe(0);
    // sonuç formülle aynı (ekrandaki sayılar: hücum ≥ gereken)
    expect(sh?.goal).toBe(sh ? sh.a >= sh.d : false);
  });

  it('pozisyon: savunma son saniyede yüklenirse kaleci kurtarır; deterministik', async () => {
    const run = async (defend: boolean) => {
      const s = await setup();
      const a = s.add('a');
      const b = s.add('b');
      s.until('play');
      s.until('chance', 120, () => {
        a.sessionLikes += 1;
      });
      expect(s.state().ch).toMatchObject({ t: 0, kind: 'acik' });
      s.until('shot', 5, () => {
        a.sessionLikes += 1;
        if (defend) b.sessionLikes += 2;
      });
      return s.state().shot;
    };
    const atk = await run(false);
    const def = await run(true);
    expect(atk?.goal).toBe(true);
    expect(def?.goal).toBe(false);
    expect(def && def.a < def.d).toBe(true);
    expect(await run(true)).toEqual(def);
  });

  it('penaltı (K3): koşu süresindeki beğenilere göre deterministik, ekranda şut/kaleci', async () => {
    const play = async (attackLikes: number, defenseLikes: number) => {
      const s = await setup();
      const a = s.add('a', 'Ali');
      const b = s.add('b', 'Bea');
      s.until('play');
      s.c.onGift(a, 3, 1);
      s.run(1);
      expect(s.state().ph).toBe('pen');
      expect(s.state().pen).toMatchObject({ t: 0, k: 'a', n: 'Ali' });
      expect(s.effects.some((e) => e.name === 'macPenalty' && e.k === 'a')).toBe(true);
      a.sessionLikes += attackLikes;
      b.sessionLikes += defenseLikes;
      s.until('shot', 10);
      const r = s.effects.find((e) => e.name === 'macPenaltyResult');
      return { s, r };
    };
    const g = await play(10, 15); // şut 10×1.5+5 = 20 ≥ 15
    expect(g.r?.data).toMatchObject({ goal: true, sut: 20, kaleci: 15 });
    g.s.until('goal', 5);
    expect(g.s.state().sc).toEqual([1, 0]);
    expect(g.s.state().last).toMatchObject({ kind: 'penalti', n: 'Ali' });
    const k = await play(10, 40);
    expect(k.r?.data).toMatchObject({ goal: false, sut: 20, kaleci: 40 });
    k.s.until('play', 5);
    expect(k.s.state().sc).toEqual([0, 0]);
    expect(k.s.effects.some((e) => e.name === 'macSave')).toBe(true);
  });

  it('maç zamanlaması: devre arası, altın gol, maç sonu, sonraki maç; beraberlik ligde', async () => {
    const s = await setup();
    s.add('a');
    s.add('b');
    expect(s.state().ph).toBe('pre');
    s.until('ko', 10);
    expect(s.state().mn).toBe(1);
    s.until('play', 5);
    s.until('ht', M.halfSeconds + 2);
    expect(s.state().clk).toBe(M.halfSeconds);
    expect(s.effects.some((e) => e.name === 'macHalf')).toBe(true);
    s.until('ko', M.halftimeSeconds + 1);
    expect(s.state().half).toBe(2);
    s.until('play', 5);
    s.until('gg', M.halfSeconds + 2);
    expect(s.state().lm).toBe(true);
    expect(s.effects.some((e) => e.name === 'macLastMinute')).toBe(true);
    expect(s.state().half).toBe(3);
    s.until('end', M.goldenGoalSeconds + 15);
    expect(s.state().end).toMatchObject({ w: null, sc: [0, 0] });
    expect(s.effects.find((e) => e.name === 'macEnd')?.data).toMatchObject({ w: null });
    expect(s.c.leagueTable).toMatchObject({ m: 1, d: 1, w: [0, 0] });
    s.until('pre', M.endSeconds + 1);
    s.until('ko', M.nextSeconds + 1);
    expect(s.state().mn).toBe(2);
    expect(s.state().sc).toEqual([0, 0]);
  });

  it('galibiyet: galip taraftarlara kalıcı rozet, maçın yıldızı, lig tablosu yayınlar arası kalır', async () => {
    const store = memoryStore();
    const s = await setup({ store });
    const a = s.add('a', 'Ali');
    const b = s.add('b', 'Bea');
    const c2 = s.add('c', 'Can');
    s.until('play');
    s.until('end', 2000, () => {
      a.sessionLikes += 1;
      c2.sessionLikes += 0;
    });
    const end = s.state().end;
    expect(end?.w).toBe(0);
    expect(end?.sc[0]).toBeGreaterThan(0);
    expect(end?.mvp).toEqual({ n: 'Ali', t: 0 });
    expect(s.c.record('a')).toMatchObject({ w: 1, m: 1, mvp: 1 });
    expect(s.c.record('a')?.g).toBeGreaterThan(0);
    expect(s.c.record('b')).toMatchObject({ w: 0, m: 1 });
    expect(s.c.record('c')).toMatchObject({ w: 1 }); // sahnedeki galip taraftar
    await s.c.teardown();
    void b;
    // yeni yayın: aynı depo
    const s2 = await setup({ store });
    const lg = store.get<MacLeague>('lig');
    expect(lg).toMatchObject({ m: 1, w: [1, 0], d: 0 });
    expect(s2.c.leagueTable.w).toEqual([1, 0]);
    s2.add('a', 'Ali');
    s2.run(0.3);
    expect(s2.state().pl.find((p) => p[0] === 'a')?.[3]).toBe(1); // ★1 rozet sahnede
  });

  it('hediyeler: K1 güç, K2 korner, K4 kaptan (beğeni çift), K5 Maçın Adamı + şov', async () => {
    const s = await setup();
    const a = s.add('a', 'Ali');
    const b = s.add('b', 'Bea');
    s.until('play');
    s.c.onGift(a, 1, 1);
    s.run(1);
    expect(s.state().R[0]).toBeGreaterThanOrEqual(data.gifts['1'].rate);
    expect(s.state().bo[0]).toBeGreaterThan(0);
    expect(s.effects.some((e) => e.name === 'macCheer' && e.data?.t === 0)).toBe(true);
    // K4: kaptan; beğenileri çift sayılır
    s.c.onGift(b, 4, 1);
    s.run(0.3);
    expect(s.state().cap).toEqual([null, 'b']);
    expect((s.state().pl.find((p) => p[0] === 'b')?.[2] ?? 0) & F_CAP).toBe(F_CAP);
    // K2 korner → korner aşaması → başlık şutu
    s.c.onGift(a, 2, 1);
    s.until('corner', 5);
    expect(s.state().corner).toEqual({ t: 0, n: 'Ali' });
    expect(s.state().b[0]).toBeGreaterThan(0.9);
    s.until('shot', 5);
    expect(s.state().shot).toMatchObject({ kind: 'korner', t: 0, n: 'Ali' });
    s.until('play', 10);
    // K5: Maçın Adamı 10 dk + şov
    s.c.onGift(b, 5, 1);
    expect(s.locks).toEqual([{ key: 'b', ms: 600_000 }]);
    s.until('show', 15);
    expect(s.state().show).toEqual({ t: 1, n: 'Bea' });
    expect(s.effects.some((e) => e.name === 'macShow')).toBe(true);
    const clk = s.state().clk;
    s.run(2);
    expect(s.state().clk).toBe(clk); // şovda saat durur
    s.until('play', 10);
    // paylaşım: tribüne taraftar + kısa güç
    s.c.onShare(a);
    expect(s.state().fans[0]).toBeGreaterThanOrEqual(1);
    expect(s.effects.some((e) => e.name === 'macFans')).toBe(true);
  });

  it('kaptan beğenisi çift sayılır (penaltı koşusunda ölçülür)', async () => {
    const s = await setup();
    const a = s.add('a');
    const b = s.add('b');
    s.until('play');
    s.c.onGift(a, 4, 1); // a kaptan (Turuncu)
    s.c.onGift(b, 3, 1); // Mor penaltı
    s.until('pen', 5);
    const pd0 = s.state().pen?.pd ?? 0;
    a.sessionLikes += 10;
    s.run(0.1);
    // 10 beğeni ×2 + K4 güç
    expect((s.state().pen?.pd ?? 0) - pd0).toBeGreaterThanOrEqual(20);
  });

  it('sahne durumu küçük (60 oyuncu)', async () => {
    const s = await setup();
    for (let i = 0; i < 60; i++) s.add(`tiktok:kullanici_${i}`, `Kullanıcı_${i}_uzun_nick`);
    s.until('play');
    s.run(1);
    const json = JSON.stringify(s.state());
    expect(s.state().pl).toHaveLength(60);
    expect(json.length).toBeLessThan(6000);
  });

  it('GameCore ile: "maç" katılır, "mor" takım değiştirir, beğeniler topu iter', async () => {
    const { core, clock } = await makeCore({ concepts: [mac] });
    const u1 = user('m1', 'Murat');
    const u2 = user('m2', 'Melek');
    feed(core, chat(u1, 'maç'), chat(u2, 'top'));
    const c = core.concepts.active as MacConcept;
    expect(c.teamOf('mock:m1')).toBe(0);
    expect(c.teamOf('mock:m2')).toBe(1);
    clock.advance(5000); // sohbet komut aralığı (moderation.spam)
    feed(core, chat(u2, 'turuncu'));
    expect(c.teamOf('mock:m2')).toBe(0);
    clock.advance(5000);
    feed(core, chat(u2, 'mor'));
    expect(c.teamOf('mock:m2')).toBe(0); // 30 sn bekleme
    for (let i = 0; i < 200; i++) {
      clock.advance(50);
      if (i % 4 === 0) feed(core, like(u1, 3));
      core.tick();
    }
    const st = core.snapshot().scene as unknown as MacSceneState;
    expect(['play', 'chance', 'shot', 'goal', 'ko']).toContain(st.ph);
    expect(st.b[0] > 0 || st.sc[0] > 0).toBe(true);
    expect(st.R[0]).toBeGreaterThan(st.R[1]);
  });
});
