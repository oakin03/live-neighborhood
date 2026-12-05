/**
 * Köşe başına 60 sn "karışım önizlemesi": tipik olay yoğunluğunu (istek akışı) üretir, Phase 2 ses yönetmeninin
 * uygulayacağı bıktırmama kurallarını SİMÜLE eder (minInterval, maxPerMinute, grup bütçesi, aynı dosya art arda yok,
 * perde jitter, eşzamanlı ses tavanı, müzik kısma) ve sonucu assets/audio/_preview/<köşe>.ogg olarak yazar.
 * Dönen istatistik: istenen/çalınan olay sayıları (dakikada olay).
 */
import { join } from 'node:path';
import type { Built } from './build.js';
import { encodeOgg } from './lib/ffmpeg.js';
import { SR, db, lufs, rng, truePeakDb } from './lib/dsp.js';

const AUDIO = join(import.meta.dirname, '..', '..', 'assets', 'audio');
const DUR = 60;

interface Req {
  t: number; // sn
  key: string;
  concept: 'common' | 'halay' | 'kedi' | 'canavar';
  catPitch?: number;
}

/** Kural sabitleri — docs/ses-tasarimi.md ile aynı */
const GROUP_GAP: Record<string, (activity: number, r: () => number) => number> = {
  'kedi-vokal': (a, r) => (6000 - 3000 * a) * (0.85 + r() * 0.3),
  'canavar-vokal': () => 1500,
  bildirim: () => 600,
  hediye: () => 250,
};
const GROUP_MAX: Record<string, number> = { 'kedi-vokal': 16, 'canavar-vokal': 20, bildirim: 20 };
const MAX_VOICES = 4;
const MAX_PER_SEC = 3;

function poisson(r: () => number, perMin: number, key: string, concept: Req['concept'], from = 0, to = DUR): Req[] {
  const out: Req[] = [];
  let t = from;
  const lam = perMin / 60;
  for (;;) {
    t += -Math.log(1 - r()) / lam;
    if (t >= to) break;
    out.push({ t, key, concept });
  }
  return out;
}
const at = (t: number, key: string, concept: Req['concept']): Req => ({ t, key, concept });

function scenario(
  corner: string,
  r: () => number,
): { reqs: Req[]; music: { key: string; concept: Req['concept']; from: number; to: number }[]; activity: number } {
  const c = 'common' as const;
  const base = [
    ...poisson(r, 20, 'join', c),
    ...poisson(r, 3, 'follow', c),
    ...poisson(r, 2, 'share', c),
    ...poisson(r, 8, 'gift1', c),
    ...poisson(r, 3, 'gift2', c),
    ...poisson(r, 1.5, 'gift3', c),
  ];
  const combo: Req[] = [];
  for (const s of [6, 19, 33, 47]) for (let k = 0; k < 6; k++) combo.push(at(s + k * 0.25, 'combo', c));
  if (corner === 'meydan') {
    return {
      activity: 0.7,
      music: [
        { key: 'music_normal', concept: 'halay', from: 0, to: 31.5 },
        { key: 'music_coskulu', concept: 'halay', from: 30, to: DUR },
      ],
      reqs: [
        ...base,
        ...combo,
        at(12, 'announce', c),
        at(22, 'goal', c),
        ...[23, 23.6, 24.1, 25, 26.2].map((t) => at(t, 'firework', c)),
        at(35, 'gift4', c),
        at(40, 'announce', c),
        at(48, 'gift5', c),
        at(55, 'vote_start', c),
      ],
    };
  }
  if (corner === 'kedi') {
    const k = 'kedi' as const;
    const cats = [-2, -1, 0, 1, 2, 0.5, -0.5];
    const vocal = [
      ...poisson(r, 40, 'miyav', k),
      ...poisson(r, 15, 'miyav_yavru', k),
      ...poisson(r, 8, 'trill', k),
      ...poisson(r, 6, 'purr', k),
      at(50, 'hiss', k),
    ].map((q) => ({
      ...q,
      catPitch: cats[Math.floor(r() * cats.length)] as number,
    }));
    return {
      activity: 0.6,
      music: [
        { key: 'ambience', concept: k, from: 0, to: DUR },
        { key: 'ambience_breeze', concept: k, from: 0, to: DUR },
        { key: 'music', concept: k, from: 0, to: DUR },
      ],
      reqs: [
        ...base,
        ...vocal,
        ...poisson(r, 10, 'bell', k),
        ...poisson(r, 12, 'crunch', k),
        ...poisson(r, 6, 'play', k),
        ...poisson(r, 8, 'pop', k),
        at(30, 'announce', c),
        at(42, 'goal', c),
      ],
    };
  }
  const m = 'canavar' as const;
  return {
    activity: 0.6,
    music: [{ key: 'music', concept: m, from: 0, to: DUR }],
    reqs: [
      ...base,
      ...poisson(r, 50, 'munch', m),
      ...poisson(r, 8, 'giggle', m),
      at(10, 'rain', c),
      at(15, 'sneeze', m),
      at(20, 'roar', m),
      at(30, 'grow', m),
      at(30.8, 'roar', m),
      at(40, 'burp', m),
      at(45, 'gift4', c),
      at(52, 'yawn', m),
    ],
  };
}

function resample(x: Float32Array, factor: number): Float32Array {
  if (Math.abs(factor - 1) < 1e-4) return x;
  const n = Math.floor(x.length / factor);
  const o = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const p = i * factor;
    const j = Math.floor(p);
    const f = p - j;
    o[i] = (x[j] as number) * (1 - f) + ((x[j + 1] as number) ?? 0) * f;
  }
  return o;
}

export function renderPreviews(built: Built[]): unknown {
  const stats: Record<string, unknown> = {};
  for (const corner of ['meydan', 'kedi', 'canavar']) {
    const r = rng(corner.length * 977);
    const sc = scenario(corner, r);
    sc.reqs.sort((a, b) => a.t - b.t);
    const N = DUR * SR;
    const L = new Float32Array(N);
    const R = new Float32Array(N);
    const duck = new Float32Array(N); // dB
    const find = (concept: string, key: string) => built.filter((b) => b.spec.concept === concept && b.spec.key === key);
    // ---- yönetmen simülasyonu ----
    const lastKey = new Map<string, number>();
    const histKey = new Map<string, number[]>();
    const lastGroup = new Map<string, number>();
    const histGroup = new Map<string, number[]>();
    const lastFile = new Map<string, number>();
    const voices: { end: number; pri: number }[] = [];
    const recent: number[] = [];
    const reqCount: Record<string, number> = {};
    const played: Record<string, number> = {};
    const groupNext = new Map<string, number>();
    for (const q of sc.reqs) {
      reqCount[q.key] = (reqCount[q.key] ?? 0) + 1;
      const fs = find(q.concept, q.key);
      const spec = fs[0]?.spec;
      if (!spec) continue;
      const tm = q.t * 1000;
      const win = (h: number[] | undefined) => (h ?? []).filter((x) => tm - x < 60000).length;
      if (tm - (lastKey.get(q.key) ?? -1e9) < spec.minIntervalMs) continue;
      if (win(histKey.get(q.key)) >= spec.maxPerMinute) continue;
      if (spec.group) {
        if (tm < (groupNext.get(spec.group) ?? -1e9)) continue;
        if (win(histGroup.get(spec.group)) >= (GROUP_MAX[spec.group] ?? 999)) continue;
      }
      for (let i = voices.length - 1; i >= 0; i--) if ((voices[i] as { end: number }).end <= tm) voices.splice(i, 1);
      const lastSec = recent.filter((x) => tm - x < 1000).length;
      if ((voices.length >= MAX_VOICES || lastSec >= MAX_PER_SEC) && spec.priority < 80) continue;
      // varyant: aynı dosya art arda yok
      let vi = Math.floor(r() * fs.length);
      if (fs.length > 1 && vi === lastFile.get(q.key)) vi = (vi + 1 + Math.floor(r() * (fs.length - 1))) % fs.length;
      lastFile.set(q.key, vi);
      const b = fs[vi] as Built;
      const jit = (r() * 2 - 1) * spec.pitchJitter + (q.catPitch ?? 0);
      const factor = 2 ** (jit / 12);
      const g = spec.gain;
      const src = b.data.map((c) => resample(c, factor));
      const o = Math.round(q.t * SR);
      const sL = src[0] as Float32Array;
      const sR = (src[1] ?? src[0]) as Float32Array;
      // hafif stereo konum (kedi/canavar: sahnedeki yer)
      const pan = spec.category === 'vocal' || spec.category === 'foley' ? r() * 1.2 - 0.6 : 0;
      const a = ((pan + 1) * Math.PI) / 4;
      const gl = g * Math.cos(a) * Math.SQRT2;
      const gr = g * Math.sin(a) * Math.SQRT2;
      for (let i = 0; i < sL.length && o + i < N; i++) {
        L[o + i] = (L[o + i] as number) + (sL[i] as number) * gl;
        R[o + i] = (R[o + i] as number) + (sR[i] as number) * gr;
      }
      if (spec.duckMusic > 0) {
        const att = Math.round(0.08 * SR);
        const rel = Math.round(0.4 * SR);
        const len = sL.length;
        for (let i = -att; i < len + rel && o + i < N; i++) {
          if (o + i < 0) continue;
          const e = i < 0 ? 1 + i / att : i > len ? 1 - (i - len) / rel : 1;
          duck[o + i] = Math.max(duck[o + i] as number, spec.duckMusic * e);
        }
      }
      lastKey.set(q.key, tm);
      histKey.set(q.key, [...(histKey.get(q.key) ?? []), tm]);
      if (spec.group) {
        lastGroup.set(spec.group, tm);
        histGroup.set(spec.group, [...(histGroup.get(spec.group) ?? []), tm]);
        groupNext.set(spec.group, tm + (GROUP_GAP[spec.group]?.(sc.activity, r) ?? 0));
      }
      voices.push({ end: tm + b.seconds * 1000, pri: spec.priority });
      recent.push(tm);
      played[q.key] = (played[q.key] ?? 0) + 1;
    }
    // ---- müzik / ambiyans yatakları (döngü + kısma) ----
    for (const m of sc.music) {
      const b = find(m.concept, m.key)[0];
      if (!b) continue;
      const g = b.spec.gain;
      const a0 = Math.round(m.from * SR);
      const a1 = Math.min(N, Math.round(m.to * SR));
      const xf = Math.round(1.5 * SR);
      const cl = b.data[0] as Float32Array;
      const cr = (b.data[1] ?? cl) as Float32Array;
      for (let i = a0; i < a1; i++) {
        const k = (i - a0) % cl.length;
        let e = 1;
        if (m.from > 0 && i - a0 < xf) e = (i - a0) / xf;
        if (m.to < DUR && a1 - i < xf) e = Math.min(e, (a1 - i) / xf);
        const dk = db(-(duck[i] as number)) * g * e;
        L[i] = (L[i] as number) + (cl[k] as number) * dk;
        R[i] = (R[i] as number) + (cr[k] as number) * dk;
      }
    }
    let tp = truePeakDb([L, R]);
    if (tp > -1) {
      const s = db(-1 - tp);
      for (const c of [L, R]) for (let i = 0; i < N; i++) c[i] = (c[i] as number) * s;
      tp = -1;
    }
    const loud = lufs([L, R]);
    encodeOgg([L, R], join(AUDIO, '_preview', `${corner}.ogg`), 3);
    const sfxPlayed = Object.values(played).reduce((x, y) => x + y, 0);
    const sfxReq = Object.values(reqCount).reduce((x, y) => x + y, 0);
    const vocalKeys = ['miyav', 'miyav_yavru', 'trill', 'purr', 'hiss', 'munch', 'giggle', 'roar', 'burp', 'yawn', 'sneeze'];
    const vocal = vocalKeys.reduce((s, k) => s + (played[k] ?? 0), 0);
    stats[corner] = {
      lufs: +loud.toFixed(1),
      tpDb: +tp.toFixed(1),
      requestedPerMin: sfxReq,
      playedPerMin: sfxPlayed,
      vocalPerMin: vocal,
      requested: reqCount,
      played,
    };
    console.log(
      `  _preview/${corner}.ogg  ${loud.toFixed(1)} LUFS  tepe ${tp.toFixed(1)} dBTP  olay: istenen ${sfxReq}/dk → çalınan ${sfxPlayed}/dk (vokal ${vocal}/dk)`,
    );
  }
  return stats;
}
