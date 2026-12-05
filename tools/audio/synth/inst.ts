/**
 * Sentez enstrümanları (projenin özgün sesleri — CC0). Hepsi mono Float32 tampon döndürür.
 */
import { Biquad, SR, applyFilter, buf, fade, sec } from '../lib/dsp.js';

const TAU = Math.PI * 2;

function polyBlep(t: number, dt: number): number {
  if (t < dt) {
    const x = t / dt;
    return x + x - x * x - 1;
  }
  if (t > 1 - dt) {
    const x = (t - 1) / dt;
    return x * x + x + x + 1;
  }
  return 0;
}

/**
 * Frekans dizisinden bant sınırlı testere + darbe karışımı (kamış sesi). Başlangıç fazı `phase0`.
 * `mixPulse` 0..1, `duty` darbe genişliği.
 */
export function reedOsc(freq: Float32Array, mixPulse = 0.45, duty = 0.32, phase0 = 0): Float32Array {
  const out = buf(freq.length);
  let ph = phase0;
  for (let i = 0; i < freq.length; i++) {
    const dt = (freq[i] as number) / SR;
    let saw = 2 * ph - 1 - polyBlep(ph, dt);
    let ph2 = ph + (1 - duty);
    if (ph2 >= 1) ph2 -= 1;
    saw = saw * (1 - mixPulse);
    const p1 = 2 * ph - 1 - polyBlep(ph, dt);
    const p2 = 2 * ph2 - 1 - polyBlep(ph2, dt);
    out[i] = saw + (p1 - p2) * 0.5 * mixPulse;
    ph += dt;
    if (ph >= 1) ph -= 1;
  }
  return out;
}

export function sine(f: number, dur: number, phase = 0): Float32Array {
  const n = sec(dur);
  const o = buf(n);
  for (let i = 0; i < n; i++) o[i] = Math.sin(phase + (TAU * f * i) / SR);
  return o;
}

/** Üstel sönüm zarfı (attack sn, decay zaman sabiti sn) */
export function envAD(n: number, att: number, tau: number): Float32Array {
  const o = buf(n);
  const a = Math.max(1, sec(att));
  for (let i = 0; i < n; i++) o[i] = i < a ? i / a : Math.exp(-(i - a) / (tau * SR));
  return o;
}

export function mul(a: Float32Array, b: Float32Array): Float32Array {
  for (let i = 0; i < a.length; i++) a[i] = (a[i] as number) * ((b[i] as number) ?? 0);
  return a;
}

export function noise(n: number, r: () => number): Float32Array {
  const o = buf(n);
  for (let i = 0; i < n; i++) o[i] = r() * 2 - 1;
  return o;
}

/** Davul "düm": tokmak — perdesi düşen gövde + deri tokluğu + kısa tokmak gürültüsü */
export function davulDum(r: () => number, vel = 1, pitch = 1): Float32Array {
  const dur = 0.75;
  const n = sec(dur);
  const o = buf(n);
  let ph = 0;
  for (let i = 0; i < n; i++) {
    const t = i / SR;
    const f = (58 + 70 * Math.exp(-t / 0.035)) * pitch;
    ph += (TAU * f) / SR;
    const body = Math.sin(ph) * Math.exp(-t / 0.22);
    const over = Math.sin(ph * 1.58 + 0.3) * Math.exp(-t / 0.08) * 0.35;
    o[i] = body + over;
  }
  const nz = noise(sec(0.09), r);
  applyFilter(nz, 'bandpass', 700 * pitch, 0.9);
  for (let i = 0; i < nz.length; i++) o[i] = (o[i] as number) + (nz[i] as number) * 0.55 * Math.exp(-i / (0.018 * SR));
  return mulScalar(o, vel);
}

/** Davul "tek": ince çubuk (çırpı) — parlak, kuru tık */
export function davulTek(r: () => number, vel = 1, bright = 1): Float32Array {
  const n = sec(0.16);
  const nz = noise(n, r);
  applyFilter(nz, 'bandpass', 2600 * bright, 1.2);
  applyFilter(nz, 'highpass', 900);
  const o = buf(n);
  let ph = 0;
  for (let i = 0; i < n; i++) {
    const t = i / SR;
    ph += (TAU * 410 * bright) / SR;
    o[i] = (nz[i] as number) * 1.4 * Math.exp(-t / 0.028) + Math.sin(ph) * 0.35 * Math.exp(-t / 0.03);
  }
  return mulScalar(o, vel);
}

/** Def (zilli tef): zil şıkırtısı — yüksek geçiren gürültü, birkaç minik vuruş */
export function defJingle(r: () => number, vel = 1): Float32Array {
  const n = sec(0.22);
  const o = buf(n);
  for (let k = 0; k < 3; k++) {
    const off = sec(0.006 * k + r() * 0.004);
    const nz = noise(n - off, r);
    applyFilter(nz, 'highpass', 6500);
    applyFilter(nz, 'peaking', 9000, 2, 6);
    for (let i = 0; i < nz.length; i++) o[i + off] = (o[i + off] as number) + (nz[i] as number) * Math.exp(-i / (0.05 * SR)) * (k === 0 ? 1 : 0.5);
  }
  return mulScalar(o, vel * 0.6);
}

export function mulScalar(a: Float32Array, g: number): Float32Array {
  for (let i = 0; i < a.length; i++) a[i] = (a[i] as number) * g;
  return a;
}

/** Karplus-Strong telli (naylon gitar / saz benzeri). `bright` 0..1 */
export function pluck(f: number, dur: number, r: () => number, bright = 0.5, vel = 1): Float32Array {
  const n = sec(dur);
  const o = buf(n);
  const N = Math.max(2, Math.round(SR / f));
  const line = new Float32Array(N);
  for (let i = 0; i < N; i++) line[i] = r() * 2 - 1;
  // ilk gürültüyü yumuşat (parlaklık)
  const lp = new Biquad('lowpass', 800 + bright * 6000, 0.6);
  for (let i = 0; i < N; i++) line[i] = lp.tick(line[i] as number);
  let idx = 0;
  let prev = 0;
  const damp = 0.996 - (1 - bright) * 0.004;
  for (let i = 0; i < n; i++) {
    const cur = line[idx] as number;
    const nx = 0.5 * (cur + prev) * damp;
    prev = cur;
    line[idx] = nx;
    o[i] = cur;
    idx = (idx + 1) % N;
  }
  fade(o, 0.002, Math.min(0.08, dur * 0.3));
  return mulScalar(o, vel);
}

/** FM çan / kalimba / müzik kutusu. ratio taşıyıcı/modülatör, index başlangıç modülasyon derinliği */
export function fmBell(f: number, dur: number, ratio = 3.5, index = 2.5, tau = 0.6, vel = 1): Float32Array {
  const n = sec(dur);
  const o = buf(n);
  for (let i = 0; i < n; i++) {
    const t = i / SR;
    const e = Math.exp(-t / tau);
    const m = Math.sin(TAU * f * ratio * t) * index * Math.exp(-t / (tau * 0.4));
    o[i] = Math.sin(TAU * f * t + m) * e * Math.min(1, t / 0.002);
  }
  fade(o, 0, Math.min(0.05, dur * 0.2));
  return mulScalar(o, vel);
}

/** Marimba benzeri: temel + 4× kısmi (hızlı söner), yumuşak tokmak */
export function marimba(f: number, dur: number, vel = 1): Float32Array {
  const n = sec(dur);
  const o = buf(n);
  for (let i = 0; i < n; i++) {
    const t = i / SR;
    o[i] =
      (Math.sin(TAU * f * t) * Math.exp(-t / 0.35) +
        Math.sin(TAU * f * 3.93 * t) * 0.3 * Math.exp(-t / 0.05) +
        Math.sin(TAU * f * 9.2 * t) * 0.08 * Math.exp(-t / 0.015)) *
      Math.min(1, t / 0.0015);
  }
  fade(o, 0, 0.03);
  return mulScalar(o, vel);
}

/** Pirinç nefesli (fanfar): eşzamanlı testere yığını + açılan alçak geçiren süzgeç */
export function brass(f: number, dur: number, vel = 1, detune = 0.004): Float32Array {
  const n = sec(dur);
  const fr = buf(n);
  const o = buf(n);
  for (const d of [-detune, 0, detune]) {
    for (let i = 0; i < n; i++) fr[i] = f * (1 + d) * (1 + 0.003 * Math.sin((TAU * 5.5 * i) / SR) * Math.min(1, i / sec(0.25)));
    const s = reedOsc(fr, 0.1, 0.5, d * 7);
    for (let i = 0; i < n; i++) o[i] = (o[i] as number) + (s[i] as number) / 3;
  }
  const lp = new Biquad('lowpass', 600, 0.8);
  const att = sec(0.04);
  for (let i = 0; i < n; i++) {
    const e = i < att ? i / att : 1;
    const rel = Math.min(1, (n - i) / sec(0.12));
    if (i % 64 === 0) lp.set(600 + 3800 * Math.min(1, i / sec(0.08)) * (0.75 + 0.25 * Math.exp(-i / sec(0.4))), 0.8);
    o[i] = lp.tick(o[i] as number) * e * rel;
  }
  return mulScalar(o, vel);
}

/** Yumuşak ped (kedi müziği arka planı): hafif kayık sinüs/üçgen yığını */
export function pad(freqs: number[], dur: number, vel = 1): Float32Array {
  const n = sec(dur);
  const o = buf(n);
  for (const f of freqs) {
    for (const d of [-0.003, 0.003]) {
      for (let i = 0; i < n; i++) {
        const t = i / SR;
        const x = Math.sin(TAU * f * (1 + d) * t);
        o[i] = (o[i] as number) + (x + 0.18 * Math.sin(TAU * 2 * f * (1 + d) * t)) / (freqs.length * 2);
      }
    }
  }
  fade(o, Math.min(0.6, dur * 0.3), Math.min(0.8, dur * 0.4));
  return mulScalar(o, vel);
}

/** Yumuşak çalkalayıcı (shaker) */
export function shaker(r: () => number, vel = 1): Float32Array {
  const n = sec(0.09);
  const nz = noise(n, r);
  applyFilter(nz, 'bandpass', 7000, 1);
  for (let i = 0; i < n; i++) {
    const t = i / n;
    nz[i] = (nz[i] as number) * Math.sin(Math.PI * t) ** 2;
  }
  return mulScalar(nz, vel * 0.5);
}

/** Yumuşak tokmak bas (kedi/canavar müziği) */
export function softBass(f: number, dur: number, vel = 1): Float32Array {
  const n = sec(dur);
  const o = buf(n);
  for (let i = 0; i < n; i++) {
    const t = i / SR;
    o[i] = (Math.sin(TAU * f * t) + 0.25 * Math.sin(TAU * 2 * f * t) * Math.exp(-t / 0.1)) * Math.exp(-t / (dur * 0.6)) * Math.min(1, t / 0.004);
  }
  fade(o, 0, 0.04);
  return mulScalar(o, vel);
}
