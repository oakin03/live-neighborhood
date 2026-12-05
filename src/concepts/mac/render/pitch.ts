import { Container, FillGradient, Graphics, Rectangle, Sprite, Text, type Application, type Texture } from 'pixi.js';
import type { Layout } from '../../../../web/overlay/src/layout.js';
import { DISPLAY_FONT } from '../../../../web/overlay/src/textures.js';
import { mix } from './kids.js';

/**
 * Sokak Maçı arka planı — altın saatte mahalle arası bir sokak (docs/mahalle-stil.md): parke taşı üstüne tebeşirle
 * çizilmiş saha, iki yanda okul çantalarından kale (çantalar sahnede ayrı sprite, çocuklarla derinlik sıralı),
 * arkada cumbalı pastel evler, balkonlarda takım flamaları, forma asılı çamaşır ipi, sokak lambası, çay ocağı tabelası.
 * Açılışta bir kez dokuya pişirilir (low kalitede tamamen statik).
 *
 * Saha koordinatı: u ∈ [-1, 1] (sol kale → sağ kale), v ∈ [0, 1] (uzak → yakın kenar). Hafif perspektif:
 * uzak kenar daha dar, karakterler uzakta küçük.
 */

export interface PitchGeom {
  W: number;
  H: number;
  vertical: boolean;
  cx: number;
  /** saha üst / alt kenarı (px) */
  y0: number;
  y1: number;
  /** yarım genişlik üstte / altta */
  hwTop: number;
  hwBot: number;
  /** karakter ölçeği uzak / yakın */
  sTop: number;
  sBot: number;
  /** evlerin dibi (kaldırım üstü) */
  houseBase: number;
  /** taraftar sırası (kaldırım) */
  fansY: number;
  /** skor tabelası merkezi */
  board: { x: number; y: number; w: number };
  /** kale ağzı v aralığı */
  goalV: [number, number];
}

export function pitchGeom(L: Layout): PitchGeom {
  const W = L.width;
  const H = L.height;
  if (L.orientation === 'horizontal')
    return {
      W,
      H,
      vertical: false,
      cx: W / 2,
      y0: 392,
      y1: 668,
      hwTop: 470,
      hwBot: 545,
      sTop: 0.62,
      sBot: 0.8,
      houseBase: 342,
      fansY: 372,
      board: { x: W / 2, y: 244, w: 470 },
      goalV: [0.3, 0.7],
    };
  return {
    W,
    H,
    vertical: true,
    cx: W / 2,
    y0: 640,
    y1: 1002,
    hwTop: 288,
    hwBot: 326,
    sTop: 0.66,
    sBot: 0.84,
    houseBase: 590,
    fansY: 622,
    board: { x: W / 2, y: 506, w: Math.min(560, W - 60) },
    goalV: [0.3, 0.7],
  };
}

export function toScreen(G: PitchGeom, u: number, v: number): { x: number; y: number; s: number } {
  const hw = G.hwTop + (G.hwBot - G.hwTop) * v;
  return { x: G.cx + u * hw, y: G.y0 + v * (G.y1 - G.y0), s: G.sTop + (G.sBot - G.sTop) * v };
}

function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function lin(stops: [number, string][]): FillGradient {
  return new FillGradient({
    type: 'linear',
    start: { x: 0, y: 0 },
    end: { x: 0, y: 1 },
    colorStops: stops.map(([offset, color]) => ({ offset, color })),
    textureSpace: 'local',
  });
}

const OUT = 0x3b2a20;
const SOFT = { width: 1.4, color: 0x5a4030, alpha: 0.5 };
const SHADE = 0x6b4a7a;
const WALLS = [0xf3e3c3, 0xe8a593, 0xa8d5c2, 0xf5d58a, 0x9cc7e0, 0xc9b3d9];
const CHALK = 0xfff8ea;

function house(g: Graphics, x: number, w: number, base: number, h: number, wall: number, r: () => number, flags: [number, number], team: 0 | 1): void {
  const top = base - h;
  // gövde + gölge
  g.rect(x, top, w, h).fill(wall).stroke(SOFT);
  g.rect(x + w * 0.72, top, w * 0.28, h).fill({ color: SHADE, alpha: 0.12 });
  g.rect(x, top, w * 0.08, h).fill({ color: 0xfff1c9, alpha: 0.18 });
  // kiremit çatı
  g.poly([x - 8, top + 2, x + w * 0.5, top - 30 - r() * 10, x + w + 8, top + 2])
    .fill(0xc9623f)
    .stroke(SOFT);
  g.poly([x + w * 0.5, top - 30, x + w + 8, top + 2, x + w * 0.55, top + 2]).fill({ color: 0xa84d33, alpha: 0.5 });
  // pencereler (iki kat), biri cumbalı
  const rows = h > 170 ? 2 : 1;
  for (let row = 0; row < rows; row++) {
    const wy = top + 22 + row * 84;
    const n = w > 140 ? 2 : 1;
    for (let i = 0; i < n; i++) {
      const wx = x + (n === 1 ? w * 0.5 - 17 : w * (0.22 + i * 0.4));
      const cumba = row === 0 && i === 0 && r() < 0.6;
      if (cumba) {
        g.rect(wx - 10, wy - 6, 54, 60)
          .fill(0xb07a4f)
          .stroke({ width: 1.4, color: OUT, alpha: 0.5 });
        g.rect(wx - 4, wy, 42, 40).fill(0xffdda0);
        g.rect(wx - 4, wy, 42, 40).stroke({ width: 3, color: 0x8a5a3b });
        g.moveTo(wx + 17, wy)
          .lineTo(wx + 17, wy + 40)
          .stroke({ width: 3, color: 0x8a5a3b });
        g.rect(wx - 10, wy + 54, 54, 6).fill(0x8a5a3b);
        // balkonda takım flaması
        const fc = flags[team];
        g.moveTo(wx + 40, wy + 54)
          .lineTo(wx + 40, wy + 16)
          .stroke({ width: 2, color: 0x5a3a26 });
        g.poly([wx + 40, wy + 16, wx + 62, wy + 22, wx + 40, wy + 30])
          .fill(fc)
          .stroke({ width: 1.2, color: OUT, alpha: 0.6 });
      } else {
        g.rect(wx, wy, 34, 42).fill(0x6f5a7a);
        g.rect(wx + 2, wy + 2, 30, 38).fill(0xffe2b0);
        g.moveTo(wx + 17, wy + 2)
          .lineTo(wx + 17, wy + 40)
          .stroke({ width: 2.4, color: 0xfff6e8 });
        g.rect(wx - 7, wy, 6, 42).fill(0x5e9b5a);
        g.rect(wx + 35, wy, 6, 42).fill(0x5e9b5a);
        // saksı
        g.rect(wx + 2, wy + 42, 30, 6).fill(0xc9623f);
        for (let k = 0; k < 4; k++) g.circle(wx + 6 + k * 7.5, wy + 40, 3.2).fill(k % 2 ? 0xe8504a : 0xff8fb1);
      }
    }
  }
  // kapı
  const dx = x + w * 0.62;
  g.roundRect(dx, base - 46, 26, 46, 10)
    .fill(0x8a5a3b)
    .stroke({ width: 1.4, color: OUT, alpha: 0.5 });
  g.circle(dx + 20, base - 22, 1.8).fill(0xf2b630);
}

function cobbles(g: Graphics, x0: number, y0: number, x1: number, y1: number, r: () => number): void {
  g.rect(x0, y0, x1 - x0, y1 - y0).fill(0xb9a48c);
  const cols = [0xc8b79d, 0xb9a48c, 0xa38f78, 0xc2ae93];
  let row = 0;
  for (let y = y0; y < y1; row++) {
    const t = (y - y0) / Math.max(1, y1 - y0);
    const h = 9 + t * 9;
    const w = 20 + t * 16;
    const off = (row % 2) * w * 0.5;
    for (let x = x0 - off; x < x1; x += w) {
      const c = cols[Math.floor(r() * cols.length)] as number;
      g.roundRect(x + 1.5, y + 1.2, w - 3, h - 2.4, 4).fill(c);
      g.roundRect(x + 2.5, y + 1.8, w * 0.45, h * 0.3, 2).fill({ color: 0xfff1d0, alpha: 0.12 });
    }
    y += h;
  }
}

/** Tebeşir çizgisi: hafif titrek, yarı saydam */
function chalk(g: Graphics, pts: { x: number; y: number }[], r: () => number, close = false): void {
  const wob = () => (r() - 0.5) * 1.6;
  const p0 = pts[0];
  if (!p0) return;
  g.moveTo(p0.x + wob(), p0.y + wob());
  for (let i = 1; i < pts.length; i++) {
    const p = pts[i] as { x: number; y: number };
    g.lineTo(p.x + wob(), p.y + wob());
  }
  if (close) g.closePath();
  g.stroke({ width: 3, color: CHALK, alpha: 0.62, cap: 'round', join: 'round' });
}

function line(G: PitchGeom, u0: number, v0: number, u1: number, v1: number, n = 12): { x: number; y: number }[] {
  const out: { x: number; y: number }[] = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const p = toScreen(G, u0 + (u1 - u0) * t, v0 + (v1 - v0) * t);
    out.push({ x: p.x, y: p.y });
  }
  return out;
}

export interface PitchBackground {
  container: Container;
  /** ön katman (en önde: kaldırım kenarı gölgesi) */
  front: Container;
}

export function makeBackground(app: Application, L: Layout, G: PitchGeom, colors: [number, number], soft: Texture): PitchBackground {
  const container = new Container();
  const front = new Container();
  const g = new Graphics();
  const texts = new Container();
  const r = rng(4242);
  const W = G.W;
  const H = G.H;
  // gökyüzü
  g.rect(0, 0, W, G.houseBase).fill(
    lin([
      [0, '#8FB4DE'],
      [0.45, '#C9B8DC'],
      [0.8, '#F6C99A'],
      [1, '#FFDDA0'],
    ]),
  );
  // güneş halesi (sol, alçak)
  for (let i = 10; i >= 1; i--) g.circle(W * 0.12, G.houseBase - 170, 30 + i * 16).fill({ color: 0xfff1c9, alpha: 0.05 });
  g.circle(W * 0.12, G.houseBase - 170, 30).fill({ color: 0xffd27a, alpha: 0.9 });
  // uzak cami silueti (atmosferle açılmış)
  const mx = W * 0.78;
  const mb = G.houseBase - 150;
  const far = mix(0x8a7aa0, 0xffdda0, 0.4);
  g.ellipse(mx, mb - 10, 46, 34).fill({ color: far, alpha: 0.55 });
  g.rect(mx - 60, mb - 10, 120, 40).fill({ color: far, alpha: 0.55 });
  g.rect(mx + 70, mb - 90, 8, 120).fill({ color: far, alpha: 0.55 });
  g.poly([mx + 70, mb - 90, mx + 74, mb - 112, mx + 78, mb - 90]).fill({ color: far, alpha: 0.55 });
  // evler
  const flags: [number, number] = colors;
  let x = -20;
  let i = 0;
  while (x < W + 10) {
    const w = 128 + Math.floor(r() * 50);
    const h = 190 + Math.floor(r() * 60);
    house(g, x, w, G.houseBase, h, WALLS[(i + 2) % WALLS.length] as number, r, flags, x + w / 2 < W / 2 ? 0 : 1);
    x += w + 4;
    i++;
  }
  // çamaşır ipi + formalar (iki takım renginde)
  const ly = G.houseBase - (G.vertical ? 132 : 150);
  g.moveTo(W * 0.18, ly)
    .quadraticCurveTo(W * 0.5, ly + 26, W * 0.82, ly)
    .stroke({ width: 1.6, color: 0x5a4030, alpha: 0.8 });
  for (let k = 0; k < 6; k++) {
    const t = 0.12 + k * 0.15;
    const px = W * 0.18 + W * 0.64 * t;
    const py = ly + 26 * 4 * t * (1 - t) * 0.5 + 2;
    const c = k % 2 ? flags[1] : flags[0];
    g.poly([px - 11, py, px + 11, py, px + 13, py + 6, px + 8, py + 6, px + 8, py + 22, px - 8, py + 22, px - 8, py + 6, px - 13, py + 6])
      .fill(c)
      .stroke({ width: 1.2, color: OUT, alpha: 0.6 });
    g.moveTo(px - 3, py)
      .lineTo(px, py + 4)
      .lineTo(px + 3, py)
      .stroke({ width: 1.2, color: 0xfff6e8 });
  }
  // flama dizisi (iki takım rengi dönüşümlü)
  const fy = G.houseBase - (G.vertical ? 196 : 214);
  g.moveTo(0, fy)
    .quadraticCurveTo(W * 0.5, fy + 36, W, fy)
    .stroke({ width: 1.4, color: 0x5a4030, alpha: 0.7 });
  const nf = Math.round(W / 34);
  for (let k = 0; k < nf; k++) {
    const t = (k + 0.5) / nf;
    const px = W * t;
    const py = fy + 36 * 4 * t * (1 - t) * 0.5;
    g.poly([px - 9, py, px + 9, py, px, py + 16]).fill(px < W / 2 ? flags[0] : flags[1]);
  }
  // kaldırım
  g.rect(0, G.houseBase, W, G.y0 - G.houseBase - 4).fill(0xd8c9b0);
  for (let k = 0; k < W; k += 46)
    g.moveTo(k, G.houseBase)
      .lineTo(k - 8, G.y0 - 6)
      .stroke({ width: 1, color: 0x8c7964, alpha: 0.35 });
  g.rect(0, G.y0 - 10, W, 8).fill(0xa38f78);
  g.rect(0, G.y0 - 10, W, 2).fill({ color: 0xfff1d0, alpha: 0.4 });
  // sokak (parke)
  cobbles(g, 0, G.y0 - 2, W, H, r);
  // saha zemini: hafif toz rengi (tebeşirin okunması için)
  const c00 = toScreen(G, -1.06, -0.04);
  const c10 = toScreen(G, 1.06, -0.04);
  const c11 = toScreen(G, 1.06, 1.04);
  const c01 = toScreen(G, -1.06, 1.04);
  g.poly([c00.x, c00.y, c10.x, c10.y, c11.x, c11.y, c01.x, c01.y]).fill({ color: 0xe8dcc6, alpha: 0.16 });
  // tebeşir çizgileri
  chalk(g, [...line(G, -1, 0, 1, 0), ...line(G, 1, 0, 1, 1).slice(1), ...line(G, 1, 1, -1, 1).slice(1), ...line(G, -1, 1, -1, 0).slice(1)], r, true);
  chalk(g, line(G, 0, 0, 0, 1), r);
  const circ: { x: number; y: number }[] = [];
  for (let k = 0; k <= 36; k++) {
    const a = (k / 36) * Math.PI * 2;
    const p = toScreen(G, Math.cos(a) * 0.16, 0.5 + Math.sin(a) * 0.24);
    circ.push({ x: p.x, y: p.y });
  }
  chalk(g, circ, r, true);
  const cs = toScreen(G, 0, 0.5);
  g.circle(cs.x, cs.y, 3.5).fill({ color: CHALK, alpha: 0.7 });
  for (const s of [-1, 1]) {
    chalk(
      g,
      [...line(G, s * 1, 0.2, s * 0.8, 0.2, 3), ...line(G, s * 0.8, 0.2, s * 0.8, 0.8, 8).slice(1), ...line(G, s * 0.8, 0.8, s * 1, 0.8, 3).slice(1)],
      r,
    );
    const ps = toScreen(G, s * 0.88, 0.5);
    g.circle(ps.x, ps.y, 3).fill({ color: CHALK, alpha: 0.7 });
    // kale çizgisi (çantalar arası) + taşlar
    const a = toScreen(G, s, G.goalV[0]);
    const b = toScreen(G, s, G.goalV[1]);
    g.moveTo(a.x, a.y).lineTo(b.x, b.y).stroke({ width: 4, color: CHALK, alpha: 0.75 });
    for (let k = 1; k < 5; k++) {
      const p = toScreen(G, s * 1.04, G.goalV[0] + ((G.goalV[1] - G.goalV[0]) * k) / 5);
      g.ellipse(p.x + s * 4, p.y, 6, 4).fill(0x9a8a78);
      g.ellipse(p.x + s * 3, p.y - 1, 3, 1.6).fill({ color: 0xfff1d0, alpha: 0.35 });
    }
  }
  // tebeşirle mahalle yazısı (orta çizgi yakını)
  const label = new Text({ text: 'MAHALLE KUPASI', style: { fontFamily: DISPLAY_FONT, fontSize: G.vertical ? 18 : 20, fill: '#fff8ea', letterSpacing: 3 } });
  label.anchor.set(0.5);
  label.alpha = 0.32;
  const lp = toScreen(G, 0, 1.0);
  label.position.set(lp.x, lp.y + 22);
  texts.addChild(label);
  // sokak lambası (sağ arka)
  const lx = G.vertical ? W - 44 : W * 0.5 + 360;
  g.rect(lx - 3, G.houseBase - 190, 6, 196).fill(0x3b3440);
  g.moveTo(lx, G.houseBase - 190)
    .quadraticCurveTo(lx + 20, G.houseBase - 206, lx + 30, G.houseBase - 186)
    .stroke({ width: 5, color: 0x3b3440 });
  g.roundRect(lx + 20, G.houseBase - 190, 22, 26, 6)
    .fill(0xffe2a0)
    .stroke({ width: 2, color: 0x3b3440 });
  // çay ocağı tabelası (sol arka) — mahalle öğesi
  const tx = G.vertical ? 74 : W * 0.5 - 380;
  g.roundRect(tx - 52, G.houseBase - 62, 104, 22, 8)
    .fill(0xe8504a)
    .stroke({ width: 1.6, color: OUT, alpha: 0.6 });
  const ct = new Text({ text: 'ÇAY OCAĞI', style: { fontFamily: DISPLAY_FONT, fontSize: 12, fill: '#fff6e8' } });
  ct.anchor.set(0.5);
  ct.position.set(tx, G.houseBase - 51);
  texts.addChild(ct);
  for (let k = 0; k < 4; k++) {
    const bx = tx - 30 + k * 20;
    g.poly([bx - 4, G.houseBase - 30, bx + 4, G.houseBase - 30, bx + 2.5, G.houseBase - 18, bx - 2.5, G.houseBase - 18]).fill({ color: 0xc9623f, alpha: 0.9 });
  }
  g.rect(tx - 46, G.houseBase - 18, 92, 5).fill(0x8a5a3b);

  const root = new Container();
  root.addChild(g, texts);
  const tex = app.renderer.generateTexture({ target: root, frame: new Rectangle(0, 0, W, H), resolution: 1, antialias: true });
  root.destroy({ children: true });
  container.addChild(new Sprite(tex));
  // lamba ışığı
  const glow = new Sprite(soft);
  glow.anchor.set(0.5);
  glow.blendMode = 'add';
  glow.tint = 0xffc46b;
  glow.scale.set(0.45);
  glow.alpha = 0.5;
  glow.position.set(lx + 31, G.houseBase - 170);
  container.addChild(glow);
  // ön vinyet
  const vg = new Graphics();
  vg.rect(0, H - 140, W, 140).fill(
    lin([
      [0, 'rgba(59,36,24,0)'],
      [1, 'rgba(59,36,24,0.35)'],
    ]),
  );
  front.addChild(vg);
  void L;
  return { container, front };
}
