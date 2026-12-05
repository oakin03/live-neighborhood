import { Container, Graphics, Rectangle, type Application, type Texture } from 'pixi.js';
import { FROG_COLORS } from '../shared.js';

/**
 * Kurbağa Korosu dokuları — "Sevimli Mahalle" stili (docs/mahalle-stil.md): yuvarlak, büyük gözlü, tek parça siluet dış hattı (2,4 px).
 * Hepsi açılışta Pixi Graphics ile çizilip küçük dokulara pişirilir (dosya yok). Kurbağa 64x60 mantıksal birim, ayak merkezi (32, 55).
 */
const RES = 2;
const OW = 2.4;
const OUT = 0x3b2a20;
const SHADE = 0x6b4a7a;
const RIM = 0xfff1d0;
export const FROG_W = 64;
export const FROG_H = 60;
/** kurbağa dokusunda ayak merkezi (anchor) */
export const FROG_AX = 0.5;
export const FROG_AY = 55 / 60;

export const mix = (a: number, b: number, t: number) => {
  const r = Math.round(((a >> 16) & 255) * (1 - t) + ((b >> 16) & 255) * t);
  const g = Math.round(((a >> 8) & 255) * (1 - t) + ((b >> 8) & 255) * t);
  const bl = Math.round((a & 255) * (1 - t) + (b & 255) * t);
  return (r << 16) | (g << 8) | bl;
};

export interface FrogTextures {
  body: Texture[];
  sac: Texture;
  mouth: Texture;
  /** HATS indeksi → doku (0 = şapkasız → null). Orijin: alt orta */
  hats: (Texture | null)[];
  neck: Texture;
  badge: Texture;
  baton: Texture;
  pad: Texture[];
  flower: Texture;
  podium: Texture;
  lantern: Texture;
  /** ışık hüzmesi (additive, tepe üstte) */
  cone: Texture;
}

function bake(app: Application, g: Graphics, w: number, h: number): Texture {
  const c = new Container();
  c.addChild(g);
  const t = app.renderer.generateTexture({ target: c, frame: new Rectangle(0, 0, w, h), resolution: RES, antialias: true });
  c.destroy({ children: true });
  return t;
}

function drawFrog(g: Graphics, color: number): void {
  const dark = mix(color, 0x2a4a3a, 0.28);
  const belly = mix(color, 0xfff6e8, 0.6);
  const O = { width: OW, color: OUT, join: 'round' as const };
  // arka bacaklar (daha koyu)
  g.ellipse(12, 46, 11, 7).fill(dark).stroke(O);
  g.ellipse(52, 46, 11, 7).fill(dark).stroke(O);
  // gövde + kafa
  g.ellipse(32, 36, 23, 18).fill(color).stroke(O);
  g.ellipse(32, 42, 14, 9).fill(belly);
  // ön ayaklar
  g.ellipse(21, 53, 7, 3.4).fill(color).stroke(O);
  g.ellipse(43, 53, 7, 3.4).fill(color).stroke(O);
  // gölge ve parlama (şeklin içinde)
  g.ellipse(38, 44, 15, 7).fill({ color: SHADE, alpha: 0.12 });
  g.ellipse(23, 29, 9, 3.6).fill({ color: RIM, alpha: 0.24 });
  // fırlak gözler
  for (const ex of [20, 44]) {
    g.circle(ex, 19, 9).fill(color).stroke(O);
    g.circle(ex, 19, 6.4).fill(0xfbf7f1);
    g.circle(ex + (ex < 32 ? 1 : -1), 20, 3.7).fill(0x1d1820);
    g.circle(ex - 0.8 + (ex < 32 ? 1 : -1), 18.2, 1.3).fill(0xffffff);
  }
  // yanak allığı + gülümseme
  g.circle(14, 35, 4).fill({ color: 0xff8fa3, alpha: 0.45 });
  g.circle(50, 35, 4).fill({ color: 0xff8fa3, alpha: 0.45 });
  g.moveTo(24, 33).quadraticCurveTo(32, 40, 40, 33).stroke({ width: 2, color: OUT, join: 'round', cap: 'round' });
}

function hat(app: Application, idx: number): Texture | null {
  const g = new Graphics();
  const O = { width: 2, color: OUT, join: 'round' as const };
  const W = 40;
  const H = 30;
  switch (idx) {
    case 1: // kasket
      g.ellipse(20, 24, 14, 5).fill(0xc9623f).stroke(O);
      g.poly([6, 24, 8, 14, 20, 8, 32, 14, 34, 24]).fill(0xe8504a).stroke(O);
      g.circle(20, 8, 2).fill(0xf2b630);
      break;
    case 2: // silindir
      g.ellipse(20, 26, 15, 4).fill(0x3a3350).stroke(O);
      g.roundRect(9, 4, 22, 22, 3).fill(0x4a4268).stroke(O);
      g.rect(9, 18, 22, 5).fill(0xe8504a);
      break;
    case 3: // çiçek
      for (let i = 0; i < 5; i++) {
        const a = (i / 5) * Math.PI * 2 - Math.PI / 2;
        g.circle(20 + Math.cos(a) * 7, 18 + Math.sin(a) * 7, 5)
          .fill(0xff8fb1)
          .stroke({ width: 1.4, color: OUT });
      }
      g.circle(20, 18, 4).fill(0xf2b630).stroke({ width: 1.4, color: OUT });
      break;
    case 4: // fiyonk
      g.poly([20, 18, 3, 8, 3, 28]).fill(0x3f8fd9).stroke(O);
      g.poly([20, 18, 37, 8, 37, 28]).fill(0x3f8fd9).stroke(O);
      g.circle(20, 18, 4.5).fill(0x2f6fb0).stroke(O);
      break;
    case 5: // yaprak
      g.moveTo(6, 26).quadraticCurveTo(10, 4, 34, 8).quadraticCurveTo(32, 26, 6, 26).fill(0x5e9b5a).stroke(O);
      g.moveTo(8, 24).lineTo(28, 12).stroke({ width: 1.4, color: 0x2f5e35 });
      break;
    case 6: // bere
      g.ellipse(20, 24, 15, 5).fill(0xf2b630).stroke(O);
      g.poly([6, 24, 8, 14, 20, 7, 32, 14, 34, 24]).fill(0xe8a593).stroke(O);
      g.circle(20, 6, 4).fill(0xfff6e8).stroke({ width: 1.6, color: OUT });
      break;
    default:
      g.destroy();
      return null;
  }
  return bake(app, g, W, H);
}

export function makeFrogTextures(app: Application): FrogTextures {
  const body = FROG_COLORS.map((c) => {
    const g = new Graphics();
    drawFrog(g, c);
    return bake(app, g, FROG_W, FROG_H);
  });

  const sacG = new Graphics();
  sacG.ellipse(14, 10, 12, 8.5).fill(0xf6b3bf).stroke({ width: 2, color: OUT });
  sacG.ellipse(10, 7, 5, 2.4).fill({ color: 0xffffff, alpha: 0.35 });
  const sac = bake(app, sacG, 28, 20);

  const mouthG = new Graphics();
  mouthG.ellipse(10, 6, 8, 5).fill(0x7a2f3a).stroke({ width: 2, color: OUT });
  mouthG.ellipse(10, 8, 5, 2.6).fill(0xe8727e);
  const mouth = bake(app, mouthG, 20, 12);

  const hats: (Texture | null)[] = [];
  for (let i = 0; i < 7; i++) hats.push(hat(app, i));

  const nG = new Graphics();
  nG.moveTo(2, 2).quadraticCurveTo(20, 18, 38, 2).stroke({ width: 2.2, color: 0xf2b630, cap: 'round' });
  nG.circle(20, 12, 5).fill(0xf2b630).stroke({ width: 1.6, color: OUT });
  nG.ellipse(19, 13, 1.6, 1.3).fill(OUT);
  nG.moveTo(20.4, 13).lineTo(20.4, 8).stroke({ width: 1.2, color: OUT });
  const neck = bake(app, nG, 40, 20);

  const bG = new Graphics();
  const R = [9, 4];
  const pts: number[] = [];
  for (let i = 0; i < 10; i++) {
    const a = -Math.PI / 2 + (i * Math.PI) / 5;
    const r = R[i % 2] as number;
    pts.push(11 + Math.cos(a) * r, 11 + Math.sin(a) * r);
  }
  bG.poly(pts).fill(0xf2b630).stroke({ width: 1.6, color: OUT, join: 'round' });
  const badge = bake(app, bG, 22, 22);

  const btG = new Graphics();
  btG.roundRect(2, 0, 3, 34, 1.5).fill(0xfff1d0).stroke({ width: 1.4, color: OUT });
  btG.circle(3.5, 36, 3.2).fill(0xf2b630).stroke({ width: 1.4, color: OUT });
  const baton = bake(app, btG, 8, 42);

  const pad = [0x4f8f5a, 0x5e9b5a].map((c) => {
    const g = new Graphics();
    g.ellipse(46, 22, 44, 17).fill({ color: 0x1d1820, alpha: 0.28 });
    g.ellipse(46, 19, 42, 16)
      .fill(c)
      .stroke({ width: 1.6, color: mix(c, 0x1d1820, 0.5) });
    g.moveTo(46, 19).lineTo(80, 10).lineTo(84, 22).closePath().fill(0x1f3d3a);
    g.ellipse(34, 14, 18, 4.5).fill({ color: RIM, alpha: 0.14 });
    return bake(app, g, 92, 40);
  });

  const fG = new Graphics();
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    fG.ellipse(16 + Math.cos(a) * 8, 16 + Math.sin(a) * 6, 8, 4)
      .fill(i % 2 ? 0xffb7cf : 0xff8fb1)
      .stroke({ width: 1.2, color: 0x8a4a6a });
  }
  fG.circle(16, 16, 4).fill(0xf2b630);
  const flower = bake(app, fG, 32, 32);

  const pG = new Graphics();
  pG.ellipse(34, 30, 33, 9).fill({ color: 0x1d1820, alpha: 0.3 });
  pG.roundRect(6, 8, 56, 22, 5).fill(0xb07a4f).stroke({ width: OW, color: OUT, join: 'round' });
  pG.roundRect(2, 3, 64, 9, 4).fill(0xc99567).stroke({ width: OW, color: OUT, join: 'round' });
  pG.rect(12, 14, 3, 12).fill({ color: 0x5a3a26, alpha: 0.4 });
  pG.rect(52, 14, 3, 12).fill({ color: 0x5a3a26, alpha: 0.4 });
  const podium = bake(app, pG, 68, 40);

  const lG = new Graphics();
  lG.moveTo(14, 0).lineTo(14, 6).stroke({ width: 1.6, color: OUT });
  lG.roundRect(7, 6, 14, 5, 2).fill(0x5a3a26).stroke({ width: 1.4, color: OUT });
  lG.ellipse(14, 20, 10, 11).fill(0xffd27a).stroke({ width: 1.6, color: OUT });
  lG.ellipse(11, 17, 3.5, 5).fill({ color: 0xffffff, alpha: 0.5 });
  lG.roundRect(8, 30, 12, 4, 2).fill(0x5a3a26).stroke({ width: 1.4, color: OUT });
  const lantern = bake(app, lG, 28, 36);

  // ışık hüzmesi: üstte dar, altta geniş yumuşak üçgen (beyaz → tint)
  const cG = new Graphics();
  for (let i = 0; i < 4; i++) {
    const k = 1 - i * 0.22;
    cG.poly([64 - 6 * k, 0, 64 + 6 * k, 0, 64 + 60 * k, 160, 64 - 60 * k, 160]).fill({ color: 0xffffff, alpha: 0.07 });
  }
  const cone = bake(app, cG, 128, 160);

  return { body, sac, mouth, hats, neck, badge, baton, pad, flower, podium, lantern, cone };
}
