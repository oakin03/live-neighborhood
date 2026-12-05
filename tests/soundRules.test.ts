import { describe, expect, it } from 'vitest';
import {
  Budget,
  alignedStartMs,
  comboSemis,
  duckDepth,
  duckGain,
  groupGap,
  jitterSemis,
  msToNextBar,
  pickTempoBand,
  type SoundDef,
  TempoGovernor,
  type TempoVariant,
  VariantRotator,
  type Voice,
} from '../web/overlay/src/soundRules.js';

const def = (o: Partial<SoundDef> = {}): SoundDef => ({ variants: ['a.ogg'], priority: 50, ...o });
/** sabit "rastgele" dizi */
const seq = (xs: number[]) => {
  let i = 0;
  return () => xs[i++ % xs.length] as number;
};

describe('Budget — anahtar tavanları', () => {
  it('minIntervalMs dolmadan aynı anahtar çalmaz', () => {
    const b = new Budget({ maxSfxPerSecond: 100 });
    const d = def({ minIntervalMs: 1000 });
    expect(b.check('k', d, 0, []).ok).toBe(true);
    b.commit('k', d, 0);
    expect(b.check('k', d, 999, [])).toEqual({ ok: false, reason: 'key-interval' });
    expect(b.check('k', d, 1000, []).ok).toBe(true);
  });

  it('kayan 60 sn penceresinde maxPerMinute aşılmaz', () => {
    const b = new Budget({ maxSfxPerSecond: 100 });
    const d = def({ maxPerMinute: 3 });
    for (const t of [0, 5000, 10_000]) {
      expect(b.check('k', d, t, []).ok).toBe(true);
      b.commit('k', d, t);
    }
    expect(b.check('k', d, 20_000, [])).toEqual({ ok: false, reason: 'key-minute' });
    // ilk çalış pencereden çıkınca yeniden izin
    expect(b.check('k', d, 60_001, []).ok).toBe(true);
  });

  it('grup boşluğu ve grup dakika tavanı', () => {
    const b = new Budget({ maxSfxPerSecond: 100 }, () => 0.5);
    b.setGroup('g', { minGapMs: 600, maxPerMinute: 2 });
    const a = def({ group: 'g' });
    const c = def({ group: 'g' });
    b.commit('a', a, 0);
    expect(b.check('c', c, 500, [])).toEqual({ ok: false, reason: 'group-gap' });
    expect(b.check('c', c, 600, []).ok).toBe(true);
    b.commit('c', c, 600);
    expect(b.check('a', a, 5000, [])).toEqual({ ok: false, reason: 'group-minute' });
  });

  it('kedi bütçesi: boşluk aktifliğe göre 6 sn → 3 sn (±%15)', () => {
    const rule = { minGapMs: 3000, maxGapMs: 6000, gapJitter: 0.15 };
    expect(groupGap(rule, 0, 0.5)).toBe(6000);
    expect(groupGap(rule, 1, 0.5)).toBe(3000);
    expect(groupGap(rule, 0.5, 0.5)).toBe(4500);
    expect(groupGap(rule, 1, 1)).toBeCloseTo(3450);
    expect(groupGap(rule, 1, 0)).toBeCloseTo(2550);
    // dakikada en fazla: sürekli istek gelse de ≤ 16
    const b = new Budget({ maxSfxPerSecond: 100 }, () => 0.5);
    b.setGroup('kedi-vokal', { ...rule, maxPerMinute: 16 });
    b.activity = 1;
    const m = def({ group: 'kedi-vokal' });
    let played = 0;
    for (let t = 0; t < 60_000; t += 100) {
      if (b.check(`m${t % 3}`, m, t, []).ok) {
        b.commit(`m${t % 3}`, m, t);
        played++;
      }
    }
    expect(played).toBe(16);
  });

  it('saniyede en çok N yeni efekt', () => {
    const b = new Budget({ maxSfxPerSecond: 3 });
    for (let i = 0; i < 3; i++) b.commit(`k${i}`, def(), i * 10);
    expect(b.check('x', def(), 100, [])).toEqual({ ok: false, reason: 'per-second' });
    expect(b.check('x', def(), 1001, []).ok).toBe(true);
  });
});

describe('Budget — öncelik', () => {
  const voices = (now: number): Voice[] => [
    { key: 'join', priority: 5, endAt: now + 500 },
    { key: 'toast', priority: 20, endAt: now + 500 },
    { key: 'gift2', priority: 55, endAt: now + 500 },
    { key: 'combo', priority: 25, endAt: now + 500 },
  ];

  it('ses havuzu doluyken düşük öncelikli yeni ses düşer', () => {
    const b = new Budget({ maxVoices: 4, maxSfxPerSecond: 100 });
    expect(b.check('gift1', def({ priority: 40 }), 0, voices(0))).toEqual({ ok: false, reason: 'voices' });
  });

  it('büyük ses (≥ 80) her zaman çalar: en düşük öncelikli çalanı keser, grup / saniye tavanını aşar', () => {
    const b = new Budget({ maxVoices: 4, maxSfxPerSecond: 1 });
    b.setGroup('hediye', { minGapMs: 10_000 });
    b.commit('gift1', def({ group: 'hediye' }), 0);
    const r = b.check('gift5', def({ priority: 95, group: 'hediye', maxPerMinute: 1 }), 10, voices(10));
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.preempt?.key).toBe('join');
  });

  it('biten sesler havuzda yer tutmaz', () => {
    const b = new Budget({ maxVoices: 4, maxSfxPerSecond: 100 });
    expect(b.check('gift1', def({ priority: 40 }), 1000, voices(0)).ok).toBe(true);
  });

  it('fırtına: saniyede ≥ 50 istek → öncelik < 30 susar, yüksekler çalar', () => {
    const b = new Budget({ maxSfxPerSecond: 1000, maxVoices: 100 });
    for (let i = 0; i < 60; i++) b.check('follow', def({ priority: 55 }), i, []);
    expect(b.check('join', def({ priority: 5 }), 70, [])).toEqual({ ok: false, reason: 'storm' });
    expect(b.check('follow', def({ priority: 55 }), 70, []).ok).toBe(true);
  });
});

describe('VariantRotator', () => {
  it('aynı dosya art arda asla', () => {
    const r = new VariantRotator();
    let prev = -1;
    const counts = [0, 0, 0, 0];
    for (let i = 0; i < 2000; i++) {
      const v = r.next('miyav', 4);
      expect(v).not.toBe(prev);
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(4);
      counts[v] = (counts[v] as number) + 1;
      prev = v;
    }
    // hepsi kullanılır
    for (const c of counts) expect(c).toBeGreaterThan(300);
  });

  it('rng = 0.999… sınırda bile aralık dışına çıkmaz; tek varyant hep 0', () => {
    const r = new VariantRotator(seq([0.9999]));
    expect(r.next('a', 3)).toBe(2);
    expect(r.next('a', 3)).toBe(1);
    expect(new VariantRotator().next('b', 1)).toBe(0);
  });

  it('anahtarlar birbirinden bağımsız', () => {
    const r = new VariantRotator(seq([0]));
    expect(r.next('a', 2)).toBe(0);
    expect(r.next('b', 2)).toBe(0);
    expect(r.next('a', 2)).toBe(1);
  });
});

describe('perde', () => {
  it('tonal kategorilerde jitter ≤ 0,3 yarım ses, vokalde manifest değeri', () => {
    expect(Math.abs(jitterSemis(def({ category: 'ui', pitchJitter: 1 }), 1))).toBeCloseTo(0.3);
    expect(Math.abs(jitterSemis(def({ category: 'vocal', pitchJitter: 1 }), 1))).toBeCloseTo(1);
    expect(jitterSemis(def({ category: 'vocal' }), 1)).toBe(0);
  });
  it('kombo: adım başına +1, en çok +7', () => {
    expect([1, 2, 3, 8, 20].map(comboSemis)).toEqual([0, 1, 2, 7, 7]);
  });
});

describe('müzik kısma zarfı', () => {
  const d = { start: 1000, end: 2000, db: 9 };
  it('atak → tutma → bırakma', () => {
    expect(duckDepth(d, 999, 80, 400)).toBe(0);
    expect(duckDepth(d, 1040, 80, 400)).toBeCloseTo(4.5);
    expect(duckDepth(d, 1080, 80, 400)).toBe(9);
    expect(duckDepth(d, 2000, 80, 400)).toBe(9);
    expect(duckDepth(d, 2200, 80, 400)).toBeCloseTo(4.5);
    expect(duckDepth(d, 2400, 80, 400)).toBe(0);
  });
  it('kısa ses (atak bitmeden biter) tuttuğu seviyeden bırakır — sıçrama yok', () => {
    const s = { start: 0, end: 40, db: 6 };
    expect(duckDepth(s, 40, 80, 400)).toBeCloseTo(3);
    expect(duckDepth(s, 41, 80, 400)).toBeCloseTo(3, 1);
  });
  it('çakışan kısmalarda en derini geçerli; dB → kazanç', () => {
    const g = duckGain([d, { start: 1000, end: 3000, db: 6 }], 1500, 80, 400);
    expect(g).toBeCloseTo(10 ** (-9 / 20));
    expect(duckGain([], 0, 80, 400)).toBe(1);
    expect(duckGain([{ start: 0, end: 100, db: 6 }], 2700, 80, 400)).toBe(1);
  });
});

describe('Meydan tempo bantları', () => {
  const V: TempoVariant[] = [
    { key: 'agir', bpm: 96, beatsPerBar: 4, below: 0.7 },
    { key: 'normal', bpm: 120, beatsPerBar: 2, from: 0.7, to: 1.35 },
    { key: 'coskulu', bpm: 150, beatsPerBar: 2, above: 1.35 },
  ];
  it('ham bantlar', () => {
    expect(pickTempoBand(V, 0.5, null, 0.1)).toBe('agir');
    expect(pickTempoBand(V, 1, null, 0.1)).toBe('normal');
    expect(pickTempoBand(V, 2, null, 0.1)).toBe('coskulu');
  });
  it('histerezis: sınırı ±0,1 aşmadıkça mevcut bant korunur', () => {
    expect(pickTempoBand(V, 0.65, 'normal', 0.1)).toBe('normal');
    expect(pickTempoBand(V, 0.59, 'normal', 0.1)).toBe('agir');
    expect(pickTempoBand(V, 0.78, 'agir', 0.1)).toBe('agir');
    expect(pickTempoBand(V, 0.81, 'agir', 0.1)).toBe('normal');
    expect(pickTempoBand(V, 1.4, 'normal', 0.1)).toBe('normal');
    expect(pickTempoBand(V, 1.46, 'normal', 0.1)).toBe('coskulu');
  });
  it('governor: sınırda gidip gelen tempo dosyayı oynatmaz; en kısa kalış süresi', () => {
    const g = new TempoGovernor(V, 0.1, 8000);
    g.force('normal', 0);
    let switches = 0;
    for (let t = 0; t < 60_000; t += 500) if (g.update(t % 1000 ? 0.66 : 0.74, t)) switches++;
    expect(switches).toBe(0);
    expect(g.update(0.4, 1000)).toBeNull(); // kalış süresi dolmadı
    expect(g.update(0.4, 9000)).toBe('agir');
    expect(g.update(2, 10_000)).toBeNull();
    expect(g.update(2, 17_000)).toBe('coskulu');
  });
  it('ölçü hizası', () => {
    // 120 BPM 2/4 → ölçü 1000 ms
    expect(msToNextBar(0, 120, 2)).toBe(0);
    expect(msToNextBar(250, 120, 2)).toBe(750);
    // 96 BPM 4/4 → ölçü 2500 ms
    expect(msToNextBar(2600, 96, 4)).toBe(2400);
    // normal 48 sn döngüde yarı yol → ağır 60 sn döngüde 30 sn (ölçü başı)
    expect(alignedStartMs(24_000, 48_000, 60_000, 96, 4)).toBe(30_000);
    // coşkulu 51,2 sn (64 ölçü × 800 ms): oran korunur, ölçüye yuvarlanır
    expect(alignedStartMs(24_100, 48_000, 51_200, 150, 2) % 800).toBe(0);
    expect(alignedStartMs(0, 0, 1000, 120)).toBe(0);
  });
});
