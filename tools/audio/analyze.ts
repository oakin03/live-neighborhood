/**
 * Kaynak analizi (dinleyemediğimiz için nesnel ölçüm): her kaydı sessizlikle ayrılmış olaylara böler ve
 * olay başına süre, tepe, ses yüksekliği, temel frekans (otokorelasyon) ve tonallık (0 = gürültü, 1 = saf ton) yazar.
 *   npx tsx tools/audio/analyze.ts 110011 412017 ...   (Freesound kimlikleri)
 */
import { fsFile } from './fetch.js';
import { FREESOUND } from './sources.js';
import { decode } from './lib/ffmpeg.js';
import { SR, db, lufs, sec, toDb } from './lib/dsp.js';

export interface Seg {
  a: number;
  b: number;
  dur: number;
  peakDb: number;
  lufs: number;
  f0: number;
  tonal: number;
}

/** Gürültü tabanına göre uyarlanır eşikli olay bölütleme */
export function segments(x: Float32Array, minGapS = 0.12, relDb = -28): Seg[] {
  const w = sec(0.01);
  const env: number[] = [];
  for (let i = 0; i < x.length; i += w) {
    let s = 0;
    for (let k = i; k < Math.min(x.length, i + w); k++) s += (x[k] as number) ** 2;
    env.push(Math.sqrt(s / w));
  }
  const pk = Math.max(...env, 1e-9);
  const sorted = [...env].sort((p, q) => p - q);
  const floor = sorted[Math.floor(sorted.length * 0.1)] ?? 0;
  const thr = Math.max(pk * db(relDb), Math.min(floor * 3, pk * db(-14)));
  const segs: Seg[] = [];
  let s = -1;
  let last = -1;
  const gap = Math.round(minGapS / 0.01);
  for (let i = 0; i <= env.length; i++) {
    const on = i < env.length && (env[i] as number) > thr;
    if (on) {
      if (s < 0) s = i;
      last = i;
    } else if (s >= 0 && (i - last > gap || i === env.length)) {
      const a = Math.max(0, (s - 2) * w);
      const b = Math.min(x.length, (last + 4) * w);
      segs.push(describe(x, a, b));
      s = -1;
    }
  }
  return segs;
}

export function describe(x: Float32Array, a: number, b: number): Seg {
  const seg = x.subarray(a, b);
  let p = 0;
  for (const v of seg) p = Math.max(p, Math.abs(v));
  // otokorelasyon perde tahmini (en yüksek enerjili 60 ms penceresinde)
  const W = sec(0.06);
  let best = 0;
  let bi = 0;
  for (let i = 0; i + W < seg.length; i += W / 2) {
    let e = 0;
    for (let k = i; k < i + W; k++) e += (seg[k] as number) ** 2;
    if (e > best) {
      best = e;
      bi = i;
    }
  }
  const win = seg.subarray(bi, Math.min(seg.length, bi + W));
  let r0 = 0;
  for (const v of win) r0 += v * v;
  let bestR = 0;
  let lag = 0;
  for (let L = Math.floor(SR / 1500); L < Math.floor(SR / 120); L++) {
    let r = 0;
    for (let k = 0; k + L < win.length; k++) r += (win[k] as number) * (win[k + L] as number);
    if (r > bestR) {
      bestR = r;
      lag = L;
    }
  }
  return { a, b, dur: (b - a) / SR, peakDb: toDb(p), lufs: lufs([seg.slice()]), f0: lag ? SR / lag : 0, tonal: r0 ? bestR / r0 : 0 };
}

if (process.argv[1]?.endsWith('analyze.ts')) {
  const ids = process.argv.slice(2).map(Number);
  for (const s of FREESOUND.filter((f) => !ids.length || ids.includes(f.id))) {
    const x = decode(fsFile(s), 1)[0] as Float32Array;
    const segs = segments(x);
    console.log(`\n#${s.id} ${s.title} (${(x.length / SR).toFixed(2)} s) — ${segs.length} olay`);
    for (const g of segs.slice(0, 14)) {
      console.log(
        `  ${(g.a / SR).toFixed(2)}–${(g.b / SR).toFixed(2)}  ${g.dur.toFixed(2)}s  pk ${g.peakDb.toFixed(1)}  ${g.lufs.toFixed(1)} LUFS  f0 ${g.f0.toFixed(0)}  ton ${g.tonal.toFixed(2)}`,
      );
    }
  }
}
