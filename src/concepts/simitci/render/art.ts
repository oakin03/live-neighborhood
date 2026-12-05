import { Container, FillGradient, Graphics, Rectangle, Sprite, type Application, type Texture } from 'pixi.js';
import type { Layout } from '../../../../web/overlay/src/layout.js';
import { bake } from '../../../../web/overlay/src/textures.js';
import { APRONS, GOLD_APRON, hashKey } from '../shared.js';

/**
 * Simitçi Fırını çizimleri (hepsi kodla, dosyasız; açılışta bir kez dokuya pişirilir — docs/mahalle-stil.md):
 * sabah ışıklı taş fırın + tezgâh + iş masası + sokak parkesi, ürün dokuları (simit, poğaça, açma, pide), çırak karakterleri.
 */

export const INK = 0x3b2a20;
const SKINS = [0xf2c9a0, 0xe0a97a, 0xc98b5e, 0x9a6440] as const;

export interface Geom {
  W: number;
  H: number;
  vert: boolean;
  wallTop: number;
  ground: number;
  roofY: number;
  chimney: { x: number; top: number };
  oven: { x: number; y: number; w: number; h: number };
  eyes: { x: number; y: number; w: number; h: number }[];
  table: { x: number; y: number; w: number };
  dough: { x: number; y: number };
  counter: { x: number; y: number; w: number; h: number };
  awning: { x: number; y: number; w: number; h: number };
  menu: { x: number; y: number; w: number; h: number };
  sign: { x: number; y: number; w: number; h: number };
  board: { x: number; y: number; w: number; h: number };
  jar: { x: number; y: number };
  samovar: { x: number; y: number };
  baskets: { x: number; y: number }[];
  cart: { x: number; y: number };
  /** tepsi yerleri */
  shape: { x: number; y: number; dx: number };
  queue: { x: number; y: number; dx: number };
  out: { x: number; y: number; dx: number };
  lead: { x: number; y: number };
  guests: { x: number; y: number; dx: number; dy: number; per: number };
  rows: { y0: number; dy: number; cols: number; x0: number; dx: number; n: number };
  /** tepsi/çırak ölçeği */
  ps: number;
}

export function geom(L: Layout): Geom {
  const vert = L.orientation === 'vertical';
  if (vert)
    return {
      W: L.width,
      H: L.height,
      vert,
      wallTop: 300,
      ground: 700,
      roofY: 250,
      chimney: { x: 110, top: 150 },
      oven: { x: 70, y: 505, w: 290, h: 195 },
      eyes: [
        { x: 150, y: 636, w: 84, h: 70 },
        { x: 280, y: 636, w: 84, h: 70 },
      ],
      table: { x: 55, y: 722, w: 290 },
      dough: { x: 200, y: 712 },
      counter: { x: 395, y: 595, w: 275, h: 105 },
      awning: { x: 380, y: 475, w: 305, h: 52 },
      menu: { x: 398, y: 530, w: 258, h: 44 },
      sign: { x: 215, y: 496, w: 250, h: 44 },
      board: { x: 395, y: 646, w: 275, h: 46 },
      jar: { x: 425, y: 595 },
      samovar: { x: 640, y: 595 },
      baskets: [
        { x: 480, y: 595 },
        { x: 540, y: 595 },
        { x: 590, y: 595 },
      ],
      cart: { x: 610, y: 790 },
      shape: { x: 95, y: 722, dx: 55 },
      queue: { x: 258, y: 722, dx: 38 },
      out: { x: 450, y: 595, dx: 80 },
      lead: { x: 372, y: 790 },
      guests: { x: 405, y: 770, dx: 42, dy: 36, per: 5 },
      rows: { y0: 812, dy: 46, cols: 15, x0: 58, dx: 44, n: 4 },
      ps: 1,
    };
  return {
    W: L.width,
    H: L.height,
    vert,
    wallTop: 50,
    ground: 420,
    roofY: 14,
    chimney: { x: 160, top: 0 },
    oven: { x: 110, y: 180, w: 330, h: 240 },
    eyes: [
      { x: 205, y: 352, w: 92, h: 84 },
      { x: 350, y: 352, w: 92, h: 84 },
    ],
    table: { x: 90, y: 440, w: 330 },
    dough: { x: 255, y: 430 },
    counter: { x: 760, y: 300, w: 400, h: 120 },
    awning: { x: 740, y: 215, w: 440, h: 54 },
    menu: { x: 745, y: 166, w: 258, h: 44 },
    sign: { x: 420, y: 168, w: 250, h: 50 },
    board: { x: 760, y: 360, w: 400, h: 50 },
    jar: { x: 790, y: 300 },
    samovar: { x: 1120, y: 300 },
    baskets: [
      { x: 850, y: 300 },
      { x: 940, y: 300 },
      { x: 1030, y: 300 },
    ],
    cart: { x: 1205, y: 470 },
    shape: { x: 135, y: 440, dx: 62 },
    queue: { x: 330, y: 440, dx: 40 },
    out: { x: 830, y: 300, dx: 95 },
    lead: { x: 470, y: 485 },
    guests: { x: 800, y: 480, dx: 48, dy: 0, per: 9 },
    rows: { y0: 520, dy: 62, cols: 20, x0: 150, dx: 50, n: 3 },
    ps: 1,
  };
}

const lerpC = (a: number, b: number, t: number): number => {
  const ar = (a >> 16) & 255;
  const ag = (a >> 8) & 255;
  const ab = a & 255;
  const br = (b >> 16) & 255;
  const bg = (b >> 8) & 255;
  const bb = b & 255;
  return (Math.round(ar + (br - ar) * t) << 16) | (Math.round(ag + (bg - ag) * t) << 8) | Math.round(ab + (bb - ab) * t);
};
export const mix = lerpC;

// ------------------------------------------------------------------ arka plan

export function makeBackground(app: Application, G: Geom): Sprite {
  const c = new Container();
  const g = new Graphics();
  c.addChild(g);
  const { W, H } = G;
  // gökyüzü: sabah (lavanta → şeftali → bal)
  const sky = new FillGradient({
    type: 'linear',
    start: { x: 0, y: 0 },
    end: { x: 0, y: 1 },
    colorStops: [
      { offset: 0, color: 0x8fb4de },
      { offset: 0.45, color: 0xc9b8dc },
      { offset: 0.75, color: 0xf6c99a },
      { offset: 1, color: 0xffdda0 },
    ],
    textureSpace: 'local',
  });
  g.rect(0, 0, W, H).fill(sky);
  // güneş halesi (solda alçak)
  for (let i = 8; i >= 1; i--) g.circle(70, G.roofY + 10, 22 + i * 16).fill({ color: 0xfff1c9, alpha: 0.07 });
  g.circle(70, G.roofY + 10, 24).fill(0xfff1c9);
  // uzak mahalle: pastel evler (hatsız, ufuk rengine açılmış)
  const far = [0xe8a593, 0xa8d5c2, 0xf5d58a, 0x9cc7e0, 0xc9b3d9];
  for (let i = 0; i < 9; i++) {
    const w = 60 + ((i * 37) % 40);
    const h = 40 + ((i * 53) % 50);
    const x = i * (W / 8) - 20;
    g.rect(x, G.roofY - h, w, h + 10).fill({ color: lerpC(far[i % far.length] as number, 0xffdda0, 0.45), alpha: 0.9 });
    g.poly([x - 4, G.roofY - h, x + w / 2, G.roofY - h - 22, x + w + 4, G.roofY - h]).fill({ color: lerpC(0xc9623f, 0xffdda0, 0.5), alpha: 0.9 });
  }
  // ---- fırın binası: duvar
  const wx = 14;
  const ww = W - 28;
  g.rect(wx, G.wallTop, ww, G.ground - G.wallTop).fill(0xf3e3c3).stroke({ width: 2, color: INK });
  for (let y = G.wallTop + 26; y < G.ground - 40; y += 26) g.moveTo(wx, y).lineTo(wx + ww, y).stroke({ width: 1, color: 0xc8b79d, alpha: 0.35 });
  // taş kaide
  g.rect(wx, G.ground - 34, ww, 34).fill(0xc8b79d).stroke({ width: 2, color: INK });
  for (let x = wx + 20; x < wx + ww; x += 46) g.moveTo(x, G.ground - 34).lineTo(x, G.ground).stroke({ width: 1.2, color: 0x8c7964, alpha: 0.7 });
  // çatı (kiremit) + saçak
  g.poly([wx - 8, G.wallTop + 4, wx + 22, G.roofY + 20, wx + ww - 22, G.roofY + 20, wx + ww + 8, G.wallTop + 4])
    .fill(0xc9623f)
    .stroke({ width: 2, color: INK });
  for (let x = wx + 10; x < wx + ww - 10; x += 22) g.moveTo(x, G.roofY + 22).lineTo(x - 6, G.wallTop + 2).stroke({ width: 1.4, color: 0xa84d33, alpha: 0.8 });
  g.rect(wx - 8, G.wallTop - 2, ww + 16, 10).fill(0xa84d33).stroke({ width: 2, color: INK });
  // baca (fırının üstünden çıkar)
  g.rect(G.chimney.x - 16, G.chimney.top, 32, G.oven.y - G.chimney.top + 20)
    .fill(0xb9a48c)
    .stroke({ width: 2, color: INK });
  g.rect(G.chimney.x - 21, G.chimney.top - 8, 42, 14).fill(0xa38f78).stroke({ width: 2, color: INK });
  for (let y = G.chimney.top + 14; y < G.oven.y; y += 18) g.moveTo(G.chimney.x - 16, y).lineTo(G.chimney.x + 16, y).stroke({ width: 1, color: 0x8c7964, alpha: 0.7 });
  // tezgâh arkası: dükkân penceresi (karanlık iç + raflar)
  const c0 = G.counter;
  const winY = c0.y - (G.vert ? 130 : 105);
  g.roundRect(c0.x - 6, winY, c0.w + 12, c0.y - winY, 8).fill(0x6b4a3a).stroke({ width: 2, color: INK });
  g.rect(c0.x + 4, winY + 8, c0.w - 8, c0.y - winY - 12).fill(0xffe3b0);
  for (let i = 1; i <= 2; i++) g.rect(c0.x + 4, winY + 8 + (i * (c0.y - winY - 12)) / 3, c0.w - 8, 5).fill(0xb07a4f);
  // fırın gövdesi (taş kubbe)
  const o = G.oven;
  g.roundRect(o.x, o.y + o.h * 0.3, o.w, o.h * 0.7, 10).fill(0xb9a48c).stroke({ width: 2.4, color: INK });
  g.ellipse(o.x + o.w / 2, o.y + o.h * 0.34, o.w / 2, o.h * 0.36).fill(0xc8b79d).stroke({ width: 2.4, color: INK });
  g.ellipse(o.x + o.w * 0.4, o.y + o.h * 0.18, o.w * 0.2, o.h * 0.1).fill({ color: 0xfff1d0, alpha: 0.25 });
  for (let r = 0; r < 6; r++) {
    const y = o.y + o.h * 0.3 + r * 22;
    g.moveTo(o.x + 2, y).lineTo(o.x + o.w - 2, y).stroke({ width: 1, color: 0x8c7964, alpha: 0.7 });
    for (let x = o.x + 20 + (r % 2) * 18; x < o.x + o.w - 6; x += 36) g.moveTo(x, y).lineTo(x, y + 22).stroke({ width: 1, color: 0x8c7964, alpha: 0.7 });
  }
  // fırın gözleri (içi karanlık, kor rengi sabit; canlı parıltı sahnede)
  for (const e of G.eyes) {
    const x = e.x - e.w / 2;
    const y = e.y - e.h / 2;
    g.roundRect(x - 6, y - 6, e.w + 12, e.h + 12, e.w / 2).fill(0xa38f78).stroke({ width: 2, color: INK });
    g.roundRect(x, y, e.w, e.h, e.w / 2).fill(0x2a1a12);
    g.roundRect(x + 6, y + e.h * 0.45, e.w - 12, e.h * 0.55 - 4, 8).fill(0x5a2a14);
  }
  // iş masası
  const t = G.table;
  g.rect(t.x + 14, t.y, 10, 56).fill(0x5a3a26).stroke({ width: 2, color: INK });
  g.rect(t.x + t.w - 24, t.y, 10, 56).fill(0x5a3a26).stroke({ width: 2, color: INK });
  g.roundRect(t.x, t.y - 6, t.w, 14, 4).fill(0xb07a4f).stroke({ width: 2, color: INK });
  g.ellipse(t.x + t.w * 0.2, t.y - 5, 18, 3).fill({ color: 0xfff6e8, alpha: 0.7 });
  g.ellipse(t.x + t.w * 0.75, t.y - 5, 12, 2.5).fill({ color: 0xfff6e8, alpha: 0.6 });
  // tezgâh
  g.rect(c0.x, c0.y, c0.w, c0.h).fill(0xb07a4f).stroke({ width: 2.4, color: INK });
  for (let x = c0.x + 46; x < c0.x + c0.w; x += 46) g.moveTo(x, c0.y + 14).lineTo(x, c0.y + c0.h).stroke({ width: 1.4, color: 0x8a5a3b, alpha: 0.8 });
  g.roundRect(c0.x - 8, c0.y - 6, c0.w + 16, 16, 5).fill(0x8a5a3b).stroke({ width: 2.4, color: INK });
  g.rect(c0.x + 4, c0.y + 10, 40, 4).fill({ color: 0xfff1d0, alpha: 0.25 });
  // sokak parkesi
  const gy = G.ground;
  g.rect(0, gy, W, H - gy).fill(0xc8b79d);
  g.rect(0, gy, W, 6).fill(0xa38f78);
  let row = 0;
  for (let y = gy + 6; y < H; y += 30 + row * 3, row++) {
    g.moveTo(0, y).lineTo(W, y).stroke({ width: 1.4, color: 0x8c7964, alpha: 0.7 });
    const step = 54 + row * 3;
    for (let x = (row % 2) * (step / 2); x < W; x += step) g.moveTo(x, y).lineTo(x, y + 30 + row * 3).stroke({ width: 1.2, color: 0x8c7964, alpha: 0.6 });
  }
  // sıcak sabah ışığı (soldan) + lavanta gölge zemin
  g.ellipse(G.oven.x + G.oven.w / 2, G.ground + 14, G.oven.w * 0.6, 12).fill({ color: 0x3b2418, alpha: 0.2 });
  g.ellipse(c0.x + c0.w / 2, G.ground + 14, c0.w * 0.6, 12).fill({ color: 0x3b2418, alpha: 0.2 });
  const tex = bake(app, c, new Rectangle(0, 0, W, H), 1);
  return new Sprite(tex);
}

// ------------------------------------------------------------------ ürünler

export type ProductTex = { raw: Texture; baked: Texture };

function productGraphic(id: number, baked: boolean): Graphics {
  const g = new Graphics();
  const body = baked ? 0xd9913f : 0xf0dcae;
  const edge = baked ? 0xa8642a : 0xcdb27d;
  const hi = baked ? 0xf0b768 : 0xfff1cc;
  switch (id) {
    case 0: // simit: halka + susam
      g.circle(0, 0, 13).fill(body).stroke({ width: 2, color: INK });
      g.circle(0, 0, 5).cut();
      g.circle(0, 0, 5).stroke({ width: 1.6, color: INK });
      g.circle(-4, -6, 3).fill({ color: hi, alpha: 0.8 });
      if (baked) for (const [x, y] of [[-9, -2], [9, 3], [3, -10], [-3, 10], [8, -7], [-8, 7]] as const) g.ellipse(x, y, 1.6, 1).fill(0xfff1c9);
      break;
    case 1: // poğaça: kabarık çörek, üstü yumurta sarısı
      g.ellipse(0, 0, 14, 10).fill(body).stroke({ width: 2, color: INK });
      g.ellipse(0, -3, 9, 4.5).fill(baked ? 0xe8a44a : 0xf6e7c2);
      g.ellipse(-4, -4, 4, 2).fill({ color: hi, alpha: 0.8 });
      break;
    case 2: // açma: kıvrımlı yuvarlak
      g.circle(0, 0, 12).fill(body).stroke({ width: 2, color: INK });
      g.moveTo(0, 0).bezierCurveTo(6, -2, 7, 6, 0, 7).bezierCurveTo(-8, 8, -9, -5, 0, -7).stroke({ width: 1.6, color: edge });
      g.circle(-4, -6, 2.5).fill({ color: hi, alpha: 0.8 });
      break;
    default: // pide: uzun oval, çentikli
      g.ellipse(0, 0, 18, 8).fill(body).stroke({ width: 2, color: INK });
      for (let i = -2; i <= 2; i++) g.moveTo(i * 6 - 2, -4).lineTo(i * 6 + 2, 4).stroke({ width: 1.4, color: edge });
      g.ellipse(-6, -3, 5, 1.8).fill({ color: hi, alpha: 0.8 });
  }
  return g;
}

export function makeProducts(app: Application): ProductTex[] {
  const out: ProductTex[] = [];
  for (let i = 0; i < 4; i++) {
    const f = (baked: boolean) => {
      const c = new Container();
      c.addChild(productGraphic(i, baked));
      return bake(app, c, new Rectangle(-20, -16, 40, 32), 2);
    };
    out.push({ raw: f(false), baked: f(true) });
  }
  return out;
}

export function makeCup(app: Application): Texture {
  const c = new Container();
  const g = new Graphics();
  g.ellipse(0, 8, 10, 3).fill(0xfff6e8).stroke({ width: 1.6, color: INK });
  g.poly([-6, -8, 6, -8, 4.5, 7, -4.5, 7]).fill(0xe8504a).stroke({ width: 1.6, color: INK });
  g.poly([-5.5, -4, 5.5, -4, 5, -8, -5, -8]).fill(0xffe9c9);
  g.rect(-4, -3, 8, 1.6).fill({ color: 0xffffff, alpha: 0.5 });
  c.addChild(g);
  return bake(app, c, new Rectangle(-12, -12, 24, 24), 3);
}

export function makeBadge(app: Application): Texture {
  const c = new Container();
  const g = new Graphics();
  g.poly([-3, 2, -6, 10, -1, 7, 1, 11, 2, 2]).fill(0xe8504a).stroke({ width: 1, color: INK });
  g.circle(0, -1, 5).fill(GOLD_APRON).stroke({ width: 1.4, color: INK });
  g.circle(0, -1, 2).fill(0xfff1c9);
  c.addChild(g);
  return bake(app, c, new Rectangle(-8, -8, 16, 20), 3);
}

export function makeDough(app: Application): Texture {
  const c = new Container();
  const g = new Graphics();
  g.ellipse(0, 0, 30, 20).fill(0xf6e7c2).stroke({ width: 2.4, color: INK });
  g.ellipse(-9, -7, 11, 6).fill({ color: 0xfffaf0, alpha: 0.7 });
  g.ellipse(10, 8, 12, 6).fill({ color: 0xcdb27d, alpha: 0.35 });
  c.addChild(g);
  return bake(app, c, new Rectangle(-34, -24, 68, 48), 2);
}

export function makeTray(app: Application): Texture {
  const c = new Container();
  const g = new Graphics();
  g.roundRect(-40, -3, 80, 16, 4).fill(0xa38f78).stroke({ width: 2, color: INK });
  g.rect(-36, 0, 72, 3).fill({ color: 0xd9ccb6, alpha: 0.8 });
  c.addChild(g);
  return bake(app, c, new Rectangle(-44, -6, 88, 24), 2);
}

// ------------------------------------------------------------------ çıraklar

const texCache = new Map<number, Texture>();

/** Çırak: ayak noktası (0,0) = doku tabanı. Önlük 0..7 = APRONS, 8 = altın. */
export function personTexture(app: Application, apron: number, hat: number, key: string): Texture {
  const skin = hashKey(`${key}#ten`) % SKINS.length;
  const id = (apron * 8 + hat) * 8 + skin;
  const have = texCache.get(id);
  if (have) return have;
  const col = apron >= APRONS.length ? GOLD_APRON : (APRONS[apron] as number);
  const sk = SKINS[skin] as number;
  const g = new Graphics();
  // bacaklar + ayakkabı
  g.roundRect(-8, -14, 6, 14, 2).fill(0x5a3a26).stroke({ width: 2, color: INK });
  g.roundRect(2, -14, 6, 14, 2).fill(0x5a3a26).stroke({ width: 2, color: INK });
  // gövde (gömlek) + önlük
  g.roundRect(-12, -36, 24, 26, 7).fill(0xfff6e8).stroke({ width: 2.2, color: INK });
  g.roundRect(-8.5, -30, 17, 20, 4).fill(col).stroke({ width: 1.6, color: INK });
  g.rect(-5, -23, 10, 6).fill({ color: 0x000000, alpha: 0.13 });
  g.rect(-8, -30, 4, 3).fill({ color: 0xffffff, alpha: 0.3 });
  if (apron >= APRONS.length) g.roundRect(-8.5, -30, 17, 20, 4).stroke({ width: 1.2, color: 0xfff1c9 });
  // kollar
  g.circle(-13, -28, 3.6).fill(sk).stroke({ width: 1.6, color: INK });
  g.circle(13, -28, 3.6).fill(sk).stroke({ width: 1.6, color: INK });
  // kafa
  g.circle(0, -45, 11).fill(sk).stroke({ width: 2.2, color: INK });
  g.circle(-4, -46, 1.7).fill(INK);
  g.circle(4, -46, 1.7).fill(INK);
  g.circle(-6.5, -42, 2).fill({ color: 0xff8fa3, alpha: 0.45 });
  g.circle(6.5, -42, 2).fill({ color: 0xff8fa3, alpha: 0.45 });
  g.moveTo(-3, -41).quadraticCurveTo(0, -38.5, 3, -41).stroke({ width: 1.4, color: INK });
  // şapka
  if (hat === 1) {
    g.moveTo(-11, -49).bezierCurveTo(-11, -62, 11, -62, 11, -49).fill(0x6a7a9a).stroke({ width: 2, color: INK });
    g.roundRect(-13, -51, 26, 4, 2).fill(0x56668a).stroke({ width: 1.6, color: INK });
  } else if (hat === 2) {
    g.ellipse(0, -55, 12, 8).fill(0x9a4a4a).stroke({ width: 2, color: INK });
    g.circle(0, -63, 3).fill(0xe8a593).stroke({ width: 1.4, color: INK });
  } else if (hat === 3) {
    g.roundRect(-9, -56, 18, 9, 3).fill(0xfffaf0).stroke({ width: 2, color: INK });
    g.circle(-6, -62, 6).fill(0xfffaf0).stroke({ width: 2, color: INK });
    g.circle(6, -62, 6).fill(0xfffaf0).stroke({ width: 2, color: INK });
    g.circle(0, -65, 7).fill(0xfffaf0).stroke({ width: 2, color: INK });
    g.roundRect(-9, -56, 18, 9, 3).fill(0xfffaf0);
  } else {
    g.moveTo(-10, -49).quadraticCurveTo(0, -59, 10, -49).quadraticCurveTo(0, -53, -10, -49).fill(0x5a3a26).stroke({ width: 1.6, color: INK });
  }
  const c = new Container();
  c.addChild(g);
  const tex = bake(app, c, new Rectangle(-20, -72, 40, 74), 2);
  texCache.set(id, tex);
  return tex;
}

/** çırak dokusu tabanı: anahtar noktası (ayak) doku içinde (0.5, 72/74) */
export const PERSON_ANCHOR = { x: 0.5, y: 72 / 74 };
