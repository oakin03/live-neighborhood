/**
 * Özgün sentez efektleri (CC0, proje): hediye kademeleri 1–5, hedef, mahalle seviyesi, oylama sonucu, kalp yağmuru,
 * havai fişek, canavar yumurta/büyüme, kedi "pıt". Ortak "Mahalle motifi": Sol majör (G–B–D–G) — Meydan'ın karar
 * sesiyle (G) uyumlu, böylece müzik çalarken efektler akordan sapmaz.
 */
import { SR, applyFilter, buf, fade, mixInto, mtof, reverb, rng, sec } from '../lib/dsp.js';
import { brass, davulDum, davulTek, fmBell, marimba, mulScalar, noise, sine } from './inst.js';

type Mono = Float32Array;
const G = 67;
const ms = (x: number) => sec(x / 1000);

function withVerb(x: Mono, wet = 0.35, room = 0.6, tail = 0.8): Float32Array[] {
  const n = x.length + sec(tail);
  const dry = buf(n);
  dry.set(x);
  const [l, r] = reverb(dry, room, 0.45, 1) as [Float32Array, Float32Array];
  const L = buf(n);
  const R = buf(n);
  for (let i = 0; i < n; i++) {
    L[i] = (dry[i] as number) + (l[i] as number) * wet;
    R[i] = (dry[i] as number) + (r[i] as number) * wet;
  }
  fade(L, 0, Math.min(0.3, tail));
  fade(R, 0, Math.min(0.3, tail));
  return [L, R];
}

function sparkle(r: () => number, dur: number, n: number, lo = 84, hi = 100, vel = 0.12, rising = true): Mono {
  const o = buf(sec(dur + 0.6));
  const pent = [0, 2, 4, 7, 9];
  for (let k = 0; k < n; k++) {
    const t = rising ? (k / n) * dur : r() * dur;
    const span = rising ? lo + ((hi - lo) * k) / n : lo + r() * (hi - lo);
    const oct = Math.floor(span / 12) * 12;
    const m = oct + (pent[Math.floor(r() * pent.length)] as number) + 7;
    mixInto(o, fmBell(mtof(m), 0.5, 1, 0.6, 0.18, vel * (0.7 + r() * 0.3)), sec(t));
  }
  return o;
}

function swell(r: () => number, dur: number, vel = 0.2): Mono {
  const n = sec(dur);
  const z = noise(n, r);
  applyFilter(z, 'highpass', 5000);
  for (let i = 0; i < n; i++) z[i] = (z[i] as number) * (i / n) ** 2 * vel;
  return z;
}

export function gift(tier: 1 | 2 | 3 | 4 | 5): Float32Array[] {
  const r = rng(500 + tier);
  const notes = [G + 12, G + 16, G + 19, G + 24, G + 28];
  const o = buf(sec(4));
  if (tier === 1) {
    mixInto(o, fmBell(mtof(G + 24), 0.9, 1, 1.2, 0.3, 0.6), 0);
    mixInto(o, sine(1200, 0.03), 0, 0.05);
  } else if (tier === 2) {
    mixInto(o, fmBell(mtof(G + 19), 0.8, 1, 1.2, 0.3, 0.5), 0);
    mixInto(o, fmBell(mtof(G + 24), 1.0, 1, 1.2, 0.35, 0.6), ms(110));
  } else if (tier === 3) {
    for (let k = 0; k < 3; k++) mixInto(o, fmBell(mtof(notes[k + 1] as number), 1.0, 1, 1.4, 0.35, 0.5), ms(95 * k));
    mixInto(o, davulDum(r, 0.6), 0);
    mixInto(o, sparkle(r, 0.4, 6, 88, 100, 0.08), ms(250));
  } else if (tier === 4) {
    for (let k = 0; k < 4; k++) mixInto(o, fmBell(mtof(notes[k] as number), 1.2, 1, 1.4, 0.4, 0.5), ms(90 * k));
    mixInto(o, davulDum(r, 0.8), 0);
    mixInto(o, davulDum(r, 0.7), ms(360));
    for (const m of [G, G + 4, G + 7]) mixInto(o, brass(mtof(m), 0.7, 0.22), ms(360));
    mixInto(o, sparkle(r, 0.8, 12, 86, 104, 0.09), ms(300));
  } else {
    // büyük fanfar: davul rulosu → ta-ta-taaa (D-D-G) pirinç + çan yağmuru + son düm
    for (let k = 0; k < 8; k++) mixInto(o, davulTek(r, 0.35 + k * 0.06), ms(40 * k));
    mixInto(o, swell(r, 0.4, 0.15), 0);
    const hits: [number, number, number][] = [
      [400, 0.18, G + 7 - 12],
      [600, 0.18, G + 7 - 12],
      [800, 1.4, G],
    ];
    for (const [t, d, root] of hits) {
      for (const iv of [0, 4, 7, 12]) mixInto(o, brass(mtof(root + iv), d, 0.24), ms(t));
      mixInto(o, davulDum(r, 1), ms(t));
    }
    mixInto(o, sparkle(r, 1.4, 22, 84, 108, 0.1), ms(800));
    for (let k = 0; k < 5; k++) mixInto(o, fmBell(mtof(notes[k] as number), 1.4, 1, 1.4, 0.5, 0.35), ms(800 + 70 * k));
    mixInto(o, davulDum(r, 1), ms(2250));
  }
  const len = [0, 1.0, 1.2, 1.4, 1.9, 2.9][tier] as number;
  return withVerb(fade(o.slice(0, sec(len)), 0, 0.15), 0.3 + tier * 0.04, 0.6, 0.5 + tier * 0.15);
}

/** beğeni hedefi: yükselen ışıltı + G majör çan akoru + pirinç vurgu */
export function goal(): Float32Array[] {
  const r = rng(601);
  const o = buf(sec(2.2));
  mixInto(o, sparkle(r, 0.5, 10, 80, 100, 0.09), 0);
  for (const [k, m] of [G + 12, G + 16, G + 19, G + 24].entries()) mixInto(o, fmBell(mtof(m), 1.4, 1, 1.2, 0.45, 0.4), ms(520 + k * 25));
  for (const m of [G, G + 4, G + 7]) mixInto(o, brass(mtof(m), 0.5, 0.2), ms(520));
  mixInto(o, davulDum(r, 0.8), ms(520));
  return withVerb(fade(o, 0, 0.3), 0.35);
}

/** mahalle seviye atladı: I–IV–V–I kısa pirinç cümlesi + çanlar (en "büyük" kutlama, gift5'ten farklı ritim) */
export function levelUp(): Float32Array[] {
  const r = rng(602);
  const o = buf(sec(3));
  const seq: [number, number, number[]][] = [
    [0, 0.22, [0, 4, 7]],
    [250, 0.22, [5, 9, 12]],
    [500, 0.22, [7, 11, 14]],
    [750, 1.3, [12, 16, 19]],
  ];
  for (const [t, d, ch] of seq) {
    for (const iv of ch) mixInto(o, brass(mtof(G - 12 + iv + 12), d, 0.2), ms(t));
    mixInto(o, davulDum(r, t === 750 ? 1 : 0.6), ms(t));
  }
  mixInto(o, sparkle(r, 1.2, 18, 86, 106, 0.09), ms(750));
  return withVerb(fade(o.slice(0, sec(2.6)), 0, 0.3), 0.35, 0.65, 0.9);
}

/** oylama sonucu: "ta-daa" (iki nota), daha sade */
export function voteResult(): Float32Array[] {
  const r = rng(603);
  const o = buf(sec(1.6));
  for (const iv of [0, 4, 7]) mixInto(o, marimba(mtof(G + iv), 0.3, 0.4), 0);
  for (const iv of [0, 4, 7, 12]) mixInto(o, marimba(mtof(G + 12 + iv), 1.0, 0.4), ms(180));
  mixInto(o, fmBell(mtof(G + 24), 1.2, 1, 1, 0.4, 0.35), ms(180));
  mixInto(o, davulTek(r, 0.4), 0);
  mixInto(o, davulDum(r, 0.6), ms(180));
  return withVerb(fade(o.slice(0, sec(1.3)), 0, 0.2), 0.3);
}

/** kalp yağmuru başladı: yumuşak yükselen çan glissandosu + nefes */
export function rainStart(): Float32Array[] {
  const r = rng(604);
  const o = buf(sec(2.4));
  mixInto(o, sparkle(r, 1.2, 26, 78, 104, 0.08), 0);
  mixInto(o, swell(r, 1.0, 0.06), 0);
  return withVerb(fade(o.slice(0, sec(2.0)), 0.02, 0.4), 0.45, 0.7, 0.8);
}

/** havai fişek: ıslıklı yükseliş + patlama + çıtırtı */
export function firework(seed = 0): Float32Array[] {
  const r = rng(605 + seed);
  const o = buf(sec(1.8));
  const up = sec(0.45);
  let ph = 0;
  for (let i = 0; i < up; i++) {
    const f = 900 + 1800 * (i / up) + seed * 80;
    ph += (2 * Math.PI * f) / SR;
    o[i] = Math.sin(ph) * 0.06 * (i / up);
  }
  const boom = davulDum(r, 0.9, 0.8);
  mixInto(o, boom, up);
  const z = noise(sec(0.4), r);
  applyFilter(z, 'lowpass', 2500);
  for (let i = 0; i < z.length; i++) z[i] = (z[i] as number) * Math.exp(-i / sec(0.08)) * 0.6;
  mixInto(o, z, up);
  for (let k = 0; k < 40; k++) {
    const c = noise(sec(0.006), r);
    applyFilter(c, 'highpass', 3000);
    mixInto(o, c, up + sec(0.1 + r() * 1.0), 0.25 * (1 - k / 40));
  }
  return withVerb(fade(o, 0, 0.2), 0.4, 0.75, 0.8);
}

/** canavar yumurtası çatlıyor: üç kabuk çıtırtısı + "pop" */
export function hatch(): Float32Array[] {
  const r = rng(606);
  const o = buf(sec(1.4));
  for (const t of [0, 0.32, 0.55, 0.68]) {
    const c = noise(sec(0.03), r);
    applyFilter(c, 'bandpass', 3000 + r() * 1500, 1.5);
    for (let i = 0; i < c.length; i++) c[i] = (c[i] as number) * Math.exp(-i / sec(0.006));
    mixInto(o, c, sec(t), 0.8);
  }
  mixInto(o, popTone(380, 900, 0.18, 0.6), sec(0.9));
  mixInto(o, sparkle(r, 0.3, 5, 88, 98, 0.08), sec(0.95));
  return withVerb(fade(o, 0, 0.15), 0.25);
}

/** canavar büyüdü: "bvuuup" yükselen ton + çanlar */
export function grow(): Float32Array[] {
  const n = sec(0.9);
  const o = buf(sec(1.8));
  let ph = 0;
  for (let i = 0; i < n; i++) {
    const t = i / n;
    const f = 110 * 2 ** (t * 2);
    ph += (2 * Math.PI * f) / SR;
    o[i] = (Math.sin(ph) + 0.3 * Math.sin(2 * ph)) * Math.sin(Math.PI * t) * 0.4 * (1 + 0.15 * Math.sin(2 * Math.PI * 9 * t * 0.9));
  }
  for (const [k, m] of [G + 12, G + 16, G + 19, G + 24].entries()) mixInto(o, fmBell(mtof(m), 0.8, 1, 1, 0.3, 0.3), sec(0.7 + k * 0.06));
  return withVerb(fade(o, 0.005, 0.2), 0.3);
}

export function popTone(f0 = 520, f1 = 980, dur = 0.12, vel = 0.7): Mono {
  const n = sec(dur);
  const o = buf(n);
  let ph = 0;
  for (let i = 0; i < n; i++) {
    const t = i / n;
    ph += (2 * Math.PI * (f0 * (f1 / f0) ** t)) / SR;
    o[i] = Math.sin(ph) * Math.exp(-t * 5) * Math.min(1, i / sec(0.002));
  }
  return mulScalar(o, vel);
}

/** kedi "pıt" (süs/ev konunca): yumuşak pop */
export function pop(seed = 0): Float32Array[] {
  return withVerb(popTone(480 + seed * 60, 940 + seed * 90, 0.13, 0.8), 0.15, 0.4, 0.25);
}

/** mahalle hoparlörü "ding-dong" (duyuru): Si → Sol, vibrafon benzeri */
export function chime(): Float32Array[] {
  const o = buf(sec(1.6));
  mixInto(o, fmBell(mtof(G + 16), 1.2, 1, 0.8, 0.5, 0.5), 0);
  mixInto(o, fmBell(mtof(G + 16) * 2.01, 0.6, 1, 0.3, 0.2, 0.08), 0);
  mixInto(o, fmBell(mtof(G + 12), 1.3, 1, 0.8, 0.55, 0.5), ms(330));
  mixInto(o, fmBell(mtof(G + 12) * 2.01, 0.6, 1, 0.3, 0.2, 0.08), ms(330));
  return withVerb(fade(o, 0, 0.25), 0.35, 0.6, 0.6);
}
