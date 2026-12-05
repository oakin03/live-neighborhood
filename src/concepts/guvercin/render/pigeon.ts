import { Assets, Container, Graphics, Rectangle, Texture, type Application, type Spritesheet } from 'pixi.js';
import { BREEDS } from '../shared.js';

/**
 * Güvercinlik dokuları — "Sevimli Mahalle" stili (docs/mahalle-stil.md). Konsept başına TEK atlas (≤ 2048×2048).
 * Açılışta Pixi Graphics ile çizilip tek atlasa pişirilir; gerçek çizimler aynı kare adlarıyla
 * `assets/sprites/guvercin/atlas.json` (`npm run atlas-pack -- guvercin`) üzerinden KARE KARE ezilebilir.
 *
 * Güvercin: yandan (sağa bakar), kafa 3/4 dönük (iki göz), büyük kafa, tombul gövde, boyunda yeşil-mor parıltı,
 * tek parça siluet dış hattı (2,4 px), arka kanat ayrı hatlı ve %18 koyu. Orijin = gövde merkezi; ayaklar +FEET'te.
 *
 * Kare adları:
 *   pg_<cins>_<poz>   cins = gri | beyaz | alaca | kelebek | taklaci | cakmakli | kara
 *                     poz  = idle | blink | bob | coo | peck | preen | takeoff | fly0..fly3 | glide | tumble | land
 *   fan_<cins> (Hünkari yelpaze kuyruk, orijin kuyruk dibi) · kolye (nazar boncuklu kolye) · ring (halka, beyaz → tint)
 *   crown · seed · feather · pill_dot · up_<süs> (tunek, saksi, yemlik, suluk, fener, bayrak, ruzgar, kat, flama, semaver)
 */

export const RES = 2;
const OW = 2.4;
const OUT = 0x3b2a20;
const OUT_DARK = 0x1d1820;
const SHADE = 0x6b4a7a;
const RIM = 0xfff1d0;
/** perched pozlarda ayakların gövde merkezine göre yüksekliği */
export const FEET = 17;

export const POSES = ['idle', 'blink', 'bob', 'coo', 'peck', 'preen', 'takeoff', 'fly0', 'fly1', 'fly2', 'fly3', 'glide', 'tumble', 'land'] as const;
export type PoseId = (typeof POSES)[number];

export const mix = (a: number, b: number, t: number) => {
  const r = Math.round(((a >> 16) & 255) * (1 - t) + ((b >> 16) & 255) * t);
  const g = Math.round(((a >> 8) & 255) * (1 - t) + ((b >> 8) & 255) * t);
  const bl = Math.round((a & 255) * (1 - t) + (b & 255) * t);
  return (r << 16) | (g << 8) | bl;
};

export interface Palette {
  body: number;
  wing: number;
  head: number;
  chest: number;
  primaries: number;
  tail: number;
  bar: number | null;
  sheen: [number, number] | null;
  iris: number;
  beak: number;
  dark: boolean;
  /** desen: çubuk, alaca lekesi, kelebek kalkanı, çakmak */
  pattern: 'bars' | 'pied' | 'shield' | 'check' | 'none';
  patch: number;
}

export const PALETTES: Record<(typeof BREEDS)[number], Palette> = {
  gri: {
    body: 0x9aa5bb,
    wing: 0xb1bbcc,
    head: 0x87919f,
    chest: 0xa9b3c6,
    primaries: 0x5f677c,
    tail: 0x8d97ab,
    bar: 0x3f465b,
    sheen: [0x6fc39a, 0xa97fc8],
    iris: 0xf08a24,
    beak: 0x5e5258,
    dark: false,
    pattern: 'bars',
    patch: 0,
  },
  beyaz: {
    body: 0xfbf7f1,
    wing: 0xf6f1ea,
    head: 0xfbf7f1,
    chest: 0xfdf9f4,
    primaries: 0xece5de,
    tail: 0xf3eee8,
    bar: null,
    sheen: [0xf6dce3, 0xeadcf2],
    iris: 0x4a3328,
    beak: 0xe3b2a4,
    dark: false,
    pattern: 'none',
    patch: 0,
  },
  alaca: {
    body: 0xf8f2e8,
    wing: 0xf3ece2,
    head: 0xf8f2e8,
    chest: 0xfbf6ee,
    primaries: 0x5a4a52,
    tail: 0x5a4a52,
    bar: null,
    sheen: [0x9fd1b8, 0xc5a9d8],
    iris: 0xf08a24,
    beak: 0xd8a898,
    dark: false,
    pattern: 'pied',
    patch: 0x5a4a52,
  },
  kelebek: {
    body: 0xfaf5ee,
    wing: 0xb36a43,
    head: 0xfaf5ee,
    chest: 0xfdf9f3,
    primaries: 0xf5efe7,
    tail: 0xf3ede4,
    bar: null,
    sheen: [0xf3d6c8, 0xe9d3e6],
    iris: 0x4a3328,
    beak: 0xe0ae9c,
    dark: false,
    pattern: 'shield',
    patch: 0xb36a43,
  },
  taklaci: {
    body: 0xbb6c4b,
    wing: 0xc98058,
    head: 0xf7f0e6,
    chest: 0xb2613f,
    primaries: 0xf5eee5,
    tail: 0xf3ece2,
    bar: null,
    sheen: [0xd9925e, 0xb46aa2],
    iris: 0xf0a030,
    beak: 0xe2b09c,
    dark: false,
    pattern: 'none',
    patch: 0,
  },
  cakmakli: {
    body: 0x8e98ad,
    wing: 0xa5afc2,
    head: 0x7b8598,
    chest: 0x9aa3b7,
    primaries: 0x535a6e,
    tail: 0x828ca1,
    bar: 0x3f465b,
    sheen: [0x6fc39a, 0xa97fc8],
    iris: 0xf08a24,
    beak: 0x5e5258,
    dark: false,
    pattern: 'check',
    patch: 0x474e63,
  },
  kara: {
    body: 0x45404d,
    wing: 0x504a58,
    head: 0x3e3946,
    chest: 0x4a4452,
    primaries: 0x2e2a34,
    tail: 0x3a3541,
    bar: null,
    sheen: [0x4fb88a, 0x9a62c2],
    iris: 0xf29a2e,
    beak: 0x3a3238,
    dark: true,
    pattern: 'none',
    patch: 0,
  },
};

type Pt = [number, number];

/** Döndürülmüş elips noktaları */
function ell(cx: number, cy: number, rx: number, ry: number, rot = 0, n = 30): number[] {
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

/** Kanat (kürek) noktaları: omuz S, yön (dx,dy), uzunluk L, genişlik W; arka kenarda 4 uç tüy */
function wingPts(S: Pt, dx: number, dy: number, L: number, W: number): number[] {
  const m = Math.hypot(dx, dy) || 1;
  const ux = dx / m;
  const uy = dy / m;
  // "ön kenar" tarafı: kuşun önüne (sağa) bakan dik
  let px = -uy;
  let py = ux;
  if (px < 0) {
    px = -px;
    py = -py;
  }
  const P = (a: number, b: number): Pt => [S[0] + ux * a + px * b, S[1] + uy * a + py * b];
  const pts: Pt[] = [P(0, W * 0.5), P(L * 0.35, W * 0.62), P(L * 0.72, W * 0.42), P(L, W * 0.08)];
  for (let k = 0; k < 4; k++) {
    const a = L * (0.94 - k * 0.15);
    pts.push(P(a, -W * (0.12 + k * 0.1)));
    pts.push(P(a - L * 0.07, -W * (0.02 + k * 0.08)));
  }
  pts.push(P(L * 0.3, -W * 0.5), P(0, -W * 0.45));
  return pts.flat();
}

interface Shape {
  pts: number[];
  color: number;
}

interface PoseDef {
  /** gövde eğimi (radyan, + = baş aşağı) */
  tilt: number;
  head: Pt;
  /** kafa arkaya dönük (tüy düzeltme) */
  back?: boolean;
  puff?: number;
  eye: 'open' | 'closed' | 'happy';
  wing: 'fold' | [number, number, number];
  /** arka kanat yönü (uçuşta) */
  far?: [number, number, number];
  legs: 'stand' | 'dangle' | 'tuck' | 'fwd';
  beakOpen?: boolean;
  ball?: boolean;
}

/** Kafa merkezinin gövde merkezine göre konumu (taç/kolye takibi için sahne de kullanır). */
export const POSE: Record<PoseId, PoseDef> = {
  idle: { tilt: -0.12, head: [11, -17], eye: 'open', wing: 'fold', legs: 'stand' },
  blink: { tilt: -0.12, head: [11, -17], eye: 'closed', wing: 'fold', legs: 'stand' },
  bob: { tilt: -0.02, head: [16, -13], eye: 'open', wing: 'fold', legs: 'stand' },
  coo: { tilt: -0.22, head: [9, -19], puff: 1.22, eye: 'happy', wing: 'fold', legs: 'stand', beakOpen: true },
  peck: { tilt: 0.5, head: [17, -2], eye: 'open', wing: 'fold', legs: 'stand' },
  preen: { tilt: -0.1, head: [2, -15], back: true, eye: 'closed', wing: 'fold', legs: 'stand' },
  takeoff: { tilt: -0.55, head: [13, -15], eye: 'open', wing: [-0.15, -1, 31], far: [0.15, -1, 27], legs: 'dangle' },
  fly0: { tilt: 0, head: [15, -9], eye: 'open', wing: [-0.25, -1, 31], far: [-0.05, -1, 27], legs: 'tuck' },
  fly1: { tilt: 0, head: [15, -9], eye: 'open', wing: [-0.85, -0.6, 31], far: [-0.7, -0.75, 27], legs: 'tuck' },
  fly2: { tilt: 0, head: [15, -9], eye: 'open', wing: [-0.45, 0.9, 29], far: [-0.6, 0.55, 22], legs: 'tuck' },
  fly3: { tilt: 0, head: [15, -9], eye: 'open', wing: [-1, 0.2, 31], far: [-1, -0.05, 26], legs: 'tuck' },
  glide: { tilt: 0.04, head: [15, -9], eye: 'happy', wing: [-1, -0.32, 34], far: [-0.95, -0.5, 30], legs: 'tuck' },
  tumble: { tilt: 0.2, head: [10, -6], eye: 'happy', wing: 'fold', legs: 'tuck', ball: true },
  land: { tilt: -0.75, head: [11, -16], eye: 'open', wing: [0.35, -1, 31], far: [0.55, -0.85, 27], legs: 'fwd' },
};

function drawPigeon(c: Container, pal: Palette, pose: PoseId): void {
  const P = POSE[pose];
  const outC = pal.dark ? OUT_DARK : OUT;
  const g = new Graphics();
  c.addChild(g);
  // gövde dönüşümü: eğim gövde merkezinin biraz altındaki pivot (bacak dibi) etrafında
  const piv: Pt = [2, 8];
  const ct = Math.cos(P.tilt);
  const st = Math.sin(P.tilt);
  const T = (x: number, y: number): Pt => {
    const dx = x - piv[0];
    const dy = y - piv[1];
    return [piv[0] + dx * ct - dy * st, piv[1] + dx * st + dy * ct];
  };
  const TP = (pts: number[]) => {
    const o: number[] = [];
    for (let i = 0; i < pts.length; i += 2) {
      const p = T(pts[i] as number, pts[i + 1] as number);
      o.push(p[0], p[1]);
    }
    return o;
  };
  const flying = P.legs === 'tuck' || P.legs === 'dangle';
  const puff = P.puff ?? 1;
  const ball = !!P.ball;
  const back: Shape[] = [];
  const front: Shape[] = [];
  const leg = (x0: number, len: number, ang: number, col: number, arr: Shape[]) => {
    const a: Pt = T(x0, 8);
    const b: Pt = [a[0] + Math.sin(ang) * len, a[1] + Math.cos(ang) * len];
    const w = 2.6;
    arr.push({ pts: [a[0] - w, a[1], a[0] + w, a[1], b[0] + w * 0.8, b[1], b[0] - w * 0.8, b[1]], color: col });
    // ayak parmakları
    arr.push({ pts: ell(b[0] + 2.5, b[1] + 0.5, 4.2, 1.8), color: col });
    return b;
  };
  const LEG = 0xe8746a;
  // --- arka grup: arka kanat, arka bacak
  if (P.far) back.push({ pts: wingPts(T(0, -6), P.far[0], P.far[1], P.far[2], 11), color: mix(pal.wing, SHADE, 0.22) });
  if (P.legs === 'stand') leg(-1, FEET - 8, 0.12, mix(LEG, SHADE, 0.2), back);
  else if (P.legs === 'fwd') leg(-1, 9, -0.6, mix(LEG, SHADE, 0.2), back);
  else if (P.legs === 'dangle') leg(-1, 8, 0.3, mix(LEG, SHADE, 0.2), back);
  // --- ön grup
  // kuyruk
  const tail: number[] = ball
    ? TP([-10, -1, -11, 6, -19, 8, -19, 2])
    : flying
      ? TP([-9, -3, -9, 4, -29, 5, -30, 0, -29, -4])
      : TP([-9, -3, -10, 5, -27, 10, -29, 6, -28, 2]);
  front.push({ pts: tail, color: pal.tail });
  // gövde
  const bodyPts = ball ? ell(0, -2, 14, 13) : TP(ell(0, 0, 15.5 * (flying ? 1.05 : 1), 11.5 * (puff > 1 ? 1.06 : 1), flying ? 0 : -0.1));
  front.push({ pts: bodyPts, color: pal.body });
  // göğüs
  const chestC = T(7, -3);
  front.push({ pts: ell(chestC[0], chestC[1], 9.5 * puff, 9 * puff), color: pal.chest });
  // boyun
  const hx = P.head[0];
  const hy = P.head[1];
  const neckA = T(6, -5);
  front.push({ pts: [neckA[0] - 6, neckA[1] + 2, neckA[0] + 7, neckA[1] + 3, hx + 6, hy + 4, hx - 6, hy + 3], color: pal.chest });
  // kafa
  const headR = 9.3;
  front.push({ pts: ell(hx, hy, headR, headR * 0.96), color: pal.head });
  // gaga (ön grup siluetine dahil)
  const dir = P.back ? -1 : 1;
  const bx = hx + dir * (headR - 1);
  const by = hy + 1.5;
  front.push({ pts: [bx, by - 2.6, bx + dir * 6.5, by + 0.6, bx, by + 2.4], color: pal.beak });
  // ön bacak
  let ring: Pt | null = null;
  if (P.legs === 'stand') ring = leg(4, FEET - 8, -0.08, LEG, front);
  else if (P.legs === 'fwd') ring = leg(4, 9, -0.75, LEG, front);
  else if (P.legs === 'dangle') ring = leg(4, 8, 0.1, LEG, front);
  void ring;
  // ön kanat
  let wingShape: number[];
  if (P.wing === 'fold') wingShape = ball ? ell(-2, -2, 11, 8, 0.2) : TP(ell(-5, -1.5, 13.5, 7.4, 0.12));
  else wingShape = wingPts(T(-1, -5), P.wing[0], P.wing[1], P.wing[2], 12);

  // ---- çizim: arka grup (kendi hattıyla)
  const outline = (arr: Shape[], col: number) => {
    for (const s of arr)
      g.poly(s.pts)
        .fill(col)
        .stroke({ width: OW * 2, color: col, join: 'round' });
  };
  if (back.length) {
    outline(back, outC);
    for (const s of back) g.poly(s.pts).fill(s.color);
  }
  // ön grup + kanat tek siluet
  outline([...front, { pts: wingShape, color: 0 }], outC);
  // dolgu: kuyruk → gövde gölgeli → göğüs → boyun → kafa → gaga → bacak
  const [sTail, sBody, sChest, sNeck, sHead, sBeak, ...legs] = front as [Shape, Shape, Shape, Shape, Shape, Shape, ...Shape[]];
  g.poly(sTail.pts).fill(pal.tail);
  // kuyruk ucu bandı (gri/çakmaklı: koyu bant; beyazda yok)
  if (pal.bar !== null && !ball) {
    const tb = flying ? TP([-24, -3.5, -24, 4.5, -29, 5, -30, 0, -29, -4]) : TP([-23, 6.5, -22, 9.5, -27, 10, -29, 6, -28.5, 3.5]);
    g.poly(tb).fill(mix(pal.bar, pal.tail, 0.2));
  }
  g.poly(sBody.pts).fill(mix(pal.body, SHADE, 0.22));
  const bIn = ball ? ell(-1.2, -3.2, 12.6, 11.4) : TP(ell(-1, -1.2, 14.2, 10.3, flying ? 0 : -0.1));
  g.poly(bIn).fill(pal.body);
  g.poly(sChest.pts).fill(pal.chest);
  g.poly(sNeck.pts).fill(pal.chest);
  // boyun parıltısı (yeşil-mor, iridesan)
  if (pal.sheen) {
    const nc = T(8, -7);
    g.poly(ell((nc[0] + hx) / 2 + 0.5, (nc[1] + hy) / 2 + 3, 7.5 * puff, 6 * puff, -0.6)).fill({ color: pal.sheen[0], alpha: 0.85 });
    g.poly(ell((nc[0] + hx) / 2 + 2.5, (nc[1] + hy) / 2 + 5.5, 5.5 * puff, 4 * puff, -0.6)).fill({ color: pal.sheen[1], alpha: 0.75 });
  }
  // kafa (gölge + ana + parlama)
  g.poly(sHead.pts).fill(mix(pal.head, SHADE, 0.2));
  g.poly(ell(hx - 0.8, hy - 0.9, headR * 0.9, headR * 0.86)).fill(pal.head);
  if (pal.pattern === 'pied') g.poly(ell(hx - 2.5 * dir, hy - 3.5, 6.5, 4.6, -0.3 * dir)).fill(pal.patch);
  g.poly(ell(hx - 3 * dir, hy - 5, 3.6, 2, -0.3)).fill({ color: RIM, alpha: pal.dark ? 0.18 : 0.35 });
  // gaga + burun tümseği (cere)
  g.poly(sBeak.pts).fill(pal.beak);
  g.poly(ell(bx + dir * 1.6, by - 1.9, 2.4, 1.4)).fill(0xf4efe6);
  if (P.beakOpen)
    g.moveTo(bx + dir * 0.5, by + 0.2)
      .lineTo(bx + dir * 5, by + 0.9)
      .stroke({ width: 1, color: outC });
  for (const s of legs) g.poly(s.pts).fill(s.color);
  // kanat
  if (P.wing === 'fold') {
    g.poly(wingShape).fill(mix(pal.wing, SHADE, 0.16));
    const wIn = ball ? ell(-2.6, -3, 9.8, 6.8, 0.2) : TP(ell(-5.6, -2.4, 12.4, 6.4, 0.12));
    g.poly(wIn).fill(pal.wing);
    if (!ball) {
      // uç tüyler (kuyruğa doğru)
      g.poly(TP([-12, -1, -6, 4.5, -21, 6.5, -24, 3])).fill(pal.primaries);
      if (pal.pattern === 'bars' && pal.bar !== null) {
        g.poly(TP([-3, -5, -1, -1.5, -10, 1, -12, -2.5])).fill(pal.bar);
        g.poly(TP([-6, 0, -4, 3.5, -13, 5, -15, 2])).fill(pal.bar);
      } else if (pal.pattern === 'check') {
        for (let i = 0; i < 9; i++) {
          const p = T(-13 + (i % 3) * 4.6 + (Math.floor(i / 3) % 2) * 2, -5 + Math.floor(i / 3) * 3.4);
          g.poly(ell(p[0], p[1], 1.7, 1.2)).fill(pal.patch);
        }
      } else if (pal.pattern === 'pied') {
        g.poly(TP(ell(-4, -2, 6, 3.6, 0.2))).fill(pal.patch);
      }
    }
    g.poly(TP(ell(-4, -5.5, 6, 1.6, 0.1))).fill({ color: RIM, alpha: 0.25 });
  } else {
    const [dx, dy, L] = P.wing;
    g.poly(wingShape).fill(mix(pal.wing, SHADE, 0.12));
    // uç tüyler (dış yarı) daha koyu / desen
    const S = T(-1, -5);
    const tip = wingPts([S[0] + (dx / Math.hypot(dx, dy)) * L * 0.5, S[1] + (dy / Math.hypot(dx, dy)) * L * 0.5], dx, dy, L * 0.5, 11);
    g.poly(tip).fill(pal.primaries);
    if (pal.bar !== null) {
      const m = Math.hypot(dx, dy);
      for (const f of [0.22, 0.36]) {
        const c0: Pt = [S[0] + (dx / m) * L * f, S[1] + (dy / m) * L * f];
        g.poly(ell(c0[0], c0[1], 2.2, 6.2, Math.atan2(dy, dx))).fill({ color: pal.bar, alpha: pal.pattern === 'check' ? 0.6 : 0.9 });
      }
    }
    if (pal.pattern === 'shield' || pal.pattern === 'pied') {
      const m = Math.hypot(dx, dy);
      const c0: Pt = [S[0] + (dx / m) * L * 0.25, S[1] + (dy / m) * L * 0.25];
      g.poly(ell(c0[0], c0[1], L * 0.22, 5, Math.atan2(dy, dx))).fill(pal.patch);
    }
  }
  // göz(ler): 3/4 → yakın göz büyük, uzak göz gaganın yanında küçük
  const ex = hx + dir * 2.6;
  const ey = hy - 1.6;
  const e2x = hx + dir * 7.4;
  if (P.eye === 'open') {
    g.circle(e2x, ey - 0.3, 1.9).fill(outC);
    g.circle(ex, ey, 3.6).fill(0xfbf7f1);
    g.circle(ex, ey, 3.1).fill(pal.iris);
    g.circle(ex + dir * 0.4, ey + 0.2, 1.9).fill(0x1d1820);
    g.circle(ex - 0.9, ey - 1.1, 0.95).fill(0xffffff);
    g.circle(ex + 1, ey + 1, 0.45).fill(0xffffff);
  } else if (P.eye === 'happy') {
    g.moveTo(ex - 2.8, ey + 0.8)
      .quadraticCurveTo(ex, ey - 2.6, ex + 2.8, ey + 0.8)
      .stroke({ width: 1.5, color: outC, cap: 'round' });
  } else {
    g.moveTo(ex - 2.8, ey - 0.2)
      .quadraticCurveTo(ex, ey + 2.4, ex + 2.8, ey - 0.2)
      .stroke({ width: 1.5, color: outC, cap: 'round' });
  }
  // yanak allığı
  g.circle(hx + dir * 3.6, hy + 3.4, 2.6).fill({ color: 0xff8fa3, alpha: 0.45 });
}

/** Hünkari yelpaze kuyruk (orijin kuyruk dibi; dik açılır) */
function drawFan(g: Graphics, pal: Palette): void {
  const outC = pal.dark ? OUT_DARK : OUT;
  const n = 9;
  const R = 22;
  const pts: number[] = [0, 3];
  for (let i = 0; i <= n * 2; i++) {
    const a = -Math.PI * 0.95 + (i / (n * 2)) * Math.PI * 0.8;
    const r = i % 2 ? R - 3 : R;
    pts.push(Math.cos(a) * r, Math.sin(a) * r);
  }
  g.poly(pts)
    .fill(outC)
    .stroke({ width: OW * 2, color: outC, join: 'round' });
  const base = pal.pattern === 'none' || pal.pattern === 'bars' || pal.pattern === 'check' ? pal.tail : pal.body;
  g.poly(pts).fill(mix(base, SHADE, 0.15));
  for (let i = 0; i < n; i++) {
    const a = -Math.PI * 0.95 + ((i + 0.5) / n) * Math.PI * 0.8;
    g.poly(ell(Math.cos(a) * 12, Math.sin(a) * 12, 9, 3.2, a)).fill(mix(base, 0xffffff, 0.18));
    g.moveTo(0, 0)
      .lineTo(Math.cos(a) * (R - 3), Math.sin(a) * (R - 3))
      .stroke({ width: 0.8, color: mix(base, SHADE, 0.4), alpha: 0.7 });
  }
  // altın uçlar (Hünkari: süs tüyü)
  for (let i = 0; i < n; i++) {
    const a = -Math.PI * 0.95 + ((i + 0.5) / n) * Math.PI * 0.8;
    g.circle(Math.cos(a) * (R - 4), Math.sin(a) * (R - 4), 1.6).fill(0xf2b630);
  }
}

function drawKolye(g: Graphics): void {
  g.moveTo(-6, -2).quadraticCurveTo(0, 5, 6, -2).stroke({ width: 1.4, color: 0xf2b630 });
  for (const [x, y] of [
    [-4.5, 0.6],
    [4.5, 0.6],
  ] as Pt[])
    g.circle(x, y, 1.5).fill(0xf2b630).stroke({ width: 0.8, color: OUT });
  // nazar boncuğu
  g.circle(0, 3, 3.8).fill(0x2f6fd0).stroke({ width: 1.2, color: OUT });
  g.circle(0, 3, 2.5).fill(0xfbf7f1);
  g.circle(0, 3, 1.7).fill(0x7ec8ff);
  g.circle(0, 3, 0.9).fill(0x1d1820);
}

function drawCrown(g: Graphics): void {
  const pts = [-9, 4, -10, -7, -5, -2, 0, -10, 5, -2, 10, -7, 9, 4];
  g.poly(pts).fill(OUT).stroke({ width: 4, color: OUT, join: 'round' });
  g.poly(pts).fill(0xf2b630);
  g.rect(-9, 1, 18, 3).fill(0xd9962a);
  g.circle(0, -2, 1.8).fill(0xe8504a);
  g.circle(-5, 0, 1.2).fill(0x3f8fd9);
  g.circle(5, 0, 1.2).fill(0x3fae6a);
  g.poly([-7, -4, -6, -1, -3, -1]).fill({ color: 0xfff1c9, alpha: 0.6 });
}

function drawSeed(g: Graphics): void {
  g.ellipse(0, 0, 2.6, 1.7).fill(0xe6c27a).stroke({ width: 0.8, color: 0x8a5a3b });
}

function drawFeather(g: Graphics): void {
  g.moveTo(-6, 3).quadraticCurveTo(0, -5, 7, -2).quadraticCurveTo(1, 3, -6, 3).fill(0xfbf7f1);
  g.moveTo(-6, 3).quadraticCurveTo(0, -1, 7, -2).stroke({ width: 0.8, color: 0xc9b8dc });
}

// ---------------------------------------------------------------- süs (upgrade) çizimleri

const WOOD = 0xb07a4f;
const WOOD_L = 0xc49268;
const WOOD_D = 0x8a5a3b;
const WOOD_DD = 0x5a3a26;

function plank(g: Graphics, x: number, y: number, w: number, h: number, col = WOOD): void {
  g.rect(x - 1.5, y - 1.5, w + 3, h + 3).fill(OUT);
  g.rect(x, y, w, h).fill(col);
  g.rect(x, y, w, Math.max(1, h * 0.25)).fill({ color: RIM, alpha: 0.25 });
  g.rect(x, y + h * 0.75, w, h * 0.25).fill({ color: SHADE, alpha: 0.18 });
}

/** T tünek: orijin direk dibi (alt orta); yükseklik 70, kol 80 */
function drawTunek(g: Graphics): void {
  plank(g, -3, -70, 6, 70, WOOD_D);
  plank(g, -42, -72, 84, 6);
  plank(g, -12, -4, 24, 5, WOOD_DD);
  g.moveTo(-3, -60).lineTo(-26, -70).stroke({ width: 3, color: WOOD_D });
  g.moveTo(3, -60).lineTo(26, -70).stroke({ width: 3, color: WOOD_D });
}

/** çiçek saksısı (pencere kutusu), orijin alt orta, genişlik 56 */
function drawSaksi(g: Graphics): void {
  const flowers = [0xe8504a, 0xff8fb1, 0xfff6e8, 0xf2b630, 0xe8504a, 0xa368d8];
  for (let i = 0; i < 9; i++) {
    const x = -22 + i * 5.5;
    const y = -14 - (i % 3) * 3;
    g.circle(x, y, 4.5).fill(i % 2 ? 0x467f47 : 0x5e9b5a);
  }
  for (let i = 0; i < 6; i++) {
    const x = -20 + i * 8;
    const y = -18 - (i % 2) * 4;
    const c = flowers[i] as number;
    for (let k = 0; k < 5; k++) g.circle(x + Math.cos(k * 1.26) * 2.6, y + Math.sin(k * 1.26) * 2.6, 2.1).fill(c);
    g.circle(x, y, 1.4).fill(0xf2b630);
  }
  g.roundRect(-29, -12, 58, 12, 2).fill(OUT);
  g.roundRect(-27.5, -10.5, 55, 9, 1.5).fill(0xc9623f);
  g.rect(-27.5, -10.5, 55, 2).fill({ color: RIM, alpha: 0.3 });
}

/** yemlik (oluk) + suluk: orijin alt orta, genişlik ~120 */
function drawYemlik(g: Graphics): void {
  // yemlik
  g.poly([-60, -14, -12, -14, -16, 0, -56, 0]).fill(OUT).stroke({ width: 3, color: OUT, join: 'round' });
  g.poly([-58.5, -12.5, -13.5, -12.5, -17, -1.5, -55, -1.5]).fill(WOOD);
  g.ellipse(-36, -13, 21, 3.2).fill(0xe6c27a);
  for (let i = 0; i < 12; i++) g.ellipse(-52 + i * 3.4, -13.5 + (i % 2), 1.6, 1).fill(i % 3 ? 0xd9a46a : 0xf5d58a);
  // suluk (çinko kap)
  g.ellipse(36, -4, 24, 8).fill(OUT);
  g.ellipse(36, -5, 22.5, 6.6).fill(0xb9c3cf);
  g.ellipse(36, -7, 18, 4).fill(0x7ec8ff);
  g.ellipse(31, -8, 6, 1.2).fill({ color: 0xffffff, alpha: 0.7 });
}

/** fener (kâğıt fener), orijin üst orta (ip bağlantısı) */
function drawFener(g: Graphics): void {
  g.rect(-1, 0, 2, 4).fill(OUT);
  g.ellipse(0, 12, 8.5, 10).fill(OUT);
  g.ellipse(0, 12, 7, 8.6).fill(0xffffff);
  for (const x of [-3.5, 0, 3.5]) g.rect(x - 0.4, 4, 0.8, 16).fill({ color: 0x000000, alpha: 0.12 });
  g.rect(-4, 2.5, 8, 2.5).fill(WOOD_DD);
  g.rect(-4, 19.5, 8, 2.5).fill(WOOD_DD);
}

/** bayrak direği + flama (orijin direk dibi), bayrak bezi ayrı kare */
function drawBayrakPole(g: Graphics): void {
  plank(g, -2, -96, 4, 96, WOOD_DD);
  g.circle(0, -98, 4).fill(OUT);
  g.circle(0, -98, 2.8).fill(0xf2b630);
}

/** bayrak bezi: orijin sol üst (direğe bağlı), 110×40 beyaz (tint ile renklenir) */
function drawBayrakCloth(g: Graphics): void {
  const pts = [0, 0, 112, 3, 106, 20, 112, 37, 0, 40];
  g.poly(pts).fill(OUT).stroke({ width: 3, color: OUT, join: 'round' });
  g.poly(pts).fill(0xffffff);
  g.poly([0, 30, 109, 32, 112, 37, 0, 40]).fill({ color: 0x000000, alpha: 0.12 });
}

/** rüzgâr gülü: güvercin siluetli ok (orijin dikme dibi) */
function drawRuzgar(g: Graphics): void {
  g.rect(-1.5, -58, 3, 58).fill(0x3b2a20);
  // yön harfleri kolları
  g.rect(-16, -30, 32, 2).fill(0x3b2a20);
  g.circle(-17, -29, 2).fill(0x3b2a20);
  g.circle(17, -29, 2).fill(0x3b2a20);
  // ok
  g.rect(-26, -50, 52, 2.4).fill(0x3b2a20);
  g.poly([26, -53, 33, -49, 26, -45]).fill(0x3b2a20);
  g.poly([-26, -55, -18, -49, -26, -43, -22, -49]).fill(0x3b2a20);
  // güvercin silueti
  g.ellipse(2, -58, 11, 6).fill(0x3b2a20);
  g.circle(12, -63, 4.5).fill(0x3b2a20);
  g.poly([15, -64, 20, -62, 15, -61]).fill(0x3b2a20);
  g.poly([-8, -60, -18, -56, -17, -62]).fill(0x3b2a20);
  g.poly([-2, -61, 6, -76, 8, -60]).fill(0x3b2a20);
  g.circle(0, -2, 3).fill(0x3b2a20);
}

/** büyük kümes katı (yan ek kümes): orijin alt orta, 96×110 */
function drawKat(g: Graphics): void {
  const w = 96;
  const h = 96;
  g.rect(-w / 2 - 2, -h - 2, w + 4, h + 4).fill(OUT);
  g.rect(-w / 2, -h, w, h).fill(0xd9a46a);
  for (let x = -w / 2 + 12; x < w / 2; x += 12) g.rect(x, -h, 1.4, h).fill({ color: WOOD_D, alpha: 0.4 });
  g.rect(w / 2 - 22, -h, 22, h).fill({ color: SHADE, alpha: 0.15 });
  // çatı
  g.poly([-w / 2 - 10, -h, w / 2 + 10, -h, 0, -h - 34])
    .fill(OUT)
    .stroke({ width: 3, color: OUT, join: 'round' });
  g.poly([-w / 2 - 8, -h - 1, w / 2 + 8, -h - 1, 0, -h - 31]).fill(0xc9623f);
  g.poly([-w / 2 - 8, -h - 1, 0, -h - 31, 0, -h - 26, -w / 2 - 2, -h - 1]).fill({ color: RIM, alpha: 0.18 });
  // delikler + iniş tahtaları (2 sıra × 2)
  for (let r = 0; r < 2; r++)
    for (let c = 0; c < 2; c++) {
      const x = -22 + c * 44;
      const y = -h + 14 + r * 44;
      g.roundRect(x - 11, y, 22, 26, 11).fill(0x3b2418);
      g.roundRect(x - 11, y + 13, 22, 13, 2).fill(0x3b2418);
    }
  for (let r = 0; r < 2; r++) plank(g, -w / 2 - 4, -h + 40 + r * 44, w + 8, 5, WOOD_L);
}

/** flama üçgeni (beyaz → tint), orijin üst orta */
function drawFlama(g: Graphics): void {
  g.poly([-7, 0, 7, 0, 0, 15]).fill(OUT).stroke({ width: 2, color: OUT, join: 'round' });
  g.poly([-6, 0.5, 6, 0.5, 0, 13.5]).fill(0xffffff);
}

/** çay köşesi: alçak tabure-masa + semaver + 2 ince belli çay bardağı (orijin alt orta) */
function drawSemaver(g: Graphics): void {
  // masa
  g.ellipse(0, -30, 40, 9).fill(OUT);
  g.ellipse(0, -31, 38, 7.5).fill(WOOD);
  g.ellipse(-4, -32.5, 30, 4).fill({ color: RIM, alpha: 0.2 });
  for (const x of [-26, 26]) plank(g, x - 2.5, -26, 5, 26, WOOD_D);
  // semaver
  g.ellipse(-12, -40, 13, 6).fill(OUT);
  g.roundRect(-24, -70, 24, 32, 9).fill(OUT);
  g.roundRect(-22.5, -68.5, 21, 29, 8).fill(0xd9962a);
  g.roundRect(-20, -66, 6, 22, 3).fill({ color: 0xfff1c9, alpha: 0.4 });
  g.rect(-17, -78, 10, 9).fill(OUT);
  g.rect(-15.5, -76.5, 7, 7).fill(0xb57a22);
  g.ellipse(-12, -84, 9, 5).fill(OUT);
  g.ellipse(-12, -84, 7.5, 3.6).fill(0xe8a593);
  // çaydanlık musluğu
  g.rect(0, -50, 7, 2.4).fill(OUT);
  // bardaklar (ince belli)
  for (const x of [12, 26]) {
    g.poly([x - 4.5, -48, x + 4.5, -48, x + 2.2, -42, x + 4, -35, x - 4, -35, x - 2.2, -42]).fill(OUT);
    g.poly([x - 3.4, -47, x + 3.4, -47, x + 1.4, -42, x + 3, -36, x - 3, -36, x - 1.4, -42]).fill(0xc9623f);
    g.rect(x - 3.4, -47, 6.8, 1.6).fill({ color: 0xfff1c9, alpha: 0.8 });
    g.ellipse(x, -34, 6, 1.8).fill(0xfbf7f1).stroke({ width: 1, color: OUT });
  }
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

export interface GuvercinTextures {
  /** pg[cins][poz] */
  pg: Record<PoseId, Texture>[];
  fan: Texture[];
  kolye: Texture;
  ring: Texture;
  crown: Texture;
  seed: Texture;
  feather: Texture;
  up: Record<'tunek' | 'saksi' | 'yemlik' | 'fener' | 'bayrak' | 'bayrakBez' | 'ruzgar' | 'kat' | 'flama' | 'semaver', Texture>;
  source: 'sprites' | 'procedural' | 'mixed';
  atlasSize: { w: number; h: number };
}

const gfx = (fn: (g: Graphics) => void) => (c: Container) => {
  const g = new Graphics();
  fn(g);
  c.addChild(g);
};

export async function loadGuvercinTextures(app: Application, base = '/assets/sprites/guvercin/'): Promise<GuvercinTextures> {
  let sheet: Spritesheet | null = null;
  try {
    const head = await fetch(`${base}atlas.json`, { method: 'HEAD', cache: 'no-cache' });
    if (head.ok && (head.headers.get('content-type') ?? '').includes('json')) sheet = (await Assets.load(`${base}atlas.json`)) as Spritesheet;
  } catch {
    sheet = null;
  }
  const items: Item[] = [];
  const add = (name: string, draw: (c: Container) => void, w: number, h: number, ox: number, oy: number) => {
    if (!sheet?.textures[name]) items.push({ name, draw, w, h, ox, oy });
  };
  for (const b of BREEDS) {
    const pal = PALETTES[b];
    for (const p of POSES) {
      const fly = p.startsWith('fly') || p === 'glide' || p === 'takeoff' || p === 'land';
      // uçuş kareleri kanatlar için daha geniş/yüksek
      if (fly) add(`pg_${b}_${p}`, (c) => drawPigeon(c, pal, p), 84, 84, 44, 44);
      else add(`pg_${b}_${p}`, (c) => drawPigeon(c, pal, p), 72, 56, 38, 33);
    }
    add(
      `fan_${b}`,
      gfx((g) => drawFan(g, pal)),
      52,
      34,
      26,
      28,
    );
  }
  add('kolye', gfx(drawKolye), 18, 14, 9, 5);
  add(
    'ring',
    gfx((g) => g.roundRect(-3.2, -1.8, 6.4, 3.6, 1.2).fill(0xffffff)),
    10,
    8,
    5,
    4,
  );
  add('crown', gfx(drawCrown), 26, 20, 13, 12);
  add('seed', gfx(drawSeed), 8, 6, 4, 3);
  add('feather', gfx(drawFeather), 18, 12, 8, 5);
  add('up_tunek', gfx(drawTunek), 92, 80, 46, 76);
  add('up_saksi', gfx(drawSaksi), 64, 30, 32, 26);
  add('up_yemlik', gfx(drawYemlik), 130, 24, 64, 19);
  add('up_fener', gfx(drawFener), 20, 26, 10, 2);
  add('up_bayrak', gfx(drawBayrakPole), 12, 106, 6, 102);
  add('up_bayrak_bez', gfx(drawBayrakCloth), 118, 46, 3, 3);
  add('up_ruzgar', gfx(drawRuzgar), 72, 84, 36, 80);
  add('up_kat', gfx(drawKat), 118, 140, 59, 134);
  add('up_flama', gfx(drawFlama), 18, 18, 9, 2);
  add('up_semaver', gfx(drawSemaver), 92, 96, 46, 92);

  // raf paketleme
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
  if (Hh * RES > 2048) console.warn(`Güvercin atlası 2048 sınırını aşıyor (${Math.ceil(W * RES)}x${Math.ceil(Hh * RES)})`);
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
  const pg = BREEDS.map((b) => Object.fromEntries(POSES.map((p) => [p, get(`pg_${b}_${p}`)])) as Record<PoseId, Texture>);
  const tex: GuvercinTextures = {
    pg,
    fan: BREEDS.map((b) => get(`fan_${b}`)),
    kolye: get('kolye'),
    ring: get('ring'),
    crown: get('crown'),
    seed: get('seed'),
    feather: get('feather'),
    up: {
      tunek: get('up_tunek'),
      saksi: get('up_saksi'),
      yemlik: get('up_yemlik'),
      fener: get('up_fener'),
      bayrak: get('up_bayrak'),
      bayrakBez: get('up_bayrak_bez'),
      ruzgar: get('up_ruzgar'),
      kat: get('up_kat'),
      flama: get('up_flama'),
      semaver: get('up_semaver'),
    },
    source: 'procedural',
    atlasSize: { w: Math.ceil(W * RES), h: Math.ceil(Hh * RES) },
  };
  tex.source = used === 0 ? 'procedural' : missing === 0 ? 'sprites' : 'mixed';
  return tex;
}
