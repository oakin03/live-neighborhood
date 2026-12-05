/**
 * Meydan müziği — davul-zurna halay döngüsü (projenin ÖZGÜN bestesi + sentezi, CC0).
 *
 * Melodi: geleneksel halay deyimiyle (Hüseyni makamı dizisi, 2/4 halay ritmi, 4'er ölçülük cümleler,
 * pesten tize çıkıp karara inen yapı) yazılmış özgün ezgidir; var olan bir türkünün notası kopyalanmamıştır
 * (gerekçe: docs/ses-tasarimi.md §Lisans). Davul: sentez düm/tek + CC0 gerçek davul kaydından (Freesound #538257)
 * kesilmiş vuruş katmanı. Zurna: kamış osilatörü + formant süzgeçleri + vibrato + süsleme (çarpma, tril) + dem zurnası.
 *
 * Döngü: her katman L örneklik periyodik tamponda üretilir (kuyruklar başa sarılır, süzgeç/yankı iki tur çalışır,
 * zurna frekansı döngüde tam sayı devir yapacak şekilde 1e-5 mertebesinde düzeltilir) → dikişsiz döngü.
 */
import { Biquad, SR, applyFilter, buf, mixWrap, mtof, reverb, rng, sec } from '../lib/dsp.js';
import { davulDum, davulTek, defJingle, noise, reedOsc } from './inst.js';

const TONIC = 67; // G4 — zurna için yumuşak (tiz değil) bir karar sesi
// Hüseyni dizisi (yarım ses cinsinden; segah ve eviç koma pestleri ~ -35 sent)
const UP = [0, 1.65, 3, 5, 7, 8.65, 10, 12, 13.65, 15, 17];
const DOWN = [-2, -3.35, -5, -7];
export const degMidi = (d: number): number => TONIC + (d >= 0 ? (UP[d] ?? 12 + (UP[d - 7] ?? 0)) : (DOWN[-d - 1] ?? -7));

/** "4:2 4:2 3:2" → [derece, 16'lık süre] */
type Note = { d: number; len: number };
const parse = (s: string): Note[] =>
  s
    .trim()
    .split(/\s+/)
    .filter((t) => t !== '|')
    .map((t) => {
      const [d, l] = t.split(':');
      return { d: Number(d), len: Number(l) };
    });

// --- Ezgi (16'lık birimlerle; 2/4 ölçü = 8 birim) ---
const A1 = '4:2 4:2 3:2 4:2 | 5:2 4:2 3:2 2:2 | 3:2 2:2 1:2 2:2 | 1:4 0:4';
const A2 = '4:2 4:2 3:2 4:2 | 5:2 6:2 5:2 4:2 | 3:2 4:2 3:2 2:2 | 1:2 0:6';
const B1 = '7:4 7:2 6:2 | 7:2 8:2 7:2 6:2 | 5:2 6:2 5:2 4:2 | 5:4 4:4';
const B2 = '7:2 6:2 5:2 6:2 | 5:2 4:2 3:2 4:2 | 3:2 2:2 1:2 2:2 | 1:4 0:4';
const C1 = '0:2 1:2 2:2 3:2 | 4:4 3:2 4:2 | 2:2 3:2 4:2 5:2 | 4:4 3:4';
const C2 = '4:2 3:2 2:2 3:2 | 2:2 1:2 0:2 1:2 | -1:2 0:2 1:2 2:2 | 1:2 0:6';

/** Süsleme: seviye 0 sade, 1 çarpma (üst komşudan 32'lik), 2 + döndürme/tril */
function ornament(ns: Note[], level: number, r: () => number): Note[] {
  const out: Note[] = [];
  for (const n of ns) {
    if (level >= 2 && n.len >= 6) {
      // uzun karar sesi: yarısı düz, yarısı tril
      const half = n.len / 2;
      out.push({ d: n.d, len: half });
      for (let k = 0; k < half * 2; k++) out.push({ d: k % 2 ? n.d : n.d + 1, len: 0.5 });
    } else if (level >= 2 && n.len === 4 && r() < 0.6) {
      out.push({ d: n.d, len: 1 }, { d: n.d + 1, len: 1 }, { d: n.d, len: 1 }, { d: n.d - 1, len: 1 });
    } else if (level >= 1 && n.len >= 2 && r() < 0.35) {
      out.push({ d: n.d + 1, len: 0.25 }, { d: n.d, len: n.len - 0.25 });
    } else out.push(n);
  }
  return out;
}

export interface HalayStyle {
  name: string;
  bpm: number;
  /** ölçü başına 16'lık */
  steps: number;
  /** her biri 16 ölçülük (2/4) ya da 8 ölçülük (4/4) bölüm: [ezgi, süsleme] */
  sections: [string, number][];
  /** 'D' düm, 'T' vurgulu tek, 't' tek, 'g' hayalet tek, '.' boş */
  pattern: string;
  fill: string;
  def: boolean;
  seed: number;
}

export const STYLES: HalayStyle[] = [
  {
    name: 'meydan-agir',
    bpm: 96,
    steps: 16,
    // 4/4: 2/4 ezgisi iki kat uzatılır (ağır halay girişi)
    sections: [
      [`${A1} ${A2}`, 1],
      [`${B1} ${B2}`, 1],
      [`${C1} ${C2}`, 2],
    ],
    pattern: 'D...t.t.D.t.t...',
    fill: 'D.t.t.t.D.ttT.T.',
    def: false,
    seed: 11,
  },
  {
    name: 'meydan-normal',
    bpm: 120,
    steps: 8,
    sections: [
      [`${A1} ${A2} ${B1} ${B2}`, 0],
      [`${A1} ${A2} ${B1} ${B2}`, 1],
      [`${C1} ${C2} ${B1} ${B2}`, 2],
    ],
    pattern: 'D.tTD.t.',
    fill: 'DtTtDTTT',
    def: true,
    seed: 23,
  },
  {
    name: 'meydan-coskulu',
    bpm: 150,
    steps: 8,
    sections: [
      [`${A1} ${A2} ${B1} ${B2}`, 1],
      [`${C1} ${C2} ${B1} ${B2}`, 2],
      [`${A1} ${A2} ${C1} ${C2}`, 2],
      [`${B1} ${B2} ${A1} ${A2}`, 2],
    ],
    pattern: 'DgtTDgtg',
    fill: 'DTTTDTDT',
    def: true,
    seed: 37,
  },
];

interface Placed {
  m: number;
  at: number;
  len: number;
}

/** Zurna sesi: periyodik frekans eğrisi + kamış osilatörü + formant. Dönen tampon uzunluğu L. */
function zurna(notes: Placed[], L: number, r: () => number, cents = 0): Float32Array {
  const f = buf(L);
  const amp = buf(L);
  const glide = sec(0.012);
  for (let k = 0; k < notes.length; k++) {
    const n = notes[k] as Placed;
    const prev = notes[(k - 1 + notes.length) % notes.length] as Placed;
    const f0 = mtof(prev.m + cents / 100);
    const f1 = mtof(n.m + cents / 100);
    const same = Math.abs(prev.m - n.m) < 0.01;
    for (let i = 0; i < n.len; i++) {
      const t = i / SR;
      const g = i < glide ? 0.5 - 0.5 * Math.cos((Math.PI * i) / glide) : 1;
      // vibrato: uzun seste 0,15 sn sonra açılır
      const vd = Math.min(1, Math.max(0, (t - 0.15) / 0.25)) * 0.0085;
      const vib = 1 + vd * Math.sin(2 * Math.PI * 5.6 * t);
      const j = (n.at + i) % L;
      f[j] = (f0 + (f1 - f0) * g) * vib;
      // atak çukuru (dil/parmak geçişi); aynı ses tekrarında daha derin
      const dip = same ? 0.5 : 0.25;
      amp[j] = 1 - dip * Math.max(0, 1 - t / 0.035);
    }
  }
  // tam sayı devir düzeltmesi → periyodik dalga
  let cyc = 0;
  for (let i = 0; i < L; i++) cyc += (f[i] as number) / SR;
  const corr = Math.round(cyc) / cyc;
  for (let i = 0; i < L; i++) f[i] = (f[i] as number) * corr;
  const x = reedOsc(f, 0.5, 0.3);
  for (let i = 0; i < L; i++) x[i] = Math.tanh((x[i] as number) * 1.7 * (amp[i] as number)) * 0.9;
  // nefes gürültüsü (periyodik yapmak için çapraz geçişli)
  const X = sec(0.05);
  const nz = noise(L + X, r);
  for (let i = 0; i < X; i++) {
    const t = i / X;
    nz[i] = (nz[i] as number) * Math.sin((t * Math.PI) / 2) + (nz[L + i] as number) * Math.cos((t * Math.PI) / 2);
  }
  const br = nz.subarray(0, L);
  periodic(br, (b) => applyFilter(applyFilter(b, 'bandpass', 3200, 0.8), 'highpass', 1500));
  for (let i = 0; i < L; i++) x[i] = (x[i] as number) + (br[i] as number) * 0.05 * (amp[i] as number);
  periodic(x, (b) => {
    applyFilter(b, 'highpass', 300, 0.7);
    applyFilter(b, 'peaking', 1250, 1.1, 6);
    applyFilter(b, 'peaking', 2900, 1.4, 3.5);
    applyFilter(b, 'peaking', 4800, 1, -5);
    applyFilter(b, 'lowpass', 6200, 0.7);
    return b;
  });
  return x;
}

/** Periyodik süzgeç: [x,x] üzerinde çalıştırıp ikinci yarıyı alır (süzgeç durumu döngü sınırında süreklidir). */
export function periodic(x: Float32Array, fn: (b: Float32Array) => Float32Array): Float32Array {
  const two = new Float32Array(x.length * 2);
  two.set(x, 0);
  two.set(x, x.length);
  const y = fn(two);
  x.set(y.subarray(x.length));
  return x;
}

function pan(m: Float32Array, p: number, g: number, L: Float32Array, R: Float32Array): void {
  const a = ((p + 1) * Math.PI) / 4;
  const gl = Math.cos(a) * g;
  const gr = Math.sin(a) * g;
  for (let i = 0; i < m.length; i++) {
    L[i] = (L[i] as number) + (m[i] as number) * gl;
    R[i] = (R[i] as number) + (m[i] as number) * gr;
  }
}

export interface DavulSamples {
  dum: Float32Array[];
  tek: Float32Array[];
}

export function renderHalay(st: HalayStyle, samples: DavulSamples | null): { chs: Float32Array[]; bars: number; seconds: number } {
  const r = rng(st.seed);
  const stepS = Math.round((60 / st.bpm / 4) * SR); // 16'lık (tam sayı örnek: 96/120/150 bpm)
  const stretch = st.steps === 16 ? 2 : 1; // ağır: ezgi 2 kat uzun
  // ezgiyi yerleştir
  const notes: Placed[] = [];
  let pos = 0;
  for (const [txt, lvl] of st.sections) {
    for (const n of ornament(parse(txt), lvl, r)) {
      const len = Math.round(n.len * stretch * stepS);
      notes.push({ m: degMidi(n.d), at: pos, len });
      pos += len;
    }
  }
  const L = pos;
  const barS = st.steps * stepS;
  const bars = Math.round(L / barS);
  const dryL = buf(L);
  const dryR = buf(L);
  const send = buf(L);

  // zurna (baş) + dem zurnası (karar sesi, sürekli)
  const lead = zurna(notes, L, r);
  pan(lead, 0.12, 0.5, dryL, dryR);
  mixWrap(send, lead, 0, 0.5);
  const dem = zurna([{ m: TONIC, at: 0, len: L }], L, r, -4);
  periodic(dem, (b) => applyFilter(b, 'lowpass', 2500));
  pan(dem, -0.3, 0.1, dryL, dryR);
  mixWrap(send, dem, 0, 0.1);

  // davul
  const drum = buf(L);
  let di = 0;
  let ti = 0;
  for (let b = 0; b < bars; b++) {
    const isFill = b % 4 === 3;
    const pat = isFill ? st.fill : st.pattern;
    for (let s = 0; s < st.steps; s++) {
      const c = pat[s] ?? '.';
      if (c === '.') continue;
      const jitter = Math.round((r() - 0.5) * 0.006 * SR);
      const at = b * barS + s * stepS + jitter;
      const vel = 0.92 + r() * 0.16;
      if (c === 'D') {
        const accent = s === 0 ? 1 : 0.85;
        mixWrap(drum, davulDum(r, vel * accent, 0.97 + r() * 0.06), at, 1.0);
        if (samples?.dum.length) mixWrap(drum, samples.dum[di++ % samples.dum.length] as Float32Array, at, 0.9 * vel * accent);
      } else {
        const g = c === 'T' ? 0.62 : c === 't' ? 0.45 : 0.2;
        mixWrap(drum, davulTek(r, vel * g, 0.95 + r() * 0.1), at, 1);
        if (samples?.tek.length && c !== 'g') mixWrap(drum, samples.tek[ti++ % samples.tek.length] as Float32Array, at, 0.55 * g * vel);
      }
    }
  }
  pan(drum, 0, 0.95, dryL, dryR);
  mixWrap(send, drum, 0, 0.35);

  // def zilleri: ara vuruşlar
  if (st.def) {
    const def = buf(L);
    for (let b = 0; b < bars; b++) for (const s of [2, 6]) mixWrap(def, defJingle(r, 0.8 + r() * 0.3), b * barS + s * stepS + Math.round(r() * 0.004 * SR), 1);
    pan(def, 0.35, 0.18, dryL, dryR);
  }

  // meydan yankısı (açık hava, kısa) — iki tur = periyodik
  const [wl, wr] = reverb(send, 0.42, 0.5, 2) as [Float32Array, Float32Array];
  const hp = (x: Float32Array) => periodic(x, (q) => applyFilter(q, 'highpass', 200));
  hp(wl);
  hp(wr);
  for (let i = 0; i < L; i++) {
    dryL[i] = (dryL[i] as number) + (wl[i] as number) * 0.55;
    dryR[i] = (dryR[i] as number) + (wr[i] as number) * 0.55;
  }
  // bus: sıcaklık için çok hafif alçak raf
  let pk = 1e-9;
  for (const ch of [dryL, dryR]) for (let i = 0; i < L; i++) pk = Math.max(pk, Math.abs(ch[i] as number));
  for (const ch of [dryL, dryR]) {
    for (let i = 0; i < L; i++) ch[i] = ((ch[i] as number) / pk) * 0.8;
    periodic(ch, (q) => new Biquad('lowshelf', 120, 0.7, 1.5).run(q));
    for (let i = 0; i < L; i++) ch[i] = Math.tanh((ch[i] as number) * 1.2) / 1.2;
  }
  return { chs: [dryL, dryR], bars, seconds: L / SR };
}
