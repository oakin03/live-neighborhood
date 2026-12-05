import { Container, FillGradient, Graphics, Rectangle, Sprite, Text, Texture, type Application } from 'pixi.js';
import type { Layout } from '../../../../web/overlay/src/layout.js';
import { DISPLAY_FONT } from '../../../../web/overlay/src/textures.js';

/**
 * Kedi Sokağı arka planı — altın saatte sıcak bir Türk mahallesi (docs/mahalle-stil.md):
 * parke taşı, cumbalı iki katlı eski evler ve saksılar, alçak taş duvar, çınar, çay ocağı (ince belli bardaklar),
 * çamaşır ipi, sokak lambası, uzakta cami silueti, yumuşak bulutlar.
 * Açılışta bir kez dokuya pişirilir. Bulutlar, çamaşırlar ve lamba ışığı ayrı sprite (low kalitede tamamen statik).
 * Süslemeler (topluluk hedefleri) ve K2 kedi evleri `props` katmanında, kedilerle derinlik sıralı.
 */

export interface Perch {
  x: number;
  y: number;
  /** hangi süslemeyle açılır (yoksa her zaman) */
  needs?: string;
  kind: 'wall' | 'sill' | 'counter' | 'prop';
}

export interface Geom {
  W: number;
  H: number;
  /** evlerin yere bastığı çizgi */
  houseBase: number;
  wall: { x0: number; x1: number; top: number; base: number };
  sidewalk: { y0: number; y1: number };
  /** zemin şeritleri (arka → ön) */
  lanes: number[];
  /** şerit ölçeği (arka → ön) */
  laneScale: [number, number];
  xMin: number;
  xMax: number;
  perches: Perch[];
  /** sahne ön-orta (reis) */
  front: { x: number; y: number };
  /** K2 evleri dizisi */
  houses: { x0: number; step: number; y: number; max: number };
  /** süsleme yerleri */
  spots: Record<string, { x: number; y: number }>;
  /** mama yağmurunda kedilerin toplandığı alan */
  feast: { x0: number; x1: number };
  lamp: { x: number; top: number };
  cay: { x: number; y: number };
  sun: { x: number; y: number };
  /** K4 park alanı */
  park: { cx: number; y: number; w: number };
}

export function streetGeom(L: Layout): Geom {
  const W = L.width;
  const H = L.height;
  if (L.orientation === 'horizontal') {
    return {
      W,
      H,
      houseBase: 430,
      wall: { x0: 250, x1: 760, top: 402, base: 446 },
      sidewalk: { y0: 430, y1: 470 },
      lanes: [484, 516, 548, 580, 612, 644, 676],
      laneScale: [0.74, 0.92],
      xMin: 30,
      xMax: W - 30,
      perches: [
        ...[285, 340, 395, 450, 505, 560, 615, 670, 725].map((x) => ({ x, y: 402, kind: 'wall' as const })),
        { x: 545, y: 296, kind: 'sill' },
        { x: 640, y: 296, kind: 'sill' },
        { x: 905, y: 300, kind: 'sill' },
        { x: 1150, y: 388, kind: 'counter' },
        { x: 852, y: 452, kind: 'prop', needs: 'minder' },
        { x: 1222, y: 404, kind: 'prop', needs: 'agac' },
        { x: 1206, y: 330, kind: 'prop', needs: 'agac' },
        { x: 262, y: 396, kind: 'prop', needs: 'sepet' },
        { x: 746, y: 396, kind: 'prop', needs: 'sepet' },
        { x: 70, y: 600, kind: 'prop', needs: 'park' },
      ],
      front: { x: W * 0.5, y: 650 },
      houses: { x0: 300, step: 70, y: 462, max: 10 },
      spots: {
        su: { x: 800, y: 462 },
        mama: { x: 200, y: 466 },
        evler: { x: 150, y: 430 },
        agac: { x: 1215, y: 470 },
        minder: { x: 852, y: 462 },
        park: { x: 70, y: 660 },
        sepet: { x: 0, y: 0 },
      },
      feast: { x0: 260, x1: 1020 },
      lamp: { x: 850, top: 210 },
      cay: { x: 1150, y: 430 },
      sun: { x: 150, y: 230 },
      park: { cx: W * 0.5, y: 640, w: 760 },
    };
  }
  return {
    W,
    H,
    houseBase: 722,
    wall: { x0: 150, x1: 470, top: 690, base: 740 },
    sidewalk: { y0: 722, y1: 772 },
    lanes: [798, 842, 886, 930, 974, 1018],
    laneScale: [0.84, 1.06],
    xMin: 26,
    xMax: W - 26,
    perches: [
      ...[180, 230, 280, 330, 380, 430].map((x) => ({ x, y: 690, kind: 'wall' as const })),
      { x: 330, y: 556, kind: 'sill' },
      { x: 415, y: 556, kind: 'sill' },
      { x: 600, y: 566, kind: 'sill' },
      { x: 655, y: 668, kind: 'counter' },
      { x: 505, y: 762, kind: 'prop', needs: 'minder' },
      { x: 678, y: 718, kind: 'prop', needs: 'agac' },
      { x: 664, y: 640, kind: 'prop', needs: 'agac' },
      { x: 162, y: 684, kind: 'prop', needs: 'sepet' },
      { x: 458, y: 684, kind: 'prop', needs: 'sepet' },
      { x: 70, y: 930, kind: 'prop', needs: 'park' },
    ],
    front: { x: W * 0.5, y: 930 },
    houses: { x0: 196, step: 74, y: 768, max: 6 },
    spots: {
      su: { x: 545, y: 766 },
      mama: { x: 120, y: 772 },
      evler: { x: 62, y: 735 },
      agac: { x: 672, y: 790 },
      minder: { x: 505, y: 772 },
      park: { x: 70, y: 990 },
      sepet: { x: 0, y: 0 },
    },
    feast: { x0: 90, x1: W - 90 },
    lamp: { x: 505, top: 520 },
    cay: { x: 640, y: 722 },
    sun: { x: 110, y: 380 },
    park: { cx: L.safe.cx, y: 960, w: 600 },
  };
}

// ---------------------------------------------------------------- yardımcılar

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
const SOFT = { width: 1.4, color: 0x5a4030, alpha: 0.5 };
const SHADE = 0x6b4a7a;
const WALLS = [0xf3e3c3, 0xe8a593, 0xa8d5c2, 0xf5d58a, 0x9cc7e0, 0xc9b3d9];
const FLOWERS = [0xe8504a, 0xff8fb1, 0xfff6e8, 0xf2b630];

function pot(g: Graphics, x: number, y: number, r: () => number, big = 1): void {
  g.poly([x - 6 * big, y - 8 * big, x + 6 * big, y - 8 * big, x + 4.5 * big, y, x - 4.5 * big, y]).fill(0xc9623f).stroke(SOFT);
  for (let i = 0; i < 4; i++) g.circle(x + (r() - 0.5) * 9 * big, y - 11 * big - r() * 4 * big, 3.6 * big).fill(i % 2 ? 0x5e9b5a : 0x467f47);
  for (let i = 0; i < 3; i++) g.circle(x + (r() - 0.5) * 9 * big, y - 13 * big - r() * 4 * big, 2.2 * big).fill(FLOWERS[Math.floor(r() * 4)] as number);
}

function windowAt(g: Graphics, x: number, y: number, w: number, h: number, lit: boolean, shutters = true): void {
  g.rect(x - 2, y - 2, w + 4, h + 4).fill(0xfff6e8);
  g.rect(x, y, w, h).fill(lit ? 0xffd88a : 0x6f5a6e);
  g.rect(x, y, w, h * 0.45).fill({ color: 0xffffff, alpha: lit ? 0.25 : 0.12 });
  g.rect(x + w / 2 - 1, y, 2, h).fill(0xfff6e8);
  g.rect(x, y + h * 0.45, w, 2).fill(0xfff6e8);
  g.rect(x - 4, y + h + 1, w + 8, 4).fill(0xd8c7a8).stroke(SOFT);
  if (shutters) {
    g.rect(x - 10, y - 1, 8, h + 2).fill(0x5e9b5a).stroke(SOFT);
    g.rect(x + w + 2, y - 1, 8, h + 2).fill(0x5e9b5a).stroke(SOFT);
    for (let i = 1; i < 5; i++) {
      g.rect(x - 9, y + (h * i) / 5, 6, 1).fill({ color: 0x2f5e35, alpha: 0.6 });
      g.rect(x + w + 3, y + (h * i) / 5, 6, 1).fill({ color: 0x2f5e35, alpha: 0.6 });
    }
  }
}

interface HouseOut {
  sills: { x: number; y: number }[];
}

/** İki katlı eski Türk evi: taş zemin kat, sıvalı üst kat, ahşap cumba, kiremit çatı. */
function house(g: Graphics, x: number, base: number, w: number, h: number, wall: number, r: () => number, o: { cumba: boolean; door: boolean; pots: boolean }): HouseOut {
  const sills: { x: number; y: number }[] = [];
  const gf = h * 0.42; // zemin kat
  const top = base - h;
  // zemin kat taş
  g.rect(x, base - gf, w, gf).fill(0xd9c9ad).stroke(SOFT);
  for (let yy = base - gf + 6; yy < base - 2; yy += 11)
    for (let xx = x + ((yy / 11) % 2 ? 0 : 9); xx < x + w - 4; xx += 18) g.roundRect(xx + 1, yy, 15, 8, 2).fill({ color: r() < 0.5 ? 0xc8b79d : 0xe6d8bf, alpha: 0.9 });
  // üst kat sıva
  g.rect(x - 4, top, w + 8, h - gf).fill(wall).stroke(SOFT);
  g.rect(x - 4, base - gf - 5, w + 8, 6).fill(0x8a5a3b);
  // ahşap kirişler
  for (let i = 0; i <= 3; i++) g.rect(x - 4 + ((w + 8) * i) / 3 - 1.5, top, 3, h - gf).fill({ color: 0x8a5a3b, alpha: 0.5 });
  // gölgeli sağ kenar (ışık soldan)
  g.rect(x + w - w * 0.12, top, w * 0.12 + 4, h).fill({ color: SHADE, alpha: 0.14 });
  // çatı (geniş saçaklı)
  const eave = 16;
  g.poly([x - eave, top + 2, x + w + eave, top + 2, x + w - 8, top - 30, x + 8, top - 30]).fill(0xc9623f).stroke(SOFT);
  for (let i = 0; i < 4; i++) g.rect(x - eave + 4, top - 4 - i * 7, w + eave * 2 - 8 - i * 6, 1.5).fill({ color: 0xa84d33, alpha: 0.8 });
  g.rect(x - eave, top, w + eave * 2, 4).fill(0x8a5a3b);
  g.poly([x - eave, top + 4, x + w + eave, top + 4, x + w + eave - 6, top + 12, x - eave + 6, top + 12]).fill({ color: SHADE, alpha: 0.18 });
  // baca
  g.rect(x + w * 0.7, top - 44, 12, 22).fill(0xa84d33).stroke(SOFT);
  // üst kat pencereleri / cumba
  const uy = top + 22;
  const uh = h - gf - 46;
  if (o.cumba) {
    const cw = w * 0.56;
    const cx = x + (w - cw) / 2;
    g.poly([cx - 6, uy + uh + 14, cx + cw + 6, uy + uh + 14, cx + cw - 4, uy + uh + 30, cx + 4, uy + uh + 30]).fill(0x8a5a3b).stroke(SOFT); // destek
    for (let i = 0; i < 3; i++) g.moveTo(cx + 8 + i * ((cw - 16) / 2), uy + uh + 30).lineTo(cx + 2 + i * ((cw - 4) / 2), uy + uh + 44).stroke({ width: 3, color: 0x5a3a26 });
    g.rect(cx - 6, uy - 10, cw + 12, uh + 24).fill(0xb07a4f).stroke(SOFT);
    g.rect(cx - 10, uy - 16, cw + 20, 7).fill(0x8a5a3b);
    const n = 3;
    const ww = (cw - 8 * (n + 1)) / n;
    for (let i = 0; i < n; i++) windowAt(g, cx + 8 + i * (ww + 8), uy, ww, uh - 2, r() < 0.4, false);
    g.rect(cx - 6, uy + uh + 8, cw + 12, 6).fill(0x5a3a26);
    sills.push({ x: cx + cw * 0.3, y: uy + uh + 8 }, { x: cx + cw * 0.75, y: uy + uh + 8 });
  } else {
    const n = Math.max(1, Math.round(w / 90));
    for (let i = 0; i < n; i++) {
      const wx = x + (w / n) * (i + 0.5) - 14;
      windowAt(g, wx, uy, 28, uh - 6, r() < 0.4);
      sills.push({ x: wx + 14, y: uy + uh - 1 });
    }
  }
  // zemin kat kapı + pencere
  if (o.door) {
    const dx = x + w * 0.18;
    const dw = 30;
    g.roundRect(dx - 3, base - 56, dw + 6, 56, 14).fill(0xd8c7a8);
    g.roundRect(dx, base - 53, dw, 53, 12).fill(0x7a4a2e).stroke(SOFT);
    g.rect(dx + dw / 2 - 0.8, base - 50, 1.6, 50).fill({ color: 0x3b2418, alpha: 0.5 });
    g.circle(dx + dw - 6, base - 26, 1.8).fill(0xf2b630);
    g.rect(dx - 6, base - 4, dw + 12, 4).fill(0xb9a48c);
    const wx = x + w * 0.62;
    windowAt(g, wx, base - gf + 16, 30, gf - 40, false);
    if (o.pots) pot(g, wx + 15, base - 20, r);
  }
  if (o.pots) for (const s of sills.slice(0, 1)) pot(g, s.x - 18, s.y, r, 0.8);
  return { sills };
}

function cinar(g: Graphics, x: number, base: number, h: number, r: () => number): void {
  // gövde
  g.poly([x - 18, base, x + 18, base, x + 10, base - h * 0.45, x + 6, base - h * 0.6, x - 4, base - h * 0.6, x - 10, base - h * 0.45]).fill(0x8b6e55).stroke(SOFT);
  for (let i = 0; i < 6; i++) g.ellipse(x + (r() - 0.5) * 18, base - r() * h * 0.5, 4 + r() * 3, 3 + r() * 3).fill({ color: r() < 0.5 ? 0xc8b79d : 0x6d5644, alpha: 0.7 });
  g.moveTo(x, base - h * 0.5).quadraticCurveTo(x + 30, base - h * 0.65, x + 60, base - h * 0.72).stroke({ width: 8, color: 0x8b6e55 });
  g.moveTo(x - 2, base - h * 0.55).quadraticCurveTo(x - 20, base - h * 0.7, x - 30, base - h * 0.8).stroke({ width: 7, color: 0x8b6e55 });
  // taç: koyu → açık, sol üstte güneş parlaması
  const cx = x + 20;
  const cy = base - h * 0.8;
  const R = h * 0.36;
  for (let i = 0; i < 22; i++) {
    const a = r() * Math.PI * 2;
    const d = r() * R;
    g.circle(cx + Math.cos(a) * d * 1.2, cy + Math.sin(a) * d * 0.8, R * (0.28 + r() * 0.2)).fill(0x2f5e35);
  }
  for (let i = 0; i < 18; i++) {
    const a = r() * Math.PI * 2;
    const d = r() * R * 0.85;
    g.circle(cx + Math.cos(a) * d * 1.15 - 6, cy + Math.sin(a) * d * 0.75 - 6, R * (0.22 + r() * 0.16)).fill(0x467f47);
  }
  for (let i = 0; i < 14; i++) {
    const a = Math.PI + r() * Math.PI * 0.9;
    const d = R * (0.4 + r() * 0.5);
    g.circle(cx + Math.cos(a) * d - 8, cy + Math.sin(a) * d * 0.7 - 4, R * (0.12 + r() * 0.1)).fill(0x5e9b5a);
  }
  for (let i = 0; i < 10; i++) g.circle(cx - R * 0.5 + r() * R * 0.6, cy - R * 0.5 + r() * R * 0.4, 4 + r() * 5).fill({ color: 0xffd27a, alpha: 0.28 });
}

function mosque(g: Graphics, x: number, base: number, s: number): void {
  const c = { color: 0xc7a7c0, alpha: 0.85 };
  g.rect(x - 60 * s, base - 30 * s, 120 * s, 30 * s).fill(c);
  g.ellipse(x, base - 30 * s, 42 * s, 38 * s).fill(c);
  g.rect(x - 1 * s, base - 80 * s, 2 * s, 14 * s).fill(c);
  g.ellipse(x - 50 * s, base - 30 * s, 18 * s, 16 * s).fill(c);
  g.ellipse(x + 50 * s, base - 30 * s, 18 * s, 16 * s).fill(c);
  for (const mx of [x - 88 * s, x + 88 * s]) {
    g.rect(mx - 4 * s, base - 120 * s, 8 * s, 120 * s).fill(c);
    g.rect(mx - 6 * s, base - 86 * s, 12 * s, 4 * s).fill(c);
    g.poly([mx - 4 * s, base - 120 * s, mx + 4 * s, base - 120 * s, mx, base - 146 * s]).fill(c);
  }
  // güneş tarafında hafif parlama
  g.ellipse(x - 14 * s, base - 50 * s, 16 * s, 10 * s).fill({ color: 0xffe9c8, alpha: 0.3 });
}

function cayOcagi(g: Graphics, x: number, base: number, s: number, r: () => number): Text[] {
  // kulübe
  const w = 150 * s;
  const h = 96 * s;
  const x0 = x - w / 2;
  g.rect(x0, base - h, w, h).fill(0xb07a4f).stroke(SOFT);
  for (let i = 1; i < 6; i++) g.rect(x0, base - h + (h * i) / 6, w, 1.5).fill({ color: 0x8a5a3b, alpha: 0.6 });
  g.rect(x0 + w - 18 * s, base - h, 18 * s, h).fill({ color: SHADE, alpha: 0.14 });
  // tente (kırmızı-beyaz çizgili)
  const ty = base - h - 6 * s;
  for (let i = 0; i < 8; i++) {
    const a = x0 - 10 * s + ((w + 20 * s) * i) / 8;
    g.poly([a, ty - 22 * s, a + (w + 20 * s) / 8, ty - 22 * s, a + (w + 20 * s) / 8 + 3 * s, ty, a + 3 * s, ty]).fill(i % 2 ? 0xfff6e8 : 0xe8504a);
    g.circle(a + (w + 20 * s) / 16 + 3 * s, ty + 1, (w + 20 * s) / 16).fill(i % 2 ? 0xfff6e8 : 0xe8504a);
  }
  g.rect(x0 - 12 * s, ty - 26 * s, w + 24 * s, 5 * s).fill(0x8a5a3b);
  // tezgâh
  const cy = base - 44 * s;
  g.rect(x0 - 6 * s, cy, w + 12 * s, 7 * s).fill(0x8a5a3b).stroke(SOFT);
  // raf + ince belli bardaklar
  const shelfY = base - h + 30 * s;
  g.rect(x0 + 10 * s, shelfY, w - 20 * s, 3 * s).fill(0x5a3a26);
  for (let i = 0; i < 7; i++) {
    const gx = x0 + 22 * s + i * ((w - 44 * s) / 6);
    tea(g, gx, shelfY, s * 0.95);
  }
  // tezgâhta çaydanlık + tabaklı bardaklar
  const kx = x0 + 32 * s;
  g.ellipse(kx, cy - 12 * s, 14 * s, 11 * s).fill(0xd8d2cc).stroke({ width: 1.4, color: OUT, alpha: 0.6 });
  g.ellipse(kx, cy - 27 * s, 9 * s, 7 * s).fill(0xe8504a).stroke({ width: 1.2, color: OUT, alpha: 0.6 });
  g.rect(kx - 1.5 * s, cy - 36 * s, 3 * s, 3 * s).fill(OUT);
  g.moveTo(kx + 13 * s, cy - 14 * s).lineTo(kx + 21 * s, cy - 20 * s).stroke({ width: 3 * s, color: 0xd8d2cc });
  for (let i = 0; i < 3; i++) {
    const gx = x0 + 70 * s + i * 20 * s;
    g.ellipse(gx, cy - 1, 7 * s, 2 * s).fill(0xfff6e8);
    tea(g, gx, cy - 1, s * 1.05);
  }
  // tabureler
  for (const dx of [-0.38, 0.38]) {
    const sx = x + dx * w;
    g.rect(sx - 12 * s, base + 4 * s, 24 * s, 5 * s).fill(0x5e9b5a).stroke(SOFT);
    g.rect(sx - 10 * s, base + 9 * s, 3 * s, 14 * s).fill(0x2f5e35);
    g.rect(sx + 7 * s, base + 9 * s, 3 * s, 14 * s).fill(0x2f5e35);
  }
  // tabela
  g.roundRect(x - 34 * s, ty - 50 * s, 68 * s, 24 * s, 6 * s).fill(0xfff6e8).stroke({ width: 2, color: 0x8a5a3b });
  const t = new Text({ text: 'ÇAY OCAĞI', style: { fontFamily: DISPLAY_FONT, fontSize: Math.round(13 * s), fill: '#c9623f' } });
  t.anchor.set(0.5);
  t.position.set(x, ty - 38 * s);
  void r;
  return [t];
}

function tea(g: Graphics, x: number, base: number, s: number): void {
  // ince belli bardak
  g.poly([x - 4 * s, base - 13 * s, x + 4 * s, base - 13 * s, x + 2 * s, base - 7 * s, x + 4 * s, base, x - 4 * s, base, x - 2 * s, base - 7 * s]).fill({ color: 0xfff6e8, alpha: 0.85 });
  g.poly([x - 3.3 * s, base - 10.5 * s, x + 3.3 * s, base - 10.5 * s, x + 1.6 * s, base - 7 * s, x + 3.3 * s, base - 1 * s, x - 3.3 * s, base - 1 * s, x - 1.6 * s, base - 7 * s]).fill(0xb8321e);
  g.rect(x - 2.5 * s, base - 10 * s, 1.2 * s, 7 * s).fill({ color: 0xffffff, alpha: 0.4 });
}

function lampPost(g: Graphics, x: number, top: number, base: number): void {
  g.rect(x - 8, base - 6, 16, 6).fill(0x2e2a33);
  g.rect(x - 3, top + 30, 6, base - top - 30).fill(0x2e2a33);
  g.rect(x - 5, top + 60, 10, 4).fill(0x2e2a33);
  g.moveTo(x, top + 34).quadraticCurveTo(x + 2, top + 10, x + 22, top + 12).stroke({ width: 4, color: 0x2e2a33 });
  // fener
  const lx = x + 24;
  const ly = top + 14;
  g.poly([lx - 10, ly, lx + 10, ly, lx + 7, ly + 22, lx - 7, ly + 22]).fill(0xffe2a0).stroke({ width: 2.5, color: 0x2e2a33 });
  g.poly([lx - 13, ly, lx + 13, ly, lx, ly - 9]).fill(0x2e2a33);
  g.rect(lx - 8, ly + 22, 16, 3).fill(0x2e2a33);
}

function cobbles(g: Graphics, y0: number, y1: number, W: number, r: () => number): void {
  g.rect(0, y0, W, y1 - y0).fill(lin([
    [0, '#b9a48c'],
    [1, '#a38f78'],
  ]));
  let y = y0 + 3;
  let row = 0;
  while (y < y1) {
    const d = (y - y0) / (y1 - y0);
    const h = 7 + d * 11;
    const w = 14 + d * 22;
    for (let x = (row % 2) * (w / 2) - w; x < W + w; x += w + 2) {
      const c = [0xc8b79d, 0xbcaa90, 0xd2c3a8, 0xb3a088][Math.floor(r() * 4)] as number;
      g.roundRect(x + 1, y, w - 2, h - 2, h * 0.4).fill(c);
      g.roundRect(x + 2, y + 1, w * 0.5, h * 0.3, h * 0.2).fill({ color: 0xfff1d0, alpha: 0.22 });
    }
    y += h + 1;
    row++;
  }
  // derzler (hafif koyu)
  g.rect(0, y0, W, y1 - y0).fill({ color: 0x8c7964, alpha: 0.08 });
}

// ---------------------------------------------------------------- arka plan

export interface Background {
  container: Container;
  front: Container;
  update(now: number, animate: boolean): void;
  celebrate(): void;
}

function drawStreet(g: Graphics, L: Layout, G: Geom, texts: Container): { laundry: { x0: number; y0: number; x1: number; y1: number } } {
  const W = G.W;
  const H = G.H;
  const r = rng(7311);
  const vert = L.orientation === 'vertical';
  const hb = G.houseBase;
  // gökyüzü
  g.rect(0, 0, W, hb).fill(lin([
    [0, '#8fb4de'],
    [0.35, '#c9b8dc'],
    [0.7, '#f6c99a'],
    [1, '#ffdda0'],
  ]));
  // güneş halesi (sol alçak)
  for (let i = 12; i >= 1; i--) g.circle(G.sun.x, G.sun.y, 18 + i * 16).fill({ color: 0xffe2a8, alpha: 0.05 });
  g.circle(G.sun.x, G.sun.y, 26).fill(0xfff1c9);
  // uzak cami
  const roofline = vert ? hb - 330 : hb - 230;
  mosque(g, vert ? W * 0.66 : W * 0.6, roofline + 26, vert ? 0.85 : 0.75);
  // uzak çatılar silueti
  for (let x = -20; x < W; x += 40 + r() * 30) {
    const h = 20 + r() * 30;
    g.rect(x, roofline + 20 - h, 40 + r() * 20, h + 60).fill({ color: 0xd7aeb0, alpha: 0.75 });
    g.poly([x - 6, roofline + 20 - h, x + 52, roofline + 20 - h, x + 40, roofline + 6 - h, x + 6, roofline + 6 - h]).fill({ color: 0xc99598, alpha: 0.75 });
  }
  // evler
  const houses = vert
    ? [
        { x: -30, w: 230, h: 300, wall: WALLS[0], cumba: false, door: true },
        { x: 230, w: 250, h: 340, wall: WALLS[1], cumba: true, door: true },
        { x: 500, w: 240, h: 300, wall: WALLS[2], cumba: true, door: false },
      ]
    : [
        { x: -40, w: 210, h: 230, wall: WALLS[3], cumba: false, door: true },
        { x: 190, w: 230, h: 260, wall: WALLS[0], cumba: false, door: true },
        { x: 440, w: 280, h: 280, wall: WALLS[1], cumba: true, door: true },
        { x: 740, w: 240, h: 250, wall: WALLS[2], cumba: true, door: false },
        { x: 1000, w: 300, h: 230, wall: WALLS[4], cumba: false, door: false },
      ];
  for (const h of houses) house(g, h.x, hb, h.w, h.h, h.wall as number, r, { cumba: h.cumba, door: h.door, pots: true });
  // çamaşır ipi noktası (iki ev arası üst kat)
  const laundry = vert ? { x0: 200, y0: hb - 260, x1: 520, y1: hb - 250 } : { x0: 690, y0: hb - 200, x1: 990, y1: hb - 190 };
  // kaldırım
  g.rect(0, G.sidewalk.y0, W, G.sidewalk.y1 - G.sidewalk.y0).fill(0xd9c9ad);
  for (let x = 0; x < W; x += 46) g.rect(x, G.sidewalk.y0, 1.5, G.sidewalk.y1 - G.sidewalk.y0).fill({ color: 0x8c7964, alpha: 0.35 });
  g.rect(0, G.sidewalk.y1 - 6, W, 6).fill(0xb9a48c);
  g.rect(0, G.sidewalk.y1, W, 3).fill({ color: 0x8c7964, alpha: 0.5 });
  // parke
  cobbles(g, G.sidewalk.y1 + 3, H, W, r);
  // evlerin yere gölgesi
  g.rect(0, G.sidewalk.y0, W, 8).fill({ color: SHADE, alpha: 0.14 });
  // alçak taş duvar
  const wl = G.wall;
  g.rect(wl.x0, wl.top + 6, wl.x1 - wl.x0, wl.base - wl.top - 6).fill(0xc8b79d).stroke(SOFT);
  for (let yy = wl.top + 8; yy < wl.base - 4; yy += 12)
    for (let xx = wl.x0 + ((yy / 12) % 2 ? 2 : 14); xx < wl.x1 - 8; xx += 24) g.roundRect(xx, yy, 21, 10, 3).fill(r() < 0.5 ? 0xd9c9ad : 0xb9a48c);
  g.roundRect(wl.x0 - 6, wl.top, wl.x1 - wl.x0 + 12, 9, 3).fill(0xe6d8bf).stroke(SOFT);
  g.rect(wl.x0 - 6, wl.top + 1, wl.x1 - wl.x0 + 12, 2).fill({ color: 0xfff1d0, alpha: 0.6 });
  g.poly([wl.x1 + 6, wl.top + 4, wl.x1 + 30, wl.base + 6, wl.x1 + 6, wl.base]).fill({ color: SHADE, alpha: 0.12 });
  for (let i = 0; i < 4; i++) pot(g, wl.x0 + 30 + i * ((wl.x1 - wl.x0 - 60) / 3), wl.base + 10, r, 0.9);
  // çınar (solda)
  const cx = vert ? 66 : 110;
  cinar(g, cx, G.sidewalk.y1 + 4, vert ? 420 : 330, r);
  // çay ocağı (sağda)
  const ts = cayOcagi(g, G.cay.x, G.cay.y, vert ? 0.82 : 1, r);
  for (const t of ts) texts.addChild(t);
  // sokak lambası
  lampPost(g, G.lamp.x, G.lamp.top, G.sidewalk.y1 - 2);
  // uzun altın saat gölgeleri (sağa doğru)
  g.poly([G.lamp.x + 4, G.sidewalk.y1, G.lamp.x + 90, G.sidewalk.y1 + 40, G.lamp.x + 96, G.sidewalk.y1 + 34, G.lamp.x + 6, G.sidewalk.y1 - 4]).fill({ color: SHADE, alpha: 0.12 });
  g.ellipse(cx + 60, G.sidewalk.y1 + 26, 90, 14).fill({ color: SHADE, alpha: 0.12 });
  // soldan sıcak ışık + üstte hafif ışın
  g.rect(0, 0, W, H).fill(lin([
    [0, 'rgba(255,214,150,0.16)'],
    [0.5, 'rgba(255,214,150,0.0)'],
    [1, 'rgba(107,74,122,0.08)'],
  ], false));
  return { laundry };
}

function cloud(app: Application, w: number): Texture {
  const g = new Graphics();
  const r = rng(Math.round(w));
  for (let i = 0; i < 7; i++) g.circle(-w / 2 + (w * i) / 6, (r() - 0.5) * 8, 14 + r() * 12).fill({ color: 0xfff6ec, alpha: 0.9 });
  g.ellipse(0, 10, w * 0.62, 10).fill({ color: 0xfff6ec, alpha: 0.9 });
  g.ellipse(4, 14, w * 0.6, 6).fill({ color: 0xf2b8a8, alpha: 0.35 });
  const c = new Container();
  c.addChild(g);
  g.position.set(w * 0.75, 40);
  const t = app.renderer.generateTexture({ target: c, frame: new Rectangle(0, 0, w * 1.5, 70), resolution: 1, antialias: true });
  c.destroy({ children: true });
  return t;
}

function laundryTex(app: Application, len: number, sag: number): Texture {
  const g = new Graphics();
  g.moveTo(0, 6).quadraticCurveTo(len / 2, 6 + sag * 2, len, 6).stroke({ width: 1.5, color: 0x5a4030 });
  const items = [
    { w: 26, h: 30, c: 0xe8504a, k: 'shirt' },
    { w: 12, h: 18, c: 0x3f8fd9, k: 'sock' },
    { w: 34, h: 26, c: 0xfff6e8, k: 'towel' },
    { w: 24, h: 28, c: 0xf2b630, k: 'shirt' },
    { w: 12, h: 18, c: 0xff8fb1, k: 'sock' },
    { w: 30, h: 24, c: 0xa8d5c2, k: 'towel' },
  ];
  let x = 24;
  for (const it of items) {
    const t = x / len;
    const y = 6 + sag * 2 * 2 * t * (1 - t);
    if (it.k === 'shirt') {
      g.poly([x, y, x + it.w, y, x + it.w + 6, y + 8, x + it.w - 3, y + 11, x + it.w - 3, y + it.h, x + 3, y + it.h, x + 3, y + 11, x - 6, y + 8]).fill(it.c).stroke({ width: 1.4, color: OUT, alpha: 0.6 });
    } else if (it.k === 'sock') {
      g.poly([x, y, x + it.w, y, x + it.w, y + it.h - 5, x + it.w + 6, y + it.h, x + it.w + 4, y + it.h + 4, x - 1, y + it.h + 1]).fill(it.c).stroke({ width: 1.4, color: OUT, alpha: 0.6 });
    } else {
      g.rect(x, y, it.w, it.h).fill(it.c).stroke({ width: 1.4, color: OUT, alpha: 0.6 });
      g.rect(x, y + it.h - 6, it.w, 3).fill({ color: 0xe8504a, alpha: 0.6 });
    }
    g.rect(x + 2, y - 3, 3, 6).fill(0xb07a4f);
    g.rect(x + it.w - 5, y - 3, 3, 6).fill(0xb07a4f);
    x += it.w + 20;
    if (x > len - 30) break;
  }
  const c = new Container();
  c.addChild(g);
  const t = app.renderer.generateTexture({ target: c, frame: new Rectangle(0, 0, len, sag * 2 + 50), resolution: 1.5, antialias: true });
  c.destroy({ children: true });
  return t;
}

export async function makeBackground(app: Application, L: Layout, G: Geom, soft: Texture): Promise<Background> {
  const container = new Container();
  const front = new Container();
  const g = new Graphics();
  const texts = new Container();
  const { laundry } = drawStreet(g, L, G, texts);
  const root = new Container();
  root.addChild(g, texts);
  const tex = app.renderer.generateTexture({ target: root, frame: new Rectangle(0, 0, G.W, G.H), resolution: 1, antialias: true });
  root.destroy({ children: true });
  container.addChild(new Sprite(tex));

  // bulutlar (medium/high'da yavaşça kayar)
  const clouds: { s: Sprite; v: number }[] = [];
  const cr = rng(99);
  for (let i = 0; i < 4; i++) {
    const s = new Sprite(cloud(app, 90 + cr() * 80));
    s.anchor.set(0.5);
    s.position.set(cr() * G.W, G.houseBase * (0.08 + cr() * 0.32));
    s.alpha = 0.75;
    container.addChildAt(s, 1);
    clouds.push({ s, v: 3 + cr() * 5 });
  }
  // çamaşır ipi (hafif sallanır)
  const len = laundry.x1 - laundry.x0;
  const ls = new Sprite(laundryTex(app, len, 18));
  ls.position.set(laundry.x0, laundry.y0);
  container.addChild(ls);
  // lamba ışığı
  const glow = new Sprite(soft);
  glow.anchor.set(0.5);
  glow.blendMode = 'add';
  glow.tint = 0xffc46b;
  glow.scale.set(0.55);
  glow.alpha = 0.55;
  glow.position.set(G.lamp.x + 24, G.lamp.top + 26);
  container.addChild(glow);
  // ön vinyet (yumuşak)
  const vg = new Graphics();
  vg.rect(0, G.H - 120, G.W, 120).fill(lin([
    [0, 'rgba(59,36,24,0)'],
    [1, 'rgba(59,36,24,0.28)'],
  ]));
  front.addChild(vg);

  let party = 0;
  return {
    container,
    front,
    update(now: number, animate: boolean) {
      if (!animate) return;
      const dt = 1 / 30;
      for (const c of clouds) {
        c.s.x += c.v * dt;
        if (c.s.x > G.W + 140) c.s.x = -140;
      }
      ls.skew.x = Math.sin(now / 1400) * 0.025;
      glow.alpha = 0.5 + Math.sin(now / 900) * 0.06 + (now < party ? Math.abs(Math.sin(now / 120)) * 0.3 : 0);
    },
    celebrate() {
      party = Date.now() + 5000;
    },
  };
}

// ---------------------------------------------------------------- süslemeler (props)

export interface PropTex {
  su: Texture;
  mama: Texture;
  evler: Texture;
  agac: Texture;
  minder: Texture;
  park: Texture;
  sepet: Texture;
  fener: Texture;
  mural: Texture;
  cicek: Texture;
  houses: Texture[];
  bigPark: Texture;
}

function bakeG(app: Application, w: number, h: number, ox: number, oy: number, fn: (g: Graphics) => void, res = 1.5): Texture {
  const g = new Graphics();
  fn(g);
  g.position.set(ox, oy);
  const c = new Container();
  c.addChild(g);
  const t = app.renderer.generateTexture({ target: c, frame: new Rectangle(0, 0, w, h), resolution: res, antialias: true });
  c.destroy({ children: true });
  return new Texture({ source: t.source, frame: new Rectangle(0, 0, w, h), defaultAnchor: { x: ox / w, y: oy / h } });
}

const LINE = { width: 2, color: OUT, join: 'round' as const };

/** kedi evi (K2 ve süsleme) — orijin: taban ortası */
function catHouse(g: Graphics, wall: number, roof: number): void {
  g.ellipse(0, 0, 30, 5).fill({ color: 0x3b2418, alpha: 0.2 });
  g.rect(-24, -38, 48, 38).fill(wall).stroke(LINE);
  g.poly([-30, -36, 0, -60, 30, -36]).fill(roof).stroke(LINE);
  g.rect(-24, -38, 48, 4).fill({ color: SHADE, alpha: 0.2 });
  g.roundRect(-11, -26, 22, 26, 11).fill(0x3b2418);
  g.roundRect(-9, -24, 18, 24, 9).fill(0x5a3a26);
  // tabela (nick buraya BitmapText ile)
  g.roundRect(-20, -55, 40, 12, 4).fill(0xfff6e8).stroke({ width: 1.5, color: OUT });
  g.rect(-24, -12, 6, 12).fill({ color: 0xfff1d0, alpha: 0.25 });
}

export function makeProps(app: Application, vert: boolean): PropTex {
  const s = vert ? 1 : 0.85;
  const parkW = vert ? 560 : 700;
  return {
    su: bakeG(app, 44, 22, 22, 16, (g) => {
      g.ellipse(0, 2, 20, 5).fill({ color: 0x3b2418, alpha: 0.2 });
      g.poly([-17, -6, 17, -6, 13, 3, -13, 3]).fill(0x3f8fd9).stroke(LINE);
      g.ellipse(0, -6, 16, 4).fill(0x9cd3f5).stroke({ width: 1.6, color: OUT });
      g.ellipse(-4, -7, 6, 1.4).fill({ color: 0xffffff, alpha: 0.7 });
    }),
    mama: bakeG(app, 90, 26, 45, 18, (g) => {
      for (const dx of [-22, 22]) {
        g.ellipse(dx, 3, 21, 5).fill({ color: 0x3b2418, alpha: 0.2 });
        g.poly([dx - 18, -7, dx + 18, -7, dx + 13, 3, dx - 13, 3]).fill(dx < 0 ? 0xe8504a : 0xf2b630).stroke(LINE);
        g.ellipse(dx, -7, 17, 4.5).fill(0x9a5426);
        for (let i = 0; i < 7; i++) g.circle(dx - 10 + i * 3.3, -8 + (i % 2), 1.8).fill(0xd48a45);
      }
      g.roundRect(-8, -18, 16, 8, 3).fill(0xfff6e8).stroke({ width: 1.2, color: OUT });
    }),
    evler: bakeG(app, 130, 150, 65, 146, (g) => {
      // üç katlı raf: kedi evleri sırası
      g.rect(-60, -140, 6, 140).fill(0x8a5a3b).stroke(LINE);
      g.rect(54, -140, 6, 140).fill(0x8a5a3b).stroke(LINE);
      const cols = [0xe8a593, 0xa8d5c2, 0xf5d58a];
      for (let i = 0; i < 3; i++) {
        const y = -i * 46;
        g.rect(-62, y - 4, 124, 6).fill(0xb07a4f).stroke(LINE);
        g.rect(-48, y - 40, 96, 36).fill(cols[i] as number).stroke(LINE);
        for (const dx of [-24, 0, 24]) {
          g.circle(dx, y - 20, 8).fill(0x3b2418);
          g.circle(dx, y - 20, 6.5).fill(0x5a3a26);
        }
      }
      g.poly([-56, -142, 0, -150, 56, -142]).fill(0xc9623f).stroke(LINE);
    }),
    agac: bakeG(app, 90, 180, 45, 176, (g) => {
      g.ellipse(0, 0, 36, 7).fill({ color: 0x3b2418, alpha: 0.2 });
      g.roundRect(-30, -10, 60, 10, 4).fill(0xc8a37a).stroke(LINE);
      g.rect(-7, -150, 14, 142).fill(0xe6cfa4).stroke(LINE);
      for (let y = -146; y < -12; y += 6) g.moveTo(-7, y).lineTo(7, y + 3).stroke({ width: 1, color: 0xb08a5a, alpha: 0.8 });
      g.roundRect(-34, -84, 50, 9, 4).fill(0xa368d8).stroke(LINE);
      g.roundRect(-26, -160, 52, 10, 5).fill(0x3f8fd9).stroke(LINE);
      g.moveTo(26, -150).lineTo(30, -126).stroke({ width: 1.4, color: OUT });
      g.circle(30, -122, 5).fill(0xff8fb1).stroke({ width: 1.5, color: OUT });
    }),
    minder: bakeG(app, 70, 24, 35, 16, (g) => {
      g.ellipse(0, 3, 32, 6).fill({ color: 0x3b2418, alpha: 0.2 });
      g.roundRect(-30, -10, 60, 14, 7).fill(0xff8fb1).stroke(LINE);
      g.roundRect(-26, -9, 52, 4, 2).fill({ color: 0xffffff, alpha: 0.35 });
      for (const dx of [-15, 0, 15]) g.circle(dx, -3, 1.6).fill(0xd46a8a);
    }),
    park: bakeG(app, 110, 150, 55, 146, (g) => {
      g.ellipse(0, 0, 50, 8).fill({ color: 0x3b2418, alpha: 0.2 });
      g.rect(-40, -80, 8, 80).fill(0xe6cfa4).stroke(LINE);
      g.rect(28, -120, 8, 120).fill(0xe6cfa4).stroke(LINE);
      g.roundRect(-48, -88, 34, 9, 4).fill(0x3fae6a).stroke(LINE);
      g.roundRect(14, -128, 40, 9, 4).fill(0xe8504a).stroke(LINE);
      g.roundRect(-24, -26, 50, 26, 13).fill(0xf2b630).stroke(LINE);
      g.ellipse(-4, -13, 9, 9).fill(0x5a3a26);
      g.moveTo(-14, -84).quadraticCurveTo(10, -60, 30, -100).stroke({ width: 3, color: 0xb07a4f });
    }),
    sepet: bakeG(app, 44, 22, 22, 18, (g) => {
      g.ellipse(0, 0, 20, 7).fill(0xc8a37a).stroke(LINE);
      for (let i = -3; i <= 3; i++) g.moveTo(i * 5, -5).lineTo(i * 5 + 2, 5).stroke({ width: 1, color: 0x8a5a3b, alpha: 0.8 });
      g.ellipse(0, -3, 16, 4).fill(0xfff6e8);
    }),
    fener: bakeG(app, vert ? 720 : 1280, 70, 0, 6, (g) => {
      const W = vert ? 720 : 1280;
      g.moveTo(0, 0).quadraticCurveTo(W / 2, 70, W, 0).stroke({ width: 1.5, color: 0x5a4030 });
      const cols = [0xe8504a, 0xf2b630, 0x3fae6a, 0x3f8fd9, 0xa368d8, 0xff8fb1];
      const n = Math.round(W / 60);
      for (let i = 1; i < n; i++) {
        const t = i / n;
        const x = W * t;
        const y = 70 * 2 * t * (1 - t) * 0.5 * 2 * 0.5 + 2;
        g.roundRect(x - 7, y + 2, 14, 18, 6).fill(cols[i % cols.length] as number).stroke({ width: 1.5, color: OUT });
        g.rect(x - 4, y, 8, 3).fill(OUT);
        g.ellipse(x - 2, y + 8, 2, 4).fill({ color: 0xffffff, alpha: 0.45 });
      }
    }),
    mural: bakeG(app, 150, 40, 75, 20, (g) => {
      // duvara çizilmiş kedi + kalpler (tebeşir)
      const c = { width: 2.2, color: 0xfff6e8, alpha: 0.9, cap: 'round' as const, join: 'round' as const };
      g.circle(-40, 0, 10).stroke(c);
      g.poly([-48, -6, -46, -16, -40, -10]).stroke(c);
      g.poly([-32, -6, -34, -16, -40, -10]).stroke(c);
      g.ellipse(-18, 6, 16, 9).stroke(c);
      g.moveTo(-2, 4).quadraticCurveTo(10, -10, 4, -16).stroke(c);
      for (const [x, col] of [[24, 0xff8fb1], [44, 0xe8504a], [62, 0xf2b630]] as const) {
        g.circle(x - 3, -2, 4).fill(col).circle(x + 3, -2, 4).fill(col);
        g.poly([x - 7, 0, x + 7, 0, x, 8]).fill(col);
      }
    }),
    cicek: bakeG(app, 60, 26, 30, 22, (g) => {
      g.rect(-26, -6, 52, 9).fill(0xc9623f).stroke(LINE);
      const r = rng(5);
      for (let i = 0; i < 7; i++) g.circle(-22 + i * 7.3, -10 - r() * 3, 4).fill(i % 2 ? 0x5e9b5a : 0x467f47);
      for (let i = 0; i < 7; i++) g.circle(-22 + i * 7.3 + r() * 3, -13 - r() * 4, 2.8).fill(FLOWERS[i % 4] as number);
    }),
    houses: ([[0xf3e3c3, 0xc9623f], [0xa8d5c2, 0x3f8fd9], [0xf5d58a, 0xe8504a], [0xc9b3d9, 0x8a5a3b], [0xe8a593, 0x3fae6a]] as const).map(([w, r]) => bakeG(app, 72, 70, 36, 64, (g) => catHouse(g, w, r))),
    bigPark: bakeG(app, parkW, 230, parkW / 2, 220, (g) => {
      const w = parkW;
      g.ellipse(0, 4, w * 0.5, 16).fill({ color: 0x3b2418, alpha: 0.18 });
      // zemin halısı
      g.roundRect(-w * 0.48, -14, w * 0.96, 18, 9).fill(0x3fae6a).stroke(LINE);
      for (let i = 0; i < 10; i++) g.circle(-w * 0.44 + (i * w * 0.88) / 9, -5, 2.5).fill({ color: 0xffffff, alpha: 0.5 });
      // kuleler
      const tower = (x: number, h: number, col: number) => {
        g.rect(x - 7, -h, 14, h - 10).fill(0xe6cfa4).stroke(LINE);
        for (let y = -h + 6; y < -14; y += 7) g.moveTo(x - 7, y).lineTo(x + 7, y + 3).stroke({ width: 1, color: 0xb08a5a, alpha: 0.8 });
        g.roundRect(x - 34, -h - 10, 68, 12, 6).fill(col).stroke(LINE);
      };
      tower(-w * 0.34, 150, 0xe8504a);
      tower(w * 0.34, 190, 0x3f8fd9);
      tower(-w * 0.05, 100, 0xa368d8);
      // tünel
      g.roundRect(w * 0.06, -54, 110 * s, 44, 22).fill(0xf2b630).stroke(LINE);
      g.ellipse(w * 0.06 + 14, -32, 12, 18).fill(0x5a3a26);
      g.ellipse(w * 0.06 + 110 * s - 14, -32, 12, 18).fill(0x5a3a26);
      // rampa
      g.poly([-w * 0.3, -150, -w * 0.12, -14, -w * 0.08, -14, -w * 0.26, -150]).fill(0xc8a37a).stroke(LINE);
      // salıncak top
      g.moveTo(w * 0.34 + 30, -195).lineTo(w * 0.34 + 30, -150).stroke({ width: 1.5, color: OUT });
      g.circle(w * 0.34 + 30, -146, 7).fill(0xff8fb1).stroke(LINE);
      // bayraklar
      const cols = [0xe8504a, 0xf2b630, 0x3fae6a, 0x3f8fd9, 0xa368d8];
      for (let i = 0; i < 9; i++) {
        const x = -w * 0.34 + (i * w * 0.68) / 8;
        const y = -160 - Math.sin((i / 8) * Math.PI) * 40;
        g.poly([x - 8, y, x + 8, y, x, y + 14]).fill(cols[i % 5] as number).stroke({ width: 1, color: OUT });
      }
    }, 1),
  };
}

/** K4 parkındaki tünek noktaları (bigPark orijinine göre) */
export function parkPerches(w: number): { x: number; y: number }[] {
  return [
    { x: -w * 0.34 - 16, y: -160 },
    { x: -w * 0.34 + 16, y: -160 },
    { x: w * 0.34 - 16, y: -200 },
    { x: w * 0.34 + 14, y: -200 },
    { x: -w * 0.05 - 14, y: -110 },
    { x: -w * 0.05 + 16, y: -110 },
    { x: w * 0.06 + 40, y: -56 },
  ];
}
