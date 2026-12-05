import { describe, expect, it } from 'vitest';
import { ConceptManager, inSeason } from '../src/core/ConceptManager.js';
import { ConceptData } from '../src/core/ConceptData.js';
import { silentLogger } from '../src/util/log.js';
import { Clock, fakeConcept, feed, gift, like, makeCore, testConfig, user } from './helpers.js';

const flush = () => new Promise((r) => setTimeout(r, 0));

describe('ConceptManager', () => {
  function cm(mods = [fakeConcept('alfa'), fakeConcept('beta')], mut?: Parameters<typeof testConfig>[0]) {
    const cfg = testConfig((c) => {
      c.concepts.enabled = mods.map((m) => m.id);
      c.concepts.startWith = mods[0]?.id ?? 'alfa';
      mut?.(c);
    }).concepts;
    const m = new ConceptManager(
      new Map(mods.map((x) => [x.id, x])),
      cfg,
      (id) => ({
        store: new ConceptData(null).scoped(id),
        mahalle: () => null,
        options: cfg.options[id] ?? {},
        log: silentLogger,
        now: () => 0,
        effect() {},
        announce() {},
        lockLead() {},
        stage: () => [],
        player: () => undefined,
      }),
      silentLogger,
    );
    return { m, mods, cfg };
  }

  it('başlatma, bilinmeyen konsept hatası', async () => {
    const { m, mods } = cm();
    await expect(m.start('yok')).rejects.toThrow(/bulunamadı/);
    const switched: [string | null, string][] = [];
    m.onSwitched((a, b) => switched.push([a, b]));
    await m.start('alfa');
    expect(m.active?.id).toBe('alfa');
    expect(mods[0]?.calls.setup).toBe(1);
    expect(switched).toEqual([[null, 'alfa']]);
    expect(m.available()).toEqual(['alfa', 'beta']);
    expect(m.displayName('beta')).toBe('BETA');
    expect(m.displayName('zzz')).toBe('zzz');
    expect(m.weight('alfa')).toBe(1);
    expect(m.weight('yok')).toBe(1);
  });

  it('geçiş: kapanış → bekleme (teardown+setup) → açılış', async () => {
    const { m, mods } = cm();
    await m.start('alfa');
    expect(m.requestSwitch('alfa', 0)).toBe(false); // zaten aktif
    expect(m.requestSwitch('yok', 0)).toBe(false);
    expect(m.requestSwitch('beta', 0)).toBe(true);
    expect(m.requestSwitch('beta', 0)).toBe(false); // geçiş sürüyor
    expect(m.transitionView(1000)).toMatchObject({ phase: 'closing', nextId: 'beta', nextName: 'BETA', progress: 0.5 });
    m.tick(2000);
    expect(m.transitionView(2000)?.phase).toBe('hold');
    await flush();
    expect(mods[0]?.calls.teardown).toBe(1);
    expect(m.active?.id).toBe('beta');
    m.tick(4999);
    expect(m.transitionView(4999)?.phase).toBe('hold');
    m.tick(5000);
    expect(m.transitionView(5000)?.phase).toBe('opening');
    m.tick(7000);
    expect(m.transitioning).toBe(false);
    expect(m.transitionView(7000)).toBeNull();
  });

  it('yeni konsept kurulamazsa eski konsept geri yüklenir', async () => {
    const { m } = cm([fakeConcept('alfa'), fakeConcept('beta', 'B', { failSetup: true })]);
    await m.start('alfa');
    m.requestSwitch('beta', 0);
    m.tick(2000);
    await flush();
    await flush();
    expect(m.active?.id).toBe('alfa');
    m.tick(5000);
    m.tick(7000);
    expect(m.transitioning).toBe(false);
  });

  it('mevsimsel konseptler', () => {
    const { m } = cm([fakeConcept('alfa'), fakeConcept('sahur')], (c) => {
      c.concepts.seasonal = { sahur: { from: '03-01', to: '03-30' } };
    });
    expect(m.enabledIds(new Date(2026, 2, 10).getTime())).toEqual(['alfa', 'sahur']);
    expect(m.enabledIds(new Date(2026, 5, 10).getTime())).toEqual(['alfa']);
  });

  it('inSeason biçimleri', () => {
    const d = new Date(2026, 11, 31);
    expect(inSeason({ from: '12-20', to: '01-05' }, d)).toBe(true);
    expect(inSeason({ from: '12-20', to: '01-05' }, new Date(2026, 0, 3))).toBe(true);
    expect(inSeason({ from: '12-20', to: '01-05' }, new Date(2026, 5, 3))).toBe(false);
    expect(inSeason({ from: '2026-12-01', to: '2026-12-31' }, d)).toBe(true);
    expect(inSeason({ from: '2025-12-01', to: '2025-12-31' }, d)).toBe(false);
    expect(inSeason({ from: 'ramazan-baslangic', to: 'ramazan-bitis' }, d)).toBe(false);
  });
});

describe('Konsept geçişi oyuncu ve puanları korur (GameCore üzerinden)', () => {
  it('puan, rütbe, rozet, takipçi kurdelesi ve lider geçişte aynı kalır', async () => {
    const alfa = fakeConcept('alfa');
    const beta = fakeConcept('beta');
    const clock = new Clock();
    const { core } = await makeCore({ concepts: [alfa, beta], clock });
    const u = user('p1', 'Ayşe');
    feed(core, { kind: 'chat', platform: 'mock', ts: 0, user: u, text: 'alfa' });
    feed(core, gift(u, 3, 100), like(u, 100), { kind: 'follow', platform: 'mock', ts: 0, user: u });
    core.tick(clock.advance(5000));
    const p = core.registry.get('mock:p1');
    if (!p) throw new Error('oyuncu yok');
    const pts = p.sessionPoints;
    expect(pts).toBe(1 + 300 + 10 + 15);
    expect(core.snapshot().lead?.n).toBe('Ayşe');

    expect(core.command('concept.switch', { id: 'beta' })).toBe(true);
    for (let i = 0; i < 10; i++) {
      core.tick(clock.advance(1000));
      await flush();
    }
    expect(core.concepts.active?.id).toBe('beta');
    const after = core.registry.get('mock:p1');
    expect(after).toBe(p);
    expect(after?.sessionPoints).toBe(pts);
    expect(after?.follower).toBe(true);
    expect(after?.joined).toBe(true);
    const snap = core.snapshot();
    expect(snap.lead?.n).toBe('Ayşe');
    expect(snap.leadRoleName).toBe('BETA Başı');
    expect(snap.stage.find((s) => s.k === 'mock:p1')).toBeTruthy();
    expect(beta.calls.leads).toContain('mock:p1');
  });
});
