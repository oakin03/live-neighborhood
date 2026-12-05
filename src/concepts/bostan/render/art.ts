import { Container, Graphics, Rectangle, type Texture, type Application } from 'pixi.js';
import { CROPS, SPECIALS } from '../shared.js';

/**
 * Bostan dokuları — "Sevimli Mahalle" stili (docs/mahalle-stil.md): sıcak toprak tonları, yumuşak dış hat (#3B2A20),
 * yuvarlak şekiller. Açılışta Pixi Graphics ile çizilip dokuya pişirilir (dışarıdan dosya yok).
 *
 * plant[bitki][evre]  : 0 tohum · 1 filiz · 2 çiçek · 3 ürün — hepsi taban-orta (PW/2, PH-4) orijinli
 * special[i]          : K3 özel çiçek (gül, lale, menekşe, nergis)
 * decor[id]           : bahçe süsleri (taban-orta orijin)
 */

export const RES = 2;
const OUT = 0x3b2a20;
export const PW = 88;
export const PH = 96;
const BX = PW / 2;
const BY = PH - 4;

export const mix = (a: number, b: number, t: number) => {
  const r = Math.round(((a >> 16) & 255) * (1 - t) + ((b >> 16) & 255) * t);
  const g = Math.round(((a >> 8) & 255) * (1 - t) + ((b >> 8) & 255) * t);
  const bl = Math.round((a & 255) * (1 - t) + (b & 255) * t);
  return (r << 16) | (g << 8) | bl;
};

interface CropArt {
  leaf: number;
  flower: number;
  fruit: number;
}

const ART: Record<(typeof CROPS)[number], CropArt> = {
  domates: { leaf: 0x5e9b5a, flower: 0xf6d34a, fruit: 0xe8504a },
  havuc: { leaf: 0x6fae5a, flower: 0xfff6e8, fruit: 0xf28c28 },
  patlican: { leaf: 0x5a8f55, flower: 0xb48ae0, fruit: 0x6a3a8a },
  kabak: { leaf: 0x4f8f4a, flower: 0xffc83a, fruit: 0xf0902a },
  misir: { leaf: 0x74b05a, flower: 0xf2d46a, fruit: 0xf5cf3f },
  salatalik: { leaf: 0x5e9b5a, flower: 0xf6d34a, fruit: 0x6fbf5a },
  cilek: { leaf: 0x4f8f4a, flower: 0xfff6e8, fruit: 0xe8445a },
  aycicegi: { leaf: 0x5e9b5a, flower: 0xffc83a, fruit: 0x6b4426 },
};
export const CROP_FRUIT: number[] = CROPS.map((c) => ART[c].fruit);

export function bake(app: Application, w: number, h: number, draw: (g: Graphics) => void, res = RES): Texture {
  const g = new Graphics();
  draw(g);
  const c = new Container();
  c.addChild(g);
  const tex = app.renderer.generateTexture({ target: c, frame: new Rectangle(0, 0, w, h), resolution: res, antialias: true });
  c.destroy({ children: true });
  return tex;
}

// ---------------------------------------------------------------- çizim yardımcıları

function ball(g: Graphics, x: number, y: number, r: number, col: number): void {
  g.circle(x, y, r).fill(col).stroke({ width: 1.8, color: OUT, join: 'round' });
  g.circle(x - r * 0.35, y - r * 0.38, Math.max(1, r * 0.26)).fill({ color: 0xffffff, alpha: 0.45 });
}

function oval(g: Graphics, x: number, y: number, rx: number, ry: number, col: number, hi = true): void {
  g.ellipse(x, y, rx, ry).fill(col).stroke({ width: 1.8, color: OUT, join: 'round' });
  if (hi) g.ellipse(x - rx * 0.3, y - ry * 0.35, Math.max(1, rx * 0.22), Math.max(1, ry * 0.16)).fill({ color: 0xffffff, alpha: 0.4 });
}

/** damla/uzun meyve: (x,y) üst, w yarı genişlik, h yükseklik, aşağı sivrilir (ters=true → yukarı sivrilir) */
function drop(g: Graphics, x: number, y: number, w: number, h: number, col: number, flip = false): void {
  const s = flip ? -1 : 1;
  const y0 = flip ? y + h : y;
  g.moveTo(x, y0)
    .bezierCurveTo(x + w * 1.2, y0 + s * h * 0.15, x + w * 0.9, y0 + s * h, x, y0 + s * h)
    .bezierCurveTo(x - w * 0.9, y0 + s * h, x - w * 1.2, y0 + s * h * 0.15, x, y0)
    .closePath()
    .fill(col)
    .stroke({ width: 1.8, color: OUT, join: 'round' });
  g.ellipse(x - w * 0.35, y0 + s * h * 0.3, Math.max(1, w * 0.18), Math.max(1.5, h * 0.12)).fill({ color: 0xffffff, alpha: 0.38 });
}

/** yaprak: taban (x,y), açı ang (radyan, ekran koordinatı), uzunluk len, genişlik wid */
function leaf(g: Graphics, x: number, y: number, len: number, wid: number, ang: number, col: number): void {
  const dx = Math.cos(ang);
  const dy = Math.sin(ang);
  const px = -dy;
  const py = dx;
  const tx = x + dx * len;
  const ty = y + dy * len;
  const mx = x + dx * len * 0.5;
  const my = y + dy * len * 0.5;
  g.moveTo(x, y)
    .quadraticCurveTo(mx + px * wid * 1.7, my + py * wid * 1.7, tx, ty)
    .quadraticCurveTo(mx - px * wid * 1.7, my - py * wid * 1.7, x, y)
    .closePath()
    .fill(col)
    .stroke({ width: 1.6, color: OUT, join: 'round' });
  g.moveTo(x, y).lineTo(x + dx * len * 0.8, y + dy * len * 0.8).stroke({ width: 1, color: mix(col, 0x2f5e35, 0.5), alpha: 0.8 });
}

function stem(g: Graphics, pts: [number, number][], w = 3.4, col = 0x467f47): void {
  const draw = (width: number, color: number) => {
    g.moveTo((pts[0] as [number, number])[0], (pts[0] as [number, number])[1]);
    for (let i = 1; i < pts.length; i++) g.lineTo((pts[i] as [number, number])[0], (pts[i] as [number, number])[1]);
    g.stroke({ width, color, cap: 'round', join: 'round' });
  };
  draw(w + 3.2, OUT);
  draw(w, col);
}

function petals(g: Graphics, x: number, y: number, n: number, r: number, pr: number, col: number, center: number, cr: number): void {
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2 - Math.PI / 2;
    g.circle(x + Math.cos(a) * r, y + Math.sin(a) * r, pr).fill(col).stroke({ width: 1.4, color: OUT });
  }
  g.circle(x, y, cr).fill(center).stroke({ width: 1.4, color: OUT });
  g.circle(x - cr * 0.3, y - cr * 0.3, cr * 0.28).fill({ color: 0xffffff, alpha: 0.4 });
}

function mound(g: Graphics, w: number): void {
  g.ellipse(BX, BY, w, w * 0.32).fill(0x8d6040).stroke({ width: 1.6, color: OUT });
  g.ellipse(BX - w * 0.25, BY - w * 0.1, w * 0.4, w * 0.12).fill({ color: 0xb07a4f, alpha: 0.7 });
}

// ---------------------------------------------------------------- bitki evreleri

function drawStage0(g: Graphics, a: CropArt): void {
  mound(g, 17);
  g.ellipse(BX - 3, BY - 4, 4.2, 2.8).fill(mix(a.fruit, 0xf3e3c3, 0.6)).stroke({ width: 1.4, color: OUT });
  g.ellipse(BX + 5, BY - 2, 3, 2).fill(0xf3e3c3).stroke({ width: 1.2, color: OUT });
  // minik filiz ucu
  g.circle(BX + 1, BY - 8, 2.2).fill(a.leaf).stroke({ width: 1.2, color: OUT });
}

function drawStage1(g: Graphics, a: CropArt): void {
  mound(g, 15);
  stem(g, [[BX, BY - 2], [BX, BY - 20]], 3);
  leaf(g, BX, BY - 18, 15, 4.2, -0.6, a.leaf);
  leaf(g, BX, BY - 18, 15, 4.2, Math.PI + 0.6, a.leaf);
  g.circle(BX, BY - 21, 2.4).fill(mix(a.leaf, 0xffffff, 0.25)).stroke({ width: 1.2, color: OUT });
}

function drawStage2(g: Graphics, a: CropArt, id: (typeof CROPS)[number]): void {
  mound(g, 18);
  const low = id === 'cilek' || id === 'kabak';
  const top = low ? BY - 26 : BY - 46;
  stem(g, [[BX, BY - 2], [BX + 1.5, (BY + top) / 2], [BX, top]], 3.6);
  leaf(g, BX, BY - 10, 20, 5.2, -0.35, a.leaf);
  leaf(g, BX, BY - 10, 20, 5.2, Math.PI + 0.35, a.leaf);
  if (!low) {
    leaf(g, BX, BY - 26, 18, 4.6, -0.75, a.leaf);
    leaf(g, BX, BY - 26, 18, 4.6, Math.PI + 0.75, a.leaf);
  } else {
    leaf(g, BX, BY - 12, 22, 5.5, -1.0, a.leaf);
    leaf(g, BX, BY - 12, 22, 5.5, Math.PI + 1.0, a.leaf);
  }
  switch (id) {
    case 'aycicegi':
      petals(g, BX, top - 6, 9, 9, 4.6, a.flower, 0x6b4426, 6.5);
      break;
    case 'misir':
      for (let i = -2; i <= 2; i++) g.moveTo(BX, top).lineTo(BX + i * 4, top - 12 + Math.abs(i) * 2).stroke({ width: 2, color: a.flower, cap: 'round' });
      break;
    case 'havuc':
      for (let i = 0; i < 7; i++) {
        const ang = -Math.PI / 2 + (i - 3) * 0.42;
        g.circle(BX + Math.cos(ang) * 9, top - 4 + Math.sin(ang) * 6, 3.2).fill(a.flower).stroke({ width: 1.2, color: OUT });
      }
      break;
    case 'kabak':
      petals(g, BX, top - 3, 6, 6, 4.8, a.flower, 0xf08a1a, 3.2);
      break;
    default:
      petals(g, BX, top - 2, 5, 5.4, 3.9, a.flower, id === 'patlican' ? 0xf6d34a : 0xf2a62a, 2.8);
  }
}

function drawStage3(g: Graphics, a: CropArt, id: (typeof CROPS)[number]): void {
  mound(g, 21);
  switch (id) {
    case 'domates': {
      stem(g, [[BX, BY - 2], [BX - 2, BY - 30], [BX + 1, BY - 56]], 3.8);
      leaf(g, BX, BY - 12, 22, 5.4, -0.3, a.leaf);
      leaf(g, BX, BY - 12, 22, 5.4, Math.PI + 0.3, a.leaf);
      leaf(g, BX, BY - 40, 20, 5, -0.8, a.leaf);
      leaf(g, BX, BY - 44, 20, 5, Math.PI + 0.8, a.leaf);
      for (const [x, y] of [[BX - 17, BY - 26], [BX + 16, BY - 36], [BX + 3, BY - 16]] as [number, number][]) {
        ball(g, x, y, 8.4, a.fruit);
        g.circle(x, y - 7, 3.2).fill(0x467f47).stroke({ width: 1.2, color: OUT });
      }
      break;
    }
    case 'havuc': {
      for (let i = 0; i < 6; i++) leaf(g, BX, BY - 8, 40 - Math.abs(i - 2.5) * 5, 2.6, -Math.PI / 2 + (i - 2.5) * 0.36, a.leaf);
      for (const [x, w] of [[BX - 9, 6.5], [BX + 9, 5.5]] as [number, number][]) {
        g.ellipse(x, BY - 5, w, 4.4).fill(a.fruit).stroke({ width: 1.8, color: OUT });
        g.ellipse(x - 2, BY - 6.5, 2, 1.2).fill({ color: 0xffffff, alpha: 0.4 });
      }
      break;
    }
    case 'patlican': {
      stem(g, [[BX, BY - 2], [BX, BY - 50]], 3.8);
      leaf(g, BX, BY - 14, 24, 6, -0.3, a.leaf);
      leaf(g, BX, BY - 14, 24, 6, Math.PI + 0.3, a.leaf);
      leaf(g, BX, BY - 42, 20, 5, -0.8, a.leaf);
      leaf(g, BX, BY - 42, 20, 5, Math.PI + 0.8, a.leaf);
      drop(g, BX - 13, BY - 40, 6.4, 24, a.fruit);
      drop(g, BX + 12, BY - 34, 6, 21, a.fruit);
      for (const x of [BX - 13, BX + 12]) g.circle(x, (x < BX ? BY - 40 : BY - 34) + 1, 3.6).fill(0x467f47).stroke({ width: 1.2, color: OUT });
      break;
    }
    case 'kabak': {
      leaf(g, BX - 6, BY - 12, 28, 8, -2.5, a.leaf);
      leaf(g, BX + 6, BY - 12, 28, 8, -0.65, a.leaf);
      leaf(g, BX, BY - 14, 24, 7, -1.57, mix(a.leaf, 0x2f5e35, 0.25));
      g.ellipse(BX, BY - 14, 26, 16).fill(a.fruit).stroke({ width: 1.8, color: OUT, join: 'round' });
      for (const dx of [-14, 0, 14]) g.moveTo(BX + dx * 0.45, BY - 28).quadraticCurveTo(BX + dx * 1.2, BY - 14, BX + dx * 0.45, BY).stroke({ width: 1.2, color: mix(a.fruit, 0x8a3a10, 0.5), alpha: 0.7 });
      g.ellipse(BX - 8, BY - 21, 6, 3.2).fill({ color: 0xffffff, alpha: 0.35 });
      g.roundRect(BX - 2.5, BY - 33, 5, 8, 2).fill(0x5e9b5a).stroke({ width: 1.4, color: OUT });
      break;
    }
    case 'misir': {
      stem(g, [[BX, BY - 2], [BX, BY - 70]], 4.6, 0x74b05a);
      leaf(g, BX, BY - 14, 32, 5, -0.5, a.leaf);
      leaf(g, BX, BY - 14, 32, 5, Math.PI + 0.5, a.leaf);
      leaf(g, BX, BY - 38, 30, 4.6, -0.7, a.leaf);
      leaf(g, BX, BY - 44, 30, 4.6, Math.PI + 0.7, a.leaf);
      for (let i = -2; i <= 2; i++) g.moveTo(BX, BY - 70).lineTo(BX + i * 4, BY - 80 + Math.abs(i) * 2).stroke({ width: 2, color: 0xf2d46a, cap: 'round' });
      oval(g, BX + 10, BY - 40, 5.6, 13, a.fruit, false);
      for (let r = 0; r < 4; r++) for (let c = 0; c < 2; c++) g.circle(BX + 8 + c * 4, BY - 48 + r * 6, 1).fill({ color: 0xc9a020, alpha: 0.8 });
      leaf(g, BX + 10, BY - 30, 22, 3.4, -1.9, 0x7fbf62);
      leaf(g, BX + 10, BY - 30, 22, 3.4, -1.25, 0x6fae5a);
      break;
    }
    case 'salatalik': {
      stem(g, [[BX, BY - 2], [BX - 3, BY - 30], [BX + 2, BY - 58]], 3.4);
      leaf(g, BX, BY - 18, 22, 6, -0.3, a.leaf);
      leaf(g, BX, BY - 18, 22, 6, Math.PI + 0.3, a.leaf);
      leaf(g, BX, BY - 46, 22, 6, -0.7, a.leaf);
      leaf(g, BX, BY - 50, 20, 5.4, Math.PI + 0.75, a.leaf);
      drop(g, BX - 14, BY - 40, 4.6, 22, a.fruit);
      drop(g, BX + 14, BY - 30, 4.4, 20, a.fruit);
      for (const [x, y] of [[BX - 14, BY - 32], [BX + 14, BY - 22]] as [number, number][]) g.moveTo(x - 2, y).lineTo(x - 2, y + 6).moveTo(x + 2, y + 2).lineTo(x + 2, y + 8).stroke({ width: 1, color: 0x3f8f4a, alpha: 0.8 });
      break;
    }
    case 'cilek': {
      for (const [x, y, ang] of [[-1, 12, -2.6], [1, 12, -0.55], [0, 12, -1.57], [-1, 8, -3.0], [1, 8, -0.15]] as [number, number, number][]) leaf(g, BX + x, BY - y, 26, 7.4, ang, a.leaf);
      for (const [x, y] of [[BX - 18, BY - 12], [BX + 17, BY - 14], [BX - 4, BY - 8], [BX + 7, BY - 28]] as [number, number][]) {
        drop(g, x, y - 4, 5.6, 11, a.fruit, true);
        g.circle(x, y - 5, 2.6).fill(0x467f47).stroke({ width: 1, color: OUT });
        for (const [dx, dy] of [[-2, 1], [2, 1], [0, 4]] as [number, number][]) g.circle(x + dx, y + dy, 0.8).fill(0xf6e09a);
      }
      break;
    }
    case 'aycicegi': {
      stem(g, [[BX, BY - 2], [BX + 1, BY - 36], [BX, BY - 64]], 5, 0x5e9b5a);
      leaf(g, BX, BY - 16, 24, 8, -0.4, a.leaf);
      leaf(g, BX, BY - 28, 24, 8, Math.PI + 0.4, a.leaf);
      for (let i = 0; i < 12; i++) {
        const ang = (i / 12) * Math.PI * 2;
        g.circle(BX + Math.cos(ang) * 16, BY - 68 + Math.sin(ang) * 16, 5.6).fill(a.flower).stroke({ width: 1.4, color: OUT });
      }
      g.circle(BX, BY - 68, 12).fill(a.fruit).stroke({ width: 1.8, color: OUT });
      for (let i = 0; i < 14; i++) {
        const ang = i * 2.4;
        const rr = 2 + (i % 5) * 1.7;
        g.circle(BX + Math.cos(ang) * rr, BY - 68 + Math.sin(ang) * rr, 0.9).fill({ color: 0xc9a060, alpha: 0.7 });
      }
      break;
    }
  }
}

// ---------------------------------------------------------------- özel çiçekler (K3)

function drawSpecial(g: Graphics, i: number): void {
  const w = 40;
  const bx = w / 2;
  const by = 56;
  const id = SPECIALS[i];
  stem(g, [[bx, by], [bx + 1, by - 18], [bx, by - 32]], 3, 0x467f47);
  leaf(g, bx, by - 8, 14, 3.8, -0.5, 0x5e9b5a);
  leaf(g, bx, by - 14, 14, 3.8, Math.PI + 0.5, 0x5e9b5a);
  const y = by - 36;
  switch (id) {
    case 'gul':
      petals(g, bx, y, 7, 7.5, 6.2, 0xff8fb1, 0xe8504a, 6);
      g.circle(bx, y, 3).stroke({ width: 1, color: 0xb02a40 });
      break;
    case 'lale':
      g.moveTo(bx - 9, y - 6).quadraticCurveTo(bx - 12, y + 10, bx, y + 12).quadraticCurveTo(bx + 12, y + 10, bx + 9, y - 6).lineTo(bx + 4, y - 1).lineTo(bx, y - 10).lineTo(bx - 4, y - 1).closePath().fill(0xe8504a).stroke({ width: 1.8, color: OUT, join: 'round' });
      g.ellipse(bx - 4, y + 3, 2, 4).fill({ color: 0xffffff, alpha: 0.35 });
      break;
    case 'menekse':
      petals(g, bx, y, 5, 7, 5.6, 0xa368d8, 0xf6d34a, 3.4);
      break;
    default:
      petals(g, bx, y, 6, 7.6, 5, 0xfff6e8, 0xf2b630, 5);
      g.circle(bx, y, 2.4).fill(0xe8a020);
  }
}

// ---------------------------------------------------------------- bahçe süsleri

const WOOD = 0xb07a4f;
const WOOD_D = 0x8a5a3b;
const STONE = 0xc8b79d;

function plank(g: Graphics, x: number, y: number, w: number, h: number, col = WOOD): void {
  g.roundRect(x, y, w, h, Math.min(3, w / 2)).fill(col).stroke({ width: 1.6, color: OUT, join: 'round' });
}

function drawFence(g: Graphics): void {
  for (let i = 0; i < 4; i++) {
    const x = 4 + i * 22;
    g.moveTo(x, 8).lineTo(x + 8, 0).lineTo(x + 16, 8).lineTo(x + 16, 40).lineTo(x, 40).closePath().fill(i % 2 ? WOOD : 0xc58e5e).stroke({ width: 1.6, color: OUT, join: 'round' });
  }
  plank(g, 0, 14, 96, 6, WOOD_D);
  plank(g, 0, 28, 96, 6, WOOD_D);
}

function drawScarecrow(g: Graphics): void {
  const w = 64;
  const x = w / 2;
  plank(g, x - 2.5, 30, 5, 66, WOOD_D);
  plank(g, 6, 40, 52, 5, WOOD_D);
  // gövde
  g.roundRect(x - 13, 40, 26, 28, 6).fill(0x9cc7e0).stroke({ width: 1.8, color: OUT });
  g.roundRect(x - 6, 50, 9, 9, 2).fill(0xe8a593).stroke({ width: 1.2, color: OUT });
  for (const dx of [-24, 24]) {
    g.moveTo(x + dx * 0.6, 44).lineTo(x + dx * 1.2, 52).stroke({ width: 4, color: 0x9cc7e0, cap: 'round' });
    for (let i = -1; i <= 1; i++) g.moveTo(x + dx * 1.2, 52).lineTo(x + dx * 1.2 + i * 3, 60).stroke({ width: 1.6, color: 0xf2c94a, cap: 'round' });
  }
  // baş
  g.circle(x, 28, 12).fill(0xf3e3c3).stroke({ width: 1.8, color: OUT });
  g.circle(x - 4.5, 26, 1.8).fill(OUT);
  g.circle(x + 4.5, 26, 1.8).fill(OUT);
  g.moveTo(x - 4, 33).quadraticCurveTo(x, 36, x + 4, 33).stroke({ width: 1.4, color: OUT, cap: 'round' });
  g.circle(x - 8, 31, 2.2).fill({ color: 0xff8fa3, alpha: 0.5 });
  g.circle(x + 8, 31, 2.2).fill({ color: 0xff8fa3, alpha: 0.5 });
  // hasır şapka
  g.ellipse(x, 18, 22, 5).fill(0xe6c35a).stroke({ width: 1.8, color: OUT });
  g.moveTo(x - 11, 18).quadraticCurveTo(x - 9, 4, x, 3).quadraticCurveTo(x + 9, 4, x + 11, 18).closePath().fill(0xf2d46a).stroke({ width: 1.8, color: OUT, join: 'round' });
  g.rect(x - 10, 13, 20, 3.4).fill(0xe8504a);
}

function drawWell(g: Graphics): void {
  const w = 76;
  const x = w / 2;
  g.roundRect(x - 26, 50, 52, 28, 8).fill(STONE).stroke({ width: 1.8, color: OUT });
  for (const [dx, dy] of [[-12, 58], [4, 58], [-4, 69], [14, 69], [-18, 69]] as [number, number][]) g.moveTo(x + dx, dy).lineTo(x + dx + 12, dy).stroke({ width: 1.2, color: 0x8c7964, alpha: 0.8 });
  g.ellipse(x, 50, 26, 8).fill(0x6d5a48).stroke({ width: 1.8, color: OUT });
  g.ellipse(x, 51, 20, 5).fill(0x6fb4dc);
  plank(g, x - 25, 16, 5, 38, WOOD_D);
  plank(g, x + 20, 16, 5, 38, WOOD_D);
  g.moveTo(x - 32, 20).lineTo(x, 2).lineTo(x + 32, 20).closePath().fill(0xc9623f).stroke({ width: 1.8, color: OUT, join: 'round' });
  g.moveTo(x - 20, 14).lineTo(x + 20, 14).stroke({ width: 1.2, color: 0xa84d33 });
  g.moveTo(x, 20).lineTo(x, 36).stroke({ width: 1.4, color: 0x5a3a26 });
  g.roundRect(x - 6, 36, 12, 10, 3).fill(0xb07a4f).stroke({ width: 1.6, color: OUT });
}

function drawHive(g: Graphics): void {
  const w = 56;
  const x = w / 2;
  plank(g, x - 18, 46, 4, 14, WOOD_D);
  plank(g, x + 14, 46, 4, 14, WOOD_D);
  plank(g, x - 22, 42, 44, 6, WOOD);
  for (let i = 0; i < 3; i++) {
    const y = 30 - i * 11 + 12;
    const rw = 19 - i * 4;
    g.ellipse(x, y, rw, 8).fill(0xf2c94a).stroke({ width: 1.8, color: OUT });
    g.moveTo(x - rw + 3, y - 1).quadraticCurveTo(x, y + 3, x + rw - 3, y - 1).stroke({ width: 1, color: 0xc9a020, alpha: 0.8 });
  }
  g.circle(x, 3, 3.2).fill(0xf2c94a).stroke({ width: 1.4, color: OUT });
  g.ellipse(x, 38, 6, 3.6).fill(0x5a3a26);
  for (const [bx, by] of [[x + 20, 22], [x - 21, 30]] as [number, number][]) {
    g.ellipse(bx, by, 3.2, 2.4).fill(0xf6d34a).stroke({ width: 1, color: OUT });
    g.circle(bx - 1.2, by, 0.9).fill(OUT);
    g.ellipse(bx, by - 3.4, 2.4, 1.8).fill({ color: 0xffffff, alpha: 0.7 });
  }
}

function drawGreenhouse(g: Graphics): void {
  const glass = 0xc6e6f0;
  g.rect(8, 50, 134, 48).fill({ color: glass, alpha: 0.65 }).stroke({ width: 1.8, color: OUT });
  g.moveTo(8, 50).lineTo(26, 20).lineTo(124, 20).lineTo(142, 50).closePath().fill({ color: glass, alpha: 0.75 }).stroke({ width: 1.8, color: OUT, join: 'round' });
  // içerideki bitkiler
  for (let i = 0; i < 6; i++) {
    const x = 24 + i * 20;
    g.circle(x, 84, 7).fill(0x5e9b5a);
    g.circle(x + 3, 80, 2.6).fill(i % 2 ? 0xe8504a : 0xf6d34a);
  }
  // çerçeve
  for (const x of [8, 41, 75, 109, 142]) g.moveTo(x, 50).lineTo(x, 98).stroke({ width: 3, color: 0xfff6e8, cap: 'round' });
  for (const x of [26, 50, 75, 100, 124]) g.moveTo(x, 20).lineTo(x < 75 ? x - 12 : x + 12, 50).stroke({ width: 2.4, color: 0xfff6e8, cap: 'round' });
  g.moveTo(8, 74).lineTo(142, 74).stroke({ width: 2.4, color: 0xfff6e8 });
  g.moveTo(26, 20).lineTo(124, 20).stroke({ width: 4, color: 0xfff6e8, cap: 'round' });
  plank(g, 4, 94, 142, 6, WOOD_D);
  g.rect(112, 30, 10, 12).fill({ color: 0xffffff, alpha: 0.35 });
}

function drawArbor(g: Graphics): void {
  plank(g, 8, 24, 7, 82, WOOD_D);
  plank(g, 95, 24, 7, 82, WOOD_D);
  plank(g, 2, 14, 106, 9, WOOD);
  for (let i = 0; i < 5; i++) plank(g, 10 + i * 22, 6, 6, 18, WOOD_D);
  // asma yaprakları ve üzümler
  for (let i = 0; i < 7; i++) {
    const x = 10 + i * 15;
    leaf(g, x, 18, 22, 8, Math.PI / 2 + (i % 2 ? 0.3 : -0.3), 0x5e9b5a);
  }
  for (const [x, y] of [[28, 36], [52, 40], [78, 34], [90, 44]] as [number, number][]) {
    for (let r = 0; r < 3; r++) for (let c = 0; c <= r; c++) ball(g, x + (c - r / 2) * 7, y + r * 6, 3.8, r % 2 ? 0x8a58c8 : 0xa368d8);
  }
  // bank
  plank(g, 30, 84, 50, 7, 0xc58e5e);
  plank(g, 33, 91, 5, 14, WOOD_D);
  plank(g, 72, 91, 5, 14, WOOD_D);
}

function drawBarrel(g: Graphics): void {
  const w = 56;
  const x = w / 2;
  g.moveTo(x - 20, 14).quadraticCurveTo(x - 26, 40, x - 20, 62).lineTo(x + 20, 62).quadraticCurveTo(x + 26, 40, x + 20, 14).closePath().fill(WOOD).stroke({ width: 1.8, color: OUT, join: 'round' });
  for (const dx of [-9, 0, 9]) g.moveTo(x + dx, 15).lineTo(x + dx * 1.2, 61).stroke({ width: 1, color: WOOD_D, alpha: 0.7 });
  for (const y of [24, 50]) g.moveTo(x - 23 + (y > 40 ? 0 : 1), y).quadraticCurveTo(x, y + 4, x + 23 - (y > 40 ? 0 : 1), y).stroke({ width: 3.4, color: 0x6d6a73, cap: 'round' });
  g.ellipse(x, 14, 20, 6).fill(0x6fb4dc).stroke({ width: 1.8, color: OUT });
  g.ellipse(x - 6, 13, 6, 1.6).fill({ color: 0xffffff, alpha: 0.5 });
  // ağzı: oluk
  g.moveTo(x + 18, 8).lineTo(x + 28, 2).stroke({ width: 4, color: 0x6d6a73, cap: 'round' });
}

function drawStall(g: Graphics): void {
  // direkler
  plank(g, 8, 20, 6, 80, WOOD_D);
  plank(g, 106, 20, 6, 80, WOOD_D);
  // tente (kırmızı-krem çizgili)
  for (let i = 0; i < 6; i++) {
    const x0 = 2 + i * 19.4;
    g.moveTo(x0 + (i % 2 ? 0 : 0), 6).lineTo(x0 + 19.4, 6).lineTo(x0 + 21, 26).quadraticCurveTo(x0 + 10, 31, x0 - 1, 26).closePath().fill(i % 2 ? 0xfff0d6 : 0xe8504a).stroke({ width: 1.6, color: OUT, join: 'round' });
  }
  // tezgâh
  plank(g, 4, 66, 112, 12, 0xc58e5e);
  plank(g, 10, 78, 100, 22, WOOD);
  // ürünler
  for (const [x, c] of [[24, 0xe8504a], [38, 0xe8504a], [31, 0xe8504a]] as [number, number][]) ball(g, x, x === 31 ? 56 : 60, 7, c);
  g.ellipse(62, 58, 11, 7.5).fill(0xf0902a).stroke({ width: 1.8, color: OUT });
  drop(g, 82, 52, 4.4, 14, 0xf28c28);
  drop(g, 90, 52, 4.4, 12, 0xf28c28);
  drop(g, 100, 50, 4, 16, 0x6a3a8a);
  g.roundRect(46, 82, 28, 14, 3).fill(0xfff6e8).stroke({ width: 1.4, color: OUT });
  g.moveTo(51, 87).lineTo(69, 87).moveTo(51, 91).lineTo(63, 91).stroke({ width: 1.2, color: 0x8a5a3b });
}

export const DECOR_SIZE: Record<string, { w: number; h: number }> = {
  cit: { w: 96, h: 42 },
  korkuluk: { w: 64, h: 98 },
  kuyu: { w: 76, h: 80 },
  ari: { w: 56, h: 62 },
  sera: { w: 150, h: 100 },
  cardak: { w: 110, h: 108 },
  fici: { w: 56, h: 64 },
  tezgah: { w: 120, h: 102 },
};
const DECOR_DRAW: Record<string, (g: Graphics) => void> = {
  cit: drawFence,
  korkuluk: drawScarecrow,
  kuyu: drawWell,
  ari: drawHive,
  sera: drawGreenhouse,
  cardak: drawArbor,
  fici: drawBarrel,
  tezgah: drawStall,
};

// ---------------------------------------------------------------- küçük parçalar

function drawButterfly(g: Graphics): void {
  const x = 14;
  const y = 11;
  g.ellipse(x - 6.5, y - 3.5, 7, 6).fill(0xffffff).stroke({ width: 1.2, color: OUT });
  g.ellipse(x + 6.5, y - 3.5, 7, 6).fill(0xffffff).stroke({ width: 1.2, color: OUT });
  g.ellipse(x - 5, y + 4.5, 4.8, 4).fill(mix(0xffffff, 0x000000, 0.12)).stroke({ width: 1.2, color: OUT });
  g.ellipse(x + 5, y + 4.5, 4.8, 4).fill(mix(0xffffff, 0x000000, 0.12)).stroke({ width: 1.2, color: OUT });
  g.circle(x - 7, y - 4, 1.8).fill(0xf2b630);
  g.circle(x + 7, y - 4, 1.8).fill(0xf2b630);
  g.ellipse(x, y, 1.6, 6.5).fill(OUT);
  g.moveTo(x, y - 6).lineTo(x - 3, y - 10).moveTo(x, y - 6).lineTo(x + 3, y - 10).stroke({ width: 1, color: OUT, cap: 'round' });
}

function drawBadge(g: Graphics): void {
  plank(g, 8, 14, 4, 22, WOOD_D);
  g.circle(10, 9, 8).fill(0xf2b630).stroke({ width: 1.8, color: OUT });
  const pts: number[] = [];
  for (let i = 0; i < 10; i++) {
    const a = -Math.PI / 2 + (i * Math.PI) / 5;
    const r = i % 2 ? 2.4 : 5.4;
    pts.push(10 + Math.cos(a) * r, 9 + Math.sin(a) * r);
  }
  g.poly(pts).fill(0xfff6e8);
}

function drawHat(g: Graphics): void {
  const x = 20;
  g.ellipse(x, 16, 19, 4.6).fill(0xe6c35a).stroke({ width: 1.8, color: OUT });
  g.moveTo(x - 10, 15).quadraticCurveTo(x - 9, 3, x, 2).quadraticCurveTo(x + 9, 3, x + 10, 15).closePath().fill(0xf2d46a).stroke({ width: 1.8, color: OUT, join: 'round' });
  g.rect(x - 9, 10, 18, 3.4).fill(0xe8504a);
}

function drawBasket(g: Graphics): void {
  g.moveTo(8, 12).quadraticCurveTo(15, -2, 22, 12).stroke({ width: 2.4, color: OUT, cap: 'round' });
  g.moveTo(8, 12).quadraticCurveTo(15, -1, 22, 12).stroke({ width: 1.2, color: 0xe6c35a, cap: 'round' });
  g.roundRect(2, 12, 26, 14, 4).fill(0xc58e5e).stroke({ width: 1.8, color: OUT });
  g.moveTo(5, 18).lineTo(25, 18).moveTo(5, 22).lineTo(25, 22).stroke({ width: 1, color: WOOD_D, alpha: 0.8 });
  ball(g, 10, 12, 3.6, 0xe8504a);
  ball(g, 17, 11, 3.6, 0xf28c28);
  ball(g, 23, 12, 3.4, 0x6fbf5a);
}

function drawCloud(g: Graphics): void {
  for (const [x, y, r] of [[30, 34, 20], [56, 26, 26], [86, 34, 21], [58, 40, 24], [42, 40, 20]] as [number, number, number][]) g.circle(x, y, r).fill(0xffffff);
}

export interface BostanTextures {
  plant: Texture[][];
  special: Texture[];
  decor: Record<string, Texture>;
  butterfly: Texture;
  badge: Texture;
  hat: Texture;
  basket: Texture;
  cloud: Texture;
  wet: Texture;
}

export function loadBostanTextures(app: Application): BostanTextures {
  const plant = CROPS.map((id) => {
    const a = ART[id];
    return [
      bake(app, PW, PH, (g) => drawStage0(g, a)),
      bake(app, PW, PH, (g) => drawStage1(g, a)),
      bake(app, PW, PH, (g) => drawStage2(g, a, id)),
      bake(app, PW, PH, (g) => drawStage3(g, a, id)),
    ];
  });
  const decor: Record<string, Texture> = {};
  for (const [id, fn] of Object.entries(DECOR_DRAW)) {
    const s = DECOR_SIZE[id] as { w: number; h: number };
    decor[id] = bake(app, s.w, s.h, fn);
  }
  return {
    plant,
    special: SPECIALS.map((_, i) => bake(app, 40, 60, (g) => drawSpecial(g, i))),
    decor,
    butterfly: bake(app, 28, 22, drawButterfly),
    badge: bake(app, 20, 38, drawBadge),
    hat: bake(app, 40, 22, drawHat),
    basket: bake(app, 30, 28, drawBasket),
    cloud: bake(app, 116, 70, drawCloud),
    wet: bake(app, 56, 18, (g) => g.ellipse(28, 9, 26, 7).fill({ color: 0x3b2a20, alpha: 0.35 })),
  };
}
