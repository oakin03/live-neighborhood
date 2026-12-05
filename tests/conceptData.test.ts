import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { ConceptContext } from '../src/concepts/Concept.js';
import { ConceptData } from '../src/core/ConceptData.js';
import { Persistence } from '../src/core/Persistence.js';
import type { Logger } from '../src/util/log.js';
import { silentLogger } from '../src/util/log.js';
import { Clock, fakeConcept, makeCore } from './helpers.js';

const dirs: string[] = [];
const open: Persistence[] = [];
afterEach(() => {
  for (const p of open.splice(0)) p.close();
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

function tempDb(): string {
  const d = mkdtempSync(join(tmpdir(), 'halay-store-'));
  dirs.push(d);
  return join(d, 'test.db');
}
async function openDb(file: string): Promise<Persistence> {
  const p = await Persistence.open(file);
  open.push(p);
  return p;
}
function recLogger(): Logger & { warns: string[] } {
  const warns: string[] = [];
  const l: Logger & { warns: string[] } = {
    ...silentLogger,
    warns,
    warn: (m: string) => void warns.push(m),
    child: () => l,
  };
  return l;
}

describe('ConceptData (ctx.store)', () => {
  it('dosya DB: yazılanlar Persistence yeniden açılınca geri gelir', async () => {
    const file = tempDb();
    const p1 = await openDb(file);
    const d1 = new ConceptData(p1);
    const kedi = d1.scoped('kedi');
    kedi.setPlayer('tiktok:1', { cins: 'tekir', boy: 3 });
    kedi.set('susler', ['fener', 'çiçek']);
    expect(d1.pending).toBe(2);
    expect(p1.count('concept_player_data')).toBe(0); // henüz flush yok (toplu yazma)
    expect(d1.flush(1000)).toBe(2);
    expect(d1.pending).toBe(0);
    p1.close();
    open.splice(open.indexOf(p1), 1);

    const p2 = await openDb(file);
    const d2 = new ConceptData(p2);
    expect(d2.scoped('kedi').getPlayer('tiktok:1')).toEqual({ cins: 'tekir', boy: 3 });
    expect(d2.scoped('kedi').get('susler')).toEqual(['fener', 'çiçek']);
    // konseptler birbirinin verisini görmez
    expect(d2.scoped('halay').getPlayer('tiktok:1')).toBeUndefined();
    expect(d2.scoped('halay').get('susler')).toBeUndefined();
  });

  it('senkron okuma önbellekten; yazılan değer kopyalanır; undefined silme', async () => {
    const p = await openDb(':memory:');
    const d = new ConceptData(p);
    const s = d.scoped('kedi');
    const obj = { n: 1 };
    s.setPlayer('a', obj);
    obj.n = 99; // set sonrası değişiklik kayıtlı değeri bozmaz
    expect(s.getPlayer('a')).toEqual({ n: 1 });
    // flush öncesi DB boş ama okuma önbellekten
    expect(p.loadConceptPlayer('kedi', 'a')).toBeUndefined();
    d.flush(1);
    expect(p.loadConceptPlayer('kedi', 'a')).toBe('{"n":1}');
    // "yok" sonucu da önbelleğe alınır, sonradan DB'ye doğrudan yazılan görülmez (tek kaynak: store)
    expect(s.getPlayer('b')).toBeUndefined();
    p.flushConceptData([{ kind: 'player', conceptId: 'kedi', key: 'b', json: '{"x":1}' }], 2);
    expect(s.getPlayer('b')).toBeUndefined();
    // silme
    s.setPlayer('a', undefined);
    s.set('k', 5);
    d.flush(3);
    expect(p.loadConceptPlayer('kedi', 'a')).toBeUndefined();
    s.set('k', null);
    d.flush(4);
    expect(p.loadConceptState('kedi')).toEqual([]);
  });

  it('boyut sınırı: 8 KB üstü reddedilir (uyarı), eski değer kalır', async () => {
    const log = recLogger();
    const d = new ConceptData(null, log);
    const s = d.scoped('kedi');
    s.setPlayer('a', { ok: true });
    s.setPlayer('a', { big: 'x'.repeat(9000) });
    expect(s.getPlayer('a')).toEqual({ ok: true });
    s.set('cok', 'y'.repeat(8200));
    expect(s.get('cok')).toBeUndefined();
    expect(log.warns.filter((w) => w.includes('bayt'))).toHaveLength(2);
    // döngüsel nesne → reddedilir, çökmez
    const cyc: Record<string, unknown> = {};
    cyc.self = cyc;
    s.set('dongu', cyc);
    expect(s.get('dongu')).toBeUndefined();
    expect(log.warns.length).toBe(3);
  });

  it('kalıcılık kapalı: bellek içi çalışır, flush hiçbir şey yazmaz', () => {
    const d = new ConceptData(null);
    expect(d.persistent).toBe(false);
    const s = d.scoped('kedi');
    expect(d.scoped('kedi')).toBe(s); // aynı kapsam nesnesi
    s.setPlayer('a', 1);
    s.set('b', 'iki');
    expect(d.flush(1)).toBe(0);
    expect(s.getPlayer('a')).toBe(1);
    expect(s.get('b')).toBe('iki');
  });

  it('GameCore: ctx.store konsepte verilir, flush döngüsü ve kapanışta yazılır', async () => {
    const file = tempDb();
    const p = await openDb(file);
    let ctx: ConceptContext | null = null;
    const mod = fakeConcept('alfa');
    const create = mod.create.bind(mod);
    mod.create = () => {
      const c = create();
      const setup = c.setup.bind(c);
      c.setup = async (x) => {
        ctx = x;
        await setup(x);
      };
      return c;
    };
    const clock = new Clock();
    const { core, cfg } = await makeCore({ concepts: [mod], persistence: p, clock });
    expect(ctx).not.toBeNull();
    const c = ctx as unknown as ConceptContext;
    c.store.setPlayer('mock:1', { kedi: 'sarman' });
    c.store.set('gun', 3);
    expect(c.mahalle()?.corners.map((x) => x.id)).toEqual(['alfa']);
    core.tick(clock.advance(cfg.app.persistence.flushSeconds * 1000 + 10));
    expect(p.loadConceptPlayer('alfa', 'mock:1')).toBe('{"kedi":"sarman"}');
    c.store.set('gun', 4);
    await core.shutdown();
    expect(p.loadConceptState('alfa')).toEqual([{ key: 'gun', value: '4' }]);
  });
});
