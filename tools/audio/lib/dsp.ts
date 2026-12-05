/**
 * Küçük DSP kütüphanesi (sentez + işleme + ölçüm). Hepsi 48 kHz Float32, deterministik (tohumlu RNG).
 */
import { SR } from './ffmpeg.js';

export { SR };

export const db = (x: number): number => 10 ** (x / 20);
export const toDb = (x: number): number => (x <= 0 ? -Infinity : 20 * Math.log10(x));
export const sec = (s: number): number => Math.round(s * SR);
export const mtof = (m: number): number => 440 * 2 ** ((m - 69) / 12);

/** mulberry32 — tohumlu, tekrarlanabilir */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---------------- biquad (RBJ) ----------------
export type BqType = 'lowpass' | 'highpass' | 'bandpass' | 'peaking' | 'lowshelf' | 'highshelf';

export class Biquad {
  b0 = 1;
  b1 = 0;
  b2 = 0;
  a1 = 0;
  a2 = 0;
  private x1 = 0;
  private x2 = 0;
  private y1 = 0;
  private y2 = 0;
  constructor(
    public type: BqType,
    f: number,
    q = Math.SQRT1_2,
    gainDb = 0,
  ) {
    this.set(f, q, gainDb);
  }
  set(f: number, q = Math.SQRT1_2, gainDb = 0): void {
    const w = (2 * Math.PI * Math.min(f, SR * 0.49)) / SR;
    const cw = Math.cos(w);
    const sw = Math.sin(w);
    const alpha = sw / (2 * q);
    const A = 10 ** (gainDb / 40);
    let b0: number;
    let b1: number;
    let b2: number;
    let a0: number;
    let a1: number;
    let a2: number;
    switch (this.type) {
      case 'lowpass':
        b0 = (1 - cw) / 2;
        b1 = 1 - cw;
        b2 = (1 - cw) / 2;
        a0 = 1 + alpha;
        a1 = -2 * cw;
        a2 = 1 - alpha;
        break;
      case 'highpass':
        b0 = (1 + cw) / 2;
        b1 = -(1 + cw);
        b2 = (1 + cw) / 2;
        a0 = 1 + alpha;
        a1 = -2 * cw;
        a2 = 1 - alpha;
        break;
      case 'bandpass':
        b0 = alpha;
        b1 = 0;
        b2 = -alpha;
        a0 = 1 + alpha;
        a1 = -2 * cw;
        a2 = 1 - alpha;
        break;
      case 'peaking':
        b0 = 1 + alpha * A;
        b1 = -2 * cw;
        b2 = 1 - alpha * A;
        a0 = 1 + alpha / A;
        a1 = -2 * cw;
        a2 = 1 - alpha / A;
        break;
      case 'lowshelf': {
        const s = 2 * Math.sqrt(A) * alpha;
        b0 = A * (A + 1 - (A - 1) * cw + s);
        b1 = 2 * A * (A - 1 - (A + 1) * cw);
        b2 = A * (A + 1 - (A - 1) * cw - s);
        a0 = A + 1 + (A - 1) * cw + s;
        a1 = -2 * (A - 1 + (A + 1) * cw);
        a2 = A + 1 + (A - 1) * cw - s;
        break;
      }
      default: {
        const s = 2 * Math.sqrt(A) * alpha;
        b0 = A * (A + 1 + (A - 1) * cw + s);
        b1 = -2 * A * (A - 1 + (A + 1) * cw);
        b2 = A * (A + 1 + (A - 1) * cw - s);
        a0 = A + 1 - (A - 1) * cw + s;
        a1 = 2 * (A - 1 - (A + 1) * cw);
        a2 = A + 1 - (A - 1) * cw - s;
      }
    }
    this.b0 = b0 / a0;
    this.b1 = b1 / a0;
    this.b2 = b2 / a0;
    this.a1 = a1 / a0;
    this.a2 = a2 / a0;
  }
  tick(x: number): number {
    const y = this.b0 * x + this.b1 * this.x1 + this.b2 * this.x2 - this.a1 * this.y1 - this.a2 * this.y2;
    this.x2 = this.x1;
    this.x1 = x;
    this.y2 = this.y1;
    this.y1 = y;
    return y;
  }
  run(buf: Float32Array): Float32Array {
    for (let i = 0; i < buf.length; i++) buf[i] = this.tick(buf[i] as number);
    return buf;
  }
}

export function applyFilter(buf: Float32Array, type: BqType, f: number, q = Math.SQRT1_2, g = 0): Float32Array {
  return new Biquad(type, f, q, g).run(buf);
}

// ---------------- tampon yardımcıları ----------------
export const buf = (n: number): Float32Array => new Float32Array(Math.max(0, Math.round(n)));

/** src'yi dst'ye `at` örnekten itibaren gain ile ekler */
export function mixInto(dst: Float32Array, src: Float32Array, at: number, gain = 1): void {
  const o = Math.round(at);
  for (let i = 0; i < src.length; i++) {
    const j = o + i;
    if (j >= 0 && j < dst.length) dst[j] = (dst[j] as number) + (src[i] as number) * gain;
  }
}

/** Döngülü tampona ekleme (taşan kuyruk başa sarılır → kusursuz döngü) */
export function mixWrap(dst: Float32Array, src: Float32Array, at: number, gain = 1): void {
  const n = dst.length;
  const o = Math.round(at);
  for (let i = 0; i < src.length; i++) {
    const j = (((o + i) % n) + n) % n;
    dst[j] = (dst[j] as number) + (src[i] as number) * gain;
  }
}

export function scale(b: Float32Array, g: number): Float32Array {
  for (let i = 0; i < b.length; i++) b[i] = (b[i] as number) * g;
  return b;
}

export function peak(chs: Float32Array[]): number {
  let p = 0;
  for (const c of chs) for (let i = 0; i < c.length; i++) p = Math.max(p, Math.abs(c[i] as number));
  return p;
}

export function fade(b: Float32Array, inS: number, outS: number): Float32Array {
  const fi = sec(inS);
  const fo = sec(outS);
  for (let i = 0; i < fi && i < b.length; i++) b[i] = (b[i] as number) * Math.sin(((i / fi) * Math.PI) / 2) ** 2;
  for (let i = 0; i < fo && i < b.length; i++) {
    const k = b.length - 1 - i;
    b[k] = (b[k] as number) * Math.sin(((i / fo) * Math.PI) / 2) ** 2;
  }
  return b;
}

/** Baş/son sessizliği kırpar (eşik dBFS, kısa pencere RMS). [başlangıç, bitiş) örnek döner. */
export function activeRange(chs: Float32Array[], thrDb = -45, padS = 0.015): [number, number] {
  const n = chs[0]?.length ?? 0;
  const w = sec(0.005);
  const thr = db(thrDb);
  let s = -1;
  let e = -1;
  for (let i = 0; i < n; i += w) {
    let m = 0;
    for (const c of chs) for (let k = i; k < Math.min(n, i + w); k++) m = Math.max(m, Math.abs(c[k] as number));
    if (m > thr) {
      if (s < 0) s = i;
      e = Math.min(n, i + w);
    }
  }
  if (s < 0) return [0, 0];
  return [Math.max(0, s - sec(padS)), Math.min(n, e + sec(padS))];
}

export function slice(chs: Float32Array[], a: number, b: number): Float32Array[] {
  return chs.map((c) => c.slice(Math.max(0, Math.round(a)), Math.min(c.length, Math.round(b))));
}

/** Kayıttan döngü: [a, a+L+X) alınır, son X saniye başa eşit-güç çapraz geçişle bindirilir → uzunluk L, dikiş yok. */
export function crossfadeLoop(chs: Float32Array[], a: number, L: number, X: number): Float32Array[] {
  return chs.map((c) => {
    const out = c.slice(a, a + L);
    for (let i = 0; i < X; i++) {
      const t = i / X;
      const gIn = Math.sin((t * Math.PI) / 2);
      const gOut = Math.cos((t * Math.PI) / 2);
      out[i] = (c[a + i] as number) * gIn + (c[a + L + i] as number) * gOut;
    }
    return out;
  });
}

// ---------------- reverb (Freeverb benzeri) ----------------
class Comb {
  private b: Float32Array;
  private i = 0;
  private f = 0;
  constructor(
    n: number,
    private fb: number,
    private damp: number,
  ) {
    this.b = new Float32Array(n);
  }
  tick(x: number): number {
    const y = this.b[this.i] as number;
    this.f = y * (1 - this.damp) + this.f * this.damp;
    this.b[this.i] = x + this.f * this.fb;
    this.i = (this.i + 1) % this.b.length;
    return y;
  }
}
class Allpass {
  private b: Float32Array;
  private i = 0;
  constructor(n: number) {
    this.b = new Float32Array(n);
  }
  tick(x: number): number {
    const bo = this.b[this.i] as number;
    const y = -x + bo;
    this.b[this.i] = x + bo * 0.5;
    this.i = (this.i + 1) % this.b.length;
    return y;
  }
}

/** Mono girişten stereo yankı (ıslak sinyal). room 0..1, damp 0..1. Döngü için `wrapPasses` ile iki tur çalıştırılır. */
export function reverb(input: Float32Array, room = 0.6, damp = 0.4, loopPasses = 1): Float32Array[] {
  const k = SR / 44100;
  const combs = [1116, 1188, 1277, 1356, 1422, 1491, 1557, 1617];
  const aps = [556, 441, 341, 225];
  const fb = 0.7 + room * 0.28;
  const mk = (spread: number) => ({
    c: combs.map((n) => new Comb(Math.round((n + spread) * k), fb, damp)),
    a: aps.map((n) => new Allpass(Math.round((n + spread) * k))),
  });
  const L = mk(0);
  const R = mk(23);
  const n = input.length;
  const outL = new Float32Array(n);
  const outR = new Float32Array(n);
  for (let p = 0; p < loopPasses; p++) {
    for (let i = 0; i < n; i++) {
      const x = (input[i] as number) * 0.015;
      let l = 0;
      let r = 0;
      for (const c of L.c) l += c.tick(x);
      for (const c of R.c) r += c.tick(x);
      for (const a of L.a) l = a.tick(l);
      for (const a of R.a) r = a.tick(r);
      outL[i] = l;
      outR[i] = r;
    }
  }
  return [outL, outR];
}

// ---------------- ölçüm (ITU-R BS.1770-4) ----------------
function kWeight(c: Float32Array): Float32Array {
  const out = c.slice();
  const s1 = new Biquad('lowpass', 1000);
  s1.b0 = 1.53512485958697;
  s1.b1 = -2.69169618940638;
  s1.b2 = 1.19839281085285;
  s1.a1 = -1.69065929318241;
  s1.a2 = 0.73248077421585;
  const s2 = new Biquad('lowpass', 1000);
  s2.b0 = 1;
  s2.b1 = -2;
  s2.b2 = 1;
  s2.a1 = -1.99004745483398;
  s2.a2 = 0.99007225036621;
  s1.run(out);
  s2.run(out);
  return out;
}

/** Entegre ses yüksekliği (LUFS, kapılı). 0.4 sn'den kısa seste kapısız ortalama. Mono → çift mono gibi (−3 dB düzeltmesi yok, tek kanal). */
export function lufs(chs: Float32Array[]): number {
  const kw = chs.map(kWeight);
  const n = kw[0]?.length ?? 0;
  const blk = sec(0.4);
  const hop = sec(0.1);
  const ms = (a: number, b: number) => {
    let s = 0;
    for (const c of kw) {
      let t = 0;
      for (let i = a; i < b; i++) t += (c[i] as number) ** 2;
      s += t / Math.max(1, b - a);
    }
    return s;
  };
  if (n < blk) return -0.691 + 10 * Math.log10(ms(0, n) + 1e-20);
  const blocks: number[] = [];
  for (let i = 0; i + blk <= n; i += hop) blocks.push(ms(i, i + blk));
  const L = (z: number) => -0.691 + 10 * Math.log10(z + 1e-20);
  const abs = blocks.filter((z) => L(z) > -70);
  if (!abs.length) return -Infinity;
  const mean = (a: number[]) => a.reduce((x, y) => x + y, 0) / a.length;
  const rel = L(mean(abs)) - 10;
  const g = abs.filter((z) => L(z) > rel);
  return L(mean(g.length ? g : abs));
}

/** 4× aşırı örneklemeli gerçek tepe (dBTP) — pencereli sinc ara değerleme */
export function truePeakDb(chs: Float32Array[]): number {
  const taps = 16;
  const os = 4;
  const kern: number[][] = [];
  for (let p = 1; p < os; p++) {
    const fr = p / os;
    const k: number[] = [];
    for (let t = -taps + 1; t <= taps; t++) {
      const x = t - fr;
      const sinc = x === 0 ? 1 : Math.sin(Math.PI * x) / (Math.PI * x);
      const w = 0.5 + 0.5 * Math.cos((Math.PI * x) / taps);
      k.push(sinc * w);
    }
    kern.push(k);
  }
  let m = 0;
  for (const c of chs) {
    for (let i = 0; i < c.length; i++) {
      m = Math.max(m, Math.abs(c[i] as number));
      for (const k of kern) {
        let s = 0;
        for (let t = 0; t < k.length; t++) {
          const j = i + t - taps + 1;
          if (j >= 0 && j < c.length) s += (c[j] as number) * (k[t] as number);
        }
        m = Math.max(m, Math.abs(s));
      }
    }
  }
  return toDb(m);
}

/** Hedef LUFS'a getirir; gerçek tepe tavanı aşılacaksa kazancı düşürür (sınırlayıcı yok → bozulma yok). */
export function normalize(chs: Float32Array[], targetLufs: number, tpCeil = -1): { gainDb: number; lufs: number; tp: number } {
  const cur = lufs(chs);
  let g = targetLufs - cur;
  const tp0 = truePeakDb(chs);
  if (tp0 + g > tpCeil) g = tpCeil - tp0;
  for (const c of chs) scale(c, db(g));
  return { gainDb: g, lufs: cur + g, tp: tp0 + g };
}

/** Yumuşak doyum (tanh) — sentez karışımında sert kırpmayı önler */
export function softClip(b: Float32Array, drive = 1): Float32Array {
  for (let i = 0; i < b.length; i++) b[i] = Math.tanh((b[i] as number) * drive) / Math.tanh(drive);
  return b;
}

/**
 * Döngü dikiş kontrolü: son→ilk örnek sıçraması / kaydın kendi örnek-arası farklarının 99. yüzdeliği.
 * ≤ 1 → sıçrama, sinyalin içindeki sıradan bir adımdan büyük değil (tık yok).
 */
export function seamRatio(chs: Float32Array[]): number {
  let worst = 0;
  for (const c of chs) {
    const n = c.length;
    const d = new Float32Array(n - 1);
    for (let i = 1; i < n; i++) d[i - 1] = Math.abs((c[i] as number) - (c[i - 1] as number));
    d.sort();
    const p99 = (d[Math.floor((n - 2) * 0.99)] as number) + 1e-9;
    const jump = Math.abs((c[0] as number) - (c[n - 1] as number));
    worst = Math.max(worst, jump / p99);
  }
  return worst;
}

/**
 * Basit ileri bakışlı tepe sınırlayıcı (geçici sesler — çıtırtı, çan — hedef ses yüksekliğine çıkabilsin diye).
 * Kazanç: ±W penceresinde gereken en düşük kazanç, W genişlikli kutu süzgeçle yumuşatılır, üstel bırakma.
 */
export function limit(chs: Float32Array[], ceilDb = -1.5, releaseS = 0.06, lookS = 0.002): void {
  const n = chs[0]?.length ?? 0;
  const ceil = db(ceilDb);
  const W = Math.max(1, sec(lookS));
  const req = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    let p = 0;
    for (const c of chs) p = Math.max(p, Math.abs(c[i] as number));
    req[i] = p > ceil ? ceil / p : 1;
  }
  const mn = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    let m = 1;
    for (let k = Math.max(0, i - W); k <= Math.min(n - 1, i + W); k++) m = Math.min(m, req[k] as number);
    mn[i] = m;
  }
  const rel = Math.exp(-1 / (releaseS * SR));
  let g = 1;
  const gs = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const t = mn[i] as number;
    g = t < g ? t : t + (g - t) * rel;
    gs[i] = g;
  }
  // kutu yumuşatma
  let acc = 0;
  const out = new Float32Array(n);
  for (let i = 0; i < n + W; i++) {
    if (i < n) acc += gs[i] as number;
    if (i - W >= 0) acc -= gs[i - W] as number;
    const j = i - Math.floor(W / 2);
    if (j >= 0 && j < n) out[j] = Math.min(acc / Math.min(W, i + 1), mn[j] as number);
  }
  for (const c of chs) for (let i = 0; i < n; i++) c[i] = (c[i] as number) * (out[i] as number);
}
