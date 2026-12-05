import type { Concept, ConceptContext, ConceptModule, SceneState } from '../src/concepts/Concept.js';
import type { AllConfig } from '../src/config/types.js';
import { loadConfig } from '../src/config/loadConfig.js';
import { GameCore } from '../src/core/GameCore.js';
import type { Persistence } from '../src/core/Persistence.js';
import type { Player } from '../src/core/PlayerRegistry.js';
import type { RawEvent, RawUser } from '../src/types.js';
import { silentLogger } from '../src/util/log.js';
import { seededRng } from '../src/util/random.js';

/** Gerçek config/*.json dosyalarından (env boş) derin kopya. */
export function testConfig(mut?: (c: AllConfig) => void): AllConfig {
  const c = structuredClone(loadConfig({ env: {} }));
  mut?.(c);
  return c;
}

export interface FakeCalls {
  setup: number;
  teardown: number;
  joins: string[];
  gifts: { key: string; tier: number; units: number }[];
  combos: number;
  goals: number[];
  follows: string[];
  shares: string[];
  leads: (string | null)[];
  rain: boolean[];
}

/**
 * Sadece testlerde kullanılan sahte konsept (src/concepts altına KONMAZ — sadece Halay açık).
 */
export function fakeConcept(
  id: string,
  name = id.toUpperCase(),
  opts: { failSetup?: boolean; joinKeywords?: string[]; cornerName?: string; onSetup?: (ctx: ConceptContext) => void } = {},
): ConceptModule & { calls: FakeCalls } {
  const calls: FakeCalls = { setup: 0, teardown: 0, joins: [], gifts: [], combos: 0, goals: [], follows: [], shares: [], leads: [], rain: [] };
  return {
    id,
    displayName: name,
    calls,
    create(): Concept {
      let ctx: ConceptContext | null = null;
      return {
        id,
        displayName: name,
        joinKeywords: opts.joinKeywords ?? [id, 'katil'],
        ...(opts.cornerName ? { cornerName: opts.cornerName } : {}),
        roles: [{ id: 'bas', name: `${name} Başı`, description: '', single: true }],
        leadRoleName: `${name} Başı`,
        rankNames: { lider: `${name} Ağası` },
        ctaTexts: ['{kalan} kaldı', 'hedef {hedef}', 'toplam {toplam}'],
        giftLegend: ['K1 test'],
        async setup(c) {
          if (opts.failSetup) throw new Error('kurulum hatası');
          ctx = c;
          calls.setup++;
          opts.onSetup?.(c);
        },
        onJoin: (p: Player) => void calls.joins.push(p.key),
        onLikeBurst() {},
        onLikeGoal: (i) => void calls.goals.push(i),
        onGift: (p, tier, units) => void calls.gifts.push({ key: p.key, tier, units }),
        onGiftCombo: () => void calls.combos++,
        onFollow: (p) => void calls.follows.push(p.key),
        onShare: (p) => void calls.shares.push(p.key),
        onLeadChange: (p) => void calls.leads.push(p?.key ?? null),
        onRainChange: (a) => void calls.rain.push(a),
        tick(): SceneState {
          return { id, stage: ctx?.stage().length ?? 0 };
        },
        async teardown() {
          calls.teardown++;
        },
      };
    },
  };
}

export class Clock {
  constructor(public t = Date.UTC(2026, 10, 28, 12, 0, 0)) {}
  now = () => this.t;
  advance(ms: number): number {
    this.t += ms;
    return this.t;
  }
}

export async function makeCore(
  o: { cfg?: AllConfig; concepts?: ConceptModule[]; persistence?: Persistence | null; clock?: Clock; mut?: (c: AllConfig) => void } = {},
) {
  const clock = o.clock ?? new Clock();
  const cfg =
    o.cfg ??
    testConfig((c) => {
      const mods = o.concepts ?? [fakeConcept('alfa')];
      c.concepts.enabled = mods.map((m) => m.id);
      c.concepts.startWith = mods[0]?.id ?? 'alfa';
      c.concepts.weights = Object.fromEntries(mods.map((m) => [m.id, 1]));
      o.mut?.(c);
    });
  const mods = o.concepts ?? [fakeConcept('alfa')];
  const core = new GameCore({
    cfg,
    concepts: new Map(mods.map((m) => [m.id, m])),
    persistence: o.persistence ?? null,
    log: silentLogger,
    clock: clock.now,
    rng: seededRng(42),
  });
  await core.init('mock');
  return { core, clock, cfg };
}

let seq = 0;
export const user = (id = `u${++seq}`, nick = `Oyuncu${seq}`): RawUser => ({ id, nick });

export const chat = (u: RawUser, text: string, ts = 0): RawEvent => ({ kind: 'chat', platform: 'mock', ts, user: u, text });
export const like = (u: RawUser | undefined, count: number, total?: number): RawEvent => {
  const e: Extract<RawEvent, { kind: 'like' }> = { kind: 'like', platform: 'mock', ts: 0, count };
  if (u) e.user = u;
  if (total !== undefined) e.total = total;
  return e;
};
export const gift = (u: RawUser, tier: 1 | 2 | 3 | 4 | 5, units: number, repeat = 1): RawEvent => ({
  kind: 'gift',
  platform: 'mock',
  ts: 0,
  user: u,
  tier,
  rawName: 'Test',
  units,
  repeat,
});

/** Olayı bus'a verip hemen işler. */
export function feed(core: GameCore, ...evs: RawEvent[]): void {
  for (const e of evs) core.bus.push(e);
  core.bus.drain(1e9, (e) => core.handle(e));
}

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
