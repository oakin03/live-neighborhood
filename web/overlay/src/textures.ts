import { BitmapFont, Container, FillGradient, Graphics, Rectangle, Text, type Application, type Texture } from 'pixi.js';
import type { CommonTextures } from './sceneApi.js';

/** Türkçe karakterleri içeren önceden üretilmiş bitmap font karakter seti. */
export const TR_CHARS: (string | string[])[] = [['a', 'z'], ['A', 'Z'], ['0', '9'], "çÇğĞıİöÖşŞüÜâÂîÎûÛ …._-'@+#:/%!?,()&*=<>|·—–\"→×♥★"];

export const FONT_NICK = 'HalayNick';
export const FONT_UI = 'HalayUi';
export const FONT_SMALL = 'HalaySmall';

/** Başlıklar için kalın sistem fontu (indirme yok; Windows'ta Arial Black / Segoe UI Black hazır gelir). */
export const DISPLAY_FONT = "'Arial Black', 'Segoe UI Black', 'Arial Bold', Impact, sans-serif";

/**
 * BitmapText fontları — açılışta BitmapFont.install ile Türkçe glifler dahil üretilir.
 * Nick yazıları normal Text yerine BitmapText ile çizilir (her değişimde doku üretmez).
 * Listede olmayan karakterler (ör. Arapça nick) Pixi v8 tarafından ihtiyaç anında dinamik olarak eklenir.
 * Hepsi beyaz üretilir; renk `tint` ile verilir (kontur koyu kaldığı için okunaklı).
 */
export function installFonts(family: string, nickSize: number): void {
  BitmapFont.install({
    name: FONT_NICK,
    style: { fontFamily: family, fontSize: nickSize, fontWeight: 'bold', fill: '#ffffff', stroke: { color: '#140a04', width: 4, join: 'round' } },
    chars: TR_CHARS,
    resolution: 2,
    padding: 3,
  });
  BitmapFont.install({
    name: FONT_UI,
    style: { fontFamily: DISPLAY_FONT, fontSize: 30, fill: '#ffffff', stroke: { color: '#1c0716', width: 6, join: 'round' } },
    chars: TR_CHARS,
    resolution: 1.5,
    padding: 4,
  });
  BitmapFont.install({
    name: FONT_SMALL,
    style: { fontFamily: family, fontSize: 17, fontWeight: 'bold', fill: '#ffffff', stroke: { color: '#12060f', width: 3, join: 'round' } },
    chars: TR_CHARS,
    resolution: 2,
    padding: 2,
  });
}

/** Graphics/Container → doku (açılışta bir kez "pişirilir"). */
export function bake(app: Application, g: Container, frame?: Rectangle, resolution = 2): Texture {
  const t = app.renderer.generateTexture({ target: g, frame, resolution, antialias: true });
  g.destroy({ children: true });
  return t;
}

/** Yumuşak radyal parıltı (merkez opak → kenar şeffaf). */
export function softDisc(g: Graphics, r: number, color = 0xffffff, steps = 18, power = 2): Graphics {
  for (let i = steps; i >= 1; i--) {
    const t = i / steps;
    g.circle(0, 0, r * t).fill({ color, alpha: (1 / steps) * 1.6 * (1 - t ** power) + 0.02 });
  }
  return g;
}

function badge(app: Application, bg: number, rim: number[], letter: string): Texture {
  const c = new Container();
  const g = new Graphics();
  if (rim.length === 2) {
    g.circle(-1, 0, 9).fill(rim[0] as number);
    g.circle(1, 0, 9).fill(rim[1] as number);
  } else g.circle(0, 0, 9.5).fill(rim[0] as number);
  g.circle(0, 0, 7.6).fill(bg);
  const t = new Text({ text: letter, style: { fontFamily: 'Arial', fontWeight: 'bold', fontSize: 11, fill: '#ffffff' } });
  t.anchor.set(0.5);
  t.y = 0.5;
  c.addChild(g, t);
  return bake(app, c, new Rectangle(-10, -10, 20, 20), 3);
}

export function makeCommonTextures(app: Application): CommonTextures {
  const heart = new Graphics()
    .circle(-6, -3, 7)
    .circle(6, -3, 7)
    .poly([-12.6, 0, 12.6, 0, 0, 14])
    .fill(0xff2d55)
    .circle(-6.5, -5, 2.6)
    .fill({ color: 0xffffff, alpha: 0.65 });
  const heartW = new Graphics().circle(-6, -3, 7).circle(6, -3, 7).poly([-12.6, 0, 12.6, 0, 0, 14]).fill(0xffffff);
  const confetti = new Graphics().rect(0, 0, 10, 6).fill(0xffffff).rect(0, 0, 10, 2).fill({ color: 0x000000, alpha: 0.18 });
  const star = new Graphics();
  const pts: number[] = [];
  for (let i = 0; i < 10; i++) {
    const r = i % 2 === 0 ? 10 : 4.2;
    const a = -Math.PI / 2 + (i * Math.PI) / 5;
    pts.push(Math.cos(a) * r, Math.sin(a) * r);
  }
  star.poly(pts).fill(0xffffff);
  const dot = new Graphics().circle(0, 0, 4).fill(0xffffff);
  const spark = softDisc(new Graphics(), 16, 0xffffff, 14, 1.4);
  const soft = softDisc(new Graphics(), 64, 0xffffff, 24, 2);
  const ring = new Graphics().ellipse(0, 0, 30, 10).stroke({ color: 0xffffff, width: 4 });
  const note = new Graphics()
    .ellipse(-4, 8, 5, 3.6)
    .fill(0xffffff)
    .rect(0, -10, 2, 18)
    .fill(0xffffff)
    .poly([0, -10, 9, -6, 9, -2, 2, -5])
    .fill(0xffffff);
  const petal = new Graphics().ellipse(0, 0, 6, 3.4).fill(0xffffff).ellipse(-1.5, -0.8, 3, 1.2).fill({ color: 0xffffff, alpha: 0.5 });
  const pill = new Graphics().roundRect(0, 0, 32, 32, 16).fill(0xffffff);
  const streak = new Graphics();
  const sg = new FillGradient({ type: 'linear', start: { x: 0, y: 0 }, end: { x: 1, y: 0 }, colorStops: [{ offset: 0, color: 'rgba(255,255,255,0)' }, { offset: 0.5, color: 'rgba(255,255,255,0.85)' }, { offset: 1, color: 'rgba(255,255,255,0)' }], textureSpace: 'local' });
  streak.rect(0, 0, 64, 16).fill(sg);
  return {
    heart: bake(app, heart),
    heartWhite: bake(app, heartW),
    confetti: bake(app, confetti),
    star: bake(app, star),
    dot: bake(app, dot),
    spark: bake(app, spark, undefined, 1),
    soft: bake(app, soft, undefined, 1),
    ring: bake(app, ring),
    note: bake(app, note),
    petal: bake(app, petal),
    pill: bake(app, pill, undefined, 1),
    streak: bake(app, streak, undefined, 1),
    platform: {
      t: badge(app, 0x111111, [0x25f4ee, 0xfe2c55], 'T'),
      y: badge(app, 0xe62117, [0xffffff], 'Y'),
      m: badge(app, 0x5f6b7a, [0xc9d3df], 'M'),
    },
  };
}

export const hex = (css: string): number => Number.parseInt(css.replace('#', ''), 16) || 0xffffff;

export function lerpColor(a: number, b: number, t: number): number {
  const ar = (a >> 16) & 255,
    ag = (a >> 8) & 255,
    ab = a & 255;
  const br = (b >> 16) & 255,
    bg = (b >> 8) & 255,
    bb = b & 255;
  return (Math.round(ar + (br - ar) * t) << 16) | (Math.round(ag + (bg - ag) * t) << 8) | Math.round(ab + (bb - ab) * t);
}
