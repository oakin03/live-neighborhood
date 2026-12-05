import { describe, expect, it } from 'vitest';
import kedi from '../src/concepts/kedi/index.js';
import { KediConcept, memoryStore } from '../src/concepts/kedi/KediConcept.js';
import {
  BREEDS,
  F_ASK_BREED,
  F_BELL,
  F_RIBBON,
  F_YUMAK,
  breedFor,
  collarFor,
  parseBreedCommand,
  toklukLevel,
  type KediSceneState,
} from '../src/concepts/kedi/shared.js';
import data from '../src/concepts/kedi/kedi.json' with { type: 'json' };
import type { ConceptContext, ConceptStore } from '../src/concepts/Concept.js';
import type { Player } from '../src/core/PlayerRegistry.js';
import type { Effect } from '../src/shared/protocol.js';

/** Kedi Sokağı sunucu tarafı — sahte ConceptContext + bellek içi kalıcı depo ile. */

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

async function setup(o: { store?: ConceptStore; bootId?: string; players?: Player[]; t0?: number } = {}) {
  let t = o.t0 ?? 1_000_000;
  const store = o.store ?? memoryStore();
  const players = new Map((o.players ?? []).map((p) => [p.key, p]));
  const effects: Effect[] = [];
  const announces: string[] = [];
  const locks: { key: string; ms: number }[] = [];
  const ctx: ConceptContext = {
    store,
    mahalle: () => null,
    options: {},
    log: { info() {}, warn() {}, error() {}, debug() {}, child() { return this; } } as unknown as ConceptContext['log'],
    now: () => t,
    effect: (e) => void effects.push(e),
    announce: (s) => void announces.push(s),
    lockLead: (key, ms) => void locks.push({ key, ms }),
    stage: () => [...players.values()].filter((p) => p.onStage),
    player: (k) => players.get(k),
  };
  const c = new KediConcept({ bootId: o.bootId ?? 'boot1' });
  await c.setup(ctx);
  const tick = (ms = 300) => {
    t += ms;
    return c.tick(ms) as unknown as KediSceneState;
  };
  const add = (p: Player) => {
    players.set(p.key, p);
    c.onJoin(p);
    return p;
  };
  return { c, ctx, store, effects, announces, locks, tick, add, players, advance: (ms: number) => (t += ms) };
}

describe('Kedi Sokağı — saf yardımcılar', () => {
  it('cins ve tasma oyuncu anahtarından deterministik (rastgele değil)', () => {
    const w = data.breeds.weights;
    for (const k of ['tiktok:1', 'tiktok:abc', 'youtube:UCx', 'mock:zz']) {
      expect(breedFor(k, w)).toBe(breedFor(k, w));
      expect(collarFor(k)).toBe(collarFor(k));
    }
    // 2000 oyuncuda bütün cinsler görülür, ağırlıklar kabaca uyar (tekir > van)
    const counts = new Array(BREEDS.length).fill(0) as number[];
    for (let i = 0; i < 2000; i++) counts[breedFor(`tiktok:u${i}`, w)]!++;
    expect(counts.every((n) => n > 0)).toBe(true);
    expect(counts[BREEDS.indexOf('tekir')]!).toBeGreaterThan(counts[BREEDS.indexOf('van')]!);
  });

  it('tokluk eşikleri 1..5', () => {
    const th = data.tokluk.thresholds;
    expect(toklukLevel(0, th)).toBe(1);
    expect(toklukLevel(149, th)).toBe(1);
    expect(toklukLevel(150, th)).toBe(2);
    expect(toklukLevel(600, th)).toBe(3);
    expect(toklukLevel(1e9, th)).toBe(5);
  });

  it('cins komutu ayrıştırma (Türkçe harfler, takma adlar)', () => {
    expect(parseBreedCommand('cins sarman')).toBe(BREEDS.indexOf('sarman'));
    expect(parseBreedCommand('CİNS Üç Renkli')).toBe(BREEDS.indexOf('ucrenkli'));
    expect(parseBreedCommand('cins van kedisi')).toBe(BREEDS.indexOf('van'));
    expect(parseBreedCommand('cins kara')).toBe(BREEDS.indexOf('siyah'));
    expect(parseBreedCommand('cins köpek')).toBeNull();
    expect(parseBreedCommand('sarman')).toBeNull();
  });

  it('katılım komutlarında rakam yok (rakamlar oy içindir), modül tanımı', async () => {
    const { c } = await setup();
    expect(kedi.id).toBe('kedi');
    expect(c.joinKeywords).toEqual(expect.arrayContaining(['kedi', 'miyav', 'pisi']));
    expect(c.joinKeywords.some((k) => /\d/.test(k))).toBe(false);
    expect(c.cornerName).toBe('Kedi Sokağı');
    expect(c.leadRoleName).toBe('Sokağın Reisi');
    expect(c.rankNames).toMatchObject({ seyirci: 'Yavru', oyuncu: 'Sokak Kedisi', usta: 'Mahalle Kedisi', aday: 'Reis Adayı', lider: 'Reis' });
    expect(c.giftLegend).toHaveLength(5);
    expect(c.giftLegend[3]).toMatch(/^K4 Kedi parkı/);
  });
});

describe('Kedi Sokağı — kalıcı kedi', () => {
  it('tokluk kendi beğenileriyle artar, yayınlar arası kalır; tekrar katılınca "hatırladı" efekti', async () => {
    const store = memoryStore();
    const a = mkPlayer('tiktok:a', 'Ayşe');
    const s1 = await setup({ store, bootId: 'yayin1' });
    s1.add(a);
    expect(s1.effects.some((e) => e.name === 'remember')).toBe(false);
    let st = s1.tick(1100);
    expect(st.cats[0]).toEqual(['tiktok:a', breedFor('tiktok:a', data.breeds.weights), 1, collarFor('tiktok:a'), expect.any(Number)]);
    a.sessionLikes = 400;
    s1.tick(1100);
    a.sessionLikes = 700; // toplam 700 → seviye 3
    st = s1.tick(1100);
    expect(s1.c.levelOf('tiktok:a')).toBe(3);
    expect(s1.effects.filter((e) => e.name === 'grow').map((e) => e.data?.level)).toEqual([2, 3]);
    expect(st.cats[0]?.[2]).toBe(3);
    await s1.c.teardown(); // kalıcıya yazar
    expect(store.getPlayer<{ lk: number }>('tiktok:a')?.lk).toBe(700);

    // aynı yayında konsept değişip geri gelinirse sessionLikes iki kez sayılmaz
    const s1b = await setup({ store, bootId: 'yayin1', players: [a] });
    s1b.add(a);
    expect(s1b.effects.some((e) => e.name === 'remember')).toBe(false);
    a.sessionLikes = 800;
    s1b.tick(1100);
    await s1b.c.teardown();
    expect(store.getPlayer<{ lk: number }>('tiktok:a')?.lk).toBe(800);

    // yeni yayın: sessionLikes sıfırdan başlar, toplam üstüne eklenir
    const a2 = mkPlayer('tiktok:a', 'Ayşe');
    const s2 = await setup({ store, bootId: 'yayin2' });
    s2.add(a2);
    const rem = s2.effects.find((e) => e.name === 'remember');
    expect(rem?.text).toContain("@Ayşe'in kedisi seni hatırladı");
    a2.sessionLikes = 1300; // 800 + 1300 = 2100 → seviye 4
    s2.tick(1100);
    expect(s2.c.levelOf('tiktok:a')).toBe(4);
    expect(s2.c.record('tiktok:a')?.j).toBe(2);
    expect(s2.announces.some((x) => x.includes('tombullaştı'))).toBe(true);
  });

  it("YouTube'da kişi bazlı beğeni yok → kedi sohbet katılımıyla büyür (30 sn aralıklı)", async () => {
    const y = mkPlayer('youtube:UC1', 'Mehmet', 'youtube');
    const s = await setup();
    s.add(y);
    const gap = data.tokluk.youtubeChatGapSeconds * 1000;
    let t = 5_000_000;
    // her katılım 30 puan → 150 için 5 katılım
    for (let i = 0; i < 5; i++) {
      y.lastActiveAt = t;
      s.tick(1100);
      y.lastActiveAt = t + 1000; // aralık dolmadan ikinci mesaj sayılmaz
      s.tick(1100);
      t += gap + 1;
    }
    expect(s.c.record('youtube:UC1')?.ch).toBe(5);
    expect(s.c.levelOf('youtube:UC1')).toBe(2);
  });

  it('takip → kalıcı kurdele, paylaşım → 3 misafir yavru + parıltı', async () => {
    const s = await setup();
    const a = s.add(mkPlayer('tiktok:f', 'Fato'));
    s.c.onFollow(a);
    s.c.onShare(a);
    const st = s.tick(300);
    expect(st.cats[0]![4] & F_RIBBON).toBeTruthy();
    expect(st.guests).toHaveLength(3);
    s.advance(21_000);
    expect(s.tick(300).guests).toHaveLength(0);
    await s.c.teardown();
    expect(s.store.getPlayer<{ rib?: number }>('tiktok:f')?.rib).toBe(1);
  });
});

describe('Kedi Sokağı — hediyeler (sabit etkiler)', () => {
  it('K1 yumak 8 sn, K2 adına kedi evi (kalıcı, en çok 12), K4 park 25 sn, K5 reis kilidi', async () => {
    const store = memoryStore();
    const s = await setup({ store });
    const a = s.add(mkPlayer('tiktok:k1', 'Ali'));
    s.c.onGift(a, 1, 1);
    let st = s.tick(300);
    expect(st.cats[0]![4] & F_YUMAK).toBeTruthy();
    s.advance(8500);
    st = s.tick(300);
    expect(st.cats[0]![4] & F_YUMAK).toBeFalsy();

    for (let i = 0; i < 14; i++) s.c.onGift(mkPlayer(`tiktok:h${i}`, `Ev${i}`), 2, 10);
    s.c.onGift(mkPlayer('tiktok:h5', 'Ev5'), 2, 10); // aynı kişi: evi en sona taşınır, çoğalmaz
    st = s.tick(300);
    expect(st.evler).toHaveLength(12);
    expect(st.evler.at(-1)).toEqual({ n: 'Ev5', f: 1 });
    expect(st.evler.filter((h) => h.n === 'Ev5')).toHaveLength(1);
    expect(st.evler.some((h) => h.n === 'Ev0')).toBe(false); // en eski çıktı
    expect(store.get<unknown[]>('evler')).toHaveLength(12);

    s.c.onGift(a, 4, 1000);
    st = s.tick(300);
    expect(st.park?.n).toBe('Ali');
    s.advance(26_000);
    expect(s.tick(300).park).toBeNull();

    s.c.onGift(a, 5, 10000);
    expect(s.locks).toEqual([{ key: 'tiktok:k1', ms: 600_000 }]);
    expect(s.effects.map((e) => e.name)).toEqual(expect.arrayContaining(['yumak', 'house', 'park', 'reis']));

    // yeni yayında evler sokakta kalır ama "taze" değildir
    await s.c.teardown();
    const s2 = await setup({ store, bootId: 'yayin2' });
    expect(s2.tick(300).evler.every((h) => h.f === 0)).toBe(true);
  });

  it('K3: altın çan kalıcı + 60 sn içinde "cins sarman" ile cins seçimi; süre geçince komut etkisiz', async () => {
    const store = memoryStore();
    const s = await setup({ store });
    const a = s.add(mkPlayer('tiktok:c3', 'Can'));
    const b = s.add(mkPlayer('tiktok:c4', 'Bora'));
    s.c.onChat(a, 'cins sarman'); // K3 yok → etkisiz
    expect(s.c.record('tiktok:c3')?.b).toBe(breedFor('tiktok:c3', data.breeds.weights));
    s.c.onGift(a, 3, 100);
    s.c.onGift(b, 3, 100);
    let st = s.tick(300);
    expect(st.cats.find((c) => c[0] === 'tiktok:c3')![4] & (F_BELL | F_ASK_BREED)).toBe(F_BELL | F_ASK_BREED);
    s.c.onChat(a, 'cins van kedisi');
    st = s.tick(300);
    expect(st.cats.find((c) => c[0] === 'tiktok:c3')![1]).toBe(BREEDS.indexOf('van'));
    expect(s.effects.find((e) => e.name === 'breed')?.data?.name).toBe('Van Kedisi');
    // Bora süreyi kaçırır → cinsi aynı kalır, çan yine kalıcı
    s.advance(61_000);
    s.c.onChat(b, 'cins siyah');
    expect(s.c.record('tiktok:c4')?.b).toBe(breedFor('tiktok:c4', data.breeds.weights));
    await s.c.teardown();
    expect(store.getPlayer<{ b: number; bell: number; cb: number }>('tiktok:c3')).toMatchObject({ b: BREEDS.indexOf('van'), bell: 1, cb: 1 });
    expect(store.getPlayer<{ bell: number }>('tiktok:c4')?.bell).toBe(1);
    // seçilen cins sonraki yayında da korunur
    const s2 = await setup({ store, bootId: 'yayin2' });
    s2.add(mkPlayer('tiktok:c3', 'Can'));
    expect(s2.tick(300).cats[0]![1]).toBe(BREEDS.indexOf('van'));
  });
});

describe('Kedi Sokağı — topluluk hedefleri', () => {
  it('her hedef sıradaki süslemeyi açar, kalıcıdır; yeni yayında kaldığı yerden devam eder', async () => {
    const store = memoryStore();
    const s = await setup({ store });
    expect(s.tick().next).toBe('Su kabı');
    expect(s.c.ctaTexts.some((t) => t.includes('yeni süs: Su kabı'))).toBe(true);
    s.c.onLikeGoal(0);
    s.c.onLikeGoal(1);
    const st = s.tick();
    expect(st.upgrades).toEqual(['su', 'mama']);
    expect(st.next).toBe('Kedi evleri sırası');
    expect(s.effects.filter((e) => e.name === 'upgrade').map((e) => e.data?.id)).toEqual(['su', 'mama']);
    expect(s.announces).toContain('✨ Sokağa yeni süs: Mama kapları!');
    expect(store.get<string[]>('upgrades')).toEqual(['su', 'mama']);
    // yeni yayın: hedef indeksi 0'dan başlasa da sıradaki süsleme açılır
    const s2 = await setup({ store, bootId: 'yayin2' });
    s2.c.onLikeGoal(0);
    expect(s2.tick().upgrades).toEqual(['su', 'mama', 'evler']);
    // hepsi açılınca şenlik
    for (let i = 0; i < 20; i++) s2.c.onLikeGoal(i);
    expect(s2.tick().upgrades).toHaveLength(data.upgrades.length);
    expect(s2.tick().next).toBeNull();
    expect(s2.announces.at(-1)).toContain('Sokak şenliği');
  });

  it('beğeni hızı iştahı, kalp yağmuru mama yağmurunu açar', async () => {
    const s = await setup();
    s.c.onLikeBurst(0, 80);
    let st = s.tick();
    for (let i = 0; i < 80; i++) st = s.tick(50);
    expect(st.appetite).toBeGreaterThan(0.9);
    s.c.onRainChange(true);
    expect(s.tick().rain).toBe(true);
    expect(s.effects.some((e) => e.name === 'mamaRain')).toBe(true);
  });

  it('60 kedilik sahne durumu küçük kalır', async () => {
    const players = Array.from({ length: 60 }, (_, i) => mkPlayer(`tiktok:user${i}`, `Kullanıcı${i}`));
    const s = await setup({ players });
    for (const p of players) s.c.onJoin(p);
    const st = s.tick(300);
    expect(st.cats).toHaveLength(60);
    expect(JSON.stringify(st).length).toBeLessThan(4000);
  });
});
