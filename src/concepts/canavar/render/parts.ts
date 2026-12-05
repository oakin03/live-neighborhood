import { Assets, Container, Graphics, Rectangle, Texture, type Application, type Spritesheet } from 'pixi.js';
import { KID_SHIRTS, PALETTES, PALETTE_IDS } from '../shared.js';

/**
 * Canavar Yuvası dokuları — "Sevimli Mahalle" stili (docs/mahalle-stil.md). Konsept başına TEK atlas (≤ 2048×2048).
 * Açılışta Pixi Graphics ile çizilip tek atlasa pişirilir. Gerçek çizimler aynı kare adlarıyla
 * `assets/sprites/canavar/atlas.json` (`npm run atlas-pack -- canavar`) üzerinden KARE KARE ezilebilir; eksikler procedural kalır.
 *
 * Canavar parça tabanlı bir "iskelet"tir (rig): aşamalar ve oylanan özellikler parçaların birleşimidir.
 * Koordinatlar: canavarın ayak ortası (0,0), yukarı negatif, 1 birim = 1 px (aşama ölçeği 1.0). Orijinler (anchor) aşağıda.
 *
 * Kare adları:
 *   mon_<palet>_<parça>   palet = bal | lila | nane | seftali | mavi
 *       body (gövde, orijin gövde merkezi) · belly (göbek, merkez) · head (kafa, merkez) · ear (sol kulak, orijin kulak dibi)
 *       arm (sol kol, orijin omuz) · foot (ayak, merkez) · tail (kuyruk, orijin kuyruk dibi, sağa uzanır) · mane (yele, merkez)
 *   eyes_<open|happy|closed|pout|wide>  (iki göz tek karede, merkez) · mouth_<smile|open|munch|pout|o> · blush
 *   horn_<kivrik|sivri|tomurcuk|dal>   (sol boynuz, orijin dip)
 *   wing_<tuy|kelebek|yaprak>          (sol kanat, orijin omuz; sola-yukarı açılır)
 *   egg (yumurta, orijin alt orta) · crack_1..3 (çatlak katmanı, aynı orijin) · shell_hat (kafadaki kabuk) · tuft (perçem)
 *   spot (desen benek, beyaz → element rengiyle tint) · aura (yumuşak hale, beyaz → tint)
 *   fruit_0..3 (elma, simit, karpuz, armut) · toy_<top|ucurtma|ordek|tef|ayi|topac> (orijin alt orta)
 *   kid_head_<ten 0..3>_<saç 0..3> (orijin boyun) · kid_body_<idle|cheer> (beyaz → tişört rengi, orijin bel)
 *   kid_legs (orijin ayak) · scarf (atkı) · crown (taç) · heart · zzz · crumb · shadow · glow · firefly · bug (ateşböceği misafir)
 *   nest_front (yuvanın ön kenarı, orijin üst orta) · sign (bakıcılar tahtası, sol üst) · plaque (ad levhası, merkez)
 */

const RES = 1.25;
const OW = 3.2;
const OUT = 0x3b2a20;
const SHADE = 0x6b4a7a;
const RIM = 0xfff1d0;
const BLUSH = 0xff8fa3;

export const HAIR_COLORS = [0x3b2418, 0x7a4a2a, 0xc98a3c, 0x1d1820];
export const SKIN_COLORS = [0xf6d2b4, 0xe8b58e, 0xc98d62, 0x8f5d3d];
export const FRUIT_NAMES = ['elma', 'simit', 'karpuz', 'armut'];
export const EYES = ['open', 'happy', 'closed', 'pout', 'wide'] as const;
export const MOUTHS = ['smile', 'open', 'munch', 'pout', 'o'] as const;
export const HORNS = ['kivrik', 'sivri', 'tomurcuk', 'dal'] as const;
export const WINGS = ['tuy', 'kelebek', 'yaprak'] as const;
export const TOYS = ['top', 'ucurtma', 'ordek', 'tef', 'ayi', 'topac'] as const;
export type Eyes = (typeof EYES)[number];
export type Mouth = (typeof MOUTHS)[number];

export const mix = (a: number, b: number, t: number) => {
  const r = Math.round(((a >> 16) & 255) * (1 - t) + ((b >> 16) & 255) * t);
  const g = Math.round(((a >> 8) & 255) * (1 - t) + ((b >> 8) & 255) * t);
  const bl = Math.round((a & 255) * (1 - t) + (b & 255) * t);
  return (r << 16) | (g << 8) | bl;
};

/** Gölgeli yuvarlak kütle: dış hat → lavanta gölge → ana renk (sol üste kaymış) → sıcak parlama. */
function blob(g: Graphics, x: number, y: number, rx: number, ry: number, color: number, o: { out?: boolean; rim?: boolean } = {}): void {
  if (o.out !== false) g.ellipse(x, y, rx + OW, ry + OW).fill(OUT);
  g.ellipse(x, y, rx, ry).fill(mix(color, SHADE, 0.3));
  g.ellipse(x - rx * 0.07, y - ry * 0.08, rx * 0.92, ry * 0.9).fill(color);
  if (o.rim !== false) g.ellipse(x - rx * 0.36, y - ry * 0.46, rx * 0.34, ry * 0.2).fill({ color: RIM, alpha: 0.28 });
}

/** Döndürülmüş alt grafik */
function rot(c: Container, r: number, x: number, y: number, fn: (g: Graphics) => void): void {
  const g = new Graphics();
  fn(g);
  g.rotation = r;
  g.position.set(x, y);
  c.addChild(g);
}

// ---------------------------------------------------------------- canavar parçaları

function drawBody(g: Graphics, p: (typeof PALETTES)[string]): void {
  blob(g, 0, 0, 64, 56, p.body);
  // tüylü yan kenarlar (küçük tutamlar)
  for (const s of [-1, 1]) {
    g.ellipse(s * 62, 10, 9, 7).fill(OUT);
    g.ellipse(s * 61, 10, 6.5, 5).fill(s < 0 ? p.body : mix(p.body, SHADE, 0.3));
  }
}

function drawBelly(g: Graphics, p: (typeof PALETTES)[string]): void {
  g.ellipse(0, 0, 42, 36).fill(mix(p.belly, SHADE, 0.12));
  g.ellipse(-3, -3, 39, 33).fill(p.belly);
  // göbek "kalp" çizgileri (sevimli)
  for (let i = 0; i < 3; i++)
    g.moveTo(-14, -12 + i * 10)
      .quadraticCurveTo(0, -8 + i * 10, 14, -12 + i * 10)
      .stroke({ width: 1.6, color: mix(p.belly, p.dark, 0.35), alpha: 0.5 });
}

function drawHead(g: Graphics, p: (typeof PALETTES)[string]): void {
  // geniş, hafif armut kafa + yanak tüyleri
  g.ellipse(0, 4, 63 + OW, 50 + OW).fill(OUT);
  for (const s of [-1, 1]) g.circle(s * 54, 20, 16 + OW).fill(OUT);
  g.ellipse(0, 4, 63, 50).fill(mix(p.body, SHADE, 0.3));
  for (const s of [-1, 1]) g.circle(s * 54, 20, 16).fill(mix(p.body, SHADE, s < 0 ? 0.1 : 0.3));
  g.ellipse(-4, 0, 58, 46).fill(p.body);
  g.circle(-52, 18, 13).fill(p.body);
  // ağız çevresi (açık ton)
  g.ellipse(0, 24, 30, 18).fill(mix(p.belly, p.body, 0.25));
  g.ellipse(-22, -22, 20, 10).fill({ color: RIM, alpha: 0.3 });
}

function drawEar(c: Container, p: (typeof PALETTES)[string]): void {
  // yuvarlak sarkık kulak (sola-yukarı)
  rot(c, -0.5, 0, 0, (g) => {
    g.ellipse(0, -20, 16 + OW, 24 + OW).fill(OUT);
    g.ellipse(0, -20, 16, 24).fill(mix(p.body, SHADE, 0.25));
    g.ellipse(-2, -22, 14, 21).fill(p.body);
    g.ellipse(1, -18, 8, 14).fill(0xf6b3bf);
  });
}

function drawArm(c: Container, p: (typeof PALETTES)[string]): void {
  rot(c, 0.35, 0, 0, (g) => {
    g.roundRect(-11 - OW, -4 - OW, 22 + OW * 2, 36 + OW * 2, 11 + OW).fill(OUT);
    g.roundRect(-11, -4, 22, 36, 11).fill(mix(p.body, SHADE, 0.2));
    g.roundRect(-11, -4, 19, 34, 10).fill(p.body);
    // pati ucu (3 minik parmak)
    for (let i = -1; i <= 1; i++) g.circle(i * 6, 30, 2.2).fill(mix(p.dark, OUT, 0.3));
  });
}

function drawFoot(g: Graphics, p: (typeof PALETTES)[string]): void {
  g.ellipse(0, 0, 24 + OW, 14 + OW).fill(OUT);
  g.ellipse(0, 0, 24, 14).fill(mix(p.body, SHADE, 0.3));
  g.ellipse(-2, -2, 22, 11).fill(p.body);
  for (let i = -1; i <= 1; i++) g.ellipse(i * 9, 6, 4.5, 3.5).fill(p.belly);
}

function drawTail(c: Container, p: (typeof PALETTES)[string]): void {
  const g = new Graphics();
  // kalın kıvrık kuyruk + ucunda tüy topu
  const path = (w: number, col: number) => g.moveTo(0, 0).bezierCurveTo(34, 8, 58, -8, 62, -40).stroke({ width: w, color: col, cap: 'round', join: 'round' });
  path(26 + OW * 2, OUT);
  path(26, mix(p.body, SHADE, 0.25));
  g.moveTo(-2, -4).bezierCurveTo(30, 2, 52, -12, 56, -40).stroke({ width: 16, color: p.body, cap: 'round' });
  g.circle(64, -48, 18 + OW).fill(OUT);
  g.circle(64, -48, 18).fill(mix(p.dark, SHADE, 0.2));
  g.circle(61, -51, 15).fill(p.dark);
  g.circle(56, -56, 5).fill({ color: RIM, alpha: 0.35 });
  c.addChild(g);
}

function drawMane(g: Graphics, p: (typeof PALETTES)[string]): void {
  // yumuşak bulut yele (boyun çevresi)
  const n = 11;
  const pts: [number, number, number][] = [];
  for (let i = 0; i < n; i++) {
    const a = Math.PI * (0.05 + (0.9 * i) / (n - 1));
    pts.push([Math.cos(a) * 84, Math.sin(a) * 34 - 4, 23 - Math.abs(i - (n - 1) / 2) * 0.9]);
  }
  for (const [x, y, r] of pts) g.circle(x, y, r + OW).fill(OUT);
  for (const [x, y, r] of pts) g.circle(x, y, r).fill(mix(p.dark, SHADE, 0.2));
  for (const [x, y, r] of pts) g.circle(x - 2, y - 2, r * 0.82).fill(p.dark);
  for (const [x, y, r] of pts) g.circle(x - r * 0.3, y - r * 0.4, r * 0.3).fill({ color: RIM, alpha: 0.25 });
}

// ---------------------------------------------------------------- yüz

function eye(g: Graphics, x: number, kind: Eyes): void {
  switch (kind) {
    case 'open':
    case 'wide': {
      const s = kind === 'wide' ? 1.15 : 1;
      g.ellipse(x, 0, 13 * s, 16 * s).fill(OUT);
      g.ellipse(x, 1, 10 * s, 13 * s).fill(0x5a3a7a);
      g.ellipse(x, 3, 7 * s, 9 * s).fill(0x2a1a2e);
      g.circle(x - 4 * s, -5 * s, 4.6 * s).fill(0xffffff);
      g.circle(x + 4 * s, 6 * s, 2.2 * s).fill(0xffffff);
      break;
    }
    case 'happy':
      g.moveTo(x - 11, 4)
        .quadraticCurveTo(x, -10, x + 11, 4)
        .stroke({ width: 5, color: OUT, cap: 'round' });
      break;
    case 'closed':
      g.moveTo(x - 11, -1)
        .quadraticCurveTo(x, 9, x + 11, -1)
        .stroke({ width: 4.5, color: OUT, cap: 'round' });
      g.moveTo(x - 9, 5)
        .lineTo(x - 12, 9)
        .stroke({ width: 2.5, color: OUT, cap: 'round' });
      break;
    case 'pout': {
      // yarı kapalı, kaşlar çatık (sevimli surat)
      g.ellipse(x, 3, 12, 11).fill(OUT);
      g.ellipse(x, 5, 9, 8).fill(0x2a1a2e);
      g.circle(x - 3, 2, 2.6).fill(0xffffff);
      const dir = x < 0 ? 1 : -1;
      g.moveTo(x - 12, -8 - dir * 3)
        .lineTo(x + 12, -8 + dir * 3)
        .stroke({ width: 4, color: OUT, cap: 'round' });
      break;
    }
  }
}

function drawEyes(c: Container, kind: Eyes): void {
  const g = new Graphics();
  if (kind === 'pout') {
    // göz kapakları: üst yarıyı kapatan ten rengi yok (palet bağımsız) → kaş çizgisi yeterli
    for (const x of [-24, 24]) {
      g.ellipse(x, 4, 12, 10).fill(OUT);
      g.ellipse(x, 6, 9, 7).fill(0x2a1a2e);
      g.circle(x - 3, 3, 2.6).fill(0xffffff);
      const d = x < 0 ? 1 : -1;
      g.moveTo(x - 13, -12 - d * 4)
        .lineTo(x + 12, -12 + d * 4)
        .stroke({ width: 4.5, color: OUT, cap: 'round' });
    }
  } else for (const x of [-24, 24]) eye(g, x, kind);
  c.addChild(g);
}

function drawMouth(g: Graphics, kind: Mouth): void {
  switch (kind) {
    case 'smile':
      g.moveTo(-14, -3).quadraticCurveTo(-7, 6, 0, -1).quadraticCurveTo(7, 6, 14, -3).stroke({ width: 3.6, color: OUT, cap: 'round', join: 'round' });
      // tek minik diş (komik)
      g.poly([3, 1, 9, 0, 6, 7]).fill(0xfffaf0).stroke({ width: 1.6, color: OUT, join: 'round' });
      break;
    case 'open':
      g.ellipse(0, 4, 17, 14).fill(OUT);
      g.ellipse(0, 5, 14, 11).fill(0x8a2f3a);
      g.ellipse(0, 11, 9, 5).fill(0xf28a9a);
      g.poly([-8, -6, -3, -6, -5.5, 0]).fill(0xfffaf0);
      g.poly([3, -6, 8, -6, 5.5, 0]).fill(0xfffaf0);
      break;
    case 'munch':
      // dolu yanaklar + dalgalı ağız
      g.moveTo(-12, 0).quadraticCurveTo(-6, -5, 0, 0).quadraticCurveTo(6, 5, 12, 0).stroke({ width: 3.6, color: OUT, cap: 'round' });
      g.circle(-20, -2, 8).fill({ color: BLUSH, alpha: 0.35 });
      g.circle(20, -2, 8).fill({ color: BLUSH, alpha: 0.35 });
      break;
    case 'pout':
      g.moveTo(-9, 4).quadraticCurveTo(0, -4, 9, 4).stroke({ width: 3.6, color: OUT, cap: 'round' });
      break;
    case 'o':
      g.ellipse(0, 2, 6, 7).fill(OUT);
      g.ellipse(0, 3, 3.5, 4.5).fill(0x8a2f3a);
      break;
  }
}

// ---------------------------------------------------------------- boynuz / kanat

const HORN = 0xf6ead2;
const HORN_D = 0xd9c39c;

function drawHorn(c: Container, kind: (typeof HORNS)[number]): void {
  const g = new Graphics();
  const st = (w: number, col: number, f: () => void) => {
    f();
    g.stroke({ width: w, color: col, cap: 'round', join: 'round' });
  };
  switch (kind) {
    case 'kivrik': {
      // koç boynuzu gibi kıvrık sarmal
      const path = () => g.moveTo(0, 0).bezierCurveTo(-6, -26, -36, -30, -34, -10).bezierCurveTo(-32, 2, -18, 2, -20, -8);
      st(16 + OW * 2, OUT, path);
      st(16, HORN_D, path);
      st(9, HORN, () => g.moveTo(-1, -3).bezierCurveTo(-7, -24, -32, -27, -31, -12));
      for (let i = 0; i < 3; i++)
        g.moveTo(-6 - i * 8, -18 - (i === 1 ? 6 : 0))
          .lineTo(-2 - i * 8, -12 - (i === 1 ? 6 : 0))
          .stroke({ width: 1.5, color: HORN_D });
      break;
    }
    case 'sivri':
      g.poly([-9, 0, 9, 0, -4, -38]).fill(OUT);
      g.poly([-9 + 3, -2, 9 - 3, -2, -4, -34]).fill(HORN_D);
      g.poly([-6, -2, 2, -2, -4, -30]).fill(HORN);
      g.circle(0, 0, 10 + OW * 0.5).fill(OUT);
      g.circle(0, 0, 9).fill(0xe8b5c8);
      break;
    case 'tomurcuk':
      // yumuşak top boynuzcuk (sevimli tomurcuk)
      g.roundRect(-5 - OW, -22, 10 + OW * 2, 24, 4).fill(OUT);
      g.roundRect(-5, -22, 10, 22, 3).fill(HORN_D);
      g.circle(0, -26, 11 + OW).fill(OUT);
      g.circle(0, -26, 11).fill(0xff8fb1);
      g.circle(-3, -29, 4).fill({ color: 0xffffff, alpha: 0.6 });
      break;
    case 'dal': {
      // geyik dalı gibi ama yuvarlak uçlu
      const main = () => g.moveTo(0, 0).lineTo(-6, -40);
      const b1 = () => g.moveTo(-3, -18).lineTo(-18, -28);
      const b2 = () => g.moveTo(-5, -30).lineTo(6, -42);
      for (const [w, col] of [
        [10 + OW * 2, OUT],
        [10, HORN_D],
        [5, HORN],
      ] as const) {
        st(w, col, main);
        st(w * 0.8, col, b1);
        st(w * 0.8, col, b2);
      }
      for (const [x, y] of [
        [-6, -41],
        [-19, -29],
        [7, -43],
      ])
        g.circle(x as number, y as number, 4).fill(0xa8d5c2);
      break;
    }
  }
  c.addChild(g);
}

function drawWing(c: Container, kind: (typeof WINGS)[number]): void {
  const g = new Graphics();
  switch (kind) {
    case 'tuy': {
      // tüylü kanat: 4 yuvarlak tüy
      for (let pass = 0; pass < 2; pass++)
        for (let i = 0; i < 4; i++) {
          const a = -2.2 + i * 0.32;
          const len = 64 - i * 9;
          const x = Math.cos(a) * len * 0.55;
          const y = Math.sin(a) * len * 0.55;
          const sub = new Graphics();
          if (pass === 0) sub.ellipse(0, 0, len * 0.5 + OW, 13 + OW).fill(OUT);
          else {
            sub.ellipse(0, 0, len * 0.5, 13).fill(i % 2 ? 0xfff6e8 : 0xf6ead2);
            sub
              .moveTo(-len * 0.4, 0)
              .lineTo(len * 0.4, 0)
              .stroke({ width: 1.4, color: 0xd9c39c });
          }
          sub.rotation = a;
          sub.position.set(x, y);
          c.addChild(sub);
        }
      return;
    }
    case 'kelebek':
      // kelebek kanadı: iki yuvarlak lob, desenli
      for (const [x, y, rx, ry, col] of [
        [-34, -40, 34, 30, 0xff8fb1],
        [-26, 2, 22, 18, 0xa368d8],
      ] as const) {
        g.ellipse(x, y, rx + OW, ry + OW).fill(OUT);
        g.ellipse(x, y, rx, ry).fill(col);
        g.ellipse(x - 4, y - 2, rx * 0.55, ry * 0.5).fill({ color: 0xfff6e8, alpha: 0.55 });
        g.circle(x - 6, y - 4, Math.min(rx, ry) * 0.25).fill(0xf2b630);
      }
      break;
    case 'yaprak':
      // iki büyük yaprak
      for (const [a, len, col] of [
        [-2.1, 70, 0x5e9b5a],
        [-2.6, 52, 0x7fbf6a],
      ] as const) {
        const sub = new Graphics();
        sub.ellipse(len / 2, 0, len / 2 + OW, 16 + OW).fill(OUT);
        sub.ellipse(len / 2, 0, len / 2, 16).fill(col);
        sub
          .moveTo(4, 0)
          .lineTo(len - 6, 0)
          .stroke({ width: 2, color: 0x2f5e35 });
        for (let i = 1; i < 4; i++)
          sub
            .moveTo((len * i) / 4, 0)
            .lineTo((len * i) / 4 + 8, -9)
            .stroke({ width: 1.5, color: 0x2f5e35 });
        sub.rotation = a;
        c.addChild(sub);
      }
      return;
  }
  c.addChild(g);
}

// ---------------------------------------------------------------- yumurta

function drawEgg(g: Graphics): void {
  g.ellipse(0, -52, 42 + OW, 54 + OW).fill(OUT);
  g.ellipse(0, -52, 42, 54).fill(mix(0xfbf1dc, SHADE, 0.25));
  g.ellipse(-4, -56, 38, 49).fill(0xfbf1dc);
  // benekler
  for (const [x, y, r, c] of [
    [-16, -78, 9, 0xff8fb1],
    [14, -60, 11, 0x8cc2ea],
    [-10, -36, 8, 0xf5d58a],
    [20, -88, 6, 0xa8d5c2],
    [-24, -56, 5, 0xc9b3d9],
    [8, -24, 6, 0xff8fb1],
  ] as const)
    g.circle(x, y, r).fill(c);
  g.ellipse(-16, -84, 10, 16).fill({ color: RIM, alpha: 0.5 });
}

function drawCrack(g: Graphics, n: number): void {
  const segs = [
    [-30, -66, -18, -58, -22, -48, -8, -44],
    [10, -92, 18, -80, 8, -72, 22, -62, 14, -54],
    [30, -40, 18, -36, 24, -26, 10, -18],
  ];
  for (let i = 0; i < n; i++) g.poly(segs[i] as number[], false).stroke({ width: 3, color: OUT, cap: 'round', join: 'round' });
}

function drawShellHat(g: Graphics): void {
  // kafada kalan yumurta kabuğu (zikzak alt kenar)
  const pts = [-30, 0, -22, -8, -14, 0, -6, -8, 2, 0, 10, -8, 18, 0, 26, -8, 30, 0];
  g.moveTo(-32, 0);
  g.bezierCurveTo(-32, -36, 32, -36, 32, 0);
  for (let i = pts.length - 2; i >= 0; i -= 2) g.lineTo(pts[i] as number, pts[i + 1] as number);
  g.closePath();
  g.fill(0xfbf1dc).stroke({ width: OW * 0.8, color: OUT, join: 'round' });
  g.circle(-10, -18, 5).fill(0xff8fb1);
  g.circle(12, -12, 4).fill(0x8cc2ea);
}

// ---------------------------------------------------------------- küçük nesneler

function drawFruit(g: Graphics, i: number): void {
  switch (i) {
    case 0: // elma
      g.circle(0, 0, 11 + 2).fill(OUT);
      g.circle(0, 0, 11).fill(0xe8504a);
      g.circle(-4, -4, 3.5).fill({ color: 0xffffff, alpha: 0.5 });
      g.rect(-1, -15, 2.5, 6).fill(0x5a3a26);
      g.ellipse(5, -12, 5, 2.6).fill(0x5e9b5a);
      break;
    case 1: // simit
      g.circle(0, 0, 13 + 2).fill(OUT);
      g.circle(0, 0, 13).fill(0xc9853f);
      g.circle(0, 0, 5 + 2).fill(OUT);
      g.circle(0, 0, 5).fill(0x8a5a3b);
      for (let a = 0; a < 6.2; a += 0.7) g.circle(Math.cos(a) * 9, Math.sin(a) * 9, 1).fill(0xfff1c9);
      break;
    case 2: // karpuz dilimi
      g.moveTo(-14, -4).arc(0, -4, 14, Math.PI, 0, true).closePath().fill(0x3fae6a).stroke({ width: 2, color: OUT });
      g.moveTo(-11, -4).arc(0, -4, 11, Math.PI, 0, true).closePath().fill(0xe8504a);
      for (const x of [-5, 0, 5]) g.ellipse(x, 1 + (x === 0 ? 2 : 0), 1.2, 1.8).fill(0x2a1a12);
      break;
    case 3: // armut
      g.circle(0, 4, 10 + 2).fill(OUT);
      g.circle(0, -5, 7 + 2).fill(OUT);
      g.circle(0, 4, 10).fill(0xc9d86a);
      g.circle(0, -5, 7).fill(0xc9d86a);
      g.circle(-3, 0, 3).fill({ color: 0xffffff, alpha: 0.45 });
      g.rect(-1, -15, 2.4, 5).fill(0x5a3a26);
      break;
  }
}

function drawToy(c: Container, t: (typeof TOYS)[number]): void {
  const g = new Graphics();
  switch (t) {
    case 'top': // plaj topu
      g.circle(0, -16, 16 + 2.4).fill(OUT);
      g.circle(0, -16, 16).fill(0xfff6e8);
      g.moveTo(0, -16).arc(0, -16, 16, -1.2, 0.2).closePath().fill(0xe8504a);
      g.moveTo(0, -16).arc(0, -16, 16, 0.9, 2.3).closePath().fill(0x3f8fd9);
      g.moveTo(0, -16).arc(0, -16, 16, 3.0, 4.4).closePath().fill(0xf2b630);
      g.circle(-6, -22, 4).fill({ color: 0xffffff, alpha: 0.6 });
      break;
    case 'ucurtma':
      g.poly([0, -70, 22, -44, 0, -14, -22, -44]).fill(0xff8fb1).stroke({ width: 2.4, color: OUT, join: 'round' });
      g.poly([0, -70, 22, -44, 0, -44]).fill(0xf2b630);
      g.poly([0, -14, -22, -44, 0, -44]).fill(0x3f8fd9);
      g.moveTo(0, -14).bezierCurveTo(8, -6, -8, -2, 0, 0).stroke({ width: 1.6, color: OUT });
      for (const [x, y] of [
        [3, -8],
        [-3, -3],
      ])
        g.poly([x as number, y as number, (x as number) + 5, (y as number) - 3, (x as number) + 5, (y as number) + 3]).fill(0xe8504a);
      break;
    case 'ordek':
      g.ellipse(0, -10, 16 + 2.4, 11 + 2.4).fill(OUT);
      g.circle(8, -24, 9 + 2.4).fill(OUT);
      g.ellipse(0, -10, 16, 11).fill(0xf5d58a);
      g.circle(8, -24, 9).fill(0xf5d58a);
      g.ellipse(17, -22, 6, 3).fill(0xf08a3c);
      g.circle(10, -27, 2).fill(OUT);
      g.ellipse(-4, -12, 7, 4).fill(0xf2b630);
      break;
    case 'tef':
      g.ellipse(0, -14, 20 + 2.4, 14 + 2.4).fill(OUT);
      g.ellipse(0, -14, 20, 14).fill(0xb07a4f);
      g.ellipse(0, -16, 16, 10).fill(0xf3e3c3);
      for (let a = 0; a < 6.2; a += 1.05) g.circle(Math.cos(a) * 18, -14 + Math.sin(a) * 12.5, 2.6).fill(0xf2b630);
      break;
    case 'ayi':
      for (const [x, y, r] of [
        [-9, -36, 6],
        [9, -36, 6],
        [0, -12, 13],
        [0, -28, 11],
      ] as const)
        g.circle(x, y, r + 2.4).fill(OUT);
      for (const [x, y, r] of [
        [-9, -36, 6],
        [9, -36, 6],
        [0, -12, 13],
        [0, -28, 11],
      ] as const)
        g.circle(x, y, r).fill(0xb07a4f);
      g.ellipse(0, -10, 7, 6).fill(0xe6c79c);
      g.ellipse(0, -24, 5, 3.5).fill(0xe6c79c);
      g.circle(-4, -30, 1.6).fill(OUT);
      g.circle(4, -30, 1.6).fill(OUT);
      g.poly([-5, -16, 5, -16, 0, -12]).fill(0xe8504a);
      break;
    case 'topac':
      g.poly([0, 0, -16, -16, 0, -30, 16, -16]).fill(0xa368d8).stroke({ width: 2.4, color: OUT, join: 'round' });
      g.poly([-16, -16, 16, -16, 0, -30]).fill(0xc9b3d9);
      g.rect(-2, -38, 4, 9).fill(0x5a3a26);
      g.moveTo(-14, -16).lineTo(14, -16).stroke({ width: 2, color: 0xf2b630 });
      break;
  }
  c.addChild(g);
}

function drawKidHead(g: Graphics, skin: number, hair: number): void {
  const sk = SKIN_COLORS[skin] as number;
  const hc = HAIR_COLORS[(hair + skin) % HAIR_COLORS.length] as number;
  // saç arka (örgü / at kuyruğu)
  if (hair === 1)
    for (const s of [-1, 1]) {
      g.circle(s * 15, -12, 6 + 2).fill(OUT);
      g.circle(s * 15, -12, 6).fill(hc);
    }
  g.circle(0, -14, 14 + 2.2).fill(OUT);
  g.circle(0, -14, 14).fill(sk);
  // saç
  if (hair === 0) g.moveTo(-14, -14).bezierCurveTo(-14, -34, 14, -34, 14, -14).quadraticCurveTo(4, -22, -6, -18).quadraticCurveTo(-10, -16, -14, -14).fill(hc);
  else if (hair === 1) g.moveTo(-14, -12).bezierCurveTo(-16, -34, 16, -34, 14, -12).quadraticCurveTo(0, -24, -14, -12).fill(hc);
  else if (hair === 2) {
    // kasket
    g.moveTo(-15, -16).bezierCurveTo(-14, -34, 14, -34, 15, -16).closePath().fill(0x3f8fd9);
    g.ellipse(9, -16, 11, 3.5).fill(0x2f6fb0);
    g.circle(0, -30, 2.5).fill(0xe8504a);
  } else for (let i = -2; i <= 2; i++) g.circle(i * 6, -27 + Math.abs(i) * 2.5, 6).fill(hc);
  // yüz
  g.circle(-5, -13, 2).fill(OUT);
  g.circle(5, -13, 2).fill(OUT);
  g.circle(-5.6, -13.8, 0.8).fill(0xffffff);
  g.circle(4.4, -13.8, 0.8).fill(0xffffff);
  g.circle(-9, -8, 3).fill({ color: BLUSH, alpha: 0.5 });
  g.circle(9, -8, 3).fill({ color: BLUSH, alpha: 0.5 });
  g.moveTo(-3, -7).quadraticCurveTo(0, -4, 3, -7).stroke({ width: 1.6, color: OUT, cap: 'round' });
}

function drawKidBody(g: Graphics, cheer: boolean): void {
  // tişört (beyaz → tint), kollar da tişört renginde (eldiven gibi yuvarlak el)
  if (cheer) {
    for (const s of [-1, 1]) {
      g.moveTo(s * 8, -20)
        .lineTo(s * 16, -36)
        .stroke({ width: 8 + 4, color: OUT, cap: 'round' });
      g.moveTo(s * 8, -20)
        .lineTo(s * 16, -36)
        .stroke({ width: 8, color: 0xf2f2f2, cap: 'round' });
    }
  } else
    for (const s of [-1, 1]) {
      g.moveTo(s * 9, -20)
        .lineTo(s * 13, -8)
        .stroke({ width: 8 + 4, color: OUT, cap: 'round' });
      g.moveTo(s * 9, -20)
        .lineTo(s * 13, -8)
        .stroke({ width: 8, color: 0xe6e6e6, cap: 'round' });
    }
  g.roundRect(-11 - 2, -24 - 2, 22 + 4, 24 + 4, 8).fill(OUT);
  g.roundRect(-11, -24, 22, 24, 7).fill(0xffffff);
  g.roundRect(-11, -24, 8, 24, 4).fill({ color: 0xffffff, alpha: 0.4 });
  g.roundRect(3, -22, 8, 20, 4).fill({ color: 0xc8c0d0, alpha: 0.5 });
}

function drawKidLegs(g: Graphics): void {
  for (const s of [-1, 1]) {
    g.roundRect(s * 5 - 4 - 2, -14 - 2, 8 + 4, 14 + 4, 3).fill(OUT);
    g.roundRect(s * 5 - 4, -14, 8, 14, 3).fill(0x4a5a8a);
    g.ellipse(s * 6, 0, 6, 3.4).fill(0x5a3a26);
  }
}

function drawScarf(g: Graphics): void {
  g.roundRect(-13, -4, 26, 8, 4).fill(0xe8504a).stroke({ width: 1.8, color: OUT });
  g.roundRect(4, 0, 7, 14, 3).fill(0xe8504a).stroke({ width: 1.8, color: OUT });
  for (const x of [-8, -1, 6]) g.rect(x, -4, 2.5, 8).fill({ color: 0xfff6e8, alpha: 0.85 });
}

function drawCrown(g: Graphics): void {
  g.poly([-14, 0, -16, -14, -7, -6, 0, -18, 7, -6, 16, -14, 14, 0]).fill(0xf2b630).stroke({ width: 2.2, color: OUT, join: 'round' });
  g.circle(0, -8, 2.6).fill(0xe8504a);
  g.circle(-9, -4, 2).fill(0x3f8fd9);
  g.circle(9, -4, 2).fill(0x3fae6a);
}

function drawHeart(g: Graphics, s = 1): void {
  g.moveTo(0, 6 * s)
    .bezierCurveTo(-10 * s, -1 * s, -7 * s, -10 * s, 0, -5 * s)
    .bezierCurveTo(7 * s, -10 * s, 10 * s, -1 * s, 0, 6 * s)
    .fill(0xff6f91)
    .stroke({ width: 1.6, color: OUT });
  g.circle(-4 * s, -4 * s, 1.6 * s).fill({ color: 0xffffff, alpha: 0.7 });
}

function drawZzz(g: Graphics): void {
  g.poly([-6, -6, 6, -6, -6, 6, 6, 6], false).stroke({ width: 3, color: 0xfff6e8, cap: 'round', join: 'round' });
}

function drawFirefly(g: Graphics): void {
  for (let r = 10; r > 1; r -= 1.5) g.circle(0, 0, r).fill({ color: 0xfff3a0, alpha: 0.1 });
  g.circle(0, 0, 2.6).fill(0xfffbe0);
}

function drawBug(g: Graphics): void {
  // misafir ateşböceği: yuvarlak, gülen yüzlü, parlak kuyruk
  for (let r = 22; r > 2; r -= 2.5) g.circle(-8, 6, r).fill({ color: 0xfff3a0, alpha: 0.07 });
  g.circle(-8, 6, 7 + 2).fill(OUT);
  g.circle(-8, 6, 7).fill(0xfff59d);
  g.ellipse(4, -6, 7, 9).fill({ color: 0xffffff, alpha: 0.55 }).stroke({ width: 1.4, color: OUT, alpha: 0.6 });
  g.circle(4, 2, 8 + 2).fill(OUT);
  g.circle(4, 2, 8).fill(0x6b4a7a);
  g.circle(1, 0, 1.8).fill(0xffffff);
  g.circle(7, 0, 1.8).fill(0xffffff);
  g.moveTo(1, 5).quadraticCurveTo(4, 7.5, 7, 5).stroke({ width: 1.3, color: 0xffffff });
  g.moveTo(2, -6).lineTo(-1, -12).stroke({ width: 1.4, color: OUT });
  g.moveTo(7, -6).lineTo(10, -12).stroke({ width: 1.4, color: OUT });
}

function drawNestFront(g: Graphics, w: number): void {
  // örgü dal yuvanın ön kenarı (canavarın ayaklarını örter)
  const h = 34;
  g.ellipse(0, 6, w / 2 + 4, h / 2 + 4).fill(OUT);
  g.ellipse(0, 6, w / 2, h / 2).fill(0x8a5a3b);
  g.ellipse(0, 2, w / 2 - 4, h / 2 - 6).fill(0xb07a4f);
  // dal çizgileri
  for (let i = 0; i < 26; i++) {
    const x = -w / 2 + 14 + ((w - 28) * i) / 25;
    const y = 6 + Math.sin(i * 1.7) * 5;
    g.moveTo(x - 16, y - 4)
      .quadraticCurveTo(x, y + 6, x + 18, y - 2)
      .stroke({ width: 2.2, color: i % 2 ? 0x5a3a26 : 0xd9a46a, alpha: 0.85, cap: 'round' });
  }
  // üstte yumuşak battaniye kenarı
  g.ellipse(-w * 0.18, -6, w * 0.22, 7)
    .fill(0xe8a593)
    .stroke({ width: 1.6, color: OUT, alpha: 0.6 });
  for (let x = -w * 0.36; x < 0; x += 12) g.rect(x, -9, 5, 6).fill({ color: 0xfff6e8, alpha: 0.6 });
  g.ellipse(w * 0.24, -4, w * 0.16, 6)
    .fill(0xa8d5c2)
    .stroke({ width: 1.6, color: OUT, alpha: 0.6 });
}

function drawSign(g: Graphics, w: number, h: number): void {
  // ahşap tahta (sol üst orijin), iki direk
  for (const x of [16, w - 22]) g.rect(x, h - 8, 7, 24).fill(0x5a3a26);
  g.roundRect(-2, -2, w + 4, h + 4, 10).fill(OUT);
  g.roundRect(0, 0, w, h, 9).fill(0x8a5a3b);
  for (let y = 10; y < h; y += 22) g.rect(4, y, w - 8, 1.5).fill({ color: 0x5a3a26, alpha: 0.5 });
  g.roundRect(5, 5, w - 10, h - 10, 7).fill({ color: 0x5a3a26, alpha: 0.55 });
  g.roundRect(5, 5, w - 10, 3, 2).fill({ color: RIM, alpha: 0.25 });
  for (const [x, y] of [
    [9, 9],
    [w - 9, 9],
    [9, h - 9],
    [w - 9, h - 9],
  ])
    g.circle(x as number, y as number, 2.2).fill(0xd9c39c);
}

function drawPlaque(g: Graphics, w: number): void {
  g.roundRect(-w / 2 - 2, -17, w + 4, 34, 12).fill(OUT);
  g.roundRect(-w / 2, -15, w, 30, 11).fill(0xb07a4f);
  g.roundRect(-w / 2 + 4, -11, w - 8, 22, 8).fill(0x8a5a3b);
  g.roundRect(-w / 2 + 4, -11, w - 8, 3, 2).fill({ color: RIM, alpha: 0.3 });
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

export interface CanavarTextures {
  mon: Record<string, { body: Texture; belly: Texture; head: Texture; ear: Texture; arm: Texture; foot: Texture; tail: Texture; mane: Texture }>;
  eyes: Record<Eyes, Texture>;
  mouth: Record<Mouth, Texture>;
  blush: Texture;
  horn: Record<string, Texture>;
  wing: Record<string, Texture>;
  egg: Texture;
  crack: Texture[];
  shellHat: Texture;
  tuft: Texture;
  spot: Texture;
  aura: Texture;
  fruit: Texture[];
  toy: Record<string, Texture>;
  kidHead: Texture[][];
  kidBody: { idle: Texture; cheer: Texture };
  kidLegs: Texture;
  scarf: Texture;
  crown: Texture;
  heart: Texture;
  bigHeart: Texture;
  zzz: Texture;
  crumb: Texture;
  shadow: Texture;
  glow: Texture;
  firefly: Texture;
  bug: Texture;
  nestFront: Texture;
  sign: Texture;
  pollBoard: Texture;
  plaque: Texture;
  source: 'sprites' | 'procedural' | 'mixed';
  atlasSize: { w: number; h: number };
}

const gfx = (fn: (g: Graphics) => void) => (c: Container) => {
  const g = new Graphics();
  fn(g);
  c.addChild(g);
};

export interface SizeHints {
  nestW: number;
  sign: { w: number; h: number };
  poll: { w: number; h: number };
  plaqueW: number;
}

export async function loadCanavarTextures(app: Application, hints: SizeHints, base = '/assets/sprites/canavar/'): Promise<CanavarTextures> {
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
  for (const pid of PALETTE_IDS) {
    const p = PALETTES[pid] as (typeof PALETTES)[string];
    add(
      `mon_${pid}_body`,
      gfx((g) => drawBody(g, p)),
      150,
      130,
      75,
      65,
    );
    add(
      `mon_${pid}_belly`,
      gfx((g) => drawBelly(g, p)),
      90,
      78,
      45,
      39,
    );
    add(
      `mon_${pid}_head`,
      gfx((g) => drawHead(g, p)),
      150,
      116,
      75,
      54,
    );
    add(`mon_${pid}_ear`, (c) => drawEar(c, p), 52, 60, 30, 52);
    add(`mon_${pid}_arm`, (c) => drawArm(c, p), 46, 52, 22, 10);
    add(
      `mon_${pid}_foot`,
      gfx((g) => drawFoot(g, p)),
      56,
      36,
      28,
      18,
    );
    add(`mon_${pid}_tail`, (c) => drawTail(c, p), 100, 96, 16, 76);
    add(
      `mon_${pid}_mane`,
      gfx((g) => drawMane(g, p)),
      224,
      92,
      112,
      30,
    );
  }
  for (const e of EYES) add(`eyes_${e}`, (c) => drawEyes(c, e), 84, 44, 42, 22);
  for (const m of MOUTHS)
    add(
      `mouth_${m}`,
      gfx((g) => drawMouth(g, m)),
      60,
      36,
      30,
      16,
    );
  add(
    'blush',
    gfx((g) => {
      for (const x of [-46, 46]) for (let r = 12; r > 2; r -= 2) g.ellipse(x, 0, r * 1.2, r * 0.75).fill({ color: BLUSH, alpha: 0.12 });
    }),
    124,
    24,
    62,
    12,
  );
  for (const h of HORNS) add(`horn_${h}`, (c) => drawHorn(c, h), 64, 60, 44, 52);
  for (const w of WINGS) add(`wing_${w}`, (c) => drawWing(c, w), 104, 108, 84, 80);
  add('egg', gfx(drawEgg), 96, 118, 48, 112);
  for (let i = 1; i <= 3; i++)
    add(
      `crack_${i}`,
      gfx((g) => drawCrack(g, i)),
      96,
      118,
      48,
      112,
    );
  add('shell_hat', gfx(drawShellHat), 72, 36, 36, 30);
  add(
    'tuft',
    gfx((g) => {
      for (const x of [-6, 0, 6]) g.ellipse(x, -9, 4 + 1.6, 11 + 1.6).fill(OUT);
      for (const x of [-6, 0, 6]) g.ellipse(x, -9, 4, 11).fill(0xfff1c9);
    }),
    30,
    26,
    15,
    22,
  );
  add(
    'spot',
    gfx((g) => {
      for (let r = 14; r > 1; r -= 1.5) g.circle(0, 0, r).fill({ color: 0xffffff, alpha: 0.1 });
      g.circle(0, 0, 5).fill({ color: 0xffffff, alpha: 0.9 });
    }),
    32,
    32,
    16,
    16,
  );
  add(
    'aura',
    gfx((g) => {
      for (let r = 120; r > 4; r -= 4) g.ellipse(0, 0, r, r * 0.95).fill({ color: 0xffffff, alpha: 0.035 });
    }),
    244,
    232,
    122,
    116,
  );
  for (let i = 0; i < 4; i++)
    add(
      `fruit_${i}`,
      gfx((g) => drawFruit(g, i)),
      34,
      36,
      17,
      19,
    );
  for (const t of TOYS) add(`toy_${t}`, (c) => drawToy(c, t), 52, 78, 26, 74);
  for (let s = 0; s < 4; s++)
    for (let h = 0; h < 4; h++)
      add(
        `kid_head_${s}_${h}`,
        gfx((g) => drawKidHead(g, s, h)),
        42,
        40,
        21,
        34,
      );
  add(
    'kid_body_idle',
    gfx((g) => drawKidBody(g, false)),
    40,
    34,
    20,
    30,
  );
  add(
    'kid_body_cheer',
    gfx((g) => drawKidBody(g, true)),
    46,
    48,
    23,
    44,
  );
  add('kid_legs', gfx(drawKidLegs), 30, 22, 15, 18);
  add('scarf', gfx(drawScarf), 32, 24, 16, 6);
  add('crown', gfx(drawCrown), 38, 26, 19, 22);
  add(
    'heart',
    gfx((g) => drawHeart(g, 1)),
    26,
    22,
    13,
    11,
  );
  add(
    'big_heart',
    gfx((g) => drawHeart(g, 5.5)),
    124,
    102,
    62,
    50,
  );
  add('zzz', gfx(drawZzz), 20, 20, 10, 10);
  add(
    'crumb',
    gfx((g) => g.circle(0, 0, 3).fill(0xffffff)),
    10,
    10,
    5,
    5,
  );
  add(
    'shadow',
    gfx((g) => {
      for (let i = 8; i >= 1; i--) g.ellipse(0, 0, 10 + i * 9, 3 + i * 2.3).fill({ color: 0x3b2418, alpha: 0.06 });
    }),
    186,
    46,
    93,
    23,
  );
  add(
    'glow',
    gfx((g) => {
      for (let r = 40; r > 2; r -= 3) g.ellipse(0, 0, r, r * 0.8).fill({ color: 0xfff3b0, alpha: 0.06 });
    }),
    84,
    68,
    42,
    34,
  );
  add('firefly', gfx(drawFirefly), 24, 24, 12, 12);
  add('bug', gfx(drawBug), 56, 52, 30, 24);
  add(
    'nest_front',
    gfx((g) => drawNestFront(g, hints.nestW)),
    hints.nestW + 14,
    52,
    hints.nestW / 2 + 7,
    22,
  );
  add(
    'sign',
    gfx((g) => drawSign(g, hints.sign.w, hints.sign.h)),
    hints.sign.w + 6,
    hints.sign.h + 22,
    3,
    3,
  );
  add(
    'poll_board',
    gfx((g) => drawSign(g, hints.poll.w, hints.poll.h)),
    hints.poll.w + 6,
    hints.poll.h + 22,
    3,
    3,
  );
  add(
    'plaque',
    gfx((g) => drawPlaque(g, hints.plaqueW)),
    hints.plaqueW + 8,
    38,
    hints.plaqueW / 2 + 4,
    19,
  );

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
  if (Hh * RES > 2048) console.warn(`Canavar atlası 2048 sınırını aşıyor (${Math.ceil(W * RES)}x${Math.ceil(Hh * RES)})`);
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
  const mon: CanavarTextures['mon'] = {};
  for (const pid of PALETTE_IDS)
    mon[pid] = {
      body: get(`mon_${pid}_body`),
      belly: get(`mon_${pid}_belly`),
      head: get(`mon_${pid}_head`),
      ear: get(`mon_${pid}_ear`),
      arm: get(`mon_${pid}_arm`),
      foot: get(`mon_${pid}_foot`),
      tail: get(`mon_${pid}_tail`),
      mane: get(`mon_${pid}_mane`),
    };
  const rec = <K extends string>(keys: readonly K[], pre: string) => Object.fromEntries(keys.map((k) => [k, get(`${pre}${k}`)])) as Record<K, Texture>;
  const tex: CanavarTextures = {
    mon,
    eyes: rec(EYES, 'eyes_'),
    mouth: rec(MOUTHS, 'mouth_'),
    blush: get('blush'),
    horn: rec(HORNS, 'horn_'),
    wing: rec(WINGS, 'wing_'),
    egg: get('egg'),
    crack: [1, 2, 3].map((i) => get(`crack_${i}`)),
    shellHat: get('shell_hat'),
    tuft: get('tuft'),
    spot: get('spot'),
    aura: get('aura'),
    fruit: [0, 1, 2, 3].map((i) => get(`fruit_${i}`)),
    toy: rec(TOYS, 'toy_'),
    kidHead: [0, 1, 2, 3].map((s) => [0, 1, 2, 3].map((h) => get(`kid_head_${s}_${h}`))),
    kidBody: { idle: get('kid_body_idle'), cheer: get('kid_body_cheer') },
    kidLegs: get('kid_legs'),
    scarf: get('scarf'),
    crown: get('crown'),
    heart: get('heart'),
    bigHeart: get('big_heart'),
    zzz: get('zzz'),
    crumb: get('crumb'),
    shadow: get('shadow'),
    glow: get('glow'),
    firefly: get('firefly'),
    bug: get('bug'),
    nestFront: get('nest_front'),
    sign: get('sign'),
    pollBoard: get('poll_board'),
    plaque: get('plaque'),
    source: 'procedural',
    atlasSize: { w: Math.ceil(W * RES), h: Math.ceil(Hh * RES) },
  };
  tex.source = used === 0 ? 'procedural' : missing === 0 ? 'sprites' : 'mixed';
  return tex;
}

export { KID_SHIRTS };
