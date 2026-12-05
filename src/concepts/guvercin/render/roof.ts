import { Container, FillGradient, Graphics, Rectangle, Sprite, Text, type Application, type Texture } from 'pixi.js';
import type { Layout } from '../../../../web/overlay/src/layout.js';
import { DISPLAY_FONT } from '../../../../web/overlay/src/textures.js';

/**
 * Güvercinlik arka planı — altın saatte mahallenin çatıları (docs/mahalle-stil.md): lavanta→şeftali→bal gökyüzü, solda alçak
 * güneş, uzakta kubbe ve minare silüetleri, orta planda kiremit çatılar (çanak antenler, su depoları, çamaşır ipleri),
 * önde bizim taraça: ortada ahşap GÜVERCİNLİK (3 sıra delik + iniş tahtaları, kiremit çatı, boyalı saçak), solda baca,
 * sağda TV anteni, gökyüzünü çizen elektrik telleri. Açılışta bir kez tek dokuya pişirilir (low kalitede tamamen statik).
 *
 * Geometri: güvercinlik YATAYDA ORTALI (x = W/2). Tünek yuvaları (slot) öncelik sıralı: önce iniş tahtaları, sonra çatı,
 * teller, anten, baca; dikeyde TikTok alt %20'sindeki taraça zemini en sona. Gök (düzen uçuşu) merkezi `sky`.
 */

export type SlotKind = 'board' | 'roof' | 'peak' | 'wire' | 'antenna' | 'chimney' | 'floor' | 'parapet' | 'tunek' | 'kat';

export interface Slot {
  x: number;
  y: number;
  s: number;
  kind: SlotKind;
  /** bu süs açılmadan kullanılmaz */
  need?: string;
  /** varsayılan bakış yönü */
  face: 1 | -1;
}

export interface Wire {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  sag: number;
}

export interface RoofGeom {
  W: number;
  H: number;
  vert: boolean;
  /** kuş ölçeği */
  bs: number;
  sky: { cx: number; cy: number; rx: number; ry: number };
  sun: { x: number; y: number };
  horizon: number;
  floorY: number;
  parapetY: number;
  loft: { cx: number; x0: number; x1: number; top: number; bottom: number; peak: number; legs: number; boards: number[] };
  chimney: { x: number; top: number };
  antenna: { x: number; top: number; bars: { y: number; w: number }[] };
  wires: Wire[];
  slots: Slot[];
  /** lider tüneği (çatı tepesi) */
  lead: Slot;
  /** K2 taklacı gösteri noktaları (gökte) */
  solo: { x: number; y: number }[];
  /** süs yerleri */
  deco: {
    tunek: { x: number; y: number }[];
    saksi: { x: number; y: number }[];
    yemlik: { x: number; y: number };
    fener: Wire[];
    bayrak: { x: number; y: number };
    ruzgar: { x: number; y: number };
    kat: { x: number; y: number };
    flama: Wire;
    cay: { x: number; y: number };
  };
  /** misafir güvercinlerin geldiği uzak nokta */
  far: { x: number; y: number };
  /** dikey: TikTok alt sınırı */
  safeBottom: number;
}

/** tel üzerindeki nokta (parabolik sarkma) */
export function wireY(w: Wire, x: number): number {
  const t = Math.max(0, Math.min(1, (x - w.x0) / (w.x1 - w.x0 || 1)));
  return w.y0 + (w.y1 - w.y0) * t + w.sag * 4 * t * (1 - t);
}

export function roofGeom(L: Layout): RoofGeom {
  const W = L.width;
  const H = L.height;
  const vert = L.orientation === 'vertical';
  const cx = Math.round(W / 2);
  const g = vert
    ? {
        bs: 1.05,
        sky: { cx, cy: 612, rx: 290, ry: 150 },
        sun: { x: 112, y: 760 },
        horizon: 812,
        floorY: 948,
        parapetY: 1082,
        loft: { cx, x0: cx - 140, x1: cx + 140, top: 742, bottom: 928, peak: 674, legs: 986, boards: [794, 854, 914] },
        chimney: { x: 58, top: 690 },
        antenna: {
          x: 664,
          top: 604,
          bars: [
            { y: 640, w: 96 },
            { y: 690, w: 78 },
            { y: 740, w: 60 },
          ],
        },
        wires: [
          { x0: 0, y0: 520, x1: 664, y1: 582, sag: 30 },
          { x0: 0, y0: 576, x1: 664, y1: 630, sag: 26 },
        ],
        far: { x: W + 80, y: 380 },
        safeBottom: Math.round(H * 0.8),
      }
    : {
        bs: 0.92,
        sky: { cx, cy: 300, rx: 380, ry: 112 },
        sun: { x: 170, y: 430 },
        horizon: 478,
        floorY: 584,
        parapetY: 698,
        loft: { cx, x0: cx - 140, x1: cx + 140, top: 410, bottom: 566, peak: 352, legs: 606, boards: [456, 510, 564] },
        chimney: { x: 336, top: 418 },
        antenna: {
          x: 940,
          top: 296,
          bars: [
            { y: 330, w: 96 },
            { y: 374, w: 78 },
            { y: 418, w: 60 },
          ],
        },
        wires: [
          { x0: 0, y0: 236, x1: 940, y1: 304, sag: 30 },
          { x0: 940, y0: 350, x1: W, y1: 318, sag: 16 },
          { x0: 0, y0: 298, x1: 250, y1: 318, sag: 12 },
        ],
        far: { x: W + 80, y: 170 },
        safeBottom: H - 6,
      };
  const lo = g.loft;
  const bs = g.bs;
  const cand: (Slot & { pr: number })[] = [];
  const push = (x: number, y: number, kind: SlotKind, pr: number, face: 1 | -1, need?: string, s = bs) =>
    cand.push({ x: Math.round(x), y: Math.round(y), s, kind, pr, face, ...(need ? { need } : {}) });
  // iniş tahtaları (6 × 3), merkezden dışa
  const bx = [-104, -52, 0, 52, 104];
  g.loft.boards.forEach((by, r) => {
    for (const dx of bx) push(cx + dx, by, 'board', r * 5 + Math.abs(dx) / 30, dx < 0 ? 1 : -1);
  });
  // çatı yamaçları (4 + 4)
  const eave = lo.top - 6;
  for (let i = 0; i < 4; i++) {
    const t = 0.18 + i * 0.2;
    const x = lo.x0 - 12 + (cx - (lo.x0 - 12)) * t;
    const y = eave + (lo.peak - eave) * t;
    push(x, y + 2, 'roof', 22 + i, 1);
    push(W - x, y + 2, 'roof', 22 + i, -1);
  }
  // teller
  g.wires.forEach((w, wi) => {
    const step = vert ? 60 : 64;
    const off = wi % 2 ? step / 2 : 0;
    for (let x = w.x0 + 30 + off; x < w.x1 - 26; x += step) {
      if (vert && x > g.antenna.x - 36) continue;
      push(x, wireY(w, x), 'wire', 40 + wi * 30 + Math.abs(x - cx) / 40, x < cx ? 1 : -1);
    }
  });
  // anten
  g.antenna.bars.forEach((b, i) => {
    const n = i === 0 ? 3 : 2;
    for (let k = 0; k < n; k++) {
      const x = g.antenna.x - b.w / 2 + 12 + (k * (b.w - 24)) / Math.max(1, n - 1);
      push(x, b.y, 'antenna', 70 + i * 2 + k, -1);
    }
  });
  // baca
  push(g.chimney.x - 11, g.chimney.top, 'chimney', 80, 1);
  push(g.chimney.x + 12, g.chimney.top, 'chimney', 81, -1);
  // taraça zemini + korkuluk
  const floorRows = vert ? [1018, 1062] : [628, 664];
  floorRows.forEach((y, r) => {
    for (let x = 52 + (r % 2) * 27; x < W - 40; x += vert ? 54 : 58) {
      if (vert && x > 520 && x < 610 && r === 1) continue; // çay köşesi
      if (!vert && x > 1130 && r === 1) continue;
      const bottom = vert && y > g.safeBottom - 10;
      push(x, y, 'floor', (bottom ? 400 : 150) + r * 40 + Math.abs(x - cx) / 30, x < cx ? 1 : -1);
    }
  });
  for (let x = 40; x < W - 30; x += vert ? 50 : 56) push(x, g.parapetY, 'parapet', (vert ? 500 : 220) + Math.abs(x - cx) / 30, x < cx ? 1 : -1);
  // süs yuvaları: yeni tünekler (T direkler) ve büyük kümes katı
  const tunek = vert
    ? [
        { x: 112, y: 996 },
        { x: 608, y: 996 },
      ]
    : [
        { x: 210, y: 640 },
        { x: 1070, y: 640 },
      ];
  for (const t of tunek) for (const dx of [-28, 0, 28]) push(t.x + dx, t.y - 72, 'tunek', 30 + Math.abs(dx) / 28, t.x < cx ? 1 : -1, 'tunek');
  const kat = vert ? { x: lo.x0 - 58, y: lo.bottom } : { x: lo.x0 - 58, y: lo.bottom };
  for (const ry of [-96 + 40, -96 + 84]) for (const dx of [-22, 22]) push(kat.x + dx, kat.y + ry, 'kat', 12 + (ry > -40 ? 2 : 0), 1, 'kat');
  cand.sort((a, b) => a.pr - b.pr);
  const slots: Slot[] = cand.map(({ pr: _pr, ...s }) => s);
  const lead: Slot = { x: cx, y: lo.peak - 2, s: bs * 1.08, kind: 'peak', face: 1 };
  const sk = g.sky;
  const solo = [
    { x: sk.cx, y: sk.cy - sk.ry * 0.2 },
    { x: sk.cx - sk.rx * 0.5, y: sk.cy },
    { x: sk.cx + sk.rx * 0.5, y: sk.cy },
    { x: sk.cx, y: sk.cy + sk.ry * 0.45 },
  ];
  const deco: RoofGeom['deco'] = vert
    ? {
        tunek,
        saksi: [
          { x: lo.x0 + 2, y: lo.boards[0] as number },
          { x: lo.x1 - 2, y: lo.boards[2] as number },
          { x: 150, y: g.parapetY },
          { x: 300, y: g.parapetY },
          { x: 440, y: g.parapetY },
          { x: 600, y: g.parapetY },
        ],
        yemlik: { x: cx, y: 1036 },
        fener: [
          { x0: g.chimney.x + 18, y0: g.chimney.top + 4, x1: lo.x0 - 14, y1: lo.top + 2, sag: 24 },
          { x0: lo.x1 + 14, y0: lo.top + 2, x1: g.antenna.x - 4, y1: (g.antenna.bars[1] as { y: number }).y + 6, sag: 20 },
        ],
        bayrak: { x: lo.x0 - 10, y: lo.top - 2 },
        ruzgar: { x: cx, y: lo.peak - 4 },
        kat,
        flama: g.wires[1] as Wire,
        cay: { x: 566, y: 1080 },
      }
    : {
        tunek,
        saksi: [
          { x: lo.x0 + 2, y: lo.boards[0] as number },
          { x: lo.x1 - 2, y: lo.boards[2] as number },
          { x: 120, y: g.parapetY },
          { x: 420, y: g.parapetY },
          { x: 860, y: g.parapetY },
          { x: 1180, y: g.parapetY },
        ],
        yemlik: { x: cx, y: 646 },
        fener: [
          { x0: g.chimney.x + 18, y0: g.chimney.top + 4, x1: lo.x0 - 14, y1: lo.top + 2, sag: 18 },
          { x0: lo.x1 + 14, y0: lo.top + 2, x1: g.antenna.x - 4, y1: (g.antenna.bars[1] as { y: number }).y + 6, sag: 22 },
        ],
        bayrak: { x: lo.x0 - 10, y: lo.top - 2 },
        ruzgar: { x: cx, y: lo.peak - 4 },
        kat,
        flama: g.wires[0] as Wire,
        cay: { x: 1190, y: 704 },
      };
  return { W, H, vert, ...g, slots, lead, solo, deco };
}

// ---------------------------------------------------------------- çizim

function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function lin(stops: [number, string][], vertical = true): FillGradient {
  return new FillGradient({
    type: 'linear',
    start: { x: 0, y: 0 },
    end: vertical ? { x: 0, y: 1 } : { x: 1, y: 0 },
    colorStops: stops.map(([offset, color]) => ({ offset, color })),
    textureSpace: 'local',
  });
}

const OUT = 0x3b2a20;
const SHADE = 0x6b4a7a;
const RIM = 0xfff1d0;
const WALLS = [0xf3e3c3, 0xe8a593, 0xa8d5c2, 0xf5d58a, 0x9cc7e0, 0xc9b3d9];
const CLOTHES = [0xe8504a, 0x3f8fd9, 0xf2b630, 0xfff6e8, 0xff8fb1, 0x3fae6a, 0xa368d8];

const mixc = (a: number, b: number, t: number) => {
  const r = Math.round(((a >> 16) & 255) * (1 - t) + ((b >> 16) & 255) * t);
  const gg = Math.round(((a >> 8) & 255) * (1 - t) + ((b >> 8) & 255) * t);
  const bl = Math.round((a & 255) * (1 - t) + (b & 255) * t);
  return (r << 16) | (gg << 8) | bl;
};

/** uzak silüet: kubbeler, minareler, apartmanlar (hatsız, ufuk rengine karışık) */
function skyline(g: Graphics, W: number, base: number, vert: boolean, r: () => number): void {
  const far = mixc(0xc9a9c4, 0xffdda0, 0.35);
  const far2 = mixc(0xb894b8, 0xf6c99a, 0.3);
  // en uzak: alçak ev sırası
  for (let x = -20; x < W + 20; ) {
    const w = 40 + r() * 70;
    const h = 20 + r() * 46;
    g.rect(x, base - h, w, h + 4).fill(far);
    if (r() < 0.5) g.poly([x - 4, base - h, x + w + 4, base - h, x + w / 2, base - h - 14]).fill(far);
    x += w - 2;
  }
  // cami: büyük kubbe + yarım kubbeler + iki minare
  const mosque = (mx: number, s: number, col: number) => {
    g.rect(mx - 90 * s, base - 70 * s, 180 * s, 74 * s).fill(col);
    g.ellipse(mx, base - 70 * s, 62 * s, 54 * s).fill(col);
    g.rect(mx - 2 * s, base - 140 * s, 4 * s, 18 * s).fill(col);
    for (const d of [-1, 1]) {
      g.ellipse(mx + d * 70 * s, base - 70 * s, 34 * s, 28 * s).fill(col);
      const tx = mx + d * 112 * s;
      g.rect(tx - 6 * s, base - 200 * s, 12 * s, 204 * s).fill(col);
      g.rect(tx - 9 * s, base - 150 * s, 18 * s, 5 * s).fill(col);
      g.rect(tx - 8.5 * s, base - 186 * s, 17 * s, 4 * s).fill(col);
      g.poly([tx - 6 * s, base - 200 * s, tx + 6 * s, base - 200 * s, tx, base - 236 * s]).fill(col);
    }
  };
  if (vert) {
    mosque(W * 0.68, 0.85, far2);
    // solda tek minare + küçük kubbe
    g.rect(W * 0.2 - 5, base - 150, 10, 154).fill(far);
    g.poly([W * 0.2 - 5, base - 150, W * 0.2 + 5, base - 150, W * 0.2, base - 178]).fill(far);
    g.ellipse(W * 0.26, base - 30, 34, 30).fill(far);
  } else {
    mosque(W * 0.74, 0.8, far2);
    mosque(W * 0.2, 0.55, far);
    // kule (uzak, yuvarlak gövde + konik külah)
    const tx = W * 0.47;
    g.rect(tx - 16, base - 130, 32, 134).fill(far);
    g.rect(tx - 20, base - 136, 40, 8).fill(far);
    g.poly([tx - 20, base - 136, tx + 20, base - 136, tx, base - 176]).fill(far);
  }
  g.rect(0, base - 2, W, 6).fill(far);
}

/** orta plan çatı (kiremit, pastel duvar, pencereler, baca, çanak anten, su deposu) */
function midHouse(
  g: Graphics,
  x: number,
  base: number,
  w: number,
  h: number,
  wall: number,
  r: () => number,
  opts: { dish?: boolean; tank?: boolean; flat?: boolean },
): void {
  const a = 0.95;
  g.rect(x, base - h, w, h + 40).fill({ color: wall, alpha: a });
  g.rect(x + w * 0.74, base - h, w * 0.26, h + 40).fill({ color: SHADE, alpha: 0.14 });
  // pencereler
  const cols = Math.max(1, Math.floor(w / 46));
  for (let i = 0; i < cols; i++) {
    const wx = x + 12 + i * ((w - 24) / cols) + 2;
    const wy = base - h + 16;
    const lit = r() < 0.5;
    g.rect(wx - 2, wy - 2, 22, 30).fill(0xfff6e8);
    g.rect(wx, wy, 18, 26).fill(lit ? 0xffd88a : 0x7a6378);
    if (lit) g.rect(wx, wy, 18, 10).fill({ color: 0xfff1c9, alpha: 0.45 });
    g.rect(wx + 8, wy, 2, 26).fill(0xfff6e8);
  }
  if (opts.flat) {
    g.rect(x - 4, base - h - 6, w + 8, 8).fill(mixc(wall, SHADE, 0.2));
  } else {
    // kiremit çatı (dört yana eğimli, yandan görünüş)
    g.poly([x - 10, base - h, x + w + 10, base - h, x + w - 18, base - h - 30, x + 18, base - h - 30]).fill(0xc9623f);
    for (let k = 0; k < 3; k++) g.rect(x - 6 + k * 5, base - h - 8 - k * 9, w + 12 - k * 10, 1.6).fill({ color: 0xa84d33, alpha: 0.6 });
    g.rect(x - 10, base - h - 2, w + 20, 4).fill(0xa84d33);
    g.poly([x + w * 0.5, base - h - 30, x + w - 18, base - h - 30, x + w + 10, base - h, x + w * 0.6, base - h]).fill({ color: SHADE, alpha: 0.12 });
  }
  const top = opts.flat ? base - h - 6 : base - h - 30;
  // baca
  if (r() < 0.7) {
    const cx = x + w * (0.2 + r() * 0.5);
    g.rect(cx, top - 22, 12, 26).fill(0xb9a48c);
    g.rect(cx - 2, top - 24, 16, 4).fill(0x8c7964);
  }
  // çanak anten (beyaz disk, dirsekli kol)
  if (opts.dish) {
    const dx = x + w * 0.72;
    const dy = top - 10;
    g.rect(dx - 1, dy, 2, 14).fill(0x8c7964);
    g.ellipse(dx, dy - 2, 11, 13).fill(0xd8d2cc);
    g.ellipse(dx - 2, dy - 3, 8, 10.5).fill(0xf3efe9);
    g.moveTo(dx - 2, dy - 3)
      .lineTo(dx + 9, dy - 8)
      .stroke({ width: 1.2, color: 0x8c7964 });
  }
  // su deposu (çatı tankı)
  if (opts.tank) {
    const tx = x + w * 0.3;
    g.rect(tx - 2, top - 8, 3, 10).fill(0x8c7964);
    g.rect(tx + 24, top - 8, 3, 10).fill(0x8c7964);
    g.roundRect(tx - 6, top - 32, 38, 26, 6).fill(0xd9dde3);
    g.roundRect(tx - 6, top - 32, 38, 8, 4).fill(0xeef1f4);
    g.rect(tx + 22, top - 32, 10, 26).fill({ color: SHADE, alpha: 0.12 });
  }
}

/** çamaşır ipi: iki direk arası, renkli çamaşırlar */
function laundry(g: Graphics, x0: number, x1: number, y: number, r: () => number): void {
  g.rect(x0 - 1.5, y - 2, 3, 46).fill(0x8a5a3b);
  g.rect(x1 - 1.5, y - 2, 3, 46).fill(0x8a5a3b);
  const sag = 8;
  const Y = (x: number) => {
    const t = (x - x0) / (x1 - x0);
    return y + sag * 4 * t * (1 - t);
  };
  for (let x = x0; x < x1; x += 4)
    g.moveTo(x, Y(x))
      .lineTo(x + 4, Y(x + 4))
      .stroke({ width: 1, color: OUT, alpha: 0.6 });
  for (let x = x0 + 10; x < x1 - 12; x += 16 + r() * 10) {
    const c = CLOTHES[Math.floor(r() * CLOTHES.length)] as number;
    const w = 10 + r() * 10;
    const h = 12 + r() * 14;
    const yy = Y(x + w / 2);
    if (r() < 0.4) {
      // tişört
      g.poly([x, yy, x + w, yy, x + w + 3, yy + 5, x + w - 2, yy + 5, x + w - 2, yy + h, x + 2, yy + h, x + 2, yy + 5, x - 3, yy + 5]).fill(c);
    } else g.rect(x, yy, w, h).fill(c);
    g.rect(x, yy + h - 3, w, 3).fill({ color: SHADE, alpha: 0.15 });
    x += w;
  }
}

function terrace(g: Graphics, G: RoofGeom, r: () => number): void {
  const { W, H, floorY, parapetY } = G;
  // zemin (beton/karo)
  g.rect(0, floorY, W, parapetY - floorY + 6).fill(
    lin([
      [0, '#c3b097'],
      [1, '#d2c2a6'],
    ]),
  );
  for (let y = floorY + 16, k = 1; y < parapetY; y += 14 + k * 4, k++) g.rect(0, y, W, 1.2).fill({ color: 0x8c7964, alpha: 0.35 });
  for (let x = -40; x < W + 40; x += 64) {
    g.moveTo(G.W / 2 + (x - G.W / 2) * 0.6, floorY)
      .lineTo(x, parapetY)
      .stroke({ width: 1.1, color: 0x8c7964, alpha: 0.3 });
  }
  // arka parapet (alçak duvar)
  g.rect(0, floorY - 14, W, 16).fill(0xe7d6b8);
  g.rect(0, floorY - 16, W, 4).fill(0xf3e3c3);
  g.rect(0, floorY + 1, W, 3).fill({ color: SHADE, alpha: 0.18 });
  // zemindeki sıcak ışık lekesi (soldan)
  g.ellipse(G.W * 0.25, (floorY + parapetY) / 2, G.W * 0.45, (parapetY - floorY) * 0.5).fill({ color: 0xfff1c9, alpha: 0.12 });
  // ön korkuluk (alçak duvar) + bina cephesi
  g.rect(0, parapetY, W, H - parapetY).fill(0xe8a593);
  g.rect(0, parapetY, W, 12).fill(0xf3e3c3);
  g.rect(0, parapetY - 3, W, 4).fill(0xfff6e8);
  g.rect(0, parapetY + 12, W, 3).fill({ color: SHADE, alpha: 0.18 });
  for (let x = 0; x < W; x += 34) g.rect(x, parapetY + 1, 1.2, 10).fill({ color: 0x8c7964, alpha: 0.4 });
  // cephedeki pencereler (alttaki katın üstü)
  if (H - parapetY > 60) {
    for (let x = 60 + r() * 20; x < W - 60; x += 160) {
      g.rect(x - 2, parapetY + 40, 64, 100).fill(0xfff6e8);
      g.rect(x, parapetY + 42, 60, 96).fill(0xffd88a);
      g.rect(x, parapetY + 42, 60, 24).fill({ color: 0xfff1c9, alpha: 0.5 });
      g.rect(x + 29, parapetY + 42, 2, 96).fill(0xfff6e8);
      g.rect(x - 6, parapetY + 136, 72, 6).fill(0xd8c7a8);
    }
  }
}

function chimney(g: Graphics, x: number, top: number, base: number): void {
  g.rect(x - 22 - 2, top, 48, base - top).fill(OUT);
  g.rect(x - 22, top + 2, 44, base - top).fill(0xd9a07c);
  for (let y = top + 10; y < base; y += 10) {
    g.rect(x - 22, y, 44, 1.2).fill({ color: 0xa84d33, alpha: 0.35 });
    const off = (Math.floor((y - top) / 10) % 2) * 11;
    for (let xx = x - 22 + off; xx < x + 22; xx += 22) g.rect(xx, y - 10, 1.2, 10).fill({ color: 0xa84d33, alpha: 0.3 });
  }
  g.rect(x + 8, top + 2, 14, base - top).fill({ color: SHADE, alpha: 0.16 });
  g.rect(x - 28, top - 6, 56, 8).fill(OUT);
  g.rect(x - 26.5, top - 4.5, 53, 5).fill(0xb9a48c);
  g.rect(x - 26.5, top - 4.5, 53, 1.6).fill({ color: RIM, alpha: 0.4 });
}

function antenna(g: Graphics, a: RoofGeom['antenna'], base: number): void {
  g.rect(a.x - 2.5, a.top, 5, base - a.top).fill(0x5f677c);
  g.rect(a.x - 2.5, a.top, 1.6, base - a.top).fill({ color: RIM, alpha: 0.35 });
  for (const b of a.bars) {
    g.rect(a.x - b.w / 2, b.y, b.w, 3.4).fill(0x5f677c);
    for (let k = 0; k <= 4; k++) {
      const xx = a.x - b.w / 2 + (k * b.w) / 4;
      g.rect(xx - 0.8, b.y + 3, 1.6, 8).fill(0x5f677c);
    }
  }
  g.circle(a.x, a.top - 2, 3.2).fill(0x5f677c);
  // gergi telleri
  g.moveTo(a.x, a.top + 40)
    .lineTo(a.x - 60, base)
    .stroke({ width: 1, color: OUT, alpha: 0.35 });
}

function wires(g: Graphics, ws: Wire[]): void {
  for (const w of ws) {
    const n = 40;
    for (let i = 0; i < n; i++) {
      const xa = w.x0 + ((w.x1 - w.x0) * i) / n;
      const xb = w.x0 + ((w.x1 - w.x0) * (i + 1)) / n;
      g.moveTo(xa, wireY(w, xa)).lineTo(xb, wireY(w, xb)).stroke({ width: 1.8, color: 0x3b2a20, alpha: 0.75 });
    }
  }
}

/** ahşap güvercinlik: ayaklar, tahta cephe, delikler, iniş tahtaları, boyalı saçak, kiremit çatı, tabela */
function loft(g: Graphics, G: RoofGeom, texts: Container): void {
  const L = G.loft;
  const w = L.x1 - L.x0;
  const cx = L.cx;
  // gölge
  g.ellipse(cx + 18, L.legs + 6, w * 0.62, 16).fill({ color: 0x3b2418, alpha: 0.2 });
  // ayaklar
  for (const x of [L.x0 + 18, L.x1 - 26, L.x0 + 60, L.x1 - 68]) {
    g.rect(x - 1.5, L.bottom - 2, 11, L.legs - L.bottom + 2).fill(OUT);
    g.rect(x, L.bottom, 8, L.legs - L.bottom).fill(0x8a5a3b);
  }
  g.moveTo(L.x0 + 22, L.legs - 10)
    .lineTo(L.x0 + 64, L.bottom + 4)
    .stroke({ width: 4, color: 0x5a3a26 });
  g.moveTo(L.x1 - 22, L.legs - 10)
    .lineTo(L.x1 - 64, L.bottom + 4)
    .stroke({ width: 4, color: 0x5a3a26 });
  // gövde (dikey tahtalar)
  g.rect(L.x0 - 2.5, L.top - 2.5, w + 5, L.bottom - L.top + 5).fill(OUT);
  g.rect(L.x0, L.top, w, L.bottom - L.top).fill(0xd9a46a);
  for (let x = L.x0 + 14; x < L.x1; x += 14) g.rect(x, L.top, 1.4, L.bottom - L.top).fill({ color: 0x8a5a3b, alpha: 0.45 });
  g.rect(L.x0, L.top, w, 16).fill({ color: SHADE, alpha: 0.18 }); // saçak gölgesi
  g.rect(L.x1 - 40, L.top, 40, L.bottom - L.top).fill({ color: SHADE, alpha: 0.14 });
  g.rect(L.x0, L.top, 18, L.bottom - L.top).fill({ color: RIM, alpha: 0.14 });
  // delikler (kemerli) — her sırada 6
  const holes = [-110, -66, -22, 22, 66, 110];
  for (const by of L.boards) {
    for (const dx of holes) {
      const x = cx + dx;
      const ht = 34;
      const top = by - ht - 4;
      g.roundRect(x - 14, top - 1.5, 28, ht + 3, 14).fill(0x8a5a3b);
      g.roundRect(x - 12.5, top, 25, ht, 12.5).fill(0x3b2418);
      g.roundRect(x - 12.5, top + 14, 25, ht - 14, 2).fill(0x3b2418);
      g.ellipse(x + 4, top + ht - 6, 7, 4).fill({ color: 0x6b4a3a, alpha: 0.6 });
    }
    // iniş tahtası
    g.rect(L.x0 - 12, by - 1.5, w + 24, 8).fill(OUT);
    g.rect(L.x0 - 10, by, w + 20, 5).fill(0xc49268);
    g.rect(L.x0 - 10, by, w + 20, 1.6).fill({ color: RIM, alpha: 0.4 });
    g.rect(L.x0 - 10, by + 5, w + 20, 4).fill({ color: SHADE, alpha: 0.2 });
  }
  // boyalı saçak (turkuaz-beyaz dilimli)
  const eave = L.top;
  g.rect(L.x0 - 18, eave - 6, w + 36, 9).fill(OUT);
  g.rect(L.x0 - 16, eave - 4.5, w + 32, 6).fill(0x2bb3b3);
  for (let x = L.x0 - 14; x < L.x1 + 14; x += 12) {
    g.circle(x + 6, eave + 3, 5.5).fill(OUT);
    g.circle(x + 6, eave + 2.5, 4.4).fill(x % 24 < 12 ? 0xfbf7f1 : 0x2bb3b3);
  }
  // kiremit üçgen çatı
  const ex0 = L.x0 - 20;
  const ex1 = L.x1 + 20;
  g.poly([ex0 - 3, eave - 4, ex1 + 3, eave - 4, cx, L.peak - 5]).fill(OUT);
  g.poly([ex0, eave - 6, ex1, eave - 6, cx, L.peak - 1]).fill(0xc9623f);
  // kiremit sıraları
  for (let k = 1; k < 6; k++) {
    const t = k / 6;
    const y = eave - 6 + (L.peak - eave + 5) * t;
    const hw = ((ex1 - ex0) / 2) * (1 - t);
    g.rect(cx - hw, y, hw * 2, 2).fill({ color: 0xa84d33, alpha: 0.7 });
    for (let x = cx - hw + 8; x < cx + hw - 4; x += 14) g.circle(x, y + 5, 2.2).fill({ color: 0xa84d33, alpha: 0.35 });
  }
  g.poly([cx, L.peak - 1, ex1, eave - 6, cx + 30, eave - 6]).fill({ color: SHADE, alpha: 0.14 });
  g.poly([cx, L.peak - 1, ex0, eave - 6, ex0 + 40, eave - 6]).fill({ color: RIM, alpha: 0.12 });
  // mahya
  g.moveTo(ex0, eave - 6)
    .lineTo(cx, L.peak - 2)
    .lineTo(ex1, eave - 6)
    .stroke({ width: 4, color: 0xa84d33, join: 'round', cap: 'round' });
  // alınlık tabelası
  const sy = eave - 22 + (L.peak - eave) * 0.15;
  const sw = 132;
  g.roundRect(cx - sw / 2 - 2, sy - 13, sw + 4, 26, 7).fill(OUT);
  g.roundRect(cx - sw / 2, sy - 11, sw, 22, 6).fill(0xf3e3c3);
  g.roundRect(cx - sw / 2 + 3, sy - 9, sw - 6, 3, 2).fill({ color: 0xfff6e8, alpha: 0.6 });
  const label = new Text({
    text: 'GÜVERCİNLİK',
    style: { fontFamily: DISPLAY_FONT, fontSize: 14, fill: '#8a3b28', letterSpacing: 1 },
  });
  label.anchor.set(0.5);
  label.position.set(cx, sy + 0.5);
  texts.addChild(label);
  // asılı nazar boncuğu (saçağın sağ ucunda)
  const nx = L.x1 + 6;
  g.moveTo(nx, eave + 4)
    .lineTo(nx, eave + 18)
    .stroke({ width: 1, color: OUT });
  g.circle(nx, eave + 24, 6.5).fill(OUT);
  g.circle(nx, eave + 24, 5.4).fill(0x2f6fd0);
  g.circle(nx, eave + 24, 3.4).fill(0xfbf7f1);
  g.circle(nx, eave + 24, 2.2).fill(0x7ec8ff);
  g.circle(nx, eave + 24, 1.1).fill(0x1d1820);
}

export interface CloudSet {
  tex: Texture[];
}

export function makeClouds(app: Application): Texture[] {
  const out: Texture[] = [];
  const r = rng(77);
  for (let i = 0; i < 3; i++) {
    const g = new Graphics();
    const w = 150 + i * 40;
    const blobs: [number, number, number][] = [];
    for (let k = 0; k < 6; k++) blobs.push([20 + r() * (w - 40), 30 + r() * 14, 16 + r() * 18]);
    for (const [x, y, rr] of blobs) g.circle(x, y + 4, rr).fill({ color: 0xe6b8b8, alpha: 0.55 });
    for (const [x, y, rr] of blobs) g.circle(x, y, rr * 0.92).fill({ color: 0xfff1e4, alpha: 0.75 });
    for (const [x, y, rr] of blobs) g.circle(x - rr * 0.3, y - rr * 0.35, rr * 0.4).fill({ color: 0xffffff, alpha: 0.3 });
    const c = new Container();
    c.addChild(g);
    out.push(app.renderer.generateTexture({ target: c, frame: new Rectangle(0, 0, w, 70), resolution: 1, antialias: true }));
    c.destroy({ children: true });
  }
  return out;
}

export function makeRoof(app: Application, G: RoofGeom): Container {
  const g = new Graphics();
  const texts = new Container();
  const { W, vert } = G;
  const r = rng(9191);
  // gökyüzü
  g.rect(0, 0, W, G.floorY).fill(
    lin([
      [0, '#8fb4de'],
      [0.38, '#c9b8dc'],
      [0.72, '#f6c99a'],
      [1, '#ffdda0'],
    ]),
  );
  for (let i = 14; i >= 1; i--) g.circle(G.sun.x, G.sun.y, 22 + i * 20).fill({ color: 0xffe2a8, alpha: 0.05 });
  g.circle(G.sun.x, G.sun.y, 34).fill(0xfff1c9);
  g.circle(G.sun.x, G.sun.y, 26).fill(0xfff6de);
  // uzak silüet
  skyline(g, W, G.horizon, vert, r);
  g.rect(0, 0, W, G.horizon).fill({ color: 0xffdda0, alpha: 0.08 });
  // orta plan çatılar
  const midBase = G.floorY - 18;
  const mids = vert
    ? [
        { x: -30, w: 170, h: 96, dish: true, tank: false, flat: false },
        { x: 150, w: 150, h: 70, dish: false, tank: true, flat: true },
        { x: 318, w: 130, h: 110, dish: true, tank: false, flat: false },
        { x: 462, w: 180, h: 84, dish: false, tank: true, flat: true },
        { x: 640, w: 110, h: 120, dish: true, tank: false, flat: false },
      ]
    : [
        { x: -30, w: 200, h: 62, dish: true, tank: false, flat: false },
        { x: 180, w: 170, h: 46, dish: false, tank: true, flat: true },
        { x: 360, w: 150, h: 74, dish: true, tank: false, flat: false },
        { x: 800, w: 170, h: 58, dish: false, tank: true, flat: true },
        { x: 980, w: 150, h: 78, dish: true, tank: false, flat: false },
        { x: 1140, w: 170, h: 54, dish: false, tank: false, flat: true },
      ];
  mids.forEach((m, i) => {
    midHouse(g, m.x, midBase, m.w, m.h, WALLS[(i * 2 + 1) % WALLS.length] as number, r, m);
  });
  // komşu düz damda çamaşır ipi
  const flat = mids.filter((m) => m.flat);
  for (const m of flat.slice(0, 2)) laundry(g, m.x + 14, m.x + m.w - 14, midBase - m.h - 46, r);
  g.rect(0, 0, W, G.floorY).fill({ color: 0xffdda0, alpha: 0.06 });
  // taraça
  terrace(g, G, r);
  chimney(g, G.chimney.x, G.chimney.top, G.floorY + 40);
  antenna(g, G.antenna, G.floorY + 44);
  wires(g, G.wires);
  // sol kenardaki elektrik direği (yatay: sol tel)
  if (!vert) {
    g.rect(248, 300, 7, G.floorY - 300).fill(0x8a5a3b);
    g.rect(232, 310, 40, 4).fill(0x8a5a3b);
  }
  loft(g, G, texts);
  // soldan sıcak ışık, sağ altta lavanta
  g.rect(0, 0, W, G.H).fill(
    lin(
      [
        [0, 'rgba(255,214,150,0.16)'],
        [0.55, 'rgba(255,214,150,0.0)'],
        [1, 'rgba(107,74,122,0.10)'],
      ],
      false,
    ),
  );
  const root = new Container();
  root.addChild(g, texts);
  const tex = app.renderer.generateTexture({ target: root, frame: new Rectangle(0, 0, W, G.H), resolution: 1, antialias: true });
  root.destroy({ children: true });
  const c = new Container();
  c.addChild(new Sprite(tex));
  return c;
}
