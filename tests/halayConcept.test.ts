import { describe, expect, it } from 'vitest';
import halay from '../src/concepts/halay/index.js';
import type { HalaySceneState } from '../src/concepts/halay/shared.js';
import type { Effect } from '../src/shared/protocol.js';
import { Clock, chat, feed, gift, like, makeCore, user } from './helpers.js';

/** Halay konsepti sunucu tarafı (render hariç) — GameCore üzerinden, sabit (rastgele olmayan) hediye etkileri. */
async function setup() {
  const clock = new Clock();
  const { core } = await makeCore({ concepts: [halay], clock });
  const effects: Effect[] = [];
  core.onEffect((e) => effects.push(e));
  const scene = () => {
    core.tick(clock.advance(100));
    return core.snapshot().scene as HalaySceneState;
  };
  return { core, clock, effects, scene };
}

describe('Halay konsepti', () => {
  it('katılım komutları, rütbe adları, çağrı metinleri, hediye listesi', async () => {
    const { core, scene } = await setup();
    feed(core, chat(user('h1'), 'halay'), chat(user('h2'), 'H'), chat(user('h3'), 'halay çekelim'));
    expect(core.registry.joinedCount()).toBe(3);
    const s = scene();
    expect(s.figure).toBe('Govend');
    const snap = core.snapshot();
    expect(snap.leadRoleName).toBe('Halay Başı');
    expect(snap.giftLegend).toHaveLength(5);
    expect(snap.giftLegend[0]).toMatch(/^K1 /);
    expect(snap.cta.length).toBeGreaterThan(0);
  });

  it('K1 mendil, K2 öne çıkma, K3 davulcu→zurnacı, K4 gelin-damat, K5 halay başı kilidi', async () => {
    const { core, effects, scene, clock } = await setup();
    const [a, b, c, d, e] = ['a', 'b', 'c', 'd', 'e'].map((id) => user(`g${id}`, id.toUpperCase()));
    feed(core, gift(a!, 1, 1), gift(b!, 2, 10));
    let s = scene();
    expect(s.mendil).toEqual(['mock:ga']);
    expect(s.featured).toEqual(['mock:gb']);
    feed(core, gift(c!, 3, 100));
    feed(core, gift(d!, 3, 100));
    s = scene();
    expect(s.drummer?.n).toBe('C');
    expect(s.zurna?.n).toBe('D');
    feed(core, gift(c!, 3, 100)); // aynı kişi: süre uzar, koltuk değişmez
    expect(scene().drummer?.n).toBe('C');
    feed(core, gift(e!, 4, 1000));
    expect(scene().wedding?.n).toBe('E');
    feed(core, gift(a!, 5, 10000));
    core.tick(clock.advance(5000));
    expect(core.snapshot().lead?.n).toBe('A');
    expect(effects.map((x) => x.name)).toEqual(expect.arrayContaining(['mendil', 'featured', 'confetti', 'fireworks', 'legend']));
    // süreler dolunca etkiler kalkar
    clock.advance(9000);
    s = scene();
    expect(s.mendil).toEqual([]);
    clock.advance(400_000);
    s = scene();
    expect(s.drummer).toBeNull();
    expect(s.wedding).toBeNull();
  });

  it('beğeni hızı tempoyu artırır; kalp yağmuru coşku; hedefte figür değişir', async () => {
    const { core, effects, scene } = await setup();
    const t0 = scene().tempo;
    const u = user('lk');
    feed(core, like(u, 999));
    for (let i = 0; i < 30; i++) scene();
    expect(scene().tempo).toBeGreaterThan(t0);
    expect(scene().cosku).toBe(true);
    expect(effects.some((e) => e.name === 'cosku')).toBe(true);
    feed(core, like(u, 1)); // 1000 → ilk hedef
    expect(scene().figure).toBe('Delilo');
    expect(effects.some((e) => e.name === 'goal')).toBe(true);
  });

  it('takip kurdelesi, paylaşım misafirleri (en fazla 12), combo', async () => {
    const { core, effects, scene } = await setup();
    const u = user('fs');
    feed(core, { kind: 'follow', platform: 'mock', ts: 0, user: u });
    for (let i = 0; i < 6; i++) feed(core, { kind: 'share', platform: 'mock', ts: 0, user: u });
    feed(core, { kind: 'giftCombo', platform: 'mock', ts: 0, user: u, tier: 1, rawName: 'Gül', repeat: 2 });
    const s = scene();
    expect(s.guests.length).toBe(12);
    expect(s.glow).toEqual(['mock:fs']);
    expect(effects.map((e) => e.name)).toEqual(expect.arrayContaining(['ribbon', 'share', 'combo']));
    await core.concepts.active?.teardown();
  });
});
