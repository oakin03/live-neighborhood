import { Assets, Container, Graphics, Rectangle, Texture, type Application, type Spritesheet } from 'pixi.js';
import { BREEDS } from '../shared.js';

/**
 * Kedi dokuları — "Sevimli Mahalle" stili (docs/mahalle-stil.md). Konsept başına TEK atlas (≤ 2048×2048).
 *
 * Gerçek sprite sheet varsa (assets/sprites/kedi/atlas.json — `npm run atlas-pack -- kedi`) kareler oradan,
 * yoksa açılışta Pixi Graphics ile çizilip tek bir atlas dokusuna "pişirilir". Eksik kareler tek tek procedural
 * karşılığıyla tamamlanır (sprite sheet kısmen hazırsa da çalışır).
 *
 * Kare adları (orijin = iki ön/arka pati arasının yer noktası, kedi SAĞA bakar, 1 birim = 1 px @1x):
 *   cat_<cins>_<set>_<f>
 *     cins = tekir | sarman | siyah | beyaz | smokin | ucrenkli | van | ankara | gri
 *     set  = walk (f 0..5) · sit (0..2: normal, kuyruk kıpırtısı, göz kırpma) · groom (0..2: pati kaldır, yala, kulak arkası)
 *            sleep (0..1: nefes) · eat (0..1: çiğneme) · pounce (0..2: pusu, sıçrama, konma) · stretch (0) · jump (0)
 *            zoom (0..3: dörtnala "zoomies")
 *   collar (tasma bandı, beyaz → tint) · bell (altın çan) · ribbon (takip kurdelesi) · crown (reis tacı)
 *   yarn (yün yumağı, beyaz → tint) · kibble_0..2 (mama taneleri) · bowl (mama kabı) · heart · zzz · paw · shadow · glow
 * Tasma / taç gibi aksesuarlar sahnede `HEAD[set][f]` noktasına (kafa merkezi + açı) göre yerleşir; sprite sheet
 * çizerken kafa merkezini aynı noktada tutun. Tombulluk (tokluk 1..5) sahnede gövde ölçeğiyle verilir.
 */

export type CatSet = 'walk' | 'sit' | 'groom' | 'sleep' | 'eat' | 'pounce' | 'stretch' | 'jump' | 'zoom';
export const CAT_SETS: CatSet[] = ['walk', 'sit', 'groom', 'sleep', 'eat', 'pounce', 'stretch', 'jump', 'zoom'];
export const SET_FRAMES: Record<CatSet, number> = { walk: 6, sit: 3, groom: 3, sleep: 2, eat: 2, pounce: 3, stretch: 1, jump: 1, zoom: 4 };
const RES = 1.5;
const OW = 2.4; // dış hat kalınlığı (mantıksal)
const OUT = 0x3b2a20;
const OUT_DARK = 0x1d1820;
const SHADE = 0x6b4a7a;
const RIM = 0xfff1d0;
const NOSE = 0xf28a9a;
const EAR_IN = 0xf6b3bf;
const BLUSH = 0xff8fa3;

type Eyes = 'open' | 'closed' | 'happy' | 'wide';
type Mouth = 'w' | 'open' | 'tongue' | 'chew';
type Ears = 'up' | 'back' | 'flat';
interface Mass {
  x: number;
  y: number;
  rx: number;
  ry: number;
  rot: number;
}
interface Leg {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  far: boolean;
}
interface Pose {
  masses: Mass[];
  head: { x: number; y: number; rot: number; eyes: Eyes; mouth: Mouth; ears: Ears };
  legs: Leg[];
  tail: { pts: number[]; layer: 'back' | 'mid' };
}

// ---------------------------------------------------------------- pozlar

const M = (x: number, y: number, rx: number, ry: number, rot = 0): Mass => ({ x, y, rx, ry, rot });
const L = (x0: number, y0: number, x1: number, y1: number, far = false): Leg => ({ x0, y0, x1, y1, far });
const H = (x: number, y: number, rot: number, eyes: Eyes = 'open', mouth: Mouth = 'w', ears: Ears = 'up') => ({ x, y, rot, eyes, mouth, ears });

function walkPose(f: number): Pose {
  const p = (f / 6) * Math.PI * 2;
  const bob = -(1 + Math.cos(2 * p)) * 0.7;
  const lift = (ph: number) => -Math.max(0, Math.cos(ph)) * 4.5;
  const sw = Math.sin(p) * 2.5;
  return {
    masses: [M(-4, -22 + bob, 23, 13.5, -0.03)],
    head: H(20, -39 + bob * 0.6, Math.sin(p) * 0.04),
    legs: [
      L(11, -18 + bob, 11 + 7 * Math.sin(p + Math.PI), lift(p + Math.PI), true),
      L(-15, -18 + bob, -15 + 7 * Math.sin(p), lift(p), true),
      L(9, -17 + bob, 9 + 7 * Math.sin(p), lift(p)),
      L(-17, -17 + bob, -17 + 7 * Math.sin(p + Math.PI), lift(p + Math.PI)),
    ],
    tail: { pts: [-24, -27 + bob, -33, -36, -36 + sw * 0.3, -49, -32 + sw, -58, -25 + sw, -60], layer: 'back' },
  };
}

function sitBase(): Omit<Pose, 'head' | 'tail'> {
  return {
    masses: [M(-7, -13, 17, 13), M(3, -24, 12.5, 15.5, -0.15)],
    legs: [L(11, -20, 12, -1, true), L(6, -20, 6, -1), L(-13, -5, -3, -2)],
  };
}

function sitPose(f: number): Pose {
  const tip = f === 1 ? [-1, -2, 13, -2, 19, -9] : [2, 1.5, 15, -1];
  return {
    ...sitBase(),
    head: H(6, -47, f === 1 ? 0.1 : 0, f === 2 ? 'happy' : 'open'),
    tail: { pts: [-21, -8, -26, -1, -13, 1.5, ...tip], layer: 'mid' },
  };
}

function groomPose(f: number): Pose {
  const b = sitBase();
  const paw = f === 2 ? [6, -21, 13, -50] : [6, -22, 15, f === 1 ? -38 : -36];
  return {
    masses: b.masses,
    legs: [b.legs[0] as Leg, b.legs[2] as Leg, L(paw[0] as number, paw[1] as number, paw[2] as number, paw[3] as number)],
    head: H(7, -46, f === 2 ? -0.22 : f === 1 ? 0.34 : 0.28, 'closed', f === 1 ? 'tongue' : 'w'),
    tail: { pts: [-21, -8, -26, -1, -13, 1.5, 2, 1.5, 15, -1], layer: 'mid' },
  };
}

function sleepPose(f: number): Pose {
  const b = f ? 0.9 : 0;
  return {
    masses: [M(-3, -11 - b * 0.4, 23 + b * 0.4, 11 + b)],
    head: H(15, -13 - b * 0.3, 0.28, 'closed', 'w', 'flat'),
    legs: [L(8, -5, 21, -2)],
    tail: { pts: [-23, -6, -25, 0, -9, 2.5, 8, 2.5, 21, 0], layer: 'mid' },
  };
}

function eatPose(f: number): Pose {
  return {
    masses: [M(-9, -18, 22, 12.5, 0.12)],
    head: H(15, -17 + f * 1.5, 0.45, 'happy', f ? 'chew' : 'w'),
    legs: [L(9, -14, 13, -1, true), L(-18, -12, -13, -1, true), L(5, -14, 9, -1), L(-20, -12, -16, -1)],
    tail: { pts: [-29, -22, -38, -27, -43 + f, -37, -39 + f * 2, -47, -33 + f * 2, -49], layer: 'back' },
  };
}

function pouncePose(f: number): Pose {
  if (f === 0)
    return {
      masses: [M(-7, -13, 22, 10.5, -0.12)],
      head: H(16, -17, 0.08, 'wide'),
      legs: [L(9, -9, 17, -1, true), L(-16, -12, -18, -1, true), L(6, -9, 14, -1), L(-19, -12, -21, -1)],
      tail: { pts: [-27, -17, -38, -22, -46, -25, -53, -22], layer: 'back' },
    };
  if (f === 1)
    return {
      masses: [M(0, -36, 27, 10.5, -0.28)],
      head: H(26, -51, -0.2, 'wide', 'open'),
      legs: [L(16, -40, 31, -34, true), L(-15, -28, -30, -10, true), L(14, -42, 30, -41), L(-18, -30, -34, -14)],
      tail: { pts: [-25, -30, -38, -28, -50, -31, -58, -37], layer: 'back' },
    };
  return {
    masses: [M(-3, -18, 24, 11.5, 0.18)],
    head: H(21, -18, 0.15, 'happy'),
    legs: [L(14, -12, 27, -1, true), L(-17, -20, -15, -1, true), L(12, -12, 24, -1), L(-20, -20, -18, -1)],
    tail: { pts: [-26, -24, -34, -34, -36, -46, -31, -53], layer: 'back' },
  };
}

function stretchPose(): Pose {
  return {
    masses: [M(-6, -20, 25, 11, 0.32)],
    head: H(22, -16, 0.1, 'closed', 'open'),
    legs: [L(12, -9, 33, -1, true), L(-21, -26, -19, -1, true), L(10, -10, 30, -1), L(-24, -26, -22, -1)],
    tail: { pts: [-29, -30, -36, -42, -34, -54, -28, -58], layer: 'back' },
  };
}

function jumpPose(): Pose {
  return {
    masses: [M(2, -36, 23, 12, -0.95)],
    head: H(17, -62, -0.3, 'wide'),
    legs: [L(12, -46, 26, -52, true), L(-5, -22, -8, -3, true), L(10, -48, 24, -58), L(-8, -22, -12, -2)],
    tail: { pts: [-8, -27, -20, -22, -30, -25, -36, -31], layer: 'back' },
  };
}

function zoomPose(f: number): Pose {
  const tail = { pts: [-26, -25, -38, -28, -50, -30, -60, -28], layer: 'back' as const };
  switch (f) {
    case 0:
      return { masses: [M(-2, -24, 20, 13, -0.05)], head: H(19, -36, 0.05, 'wide', 'w', 'back'), legs: [L(10, -18, 1, -3, true), L(-12, -18, -1, -4, true), L(8, -18, -2, -2), L(-14, -18, -4, -2)], tail };
    case 1:
      return { masses: [M(0, -26, 26, 11.5)], head: H(25, -35, -0.05, 'happy', 'open', 'back'), legs: [L(14, -21, 33, -6, true), L(-16, -20, -33, -4, true), L(12, -22, 30, -12), L(-18, -20, -36, -8)], tail };
    case 2:
      return { masses: [M(-2, -22, 24, 12, 0.12)], head: H(21, -27, 0.1, 'wide', 'w', 'back'), legs: [L(12, -16, 19, -1, true), L(-16, -24, -27, -10, true), L(10, -16, 14, -1), L(-18, -24, -30, -14)], tail };
    default:
      return { masses: [M(-2, -24, 24, 12, -0.12)], head: H(20, -34, -0.05, 'happy', 'open', 'back'), legs: [L(12, -22, 24, -10, true), L(-15, -18, -15, -1, true), L(10, -22, 22, -14), L(-17, -18, -20, -1)], tail };
  }
}

export function poseFor(set: CatSet, f: number): Pose {
  switch (set) {
    case 'walk':
      return walkPose(f);
    case 'sit':
      return sitPose(f);
    case 'groom':
      return groomPose(f);
    case 'sleep':
      return sleepPose(f);
    case 'eat':
      return eatPose(f);
    case 'pounce':
      return pouncePose(f);
    case 'stretch':
      return stretchPose();
    case 'jump':
      return jumpPose();
    default:
      return zoomPose(f);
  }
}

/** Kafa merkezi + açısı (aksesuar yerleşimi: tasma, çan, taç). */
export interface HeadInfo {
  x: number;
  y: number;
  rot: number;
}
export const HEAD = {} as Record<CatSet, HeadInfo[]>;
for (const s of CAT_SETS) HEAD[s] = Array.from({ length: SET_FRAMES[s] }, (_, f) => {
  const h = poseFor(s, f).head;
  return { x: h.x, y: h.y, rot: h.rot };
});

// ---------------------------------------------------------------- cinsler

interface Breed {
  base: number;
  light: number;
  paw: number;
  stripe: number;
  stripes: boolean;
  eyeL: number;
  eyeR: number;
  outline: number;
  whisker: number;
  fluffy: boolean;
  /** gövde lekeleri: [mass-yerel u, v, rx, ry, renk] (u,v ∈ -1..1) */
  patches: [number, number, number, number, number][];
  /** kafa lekeleri: kafa-yerel [x, y, rx, ry, renk] */
  headPatches: [number, number, number, number, number][];
  tailColor: number;
  muzzle: number;
  /** göğüs/göbek açık lekesi büyük mü (smokin) */
  bib: boolean;
}

const WHITE = 0xfbf7f1;
const BREED: Record<(typeof BREEDS)[number], Breed> = {
  tekir: { base: 0x9e8b74, light: 0xe9dfcf, paw: 0xe3d6c2, stripe: 0x5e4c3d, stripes: true, eyeL: 0x8fc24a, eyeR: 0x8fc24a, outline: OUT, whisker: 0xfff8ec, fluffy: false, patches: [], headPatches: [], tailColor: 0x9e8b74, muzzle: 0xe9dfcf, bib: false },
  sarman: { base: 0xf4a14e, light: 0xfde7c6, paw: 0xfde0b8, stripe: 0xcf6f2a, stripes: true, eyeL: 0xe2b53a, eyeR: 0xe2b53a, outline: OUT, whisker: 0xfff8ec, fluffy: false, patches: [], headPatches: [], tailColor: 0xf4a14e, muzzle: 0xfde7c6, bib: false },
  siyah: { base: 0x2f2a36, light: 0x403a49, paw: 0x3a3442, stripe: 0, stripes: false, eyeL: 0xd8e055, eyeR: 0xd8e055, outline: OUT_DARK, whisker: 0xd9d4e0, fluffy: false, patches: [], headPatches: [], tailColor: 0x2f2a36, muzzle: 0x3a3442, bib: false },
  beyaz: { base: WHITE, light: 0xffffff, paw: 0xfff6f0, stripe: 0, stripes: false, eyeL: 0x6cc2ef, eyeR: 0x6cc2ef, outline: OUT, whisker: 0xc9b9a8, fluffy: false, patches: [], headPatches: [], tailColor: WHITE, muzzle: 0xffffff, bib: false },
  smokin: { base: 0x2f2a36, light: WHITE, paw: WHITE, stripe: 0, stripes: false, eyeL: 0x9fd35a, eyeR: 0x9fd35a, outline: OUT_DARK, whisker: 0xe8e2ee, fluffy: false, patches: [], headPatches: [], tailColor: 0x2f2a36, muzzle: WHITE, bib: true },
  ucrenkli: { base: 0xfbf5ee, light: 0xffffff, paw: 0xfff6f0, stripe: 0, stripes: false, eyeL: 0xe2b53a, eyeR: 0xe2b53a, outline: OUT, whisker: 0xc9b9a8, fluffy: false, patches: [[-0.45, -0.35, 0.5, 0.65, 0xf09a4a], [0.35, -0.55, 0.38, 0.5, 0x34303a], [-0.05, -0.85, 0.22, 0.3, 0xf09a4a]], headPatches: [[-10, -9, 9, 8, 0xf09a4a], [11, -10, 8, 7, 0x34303a]], tailColor: 0x34303a, muzzle: 0xffffff, bib: false },
  van: { base: WHITE, light: 0xffffff, paw: 0xfff6f0, stripe: 0, stripes: false, eyeL: 0x5ab8f2, eyeR: 0xf2b53a, outline: OUT, whisker: 0xc9b9a8, fluffy: false, patches: [[-0.75, -0.5, 0.25, 0.3, 0xd97f3e]], headPatches: [[-9, -12, 8, 7, 0xd97f3e], [10, -12, 7, 6.5, 0xd97f3e]], tailColor: 0xd97f3e, muzzle: 0xffffff, bib: false },
  ankara: { base: 0xfffcf7, light: 0xffffff, paw: 0xffffff, stripe: 0, stripes: false, eyeL: 0x6cc2ef, eyeR: 0x8bd17c, outline: OUT, whisker: 0xc9b9a8, fluffy: true, patches: [], headPatches: [], tailColor: 0xfffcf7, muzzle: 0xffffff, bib: false },
  gri: { base: 0x8e97a8, light: 0xc9cfda, paw: 0xbcc3d0, stripe: 0x76809a, stripes: false, eyeL: 0xf0b43a, eyeR: 0xf0b43a, outline: OUT, whisker: 0xf4f0ea, fluffy: false, patches: [], headPatches: [], tailColor: 0x8e97a8, muzzle: 0xc9cfda, bib: false },
};

// ---------------------------------------------------------------- çizim yardımcıları

const darker = (c: number, k = 0.82) => (Math.round(((c >> 16) & 255) * k) << 16) | (Math.round(((c >> 8) & 255) * k) << 8) | Math.round((c & 255) * k);

/** dönük elips → çokgen noktaları (Graphics.ellipse dönüş almaz) */
function ellPts(cx: number, cy: number, rx: number, ry: number, rot: number, n = 30): number[] {
  const out: number[] = [];
  const c = Math.cos(rot);
  const s = Math.sin(rot);
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    const x = Math.cos(a) * rx;
    const y = Math.sin(a) * ry;
    out.push(cx + x * c - y * s, cy + x * s + y * c);
  }
  return out;
}

function massLocal(m: Mass, u: number, v: number): [number, number] {
  const x = u * m.rx;
  const y = v * m.ry;
  const c = Math.cos(m.rot);
  const s = Math.sin(m.rot);
  return [m.x + x * c - y * s, m.y + x * s + y * c];
}

function headTf(h: { x: number; y: number; rot: number }) {
  const c = Math.cos(h.rot);
  const s = Math.sin(h.rot);
  return (x: number, y: number): [number, number] => [h.x + x * c - y * s, h.y + x * s + y * c];
}

function tfPts(tf: (x: number, y: number) => [number, number], pts: number[]): number[] {
  const out: number[] = [];
  for (let i = 0; i < pts.length; i += 2) out.push(...tf(pts[i] as number, pts[i + 1] as number));
  return out;
}

/** yumuşak çizgi: noktalar arası orta noktalardan ikinci derece eğri */
function smooth(g: Graphics, pts: number[]): void {
  g.moveTo(pts[0] as number, pts[1] as number);
  const n = pts.length / 2;
  for (let i = 1; i < n - 1; i++) {
    const x = pts[i * 2] as number;
    const y = pts[i * 2 + 1] as number;
    const nx = pts[i * 2 + 2] as number;
    const ny = pts[i * 2 + 3] as number;
    g.quadraticCurveTo(x, y, (x + nx) / 2, (y + ny) / 2);
  }
  g.lineTo(pts[pts.length - 2] as number, pts[pts.length - 1] as number);
}

const HEAD_RX = 17.5;
const HEAD_RY = 15;
/** kafa silueti (yerel): ana elips + yanak tüyleri */
function headShapes(fluffy: boolean): { x: number; y: number; rx: number; ry: number }[] {
  const f = fluffy ? 1.5 : 0;
  return [
    { x: 0, y: 0, rx: HEAD_RX, ry: HEAD_RY },
    { x: -11, y: 6, rx: 7 + f, ry: 6.5 + f },
    { x: 12, y: 6, rx: 7 + f, ry: 6.5 + f },
  ];
}
function earPts(ears: Ears): { back: number[]; front: number[]; backIn: number[]; frontIn: number[] } {
  const tb = ears === 'back' ? [-21, -15] : ears === 'flat' ? [-16, -20] : [-13, -25];
  const tf = ears === 'back' ? [21, -15] : ears === 'flat' ? [17, -20] : [14, -25];
  return {
    back: [-16, -5, tb[0] as number, tb[1] as number, -3, -13],
    front: [4, -13.5, tf[0] as number, tf[1] as number, 16, -5],
    backIn: [-13, -8, (tb[0] as number) * 0.85 - 1, (tb[1] as number) * 0.8, -6, -12],
    frontIn: [6.5, -12, (tf[0] as number) * 0.88 + 0.5, (tf[1] as number) * 0.8, 13.5, -7],
  };
}

/** Silüet (dış hat rengiyle) — her parça OW kadar dışa taşar → tek parça dış hat */
function silhouette(g: Graphics, draw: (g: Graphics) => void, color: number): void {
  draw(g);
  g.fill(color);
  draw(g);
  g.stroke({ width: OW * 2, color, join: 'round', cap: 'round' });
}

function legPath(g: Graphics, l: Leg, w: number, color: number, outline: number, pawColor: number): void {
  g.moveTo(l.x0, l.y0).lineTo(l.x1, l.y1 - 1.5);
  g.stroke({ width: w + OW * 2, color: outline, cap: 'round' });
  g.ellipse(l.x1 + 0.8, l.y1 - 2.2, w * 0.72 + OW, w * 0.52 + OW).fill(outline);
  g.moveTo(l.x0, l.y0).lineTo(l.x1, l.y1 - 1.5);
  g.stroke({ width: w, color, cap: 'round' });
  g.ellipse(l.x1 + 0.8, l.y1 - 2.2, w * 0.72, w * 0.52).fill(pawColor);
}

function tailDraw(g: Graphics, pts: number[], w: number, b: Breed): void {
  smooth(g, pts);
  g.stroke({ width: w + OW * 2, color: b.outline, cap: 'round', join: 'round' });
  smooth(g, pts);
  g.stroke({ width: w, color: b.tailColor, cap: 'round', join: 'round' });
  // halkalar (tekir/sarman/gri): kuyruk genişliğinden kısa dik çizgiler → taşmaz
  if (b.stripes || b === BREED.gri) {
    const col = b.stripe;
    for (let i = 2; i < pts.length - 2; i += 2) {
      const x0 = pts[i - 2] as number;
      const y0 = pts[i - 1] as number;
      const x1 = pts[i] as number;
      const y1 = pts[i + 1] as number;
      const mx = (x0 + x1) / 2;
      const my = (y0 + y1) / 2;
      const dx = x1 - x0;
      const dy = y1 - y0;
      const len = Math.hypot(dx, dy) || 1;
      const nx = (-dy / len) * w * 0.36;
      const ny = (dx / len) * w * 0.36;
      g.moveTo(mx - nx, my - ny).lineTo(mx + nx, my + ny).stroke({ width: 2.4, color: col, cap: 'round', alpha: b.stripes ? 1 : 0.45 });
    }
  }
  if (b.fluffy) for (let i = 2; i < pts.length; i += 2) g.circle(pts[i] as number, pts[i + 1] as number, w * 0.62).fill(b.tailColor);
  // uç: van ve üç renkli dışındakilerde hafif açık uç yok; smokin beyaz uç
  if (b === BREED.smokin) g.circle(pts[pts.length - 2] as number, pts[pts.length - 1] as number, w * 0.48).fill(WHITE);
}

function drawCat(root: Container, breed: Breed, pose: Pose): void {
  const b = breed;
  const tailW = b.fluffy ? 9.5 : 7;
  const legW = 7;
  const htf = headTf(pose.head);
  const hs = headShapes(b.fluffy);
  const ears = earPts(pose.head.ears);
  const nearLegs = pose.legs.filter((l) => !l.far);
  const farLegs = pose.legs.filter((l) => l.far);
  const bodyPath = (g: Graphics) => {
    for (const m of pose.masses) g.poly(ellPts(m.x, m.y, m.rx, m.ry, m.rot));
  };
  const fluffPath = (g: Graphics) => {
    if (!b.fluffy) return;
    for (const m of pose.masses)
      for (let i = 0; i < 9; i++) {
        const a = -0.6 + (i / 8) * 2.2;
        const [x, y] = massLocal(m, Math.cos(a) * 0.98, Math.sin(a) * 0.95);
        g.circle(x, y, 4.2);
      }
    const [cx, cy] = htf(0, 13);
    g.circle(cx - 4, cy, 6).circle(cx + 5, cy + 1, 6);
  };
  const headPath = (g: Graphics) => {
    for (const s of hs) g.poly(tfPts(htf, ellPts(s.x, s.y, s.rx, s.ry, 0, 26)));
  };
  const earPath = (g: Graphics, which: 'back' | 'front') => g.poly(tfPts(htf, ears[which]));

  // g1: arka bacaklar, arka kuyruk, birleşik siluet dış hattı, gövde dolgusu
  const g1 = new Graphics();
  for (const l of farLegs) legPath(g1, l, legW, darker(b.base), b.outline, darker(b.paw));
  if (pose.tail.layer === 'back') tailDraw(g1, pose.tail.pts, tailW, b);
  silhouette(g1, (g) => {
    bodyPath(g);
    fluffPath(g);
    headPath(g);
    earPath(g, 'back');
    earPath(g, 'front');
  }, b.outline);
  bodyPath(g1);
  g1.fill(b.base);
  fluffPath(g1);
  g1.fill(b.base);

  // g2: gövde deseni + gölge (gövdeye maskeli)
  const g2 = new Graphics();
  const m0 = pose.masses[0] as Mass;
  const mLast = pose.masses[pose.masses.length - 1] as Mass;
  for (const m of pose.masses) {
    if (b !== BREED.smokin && b !== BREED.siyah) {
      const [bx, by] = massLocal(m, 0.15, 0.75);
      g2.poly(ellPts(bx, by, m.rx * 0.72, m.ry * 0.5, m.rot)).fill(b.light);
    }
  }
  if (b.bib) {
    const [bx, by] = massLocal(mLast, 0.55, 0.55);
    g2.poly(ellPts(bx, by, mLast.rx * 0.6, mLast.ry * 0.75, mLast.rot)).fill(WHITE);
    const [ux, uy] = massLocal(m0, 0.1, 0.95);
    g2.poly(ellPts(ux, uy, m0.rx * 0.55, m0.ry * 0.35, m0.rot)).fill(WHITE);
  }
  for (const [u, v, rx, ry, col] of b.patches) {
    const [px, py] = massLocal(m0, u, v);
    g2.poly(ellPts(px, py, m0.rx * rx, m0.ry * ry, m0.rot + 0.3)).fill(col);
  }
  if (b.stripes) {
    for (const m of pose.masses) {
      const n = m.rx > 20 ? 5 : 3;
      for (let i = 0; i < n; i++) {
        const u = -0.62 + (i / Math.max(1, n - 1)) * 1.1;
        const [x0, y0] = massLocal(m, u, -1.2);
        const [x1, y1] = massLocal(m, u + 0.08, -0.15);
        g2.moveTo(x0, y0).quadraticCurveTo((x0 + x1) / 2 + 2, (y0 + y1) / 2, x1, y1).stroke({ width: 3.2, color: b.stripe, cap: 'round' });
      }
    }
  }
  for (const m of pose.masses) {
    const [sx, sy] = massLocal(m, 0.2, 0.62);
    g2.poly(ellPts(sx, sy, m.rx * 0.98, m.ry * 0.62, m.rot)).fill({ color: SHADE, alpha: b === BREED.siyah || b === BREED.smokin ? 0.25 : 0.16 });
    const [rx, ry] = massLocal(m, -0.28, -0.62);
    g2.poly(ellPts(rx, ry, m.rx * 0.55, m.ry * 0.28, m.rot)).fill({ color: RIM, alpha: b.base < 0x505050 ? 0.18 : 0.26 });
  }
  const mask2 = new Graphics();
  bodyPath(mask2);
  mask2.fill(0xffffff);
  g2.mask = mask2;

  // g3: ön bacaklar, orta kuyruk, kafa + kulaklar
  const g3 = new Graphics();
  for (const l of nearLegs) legPath(g3, l, legW, b.bib ? WHITE : b.base, b.outline, b.paw);
  if (pose.tail.layer === 'mid') tailDraw(g3, pose.tail.pts, tailW, b);
  // kafa kendi dış hattını tekrar alır (kuyruk/bacak üstüne binerse temiz kalsın)
  silhouette(g3, (g) => {
    headPath(g);
    earPath(g, 'back');
    earPath(g, 'front');
  }, b.outline);
  earPath(g3, 'back');
  g3.fill(darker(b.base, 0.9));
  earPath(g3, 'front');
  g3.fill(b.base);
  headPath(g3);
  g3.fill(b.base);
  g3.poly(tfPts(htf, ears.backIn)).fill(EAR_IN);
  g3.poly(tfPts(htf, ears.frontIn)).fill(EAR_IN);
  if (b.fluffy) {
    g3.poly(tfPts(htf, [-12, -9, -14, -18, -8, -12])).fill(0xffffff);
    g3.poly(tfPts(htf, [7, -12, 12, -20, 12, -9])).fill(0xffffff);
  }

  // g4: kafa deseni (kafaya maskeli) — yerel koordinat, Graphics dönüşümüyle
  const g4 = new Graphics();
  g4.position.set(pose.head.x, pose.head.y);
  g4.rotation = pose.head.rot;
  const fx = 2.5;
  for (const [x, y, rx, ry, col] of b.headPatches) g4.ellipse(x, y, rx, ry).fill(col);
  if (b === BREED.smokin) {
    g4.poly([fx - 2.5, -15, fx + 2.5, -15, fx + 5, 2, fx - 4, 2]).fill(WHITE);
  }
  if (b.stripes) {
    for (const [x0, y0, x1, y1] of [
      [fx - 4.5, -15, fx - 3.5, -9],
      [fx, -15.5, fx, -9.5],
      [fx + 4.5, -15, fx + 3.5, -9],
    ] as const)
      g4.moveTo(x0, y0).lineTo(x1, y1).stroke({ width: 2.3, color: b.stripe, cap: 'round' });
    g4.moveTo(-17, 1).lineTo(-12, 2).stroke({ width: 2, color: b.stripe, cap: 'round' });
    g4.moveTo(18, 1).lineTo(13, 2).stroke({ width: 2, color: b.stripe, cap: 'round' });
  }
  g4.ellipse(fx + 0.5, 8, b.bib ? 8.5 : 7.2, b.bib ? 6.5 : 5).fill(b.muzzle);
  g4.ellipse(1, 12, 17, 6).fill({ color: SHADE, alpha: b.base < 0x505050 ? 0.22 : 0.12 });
  g4.ellipse(-6, -9, 9, 4).fill({ color: RIM, alpha: b.base < 0x505050 ? 0.14 : 0.3 });
  const mask4 = new Graphics();
  mask4.position.copyFrom(g4.position);
  mask4.rotation = g4.rotation;
  for (const s of hs) mask4.ellipse(s.x, s.y, s.rx, s.ry);
  mask4.fill(0xffffff);
  g4.mask = mask4;

  // g5: yüz
  const g5 = new Graphics();
  g5.position.copyFrom(g4.position);
  g5.rotation = g4.rotation;
  drawFace(g5, b, pose.head.eyes, pose.head.mouth, fx);

  root.addChild(g1, mask2, g2, g3, mask4, g4, g5);
}

function drawFace(g: Graphics, b: Breed, eyes: Eyes, mouth: Mouth, fx: number): void {
  const dark = b.base < 0x505050 && !b.bib;
  const line = dark ? 0x120e16 : 0x3b2418;
  const ey = 1;
  const eyePos: [number, number, number][] = [
    [fx - 6.8, ey, b.eyeL],
    [fx + 6.8, ey, b.eyeR],
  ];
  for (let i = 0; i < 2; i++) {
    const [x, y, col] = eyePos[i] as [number, number, number];
    const s = i === 0 ? 0.92 : 1; // 3/4 bakış: arka göz biraz küçük
    if (eyes === 'closed') {
      g.moveTo(x - 3.6 * s, y).quadraticCurveTo(x, y + 3, x + 3.6 * s, y).stroke({ width: 1.8, color: line, cap: 'round' });
    } else if (eyes === 'happy') {
      g.moveTo(x - 3.6 * s, y + 1.5).quadraticCurveTo(x, y - 3, x + 3.6 * s, y + 1.5).stroke({ width: 1.9, color: line, cap: 'round' });
    } else {
      const w = eyes === 'wide' ? 4.5 : 3.9;
      const h = eyes === 'wide' ? 5.4 : 4.9;
      g.ellipse(x, y, w * s + 0.9, h * s + 0.9).fill(line);
      g.ellipse(x, y, w * s, h * s).fill(col);
      g.ellipse(x + 0.3, y + 0.4, w * s * 0.72, h * s * 0.8).fill(0x221812);
      g.circle(x - 1.3, y - 1.8, 1.55 * s).fill(0xffffff);
      g.circle(x + 1.5, y + 1.6, 0.75 * s).fill({ color: 0xffffff, alpha: 0.85 });
    }
  }
  // yanak allığı
  g.ellipse(fx - 10.5, 7, 3.2, 1.9).fill({ color: BLUSH, alpha: dark ? 0.35 : 0.45 });
  g.ellipse(fx + 11, 7, 3.2, 1.9).fill({ color: BLUSH, alpha: dark ? 0.35 : 0.45 });
  // burun
  g.poly([fx - 1.9, 5.2, fx + 2.1, 5.2, fx + 0.1, 7.6]).fill(NOSE);
  g.poly([fx - 1.9, 5.2, fx + 2.1, 5.2, fx + 0.1, 7.6]).stroke({ width: 0.8, color: line, alpha: 0.6, join: 'round' });
  // ağız
  const my = 8;
  if (mouth === 'open') {
    g.ellipse(fx + 0.1, my + 2.6, 2.8, 2.4).fill(line);
    g.ellipse(fx + 0.1, my + 3.4, 1.8, 1.2).fill(0xf27a8a);
  } else {
    g.moveTo(fx - 3.2, my + 0.6).quadraticCurveTo(fx - 1.5, my + 2.6, fx + 0.1, my).quadraticCurveTo(fx + 1.7, my + 2.6, fx + 3.4, my + 0.6).stroke({ width: 1.2, color: line, cap: 'round' });
    if (mouth === 'tongue') g.ellipse(fx + 0.6, my + 2.4, 1.6, 1.8).fill(0xf27a8a);
    if (mouth === 'chew') g.ellipse(fx + 0.1, my + 1.6, 1.3, 0.9).fill({ color: 0xf27a8a, alpha: 0.9 });
  }
  // bıyıklar
  const wc = b.whisker;
  for (const [x0, y0, x1, y1] of [
    [fx + 12, 5, fx + 22, 3],
    [fx + 12, 7.5, fx + 22, 8.5],
    [fx - 11.5, 5, fx - 20, 3],
    [fx - 11.5, 7.5, fx - 20, 8.5],
  ] as const)
    g.moveTo(x0, y0).lineTo(x1, y1).stroke({ width: 0.9, color: wc, alpha: 0.85, cap: 'round' });
}

// ---------------------------------------------------------------- aksesuarlar

function drawCollar(g: Graphics): void {
  // kafa altında hafif gülümseyen bant (yerel: merkez 0,0)
  const pts = (r: number) => {
    const out: number[] = [];
    for (let i = 0; i <= 12; i++) {
      const a = Math.PI * (0.15 + (i / 12) * 0.7);
      out.push(Math.cos(a) * 9 * r, -3 + Math.sin(a) * 4 * r);
    }
    return out;
  };
  const p = pts(1);
  g.moveTo(p[0] as number, p[1] as number);
  for (let i = 2; i < p.length; i += 2) g.lineTo(p[i] as number, p[i + 1] as number);
  g.stroke({ width: 3.2 + 2, color: OUT, cap: 'round', join: 'round' });
  g.moveTo(p[0] as number, p[1] as number);
  for (let i = 2; i < p.length; i += 2) g.lineTo(p[i] as number, p[i + 1] as number);
  g.stroke({ width: 3.2, color: 0xffffff, cap: 'round', join: 'round' });
}

function drawBell(g: Graphics): void {
  g.circle(0, 0, 3.9).fill(OUT);
  g.circle(0, 0, 3.1).fill(0xf2b630);
  g.circle(-1, -1.1, 1.1).fill(0xfff1c9);
  g.rect(-1.6, 1, 3.2, 0.9).fill(0x8a5a1a);
}

function drawRibbon(g: Graphics): void {
  const bow = (s: number) => {
    g.poly([0, 0, -7 * s, -4, -7 * s, 4]).fill(OUT);
    g.poly([0, 0, -5.8 * s, -2.8, -5.8 * s, 2.8]).fill(0xffffff);
  };
  g.poly([0, 0, -8, -5, -8, 5]).fill(OUT);
  g.poly([0, 0, 8, -5, 8, 5]).fill(OUT);
  g.poly([-0.5, 0, -6.6, -3.6, -6.6, 3.6]).fill(0xffffff);
  g.poly([0.5, 0, 6.6, -3.6, 6.6, 3.6]).fill(0xffffff);
  g.circle(0, 0, 2.4).fill(OUT);
  g.circle(0, 0, 1.6).fill(0xffffff);
  void bow;
}

function drawCrown(g: Graphics): void {
  const pts = [-9, 0, -10, -10, -5, -5, 0, -13, 5, -5, 10, -10, 9, 0];
  g.poly(pts).fill(OUT).stroke({ width: 3.2, color: OUT, join: 'round' });
  g.poly(pts).fill(0xf6c445);
  g.rect(-9, -3, 18, 3).fill(0xe0a22a);
  g.circle(0, -2, 1.5).fill(0xe8504a);
  g.circle(-5.5, -2, 1.1).fill(0x3f8fd9);
  g.circle(5.5, -2, 1.1).fill(0x3fae6a);
  for (const [x, y] of [[-10, -10], [0, -13], [10, -10]] as const) g.circle(x, y, 1.6).fill(0xfff1c9);
}

function drawYarn(g: Graphics): void {
  g.circle(0, 0, 8.8).fill(OUT);
  g.circle(0, 0, 7.4).fill(0xffffff);
  for (let i = 0; i < 4; i++) {
    const a = i * 0.8 - 0.6;
    g.moveTo(Math.cos(a) * -7, Math.sin(a) * -7).quadraticCurveTo(Math.cos(a + 1.6) * 3, Math.sin(a + 1.6) * 3, Math.cos(a) * 7, Math.sin(a) * 7).stroke({ width: 1, color: 0x000000, alpha: 0.25 });
  }
  g.moveTo(6, 4).quadraticCurveTo(12, 6, 14, 3).stroke({ width: 1.6, color: 0xffffff, cap: 'round' });
}

function drawKibble(g: Graphics, i: number): void {
  const c = [0xb86a32, 0xd48a45, 0x9a5426][i] as number;
  if (i === 0) {
    g.circle(0, 0, 3.4).fill(OUT);
    g.circle(0, 0, 2.6).fill(c);
  } else if (i === 1) {
    // balık şekli
    g.ellipse(0, 0, 4, 2.6).fill(OUT);
    g.poly([3, 0, 6.5, -2.6, 6.5, 2.6]).fill(OUT);
    g.ellipse(0, 0, 3.2, 1.8).fill(c);
    g.poly([3.2, 0, 5.6, -1.6, 5.6, 1.6]).fill(c);
  } else {
    // kalp
    g.circle(-1.6, -0.8, 2.3).fill(OUT).circle(1.6, -0.8, 2.3).fill(OUT);
    g.poly([-3.8, 0, 3.8, 0, 0, 3.8]).fill(OUT);
    g.circle(-1.6, -0.8, 1.6).fill(c).circle(1.6, -0.8, 1.6).fill(c);
    g.poly([-3, 0, 3, 0, 0, 2.9]).fill(c);
  }
  g.circle(-0.8, -1, 0.7).fill({ color: 0xfff1c9, alpha: 0.6 });
}

function drawBowl(g: Graphics): void {
  g.ellipse(0, -5, 11, 3.5).fill(OUT);
  g.poly([-12, -5, 12, -5, 8, 1, -8, 1]).fill(OUT).stroke({ width: 2, color: OUT, join: 'round' });
  g.poly([-10.5, -5, 10.5, -5, 7.2, 0, -7.2, 0]).fill(0xe8504a);
  g.rect(-9.4, -3.6, 18.8, 1.2).fill(0xfff6e8);
  g.ellipse(0, -5, 10, 2.6).fill(0x9a5426);
  for (const [x, y] of [[-5, -6], [-1, -6.5], [3, -6], [6, -5.4], [-3, -4.8], [1.5, -5]] as const) g.circle(x, y, 1.3).fill(0xd48a45);
}

function drawHeart(g: Graphics): void {
  g.circle(-3, -2, 4).fill(OUT).circle(3, -2, 4).fill(OUT);
  g.poly([-6.8, -0.6, 6.8, -0.6, 0, 7]).fill(OUT);
  g.circle(-3, -2, 3).fill(0xff6f8e).circle(3, -2, 3).fill(0xff6f8e);
  g.poly([-5.8, -1, 5.8, -1, 0, 5.6]).fill(0xff6f8e);
  g.circle(-3.6, -3, 1).fill(0xffd3dc);
}

function drawZzz(g: Graphics): void {
  const z = [-4, -4, 4, -4, -4, 4, 4, 4];
  g.moveTo(z[0] as number, z[1] as number);
  for (let i = 2; i < z.length; i += 2) g.lineTo(z[i] as number, z[i + 1] as number);
  g.stroke({ width: 4.4, color: OUT, cap: 'round', join: 'round' });
  g.moveTo(z[0] as number, z[1] as number);
  for (let i = 2; i < z.length; i += 2) g.lineTo(z[i] as number, z[i + 1] as number);
  g.stroke({ width: 2.2, color: 0xffffff, cap: 'round', join: 'round' });
}

function drawPaw(g: Graphics): void {
  g.ellipse(0, 2, 5, 4.2).fill(0xffffff);
  for (const [x, y] of [[-5, -3], [-1.8, -6], [1.8, -6], [5, -3]] as const) g.ellipse(x, y, 1.9, 2.3).fill(0xffffff);
}

// ---------------------------------------------------------------- atlas

interface Item {
  name: string;
  draw: (c: Container) => void;
  w: number;
  h: number;
  ox: number;
  oy: number;
}

const BOX: Record<CatSet, [w: number, h: number, ox: number, oy: number]> = {
  walk: [94, 78, 48, 72],
  sit: [70, 82, 33, 77],
  groom: [70, 82, 33, 77],
  sleep: [74, 48, 37, 43],
  eat: [88, 66, 46, 61],
  pounce: [100, 88, 50, 82],
  stretch: [96, 64, 44, 59],
  jump: [70, 100, 32, 95],
  zoom: [100, 72, 50, 67],
};

export interface KediTextures {
  /** cat[cins][set][kare] */
  cat: Record<CatSet, Texture[]>[];
  collar: Texture;
  bell: Texture;
  ribbon: Texture;
  crown: Texture;
  yarn: Texture;
  kibble: Texture[];
  bowl: Texture;
  heart: Texture;
  zzz: Texture;
  paw: Texture;
  shadow: Texture;
  glow: Texture;
  source: 'sprites' | 'procedural' | 'mixed';
  atlasSize: { w: number; h: number };
}

const gfx = (fn: (g: Graphics) => void) => (c: Container) => {
  const g = new Graphics();
  fn(g);
  c.addChild(g);
};

export async function loadKediTextures(app: Application, base = '/assets/sprites/kedi/'): Promise<KediTextures> {
  let sheet: Spritesheet | null = null;
  try {
    const head = await fetch(`${base}atlas.json`, { method: 'HEAD', cache: 'no-cache' });
    if (head.ok && (head.headers.get('content-type') ?? '').includes('json')) sheet = (await Assets.load(`${base}atlas.json`)) as Spritesheet;
  } catch {
    sheet = null;
  }

  const items: Item[] = [];
  BREEDS.forEach((bid) => {
    for (const s of CAT_SETS)
      for (let f = 0; f < SET_FRAMES[s]; f++) {
        const name = `cat_${bid}_${s}_${f}`;
        if (sheet?.textures[name]) continue;
        const [w, h, ox, oy] = BOX[s];
        items.push({ name, draw: (c) => drawCat(c, BREED[bid], poseFor(s, f)), w, h, ox, oy });
      }
  });
  items.push({ name: 'collar', draw: gfx(drawCollar), w: 28, h: 12, ox: 14, oy: 6 });
  items.push({ name: 'bell', draw: gfx(drawBell), w: 10, h: 10, ox: 5, oy: 4 });
  items.push({ name: 'ribbon', draw: gfx(drawRibbon), w: 20, h: 14, ox: 10, oy: 7 });
  items.push({ name: 'crown', draw: gfx(drawCrown), w: 26, h: 20, ox: 13, oy: 17 });
  items.push({ name: 'yarn', draw: gfx(drawYarn), w: 34, h: 20, ox: 10, oy: 10 });
  for (let i = 0; i < 3; i++) items.push({ name: `kibble_${i}`, draw: gfx((g) => drawKibble(g, i)), w: 16, h: 10, ox: 6, oy: 5 });
  items.push({ name: 'bowl', draw: gfx(drawBowl), w: 28, h: 12, ox: 14, oy: 10 });
  items.push({ name: 'heart', draw: gfx(drawHeart), w: 16, h: 14, ox: 8, oy: 6 });
  items.push({ name: 'zzz', draw: gfx(drawZzz), w: 14, h: 14, ox: 7, oy: 7 });
  items.push({ name: 'paw', draw: gfx(drawPaw), w: 16, h: 16, ox: 8, oy: 8 });
  items.push({
    name: 'shadow',
    draw: gfx((g) => {
      for (let i = 6; i >= 1; i--) g.ellipse(0, 0, 5 + i * 4, 1.6 + i * 1.1).fill({ color: 0x3b2418, alpha: 0.07 });
    }),
    w: 56,
    h: 18,
    ox: 28,
    oy: 9,
  });
  items.push({
    name: 'glow',
    draw: gfx((g) => {
      for (let r = 40; r > 2; r -= 3) g.ellipse(0, 0, r, r * 0.8).fill({ color: 0xfff3b0, alpha: 0.06 });
    }),
    w: 84,
    h: 68,
    ox: 42,
    oy: 34,
  });

  // raf paketleme (yüksekliğe göre sıralı → daha az boşluk)
  items.sort((a, b) => b.h - a.h);
  const maxW = Math.floor(2048 / RES);
  const pad = 2;
  const frames = new Map<string, Item & { x: number; y: number }>();
  let x = 0;
  let y = 0;
  let rowH = 0;
  let W = 0;
  for (const it of items) {
    if (x + it.w > maxW) {
      x = 0;
      y += rowH + pad;
      rowH = 0;
    }
    frames.set(it.name, { ...it, x, y });
    x += it.w + pad;
    rowH = Math.max(rowH, it.h);
    W = Math.max(W, x);
  }
  const Hh = y + rowH;
  if (Hh * RES > 2048) console.warn(`Kedi atlası 2048 sınırını aşıyor (${Math.ceil(W * RES)}x${Math.ceil(Hh * RES)})`);
  let atlas: Texture | null = null;
  if (frames.size) {
    const root = new Container();
    for (const fr of frames.values()) {
      const c = new Container();
      fr.draw(c);
      c.position.set(fr.x + fr.ox, fr.y + fr.oy);
      root.addChild(c);
    }
    atlas = app.renderer.generateTexture({ target: root, frame: new Rectangle(0, 0, W, Hh), resolution: RES, antialias: true });
    root.destroy({ children: true });
  }

  let used = 0;
  let missing = 0;
  const get = (name: string): Texture => {
    const st = sheet?.textures[name];
    if (st) {
      used++;
      return st;
    }
    missing++;
    const fr = frames.get(name);
    if (!fr || !atlas) return Texture.WHITE;
    return new Texture({ source: atlas.source, frame: new Rectangle(fr.x, fr.y, fr.w, fr.h), defaultAnchor: { x: fr.ox / fr.w, y: fr.oy / fr.h } });
  };
  const tex: KediTextures = {
    cat: BREEDS.map((bid) => {
      const r = {} as Record<CatSet, Texture[]>;
      for (const s of CAT_SETS) r[s] = Array.from({ length: SET_FRAMES[s] }, (_, f) => get(`cat_${bid}_${s}_${f}`));
      return r;
    }),
    collar: get('collar'),
    bell: get('bell'),
    ribbon: get('ribbon'),
    crown: get('crown'),
    yarn: get('yarn'),
    kibble: [0, 1, 2].map((i) => get(`kibble_${i}`)),
    bowl: get('bowl'),
    heart: get('heart'),
    zzz: get('zzz'),
    paw: get('paw'),
    shadow: get('shadow'),
    glow: get('glow'),
    source: 'procedural',
    atlasSize: { w: Math.ceil(W * RES), h: Math.ceil(Hh * RES) },
  };
  tex.source = used === 0 ? 'procedural' : missing === 0 ? 'sprites' : 'mixed';
  return tex;
}
