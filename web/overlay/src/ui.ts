import { BitmapText, Container, FillGradient, Graphics, Text, type TextStyleOptions } from 'pixi.js';
import { DISPLAY_FONT, FONT_SMALL, FONT_UI } from './textures.js';

/** HUD ortak renkleri (sıcak düğün paleti: koyu mürdüm zemin, altın kenar, nar pembesi vurgu) */
export const C = {
  panel: 0x1d0b22,
  panel2: 0x2c1030,
  gold: 0xffc857,
  goldDeep: 0xd99a1e,
  pink: 0xff3d6e,
  pinkLight: 0xff8fb1,
  cream: 0xfff4d6,
  teal: 0x3ad6c5,
  ink: 0x12060f,
  white: 0xffffff,
  muted: 0xcdb8d6,
};

export const TIER_COLORS = [0xffffff, 0x8bd3ff, 0x7ee081, 0xffc857, 0xff7ab6, 0xffe066];

/** tr-TR binlik ayraçlı tamsayı (toLocaleString her karede çağrılamayacak kadar yavaş) */
export function fmt(n: number): string {
  const v = Math.round(n);
  const neg = v < 0;
  let x = Math.abs(v);
  if (x < 1000) return neg ? `-${x}` : String(x);
  let out = '';
  while (x >= 1000) {
    const r = x % 1000;
    out = `.${r < 10 ? '00' : r < 100 ? '0' : ''}${r}${out}`;
    x = Math.floor(x / 1000);
  }
  return (neg ? '-' : '') + x + out;
}
export const fill = (tpl: string, v: Record<string, string>): string => tpl.replace(/\{(\w+)\}/g, (_, k: string) => v[k] ?? '');
export const clamp01 = (x: number): number => (x < 0 ? 0 : x > 1 ? 1 : x);
/** emoji ve BitmapFont'ta olmayan sembolleri ayıklar (BitmapText için) */
export const plain = (s: string): string =>
  s
    .replace(/[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}]|\u{FE0F}|\u{200D}/gu, '')
    .replace(/\s+/g, ' ')
    .trim();
export const trunc = (s: string, n: number): string => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

/** Panel: yumuşak gölge + dikey gradyan zemin + altın kenar + üst parlama çizgisi */
export function panel(g: Graphics, x: number, y: number, w: number, h: number, o: { r?: number; border?: number; alpha?: number; top?: number; bottom?: number; glow?: number } = {}): Graphics {
  const r = o.r ?? 16;
  // gölge yalnız aşağı düşer (yatay kayma yok → kartlar ayna simetrik ölçülür)
  g.roundRect(x, y + 5, w, h, r).fill({ color: 0x000000, alpha: 0.35 });
  const grad = new FillGradient({
    type: 'linear',
    start: { x: 0, y: 0 },
    end: { x: 0, y: 1 },
    colorStops: [
      { offset: 0, color: o.top ?? 0x34143a },
      { offset: 1, color: o.bottom ?? 0x170818 },
    ],
    textureSpace: 'local',
  });
  g.roundRect(x, y, w, h, r).fill({ fill: grad, alpha: o.alpha ?? 0.9 });
  if (o.glow) g.roundRect(x - 2, y - 2, w + 4, h + 4, r + 2).stroke({ color: o.glow, width: 3, alpha: 0.35 });
  g.roundRect(x, y, w, h, r).stroke({ color: o.border ?? C.gold, width: 2, alpha: 0.95 });
  g.roundRect(x + 6, y + 3, w - 12, 2, 1).fill({ color: 0xffffff, alpha: 0.12 });
  return g;
}

/** Yalnızca metin değişince yeniden doku üreten Text sarmalayıcı (emoji içeren, seyrek değişen metinler için). */
export class CachedText {
  readonly view: Text;
  private last = '\u0000';
  constructor(style: TextStyleOptions, anchorX = 0.5, anchorY = 0.5) {
    this.view = new Text({ text: '', style, resolution: 2 });
    this.view.anchor.set(anchorX, anchorY);
  }
  set(s: string): boolean {
    if (s === this.last) return false;
    this.last = s;
    this.view.text = s;
    this.view.visible = s !== '';
    return true;
  }
  get value(): string {
    return this.last;
  }
}

/** Yalnızca değişince güncellenen BitmapText */
export class Bt {
  readonly view: BitmapText;
  private last = '\u0000';
  constructor(font: 'ui' | 'small', size: number, anchorX = 0.5, anchorY = 0.5, tint = 0xffffff) {
    this.view = new BitmapText({ text: '', style: { fontFamily: font === 'ui' ? FONT_UI : FONT_SMALL, fontSize: size } });
    this.view.anchor.set(anchorX, anchorY);
    this.view.tint = tint;
  }
  set(s: string): boolean {
    if (s === this.last) return false;
    this.last = s;
    this.view.text = s;
    return true;
  }
}

export function textStyle(fontFamily: string, size: number, color = '#ffffff', o: Partial<TextStyleOptions> = {}): TextStyleOptions {
  return { fontFamily, fontSize: size, fontWeight: 'bold', fill: color, stroke: { color: '#1a0614', width: Math.max(3, size / 6), join: 'round' }, align: 'center', ...o };
}

export function displayStyle(size: number, color = '#ffffff', o: Partial<TextStyleOptions> = {}): TextStyleOptions {
  return { fontFamily: DISPLAY_FONT, fontSize: size, fill: color, stroke: { color: '#2a0716', width: Math.max(4, size / 5), join: 'round' }, align: 'center', dropShadow: { color: '#000000', alpha: 0.45, distance: 3, blur: 2, angle: Math.PI / 2 }, ...o };
}

/** Basit insan ikonu (kuyruk) */
export function peopleIcon(g: Graphics, x: number, y: number, color: number): Graphics {
  for (const [dx, s] of [
    [-7, 0.85],
    [7, 0.85],
    [0, 1],
  ] as const) {
    g.circle(x + dx, y - 5 * s, 4 * s).fill(color);
    g.roundRect(x + dx - 6 * s, y, 12 * s, 9 * s, 4 * s).fill(color);
  }
  return g;
}

/** Davul ikonu */
export function drumIcon(g: Graphics, x: number, y: number, r: number): Graphics {
  g.roundRect(x - r, y - r * 0.62, r * 2, r * 1.24, r * 0.2).fill(0xc62828).stroke({ color: 0x3a0a0a, width: 1.5 });
  for (let i = 0; i < 4; i++) {
    const xx = x - r + (i * r * 2) / 4;
    g.moveTo(xx, y - r * 0.45).lineTo(xx + r / 4, y + r * 0.45).lineTo(xx + r / 2, y - r * 0.45).stroke({ color: 0xfff3e0, width: 1.2 });
  }
  g.ellipse(x - r, y, r * 0.2, r * 0.62).fill(0xf3e2c0);
  g.ellipse(x + r, y, r * 0.2, r * 0.62).fill(0xf3e2c0);
  return g;
}

/** Taç ikonu */
export function crownIcon(g: Graphics, x: number, y: number, s: number, color = C.gold): Graphics {
  g.poly([x - 11 * s, y + 6 * s, x - 12 * s, y - 6 * s, x - 5.5 * s, y, x, y - 9 * s, x + 5.5 * s, y, x + 12 * s, y - 6 * s, x + 11 * s, y + 6 * s]).fill(color).stroke({ color: 0x6b4500, width: 1.4 * s, join: 'round' });
  g.circle(x, y + 1.5 * s, 2 * s).fill(0xe53935);
  return g;
}

export function addAll(c: Container, ...items: { view: Container }[]): void {
  for (const i of items) c.addChild(i.view);
}
