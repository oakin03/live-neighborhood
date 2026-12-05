import { describe, expect, it } from 'vitest';
import kurbaga from '../src/concepts/kurbaga/index.js';
import { KurbagaConcept, memoryStore } from '../src/concepts/kurbaga/KurbagaConcept.js';
import {
  chordPitches,
  colorFor,
  hatFor,
  isViraCommand,
  pitchFor,
  pitchHz,
  songForGoal,
  F_NECKLACE,
  F_SOLO,
  type KurbagaSceneState,
  type NoteEffectData,
} from '../src/concepts/kurbaga/shared.js';
import data from '../src/concepts/kurbaga/kurbaga.json' with { type: 'json' };
import type { ConceptContext, ConceptStore } from '../src/concepts/Concept.js';
import type { Player } from '../src/core/PlayerRegistry.js';
import type { Effect } from '../src/shared/protocol.js';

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
  const c = new KurbagaConcept({ bootId: o.bootId ?? 'boot1' });
  await c.setup(ctx);
  const tick = (ms = 50) => {
    env.t += ms;
    return c.tick(ms) as unknown as KurbagaSceneState;
  };
  const add = (p: Player) => {
    players.set(p.key, p);
    c.onJoin(p);
  };
  const notes = () => effects.filter((e) => e.name === 'kurbagaNota').flatMap((e) => (e.data as unknown as NoteEffectData).notes);
  return { c, store, env, effects, announces, locks, tick, add, players, notes };
}

describe('Kurbağa Korosu — modül ve kurallar', () => {
  it('modül keşfi, köşe adı, katılım kelimelerinde rakam yok, ördek yok', () => {
    expect(kurbaga.id).toBe('kurbaga');
    expect(kurbaga.cornerName).toBe('Kurbağa Korosu');
    const c = kurbaga.create();
    expect(c.joinKeywords).toEqual(expect.arrayContaining(['kurbağa', 'kurbaga', 'koro']));
    for (const k of c.joinKeywords) expect(k).not.toMatch(/\d/);
    expect(JSON.stringify(data).toLocaleLowerCase('tr')).not.toMatch(/ördek|kaz\b|kuğu/);
  });

  it('lider adı kısa, 5 hediye sabit ve ekranda yazılı, metinlerde yasaklı ifade yok', async () => {
    const { c } = await setup();
    expect(c.leadRoleName).toBe('Koro Şefi');
    expect(c.leadRoleName.length).toBeLessThanOrEqual(14);
    expect(c.giftLegend).toHaveLength(5);
    for (const [i, g] of c.giftLegend.entries()) expect(g).toMatch(new RegExp(`^K${i + 1} `));
    for (const t of [...c.ctaTexts, ...c.giftLegend, ...Object.values(data.texts)])
      expect(t.toLocaleLowerCase('tr')).not.toMatch(/kazan|şans|çekiliş|hediye at/);
  });

  it('şarkılar 16 adım, perdeler pentatonik aralıkta; akorlar geçerli', () => {
    for (const s of data.songs) {
      expect(s.steps).toHaveLength(16);
      for (const p of s.steps) expect(p >= -1 && p <= 9).toBe(true);
    }
    expect(pitchHz(0)).toBeCloseTo(261.63, 1);
    expect(pitchHz(5)).toBeCloseTo(523.25, 1);
    for (let r = 0; r < 10; r++) for (const p of chordPitches(r)) expect(p >= 0 && p <= 9).toBe(true);
    expect(songForGoal(7, 6)).toBe(1);
  });

  it('görünüm anahtardan deterministik; vırak komutu tanınır', () => {
    expect(colorFor('a')).toBe(colorFor('a'));
    expect(hatFor('a')).toBe(hatFor('a'));
    expect(pitchFor('a')).toBe(pitchFor('a'));
    for (const t of ['vırak', 'virak', 'VIRAAK', 'vırrak!']) expect(isViraCommand(t)).toBe(true);
    for (const t of ['merhaba', 'vırak vırak 5', '12']) expect(isViraCommand(t)).toBe(false);
  });
});

describe('Kurbağa Korosu — oyun', () => {
  it('katılan kurbağa kalıcı kayıt alır, yeni yayında aynı görünüm', async () => {
    const store = memoryStore();
    const a = await setup({ store, bootId: 'x1' });
    a.add(mkPlayer('u1', 'Ali'));
    a.c.record('u1');
    await a.c.teardown();
    const rec = store.getPlayer<{ c: number; h: number; p: number }>('u1');
    expect(rec?.c).toBe(colorFor('u1'));
    const b = await setup({ store, bootId: 'x2', players: [mkPlayer('u1', 'Ali')] });
    b.add(mkPlayer('u1', 'Ali'));
    expect(b.effects.some((e) => e.name === 'kurbagaHatirla')).toBe(true);
    const s = b.tick();
    expect(s.frogs[0]?.[1]).toBe(colorFor('u1'));
  });

  it('beğeni yoksa koro susar; beğeni hızı tempoyu belirler ve nota çıkar', async () => {
    const t = await setup({ players: [mkPlayer('u1', 'Ali'), mkPlayer('u2', 'Ayşe'), mkPlayer('u3', 'Can')] });
    for (const p of t.players.values()) t.c.onJoin(p);
    for (let i = 0; i < 40; i++) t.tick();
    expect(t.notes()).toHaveLength(0);
    let s = t.tick();
    expect(s.mode).toBe('rest');
    t.c.onLikeBurst(10, 1);
    for (let i = 0; i < 100; i++) s = t.tick();
    const slowBpm = s.bpm;
    expect(s.mode).toBe('sing');
    expect(t.notes().length).toBeGreaterThan(0);
    t.c.onLikeBurst(100, 10);
    for (let i = 0; i < 200; i++) s = t.tick();
    expect(s.bpm).toBeGreaterThan(slowBpm);
    expect(s.bpm).toBeLessThanOrEqual(data.tempo.maxBpm);
  });

  it('dakikadaki nota sayısı sınırlı', async () => {
    const t = await setup({ players: [mkPlayer('u1', 'Ali'), mkPlayer('u2', 'Ayşe'), mkPlayer('u3', 'Can')] });
    for (const p of t.players.values()) t.c.onJoin(p);
    t.c.onLikeBurst(1000, 50);
    for (let i = 0; i < 20 * 55; i++) t.tick(50);
    expect(t.notes().length).toBeLessThanOrEqual(data.music.maxNotesPerMinute);
    expect(t.notes().length).toBeGreaterThan(10);
  });

  it('"vırak" katılım sayılır (true), tek nota söyletir, bekleme süresi var', async () => {
    const p = mkPlayer('u1', 'Ali');
    const t = await setup({ players: [p] });
    expect(t.c.onChat(p, 'vırak')).toBe(true);
    t.tick();
    expect(t.notes()).toHaveLength(1);
    expect(t.notes()[0]?.[0]).toBe('u1');
    t.c.onChat(p, 'vırak');
    t.tick();
    expect(t.notes()).toHaveLength(1);
    t.env.t += data.virak.cooldownSeconds * 1000 + 10;
    t.c.onChat(p, 'virak');
    t.tick();
    expect(t.notes()).toHaveLength(2);
    expect(t.c.onChat(p, 'rastgele sohbet')).toBeUndefined();
    expect(t.effects.filter((e) => e.text).every((e) => !/rastgele/.test(e.text ?? ''))).toBe(true);
  });

  it('hediyeler sabit: K1 solo, K2 dalga, K3 kolye (kalıcı), K4 konser, K5 lider kilidi', async () => {
    const p = mkPlayer('u1', 'Ali');
    const q = mkPlayer('u2', 'Ayşe');
    const t = await setup({ players: [p, q] });
    t.add(p);
    t.add(q);
    t.c.onGift(p, 1, 1);
    let s = t.tick();
    expect(s.solo.map((x) => x.k)).toContain('u1');
    expect((s.frogs.find((f) => f[0] === 'u1')?.[4] ?? 0) & F_SOLO).toBeTruthy();
    for (let i = 0; i < 70; i++) s = t.tick();
    expect(t.notes().filter((n) => n[0] === 'u1')).toHaveLength(3);
    t.c.onGift(q, 2, 1);
    expect(t.effects.some((e) => e.name === 'kurbagaDalga')).toBe(true);
    t.c.onGift(p, 3, 1);
    s = t.tick(300);
    expect((s.frogs.find((f) => f[0] === 'u1')?.[4] ?? 0) & F_NECKLACE).toBeTruthy();
    expect(t.c.record('u1')?.fx).toBe(1);
    t.c.onGift(q, 4, 1);
    s = t.tick();
    expect(s.mode).toBe('concert');
    expect(s.concert?.until).toBe(t.env.t - 50 + data.gifts['4'].seconds * 1000);
    t.c.onGift(p, 5, 1);
    expect(t.locks).toEqual([{ key: 'u1', ms: 600_000 }]);
    for (let i = 0; i < 20 * 21; i++) s = t.tick();
    expect(s.concert).toBeNull();
  });

  it('beğeni hedefi: sıradaki öğe açılır, şarkı ilerler, kalıcı; takip rozeti; paylaşım misafir', async () => {
    const store = memoryStore();
    const p = mkPlayer('u1', 'Ali');
    const t = await setup({ store, players: [p] });
    t.add(p);
    expect(t.tick().song).toBe(data.songs[0]?.name);
    t.c.onLikeGoal(0);
    const s = t.tick();
    expect(s.upgrades).toEqual([data.upgrades[0]?.id]);
    expect(s.song).toBe(data.songs[1]?.name);
    expect(t.announces.length).toBe(1);
    expect(store.get<number>('goals')).toBe(1);
    t.c.onFollow(p);
    t.c.onShare(p);
    const s2 = t.tick(300);
    expect(s2.guests).toHaveLength(data.share.guestCount);
    expect(t.c.record('u1')?.gr).toBe(1);
    const again = await setup({ store });
    expect(again.tick().upgrades).toEqual([data.upgrades[0]?.id]);
  });
});
