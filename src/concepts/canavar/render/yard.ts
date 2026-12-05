import { Container, FillGradient, Graphics, Rectangle, Sprite, Text, type Application } from 'pixi.js';
import type { Layout } from '../../../../web/overlay/src/layout.js';
import { DISPLAY_FONT } from '../../../../web/overlay/src/textures.js';

/**
 * Canavar Yuvası arka planı — mahalle evlerinin ARKASINDAKİ eski bahçe, altın saatin son ışıkları (docs/mahalle-stil.md):
 * evlerin arka cepheleri (yanan sıcak pencereler, bacalar), uzakta minare, ahşap çit ve üstünde "CANAVAR YUVASI" tabelası,
 * çitten ağaca gerili sıcak ampuller, büyük ceviz ağacı, çimen, basamak taşları, çiçek tarhı, meyve kasası,
 * ortada örgü dal yuva (arka kenarı burada; ön kenarı canavarın önünde ayrı sprite).
 * Açılışta bir kez tek dokuya pişirilir (low kalitede tamamen statik; ampul pırıltısı ve ateşböcekleri sahnede).
 *
 * Geometri (yerleşim): yuva sahnede YATAYDA ORTALI; çocuk yuvaları (slot) TikTok güvenli alanına göre öncelik sıralı.
 */

export interface Slot {
  x: number;
  y: number;
  s: number;
  /** -1 sol, 1 sağ (düelloda takım tarafı) */
  side: -1 | 1;
}

export interface YardGeom {
  W: number;
  H: number;
  vert: boolean;
  /** canavarın ayak noktası (yuva ortası) ve yuva genişliği */
  nest: { x: number; y: number; w: number };
  /** canavar temel ölçeği (yatayda biraz küçük) */
  monScale: number;
  sign: { x: number; y: number; w: number; h: number };
  poll: { x: number; y: number; w: number; h: number };
  plaque: { x: number; y: number; w: number };
  slots: Slot[];
  /** K3 oyuncak yerleri (en çok 6) */
  toys: { x: number; y: number }[];
  /** ampul dizisi (sahnede pırıldar) */
  bulbs: { x: number; y: number }[];
  fence: number;
  sun: { x: number; y: number };
  /** ateşböceği alanı */
  ffArea: { x0: number; y0: number; x1: number; y1: number };
  /** düşük ön sınır (TikTok alt %20) */
  safeBottom: number;
}

function rect(x0: number, y0: number, x1: number, y1: number) {
  return { x0, y0, x1, y1 };
}

export function yardGeom(L: Layout): YardGeom {
  const W = L.width;
  const H = L.height;
  const vert = L.orientation === 'vertical';
  const cx = Math.round(W / 2);
  const nest = vert ? { x: cx, y: 912, w: 330 } : { x: cx, y: 600, w: 320 };
  const monScale = vert ? 1.22 : 1.02;
  const sign = vert ? { x: 438, y: 478, w: 174, h: 150 } : { x: 1046, y: 196, w: 216, h: 168 };
  const poll = vert ? { x: 400, y: 470, w: 212, h: 214 } : { x: 1032, y: 190, w: 230, h: 240 };
  const plaque = vert ? { x: cx, y: 954, w: 270 } : { x: cx, y: 638, w: 270 };
  const safeBottom = vert ? Math.round(H * 0.8) : H - 10;
  // çocuk yuvaları: ızgara adayları − dışlama alanları; öncelik = yuvaya yakınlık, alt %20 en sona
  const ex = vert
    ? [rect(sign.x - 8, 0, W, sign.y + sign.h + 14), rect(plaque.x - plaque.w / 2 - 10, plaque.y - 24, plaque.x + plaque.w / 2 + 10, plaque.y + 24)]
    : [
        rect(sign.x - 10, 0, W, sign.y + sign.h + 30),
        rect(plaque.x - plaque.w / 2 - 10, plaque.y - 24, plaque.x + plaque.w / 2 + 10, plaque.y + 30),
        rect(0, H - 80, 300, H),
        rect(0, 0, 290, 190),
      ];
  const mon = vert ? { x: nest.x, y: nest.y - 150, rx: 176, ry: 190 } : { x: nest.x, y: nest.y - 130, rx: 205, ry: 175 };
  const y0 = vert ? 600 : 404;
  const y1 = vert ? 1012 : 700;
  const dy = vert ? 44 : 46;
  const dx = vert ? 74 : 78;
  const x0 = vert ? 48 : 46;
  const x1 = vert ? 636 : W - 40;
  const cand: (Slot & { pr: number })[] = [];
  let row = 0;
  for (let y = y0; y <= y1; y += dy, row++) {
    for (let x = x0 + (row % 2 ? dx / 2 : 0); x <= x1; x += dx) {
      if (ex.some((r) => x >= r.x0 && x <= r.x1 && y >= r.y0 && y <= r.y1)) continue;
      const nx = (x - mon.x) / mon.rx;
      const ny = (y - mon.y) / mon.ry;
      if (nx * nx + ny * ny < 1) continue;
      const d = Math.hypot((x - nest.x) * 0.7, y - (nest.y + 40));
      const pr = d + (y > safeBottom - 10 ? 600 : 0);
      const s = vert ? 0.92 + ((y - y0) / (y1 - y0)) * 0.18 : 0.82 + ((y - y0) / (y1 - y0)) * 0.16;
      cand.push({ x, y, s, side: x < nest.x ? -1 : 1, pr });
    }
  }
  cand.sort((a, b) => a.pr - b.pr);
  const slots = cand.map(({ x, y, s, side }) => ({ x, y, s, side }));
  const toys = vert
    ? [
        { x: nest.x - 186, y: nest.y + 4 },
        { x: nest.x + 186, y: nest.y + 4 },
        { x: 96, y: 596 },
        { x: nest.x + 150, y: nest.y - 250 },
        { x: nest.x - 160, y: nest.y - 240 },
        { x: nest.x + 60, y: nest.y + 14 },
      ]
    : [
        { x: nest.x - 178, y: nest.y + 2 },
        { x: nest.x + 178, y: nest.y + 2 },
        { x: 150, y: 360 },
        { x: nest.x + 226, y: nest.y - 170 },
        { x: nest.x - 226, y: nest.y - 170 },
        { x: nest.x + 66, y: nest.y + 12 },
      ];
  const fence = vert ? 560 : 352;
  const bulbs: { x: number; y: number }[] = [];
  const bx0 = vert ? 150 : 200;
  const bx1 = vert ? W - 40 : W - 220;
  const by0 = vert ? 520 : 300;
  const by1 = vert ? 500 : 290;
  const sag = vert ? 46 : 38;
  for (let i = 0; i <= 12; i++) {
    const t = i / 12;
    bulbs.push({ x: bx0 + (bx1 - bx0) * t, y: by0 + (by1 - by0) * t + sag * 4 * t * (1 - t) });
  }
  return {
    W,
    H,
    vert,
    nest,
    monScale,
    sign,
    poll,
    plaque,
    slots,
    toys,
    bulbs,
    fence,
    sun: vert ? { x: 120, y: 440 } : { x: 170, y: 250 },
    ffArea: vert ? rect(20, 520, W - 20, 1000) : rect(20, 300, W - 20, 700),
    safeBottom,
  };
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
const WALLS = [0xf3e3c3, 0xe8a593, 0xa8d5c2, 0xf5d58a, 0x9cc7e0, 0xc9b3d9];
const FLOWERS = [0xe8504a, 0xff8fb1, 0xfff6e8, 0xf2b630, 0xa368d8];

function houseBack(g: Graphics, x: number, base: number, w: number, h: number, wall: number, r: () => number, far: boolean): void {
  const a = far ? 0.75 : 1;
  const col = far ? wall & 0xfefefe : wall;
  g.rect(x, base - h, w, h).fill({ color: col, alpha: a });
  g.rect(x + w * 0.72, base - h, w * 0.28, h).fill({ color: SHADE, alpha: 0.12 * a });
  // çatı
  g.poly([x - 10, base - h, x + w + 10, base - h, x + w - 14, base - h - 34, x + 14, base - h - 34]).fill({ color: 0xc9623f, alpha: a });
  g.rect(x - 10, base - h - 2, w + 20, 5).fill({ color: 0xa84d33, alpha: a });
  // baca
  const cx = x + w * (0.25 + r() * 0.5);
  g.rect(cx, base - h - 54, 14, 26).fill({ color: 0xb9a48c, alpha: a });
  g.rect(cx - 2, base - h - 56, 18, 5).fill({ color: 0x8c7964, alpha: a });
  // pencereler (bazıları yanıyor — akşam çayı saati)
  const cols = Math.max(1, Math.floor(w / 58));
  const rows = Math.max(1, Math.floor((h - 30) / 64));
  for (let i = 0; i < cols; i++)
    for (let j = 0; j < rows; j++) {
      const wx = x + 16 + i * ((w - 32) / cols) + 4;
      const wy = base - h + 18 + j * 64;
      const lit = r() < 0.55;
      g.rect(wx - 2, wy - 2, 28, 38).fill({ color: 0xfff6e8, alpha: a });
      g.rect(wx, wy, 24, 34).fill({ color: lit ? 0xffd88a : 0x7a6378, alpha: a });
      if (lit) g.rect(wx, wy, 24, 14).fill({ color: 0xfff1c9, alpha: 0.4 * a });
      g.rect(wx + 11, wy, 2, 34).fill({ color: 0xfff6e8, alpha: a });
      if (r() < 0.4) {
        // pencere önü saksı
        g.rect(wx - 3, wy + 35, 30, 4).fill({ color: 0xd8c7a8, alpha: a });
        for (let k = 0; k < 3; k++) g.circle(wx + 4 + k * 8, wy + 32, 3.6).fill({ color: FLOWERS[k % FLOWERS.length] as number, alpha: a });
      }
    }
}

function tree(g: Graphics, x: number, base: number, h: number, r: () => number): void {
  g.poly([x - 16, base, x - 10, base - h * 0.55, x + 10, base - h * 0.55, x + 18, base]).fill(0x7a5236);
  g.poly([x + 4, base, x + 6, base - h * 0.55, x + 10, base - h * 0.55, x + 18, base]).fill({ color: SHADE, alpha: 0.25 });
  g.moveTo(x - 4, base - h * 0.45)
    .lineTo(x - 50, base - h * 0.7)
    .stroke({ width: 10, color: 0x7a5236, cap: 'round' });
  g.moveTo(x + 6, base - h * 0.5)
    .lineTo(x + 56, base - h * 0.72)
    .stroke({ width: 9, color: 0x7a5236, cap: 'round' });
  const blobs: [number, number, number][] = [];
  for (let i = 0; i < 16; i++) blobs.push([x + (r() - 0.5) * h * 0.62, base - h * 0.72 - r() * h * 0.32, 34 + r() * 26]);
  for (const [bx, by, br] of blobs) g.circle(bx + 4, by + 6, br).fill(0x2f5e35);
  for (const [bx, by, br] of blobs) g.circle(bx, by, br * 0.94).fill(0x467f47);
  for (const [bx, by, br] of blobs) g.circle(bx - br * 0.25, by - br * 0.3, br * 0.55).fill({ color: 0x5e9b5a, alpha: 0.9 });
  for (const [bx, by, br] of blobs) g.circle(bx - br * 0.4, by - br * 0.45, br * 0.22).fill({ color: 0xfff1d0, alpha: 0.16 });
}

function fence(g: Graphics, y: number, W: number, r: () => number): void {
  g.rect(0, y - 46, W, 6).fill(0x8a5a3b);
  g.rect(0, y - 20, W, 6).fill(0x8a5a3b);
  for (let x = -6; x < W + 10; x += 26) {
    const h = 58 + r() * 6;
    g.poly([x, y, x, y - h + 8, x + 9, y - h, x + 18, y - h + 8, x + 18, y])
      .fill(r() < 0.5 ? 0xc49268 : 0xb07a4f)
      .stroke({ width: 1.2, color: OUT, alpha: 0.45 });
    g.rect(x + 13, y - h + 8, 5, h - 8).fill({ color: SHADE, alpha: 0.12 });
  }
  g.rect(0, y - 2, W, 6).fill({ color: SHADE, alpha: 0.16 });
}

function lawn(g: Graphics, y0: number, W: number, H: number, r: () => number): void {
  g.rect(0, y0, W, H - y0).fill(
    lin([
      [0, '#9cc77a'],
      [0.5, '#86b866'],
      [1, '#6f9f55'],
    ]),
  );
  for (let i = 0; i < W * (H - y0) * 0.0016; i++) {
    const x = r() * W;
    const y = y0 + 6 + r() * (H - y0);
    const c = r() < 0.5 ? 0x5e9b5a : 0xa8d07f;
    g.moveTo(x, y)
      .lineTo(x - 2, y - 7)
      .stroke({ width: 1.6, color: c, alpha: 0.7 });
    g.moveTo(x + 2, y)
      .lineTo(x + 4, y - 6)
      .stroke({ width: 1.6, color: c, alpha: 0.7 });
  }
}

function flowers(g: Graphics, x0: number, x1: number, y: number, r: () => number): void {
  for (let x = x0; x < x1; x += 14 + r() * 10) {
    const yy = y + (r() - 0.5) * 14;
    g.moveTo(x, yy)
      .lineTo(x, yy - 10)
      .stroke({ width: 1.6, color: 0x467f47 });
    const c = FLOWERS[Math.floor(r() * FLOWERS.length)] as number;
    for (let k = 0; k < 5; k++) g.circle(x + Math.cos(k * 1.26) * 3.2, yy - 11 + Math.sin(k * 1.26) * 3.2, 2.4).fill(c);
    g.circle(x, yy - 11, 1.8).fill(0xf2b630);
  }
}

function nestBack(g: Graphics, x: number, y: number, w: number): void {
  // yuva gölgesi + arka dal kenarı + saman + battaniye
  g.ellipse(x + 10, y + 16, w * 0.56, 30).fill({ color: SHADE, alpha: 0.2 });
  g.ellipse(x, y - 6, w / 2 + 4, 40).fill(OUT);
  g.ellipse(x, y - 6, w / 2, 36).fill(0x8a5a3b);
  g.ellipse(x, y - 2, w / 2 - 14, 26).fill(0xe6c27a);
  for (let i = 0; i < 40; i++) {
    const a = (i / 40) * Math.PI * 2;
    const rx = Math.cos(a) * (w / 2 - 4);
    const ry = Math.sin(a) * 32;
    if (ry > 8) continue;
    g.moveTo(x + rx - 14, y - 6 + ry)
      .quadraticCurveTo(x + rx, y - 14 + ry, x + rx + 14, y - 4 + ry)
      .stroke({ width: 2.2, color: i % 2 ? 0x5a3a26 : 0xd9a46a, alpha: 0.85 });
  }
  for (let i = 0; i < 26; i++) {
    const xx = x + (Math.sin(i * 7.1) * w) / 2.6;
    const yy = y - 4 + Math.cos(i * 3.3) * 10;
    g.moveTo(xx - 8, yy)
      .lineTo(xx + 8, yy - 3)
      .stroke({ width: 1.4, color: 0xf5d58a });
  }
}

function crate(g: Graphics, x: number, y: number): void {
  g.rect(x - 34, y - 30, 68, 30)
    .fill(0xb07a4f)
    .stroke({ width: 2, color: OUT });
  for (let i = 1; i < 3; i++) g.rect(x - 34, y - 30 + i * 10, 68, 1.5).fill(0x8a5a3b);
  for (let i = 0; i < 7; i++)
    g.circle(x - 26 + i * 9, y - 32 - (i % 2) * 5, 6.5)
      .fill(i % 3 === 0 ? 0xe8504a : i % 3 === 1 ? 0xf2b630 : 0xc9d86a)
      .stroke({ width: 1.2, color: OUT, alpha: 0.6 });
}

function minaret(g: Graphics, x: number, base: number, s: number): void {
  const c = 0xd7b8c8;
  g.rect(x - 7 * s, base - 170 * s, 14 * s, 170 * s).fill({ color: c, alpha: 0.8 });
  g.rect(x - 11 * s, base - 120 * s, 22 * s, 6 * s).fill({ color: c, alpha: 0.8 });
  g.poly([x - 7 * s, base - 170 * s, x + 7 * s, base - 170 * s, x, base - 205 * s]).fill({ color: c, alpha: 0.8 });
  g.ellipse(x + 60 * s, base - 18 * s, 50 * s, 40 * s).fill({ color: c, alpha: 0.7 });
}

export function makeYard(app: Application, G: YardGeom): Container {
  const g = new Graphics();
  const texts = new Container();
  const { W, H, vert, fence: fy } = G;
  const r = rng(4242);
  // gökyüzü (lavanta → şeftali → bal)
  g.rect(0, 0, W, fy).fill(
    lin([
      [0, '#8fb4de'],
      [0.4, '#c9b8dc'],
      [0.75, '#f6c99a'],
      [1, '#ffdda0'],
    ]),
  );
  for (let i = 12; i >= 1; i--) g.circle(G.sun.x, G.sun.y, 20 + i * 17).fill({ color: 0xffe2a8, alpha: 0.05 });
  g.circle(G.sun.x, G.sun.y, 28).fill(0xfff1c9);
  minaret(g, vert ? W * 0.8 : W * 0.72, fy - 60, vert ? 0.8 : 0.7);
  // evlerin arka cepheleri (uzak, sonra yakın)
  const far = vert
    ? [
        [-20, 150, 190],
        [150, 160, 220],
        [330, 150, 180],
        [500, 240, 210],
      ]
    : [
        [-20, 200, 150],
        [190, 210, 175],
        [420, 190, 150],
        [640, 220, 185],
        [880, 200, 160],
        [1080, 220, 175],
      ];
  far.forEach(([x, w, h], i) => {
    houseBack(g, x as number, fy - 40, w as number, h as number, WALLS[(i + 2) % WALLS.length] as number, r, true);
  });
  g.rect(0, 0, W, fy).fill({ color: 0xffdda0, alpha: 0.12 });
  const near = vert
    ? [
        [-30, 230, 150],
        [470, 280, 136],
      ]
    : [
        [-30, 260, 118],
        [960, 350, 112],
      ];
  near.forEach(([x, w, h], i) => {
    houseBack(g, x as number, fy - 16, w as number, h as number, WALLS[i * 3 + 1] as number, r, false);
  });
  fence(g, fy, W, r);
  // tabela: CANAVAR YUVASI (çitin üstünde)
  const sx = vert ? 236 : G.nest.x;
  const sy = fy - 78;
  g.rect(sx - 90, sy + 10, 6, 40).fill(0x5a3a26);
  g.rect(sx + 84, sy + 10, 6, 40).fill(0x5a3a26);
  g.roundRect(sx - 112, sy - 18, 224, 36, 10).fill(OUT);
  g.roundRect(sx - 110, sy - 16, 220, 32, 9).fill(0xb07a4f);
  g.roundRect(sx - 106, sy - 12, 212, 4, 2).fill({ color: 0xfff1d0, alpha: 0.3 });
  const label = new Text({
    text: 'CANAVAR YUVASI',
    style: { fontFamily: DISPLAY_FONT, fontSize: 19, fill: '#fff1c9', stroke: { color: '#5a3a26', width: 4, join: 'round' }, letterSpacing: 1 },
  });
  label.anchor.set(0.5);
  label.position.set(sx, sy);
  texts.addChild(label);
  // çimen
  lawn(g, fy, W, H, r);
  g.rect(0, fy, W, 10).fill({ color: SHADE, alpha: 0.12 });
  // ağaç (solda) ve ağaçtan uzanan ampul kablosu
  tree(g, vert ? 70 : 110, fy + (vert ? 40 : 30), vert ? 380 : 300, r);
  const b = G.bulbs;
  for (let i = 0; i < b.length - 1; i++)
    g.moveTo((b[i] as { x: number }).x, (b[i] as { y: number }).y)
      .lineTo((b[i + 1] as { x: number }).x, (b[i + 1] as { y: number }).y)
      .stroke({ width: 1.6, color: 0x3b2a20, alpha: 0.7 });
  const last = b[b.length - 1] as { x: number; y: number };
  g.rect(last.x - 3, last.y, 6, fy - last.y + 10).fill(0x5a3a26);
  for (const p of b) {
    g.rect(p.x - 1.5, p.y, 3, 5).fill(0x3b2a20);
    g.circle(p.x, p.y + 9, 5).fill(0xffd27a);
  }
  // basamak taşları yuvaya
  for (let i = 0; i < 6; i++) {
    const t = i / 5;
    const x = G.nest.x + Math.sin(i * 1.3) * 26;
    const y = G.nest.y + 70 + t * (H - G.nest.y - 70);
    g.ellipse(x, y, 26 + t * 10, 9 + t * 4)
      .fill(0xc8b79d)
      .stroke({ width: 1.4, color: 0x8c7964, alpha: 0.6 });
  }
  // çiçek tarhları
  flowers(g, 10, W - 10, fy + 14, r);
  flowers(g, 10, W - 10, H - 30, r);
  crate(g, vert ? 64 : 1210, vert ? H - 120 : H - 24);
  // yuvanın arkası
  nestBack(g, G.nest.x, G.nest.y, G.nest.w);
  // soldan sıcak ışık
  g.rect(0, 0, W, H).fill(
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
  const tex = app.renderer.generateTexture({ target: root, frame: new Rectangle(0, 0, W, H), resolution: 1, antialias: true });
  root.destroy({ children: true });
  const c = new Container();
  c.addChild(new Sprite(tex));
  return c;
}
