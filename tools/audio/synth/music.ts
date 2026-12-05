/**
 * Kedi Sokağı ve Canavar Yuvası fon müzikleri — projenin özgün bestesi + sentezi (CC0).
 * Halay DEĞİL: Kedi = sakin akustik (naylon telli arpej + kalimba + yumuşak bas), Canavar = zıp zıp marimba/pizzicato.
 * Periyodik üretim (bkz. halay.ts): kuyruklar başa sarılır, yankı iki tur → dikişsiz döngü.
 */
import { SR, applyFilter, buf, mixWrap, mtof, reverb, rng } from '../lib/dsp.js';
import { periodic } from './halay.js';
import { fmBell, marimba, pad, pluck, shaker, softBass } from './inst.js';

interface Chord {
  root: number;
  tones: number[];
}
const tri = (root: number, minor = false): Chord => ({ root, tones: [root, root + (minor ? 3 : 4), root + 7] });

function stereo(L: number) {
  return { l: buf(L), r: buf(L), send: buf(L) };
}
function put(bus: ReturnType<typeof stereo>, x: Float32Array, at: number, g: number, p: number, sendG: number): void {
  const a = ((p + 1) * Math.PI) / 4;
  mixWrap(bus.l, x, at, g * Math.cos(a));
  mixWrap(bus.r, x, at, g * Math.sin(a));
  mixWrap(bus.send, x, at, g * sendG);
}
function finish(bus: ReturnType<typeof stereo>, room: number, wet: number, lp = 12000): Float32Array[] {
  const [wl, wr] = reverb(bus.send, room, 0.55, 2) as [Float32Array, Float32Array];
  const L = bus.l.length;
  for (let i = 0; i < L; i++) {
    bus.l[i] = (bus.l[i] as number) + (wl[i] as number) * wet;
    bus.r[i] = (bus.r[i] as number) + (wr[i] as number) * wet;
  }
  let pk = 1e-9;
  for (const c of [bus.l, bus.r]) for (let i = 0; i < L; i++) pk = Math.max(pk, Math.abs(c[i] as number));
  for (const c of [bus.l, bus.r]) {
    for (let i = 0; i < L; i++) c[i] = ((c[i] as number) / pk) * 0.8;
    periodic(c, (q) => applyFilter(q, 'lowpass', lp, 0.7));
  }
  return [bus.l, bus.r];
}

/** Kedi Sokağı: 80 BPM, Fa majör, I–vi–IV–V / IV–V–iii–vi; 16 ölçü = 48 sn */
export function renderKediMusic(): { chs: Float32Array[]; seconds: number } {
  const r = rng(101);
  const step = (60 / 80 / 4) * SR; // 9000 örnek
  const bar = step * 16;
  const prog: Chord[] = [tri(53), tri(50, true), tri(46), tri(48), tri(46), tri(48), tri(45, true), tri(50, true)];
  const bars = 16;
  const L = bar * bars;
  const bus = stereo(L);
  // naylon gitar arpeji (8'lik): kök-5-8-10-8-5...
  const arp = [0, 2, 1, 2, 0, 2, 1, 2];
  for (let b = 0; b < bars; b++) {
    const c = prog[b % prog.length] as Chord;
    const t = c.tones.map((m) => m + 12);
    for (let k = 0; k < 8; k++) {
      const idx = arp[k] as number;
      const m = k === 0 ? c.root : (t[idx] as number) + (k >= 4 && idx === 1 ? 12 : 0);
      put(bus, pluck(mtof(m), 1.6, r, 0.35, 0.55 + r() * 0.1), b * bar + k * 2 * step + Math.round(r() * 0.008 * SR), 1, -0.25, 0.25);
    }
    // yumuşak bas (1 ve 3. vuruş)
    put(bus, softBass(mtof(c.root - 12), 1.4, 0.55), b * bar, 1, 0, 0.05);
    put(bus, softBass(mtof(c.root - 5), 1.2, 0.35), b * bar + 8 * step, 1, 0, 0.05);
    // ped
    put(
      bus,
      pad(
        c.tones.map((m) => mtof(m + 12)),
        (bar / SR) * 1.02,
        0.1,
      ),
      b * bar,
      1,
      0.1,
      0.5,
    );
    // seyrek çalkalayıcı (2 ve 4. vuruş)
    for (const s of [4, 12]) put(bus, shaker(r, 0.18), b * bar + s * step, 1, 0.4, 0.1);
  }
  // kalimba ezgisi: 4 ölçülük soru-cevap, akor seslerinde (pentatonik dokunuş), bazı ölçüler boş (nefes)
  const penta = [65, 67, 69, 72, 74, 77, 79, 81];
  const phrase = [
    [0, 4, 6, 10],
    [0, 6, 12],
    [2, 6, 8, 12],
    [0, 8],
  ];
  for (let b = 0; b < bars; b++) {
    if (b % 8 === 3 || b % 8 === 7) continue;
    const c = prog[b % prog.length] as Chord;
    const pat = phrase[b % phrase.length] as number[];
    for (const s of pat) {
      const chordPcs = c.tones.map((m) => m % 12);
      const cands = penta.filter((m) => s % 8 !== 0 || chordPcs.includes(m % 12));
      const m = cands[Math.floor(r() * cands.length)] as number;
      put(bus, fmBell(mtof(m), 1.8, 1, 1.4, 0.45, 0.32), b * bar + s * step, 1, 0.3, 0.6);
    }
  }
  return { chs: finish(bus, 0.7, 0.5, 9000), seconds: L / SR };
}

/** Canavar Yuvası: 120 BPM, Do majör, zıp zıp; 24 ölçü = 48 sn */
export function renderCanavarMusic(): { chs: Float32Array[]; seconds: number } {
  const r = rng(202);
  const step = (60 / 120 / 4) * SR; // 6000
  const bar = step * 16;
  const prog: Chord[] = [tri(48), tri(53), tri(55), tri(48), tri(45, true), tri(53), tri(55), tri(55)];
  const bars = 24;
  const L = bar * bars;
  const bus = stereo(L);
  for (let b = 0; b < bars; b++) {
    const c = prog[b % prog.length] as Chord;
    // tuba/pizz "um-pa": kök (1,3) + beşli (2,4 yukarıda pluck akor)
    for (const s of [0, 8]) put(bus, pluck(mtof((s === 0 ? c.root : c.root + 7) - 12), 0.5, r, 0.25, 0.9), b * bar + s * step, 1, 0, 0.05);
    for (const s of [4, 12]) for (const m of c.tones) put(bus, pluck(mtof(m + 12), 0.25, r, 0.6, 0.25), b * bar + s * step, 1, -0.3, 0.15);
    for (const s of [2, 6, 10, 14]) put(bus, shaker(r, 0.22), b * bar + s * step, 1, 0.35, 0.05);
  }
  // marimba ezgisi: 2 ölçülük motif, akor sesi + geçiş sesleri; her 8 ölçüde bir ölçü sus
  const motifs = [
    [0, 2, 4, 7, 9, 11, 12, 14],
    [0, 3, 6, 8, 12],
    [0, 2, 4, 6, 8, 10, 12],
    [0, 4, 8, 10, 11, 12],
  ];
  const scale = [72, 74, 76, 77, 79, 81, 83, 84];
  for (let b = 0; b < bars; b++) {
    if (b % 8 === 7) continue;
    const c = prog[b % prog.length] as Chord;
    const pcs = c.tones.map((m) => m % 12);
    const mot = motifs[Math.floor(b / 2) % motifs.length] as number[];
    let prev = 76;
    for (const s of mot) {
      const strong = s % 4 === 0;
      const cands = scale.filter((m) => (!strong || pcs.includes(m % 12)) && Math.abs(m - prev) <= 7);
      const m = (cands.length ? cands : scale)[Math.floor(r() * (cands.length || scale.length))] as number;
      prev = m;
      put(bus, marimba(mtof(m), 0.6, strong ? 0.5 : 0.36), b * bar + s * step, 1, 0.2, 0.3);
    }
  }
  return { chs: finish(bus, 0.5, 0.35, 11000), seconds: L / SR };
}
