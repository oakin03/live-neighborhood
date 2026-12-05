import { Assets, Container, Graphics, Rectangle, Texture, type Application, type Spritesheet } from 'pixi.js';

/**
 * Halay karakter dokuları (şartname §10: konsept başına TEK atlas, ≤ 2048×2048).
 *
 * Gerçek sprite sheet varsa (assets/sprites/halay/atlas.json — tools/atlas-pack.ts ile üretilir) oradan,
 * yoksa açılışta Pixi Graphics ile çizilip TEK bir atlas dokusuna "pişirilen" procedural karakterler kullanılır.
 * Eksik kareler tek tek procedural karşılığıyla tamamlanır (sprite sheet kısmen hazırsa da çalışır).
 *
 * Kare adları (sprite sheet hazırlarken bu adları kullanın; orijin = ayak ortası, 1 birim = 1 px @1x):
 *   dancer_<v>_el_<f>     v = 0..7 kıyafet, f = 0..7  el ele adım döngüsü (sağ-sol-vuruş)
 *   dancer_<v>_omuz_<f>   f = 0..3  omuz omuza coşma (kalp yağmuru)
 *   dancer_<v>_clap_<f>   f = 0..1  el çırpma (Çepik)
 *   dancer_<v>_jump_0 · dancer_<v>_diz_0   özel figürler (enerji dolu / öne çıkma)
 *   drummer_<f>, zurna_<f>, bride_<f>, groom_<f>   f = 0..3
 *   mendil_<f> f = 0..3 (tutma noktası orijin), crown, ribbon, shadow, glow
 * El noktaları (el ele tutuşma kolları için) `HANDS` tablosundan okunur; sprite sheet çizerken aynı noktalara uyun.
 */

export const DANCER_VARIANTS = 8;
export type DanceSet = 'el' | 'omuz' | 'clap' | 'jump' | 'diz';
export const SET_FRAMES: Record<DanceSet, number> = { el: 8, omuz: 4, clap: 2, jump: 1, diz: 1 };
/** procedural atlas çözünürlüğü (mantıksal birim başına piksel) */
const RES = 1.5;
const OUT = 0x26140c;

type ArmMode = 'el' | 'omuz' | 'up' | 'clap' | 'low';
interface Pose {
  dip: number;
  lx: number;
  ly: number;
  rx: number;
  ry: number;
  lean: number;
  sw: number;
  arms: ArmMode;
  /** etek savrulması */
  skirt: number;
}
const P = (dip: number, lx: number, ly: number, rx: number, ry: number, lean: number, sw: number, arms: ArmMode = 'el', skirt = 0): Pose => ({ dip, lx, ly, rx, ry, lean, sw, arms, skirt });

/** Halay temel adımı (8 vuruş): sağa adım · sol kapanır · sağa adım · sol vuruş · iniş · diz kırma · geri · sağ vuruş */
const POSES: Record<DanceSet, Pose[]> = {
  el: [
    P(0, -6, 0, 6, 0, 0, 0),
    P(2, -6, 0, 13, 0, 1.5, -2, 'el', 2),
    P(0, 2, 0, 12, 0, 2.5, 0, 'el', 1),
    P(0, -9, -11, 8, 0, 1, -5, 'el', -2),
    P(3, -7, 0, 7, 0, 0, 2),
    P(7, -9, 0, 9, 0, 0, 4, 'el', 0),
    P(2, -13, 0, 3, 0, -2, 0, 'el', -2),
    P(0, -7, 0, 9, -10, -1, -4, 'el', 2),
  ],
  omuz: [P(1, -7, 0, 7, 0, -2, 0, 'omuz', -1), P(5, -8, 0, 8, 0, 0, 0, 'omuz', 0), P(1, -7, 0, 7, 0, 2, 0, 'omuz', 1), P(5, -8, -5, 8, 0, 0, 0, 'omuz', 0)],
  clap: [P(1, -7, 0, 7, 0, 0, 0, 'clap'), P(4, -8, 0, 8, -6, 0, 0, 'clap', 1)],
  jump: [P(-2, -9, -9, 9, -9, 0, 0, 'up', 0)],
  diz: [P(16, -14, 0, 14, 0, 0, 0, 'low', 0)],
};

/** omuz (kol kökü) yüksekliği */
const shoulderY = (p: Pose) => -66 + p.dip;

function handPoints(p: Pose): { lx: number; ly: number; rx: number; ry: number; elx: number; ely: number; erx: number; ery: number } {
  const sy = shoulderY(p);
  const l = p.lean;
  switch (p.arms) {
    case 'omuz':
      return { lx: -29 + l, ly: sy + 1, rx: 29 + l, ry: sy + 1, elx: -19 + l, ely: sy + 3, erx: 19 + l, ery: sy + 3 };
    case 'up':
      return { lx: -16 + l, ly: sy - 25, rx: 16 + l, ry: sy - 25, elx: -18 + l, ely: sy - 10, erx: 18 + l, ery: sy - 10 };
    case 'clap':
      return { lx: -2 + l, ly: sy - 4, rx: 2 + l, ry: sy - 4, elx: -17 + l, ely: sy + 11, erx: 17 + l, ery: sy + 11 };
    case 'low':
      return { lx: -21 + l, ly: sy + 8, rx: 21 + l, ry: sy + 8, elx: -19 + l, ely: sy + 15, erx: 19 + l, ery: sy + 15 };
    default:
      // halay tutuşu: dirsekler aşağıda, eller omuz hizasında serçe parmakla komşuya bağlı ("W" kol)
      return { lx: -17 + l, ly: sy - 1 + p.sw, rx: 17 + l, ry: sy - 1 + p.sw, elx: -19 + l, ely: sy + 13 + p.sw * 0.3, erx: 19 + l, ery: sy + 13 + p.sw * 0.3 };
  }
}

/** Kare başına el noktaları (ayak orijinine göre). `linked` = kollar komşuya uzanabilir mi. */
export interface HandInfo {
  lx: number;
  ly: number;
  rx: number;
  ry: number;
  linked: boolean;
}
export const HANDS: Record<DanceSet, HandInfo[]> = {
  el: [],
  omuz: [],
  clap: [],
  jump: [],
  diz: [],
};
for (const k of Object.keys(POSES) as DanceSet[]) {
  HANDS[k] = POSES[k].map((p) => {
    const h = handPoints(p);
    return { lx: h.lx, ly: h.ly, rx: h.rx, ry: h.ry, linked: p.arms === 'el' || p.arms === 'low' };
  });
}

interface Variant {
  female: boolean;
  shirt: number;
  vest: number;
  lower: number;
  sash: number;
  skin: number;
  hair: number;
  /** başörtüsü / puşi rengi; 0 = yok */
  scarf: number;
  scarf2: number;
  head: 'yazma' | 'pusi' | 'neck' | 'hair' | 'band';
  coins: boolean;
  apron: number;
  trim: number;
}

const GOLD = 0xf2c14e;
const VARIANTS: Variant[] = [
  { female: true, shirt: 0xc62828, vest: 0x1a237e, lower: 0xb71c1c, sash: 0x2e7d32, skin: 0xf1c27d, hair: 0x2b1a10, scarf: 0xffca28, scarf2: 0xffffff, head: 'yazma', coins: true, apron: 0, trim: GOLD },
  { female: false, shirt: 0xf5f1e8, vest: 0x1c1c1c, lower: 0x2a2a2a, sash: 0xc62828, skin: 0xe0ac69, hair: 0x1b1b1b, scarf: 0x111111, scarf2: 0xf0f0f0, head: 'pusi', coins: false, apron: 0, trim: GOLD },
  { female: true, shirt: 0x2e7d32, vest: 0x7b1f2b, lower: 0x1b5e20, sash: 0xffb300, skin: 0xffdbac, hair: 0x4e342e, scarf: 0xfafafa, scarf2: 0xec407a, head: 'yazma', coins: true, apron: 0xd84315, trim: GOLD },
  { female: false, shirt: 0xf3e5c0, vest: 0x5d4037, lower: 0x3e2c22, sash: 0x388e3c, skin: 0xc68642, hair: 0x111111, scarf: 0xc62828, scarf2: 0xfafafa, head: 'neck', coins: false, apron: 0, trim: GOLD },
  { female: true, shirt: 0x6a1b9a, vest: 0xad1457, lower: 0x4a148c, sash: 0xffd54f, skin: 0xe0ac69, hair: 0x1b1b1b, scarf: 0x26c6da, scarf2: 0xffffff, head: 'yazma', coins: false, apron: 0, trim: GOLD },
  { female: false, shirt: 0xdbe9f6, vest: 0x1a237e, lower: 0x1f1f1f, sash: 0xef6c00, skin: 0xf1c27d, hair: 0x2b1a10, scarf: 0, scarf2: 0, head: 'hair', coins: false, apron: 0, trim: 0xd7ccc8 },
  { female: true, shirt: 0xef6c00, vest: 0x00695c, lower: 0xbf360c, sash: 0x8e24aa, skin: 0xc68642, hair: 0x1b1008, scarf: 0xe53935, scarf2: GOLD, head: 'band', coins: true, apron: 0x3949ab, trim: GOLD },
  { female: false, shirt: 0xfafafa, vest: 0x8e1b2c, lower: 0x37474f, sash: 0xffb300, skin: 0xffdbac, hair: 0x212121, scarf: 0x111111, scarf2: 0xe0e0e0, head: 'pusi', coins: false, apron: 0, trim: GOLD },
];

/** Kol (el ele tutuşma) rengi: kollar gömlek kolu rengindedir */
export const SLEEVE: number[] = VARIANTS.map((v) => v.shirt);
export const SKIN: number[] = VARIANTS.map((v) => v.skin);

const darker = (c: number, k = 0.75) => (Math.round(((c >> 16) & 255) * k) << 16) | (Math.round(((c >> 8) & 255) * k) << 8) | Math.round((c & 255) * k);
const lighter = (c: number, k = 0.35) => {
  const f = (x: number) => Math.round(x + (255 - x) * k);
  return (f((c >> 16) & 255) << 16) | (f((c >> 8) & 255) << 8) | f(c & 255);
};

/** dış hatlı kalın çizgi (çizgi film görünümü) */
function limb(g: Graphics, pts: number[], w: number, color: number): void {
  const path = (gg: Graphics) => {
    gg.moveTo(pts[0] as number, pts[1] as number);
    for (let i = 2; i < pts.length; i += 2) gg.lineTo(pts[i] as number, pts[i + 1] as number);
  };
  path(g);
  g.stroke({ width: w + 2.6, color: OUT, cap: 'round', join: 'round' });
  path(g);
  g.stroke({ width: w, color, cap: 'round', join: 'round' });
}

function checks(g: Graphics, x: number, y: number, w: number, h: number, c1: number, c2: number, s = 2.4): void {
  g.rect(x, y, w, h).fill(c1);
  for (let yy = 0; yy < h; yy += s)
    for (let xx = (Math.round(yy / s) % 2) * s; xx < w; xx += s * 2) g.rect(x + xx, y + yy, Math.min(s, w - xx), Math.min(s, h - yy)).fill(c2);
}

function face(g: Graphics, v: Variant, hy: number, opts: { puff?: boolean; joy?: boolean } = {}): void {
  // yanaklar
  const cheek = opts.puff ? 4.4 : 2.4;
  g.circle(-6, hy + 3.5, cheek).fill({ color: 0xff6b6b, alpha: opts.puff ? 0.55 : 0.4 });
  g.circle(6, hy + 3.5, cheek).fill({ color: 0xff6b6b, alpha: opts.puff ? 0.55 : 0.4 });
  // gözler
  if (opts.joy) {
    g.arc(-4, hy + 0.5, 2, Math.PI * 1.1, Math.PI * 1.9).stroke({ width: 1.4, color: 0x1a1a1a });
    g.arc(4, hy + 0.5, 2, Math.PI * 1.1, Math.PI * 1.9).stroke({ width: 1.4, color: 0x1a1a1a });
  } else {
    g.ellipse(-4, hy, 1.5, 1.9).fill(0x1a1a1a);
    g.ellipse(4, hy, 1.5, 1.9).fill(0x1a1a1a);
    g.circle(-3.5, hy - 0.6, 0.55).fill(0xffffff);
    g.circle(4.5, hy - 0.6, 0.55).fill(0xffffff);
  }
  // kaşlar
  const brow = v.female ? 0.9 : 1.5;
  g.moveTo(-6.2, hy - 3.6).lineTo(-2.2, hy - 4.2).stroke({ width: brow, color: v.hair, cap: 'round' });
  g.moveTo(6.2, hy - 3.6).lineTo(2.2, hy - 4.2).stroke({ width: brow, color: v.hair, cap: 'round' });
  // burun
  g.moveTo(0, hy + 0.5).lineTo(-0.8, hy + 3).lineTo(0.6, hy + 3.2).stroke({ width: 0.9, color: darker(v.skin, 0.72), cap: 'round', join: 'round' });
  if (!v.female) {
    // gür bıyık
    g.moveTo(-5.2, hy + 5.6).quadraticCurveTo(-2.5, hy + 3.4, 0, hy + 4.6).quadraticCurveTo(2.5, hy + 3.4, 5.2, hy + 5.6).quadraticCurveTo(2.5, hy + 5.4, 0, hy + 5.6).quadraticCurveTo(-2.5, hy + 5.4, -5.2, hy + 5.6).fill(v.hair);
    if (opts.puff) g.circle(0, hy + 7.2, 1.8).fill(0x5a2a1a);
    else g.arc(0, hy + 6.4, 2.2, 0.25, Math.PI - 0.25).stroke({ width: 1.1, color: 0x5a2a1a });
  } else if (opts.puff) g.circle(0, hy + 6.4, 1.6).fill(0x8e2a2a);
  else {
    g.arc(0, hy + 5, 2.8, 0.2, Math.PI - 0.2).stroke({ width: 1.2, color: 0x8e2a2a });
  }
}

/** baş + başlık; `hy` = baş merkezi */
function head(g: Graphics, v: Variant, hy: number, opts: { puff?: boolean; joy?: boolean; noHat?: boolean } = {}): void {
  const R = 10.5;
  // boyun
  g.rect(-3.2, hy + 7, 6.4, 7).fill(darker(v.skin, 0.88));
  // başörtüsünün arkası (omuza sarkan)
  if (v.head === 'yazma' && !opts.noHat) {
    g.poly([-12.5, hy - 3, 12.5, hy - 3, 15, hy + 15, 0, hy + 19, -15, hy + 15]).fill(v.scarf).stroke({ width: 1.2, color: OUT });
  }
  if ((v.head === 'band' || v.head === 'hair') && v.female) {
    // uzun saç / örgü
    g.roundRect(-12, hy - 4, 24, 20, 8).fill(v.hair);
    for (let i = 0; i < 4; i++) g.ellipse(10.5, hy + 14 + i * 5, 2.8, 3).fill(darker(v.hair, 1.3)).stroke({ width: 0.8, color: OUT });
  }
  // kulaklar + baş
  g.circle(-R + 0.5, hy + 1, 2.4).fill(v.skin).stroke({ width: 1.1, color: OUT });
  g.circle(R - 0.5, hy + 1, 2.4).fill(v.skin).stroke({ width: 1.1, color: OUT });
  g.circle(0, hy, R).fill(v.skin).stroke({ width: 1.5, color: OUT });
  if (opts.noHat) {
    g.ellipse(0, hy - 6.5, R, 5).fill(v.hair);
  } else
    switch (v.head) {
      case 'yazma': {
        // yazma (başörtüsü) + oya + pul
        g.moveTo(-R - 2, hy + 4).quadraticCurveTo(-R - 3, hy - R - 5, 0, hy - R - 4).quadraticCurveTo(R + 3, hy - R - 5, R + 2, hy + 4).lineTo(R - 1, hy + 2).quadraticCurveTo(R - 1, hy - 6, 0, hy - 6.5).quadraticCurveTo(-R + 1, hy - 6, -R + 1, hy + 2).closePath().fill(v.scarf).stroke({ width: 1.3, color: OUT });
        for (let i = -4; i <= 4; i++) g.circle(i * 2.3, hy - 6.6 - Math.cos(i * 0.32) * 0.6, 0.95).fill(v.scarf2);
        if (v.coins) for (let i = -3; i <= 3; i++) g.circle(i * 2.6, hy - 4.8, 1.25).fill(GOLD).stroke({ width: 0.5, color: 0x8d6e00 });
        g.ellipse(-R - 1, hy + 5, 2.6, 3.4).fill(v.scarf).stroke({ width: 1, color: OUT });
        break;
      }
      case 'band': {
        g.ellipse(0, hy - 6.5, R, 5.2).fill(v.hair);
        g.moveTo(-R, hy - 4).quadraticCurveTo(0, hy - 9, R, hy - 4).stroke({ width: 3.2, color: v.scarf });
        if (v.coins) for (let i = -3; i <= 3; i++) g.circle(i * 2.6, hy - 5.2 + Math.abs(i) * 0.35, 1.2).fill(GOLD);
        break;
      }
      case 'pusi': {
        // puşi: kareli sarık
        g.ellipse(0, hy - 6, R + 2.5, 7).fill(v.scarf).stroke({ width: 1.3, color: OUT });
        for (let i = -5; i <= 5; i++) for (let j = 0; j < 3; j++) if ((i + j) % 2 === 0) g.rect(i * 2.1 - 1, hy - 11 + j * 2.4, 1.5, 1.5).fill(v.scarf2);
        g.moveTo(-R - 2, hy - 3).quadraticCurveTo(0, hy - 1, R + 2, hy - 3).stroke({ width: 2.2, color: v.scarf2 });
        g.poly([R - 1, hy - 4, R + 5, hy + 8, R + 1, hy + 9, R - 2, hy]).fill(v.scarf).stroke({ width: 1, color: OUT });
        break;
      }
      case 'neck':
      case 'hair':
        g.moveTo(-R + 0.5, hy - 1).quadraticCurveTo(-R, hy - R - 3, 0, hy - R - 1.5).quadraticCurveTo(R, hy - R - 3, R - 0.5, hy - 1).quadraticCurveTo(3, hy - 7, -R + 0.5, hy - 1).fill(v.hair);
        break;
    }
  face(g, v, hy, opts);
}

function torso(g: Graphics, v: Variant, p: Pose): void {
  const hipY = -38 + p.dip;
  const sy = shoulderY(p);
  const l = p.lean;
  const top = sy - 2;
  // gövde (gömlek)
  g.moveTo(-10 + l, top).lineTo(10 + l, top).lineTo(9.5 + l * 0.4, hipY).lineTo(-9.5 + l * 0.4, hipY).closePath().fill(v.shirt).stroke({ width: 1.4, color: OUT });
  if (v.female) {
    // cepken (kısa yelek) + altın işleme
    g.moveTo(-10 + l, top).lineTo(-3 + l, top).lineTo(-4 + l * 0.7, top + 17).quadraticCurveTo(-8 + l, top + 19, -10 + l * 0.8, top + 16).closePath().fill(v.vest);
    g.moveTo(10 + l, top).lineTo(3 + l, top).lineTo(4 + l * 0.7, top + 17).quadraticCurveTo(8 + l, top + 19, 10 + l * 0.8, top + 16).closePath().fill(v.vest);
    g.moveTo(-3 + l, top + 1).lineTo(-4 + l * 0.7, top + 17).stroke({ width: 1.1, color: v.trim });
    g.moveTo(3 + l, top + 1).lineTo(4 + l * 0.7, top + 17).stroke({ width: 1.1, color: v.trim });
    // altın gerdanlık
    for (let i = -3; i <= 3; i++) g.circle(l + i * 1.8, top + 4 + Math.abs(i) * -0.5 + 2.5, 1.05).fill(GOLD);
  } else {
    // yelek: iki ön panel, altın kenar şeridi + işleme
    g.moveTo(-10 + l, top).lineTo(-3.2 + l, top).lineTo(-3 + l * 0.5, hipY - 2).lineTo(-9.5 + l * 0.4, hipY - 2).closePath().fill(v.vest);
    g.moveTo(10 + l, top).lineTo(3.2 + l, top).lineTo(3 + l * 0.5, hipY - 2).lineTo(9.5 + l * 0.4, hipY - 2).closePath().fill(v.vest);
    g.moveTo(-3.2 + l, top).lineTo(-3 + l * 0.5, hipY - 2).stroke({ width: 1.2, color: v.trim });
    g.moveTo(3.2 + l, top).lineTo(3 + l * 0.5, hipY - 2).stroke({ width: 1.2, color: v.trim });
    for (const s of [-1, 1]) g.moveTo(l + s * 5, top + 7).quadraticCurveTo(l + s * 8.5, top + 10, l + s * 5.5, top + 14).quadraticCurveTo(l + s * 8.5, top + 17, l + s * 5.5, top + 20).stroke({ width: 0.9, color: v.trim });
    for (let i = 0; i < 3; i++) g.circle(l * 0.7, top + 6 + i * 6, 0.9).fill(darker(v.shirt, 0.6));
    if (v.head === 'neck') {
      // boyuna sarılı puşi
      checks(g, -8 + l, top - 3, 16, 5, v.scarf, v.scarf2, 1.6);
      g.poly([3 + l, top + 1, 7 + l, top + 13, 3 + l, top + 13]).fill(v.scarf);
    }
  }
  // kuşak (bel bağı)
  g.rect(-10 + l * 0.4, hipY - 6, 20, 6).fill(v.sash).stroke({ width: 1.1, color: OUT });
  g.moveTo(-10 + l * 0.4, hipY - 3).lineTo(10 + l * 0.4, hipY - 3).stroke({ width: 0.9, color: lighter(v.sash, 0.45) });
  if (!v.female) {
    // kuşak püskülü
    g.poly([6 + l * 0.4, hipY - 1, 10 + l * 0.4, hipY - 1, 11 + l * 0.4, hipY + 9, 6.5 + l * 0.4, hipY + 8]).fill(v.sash).stroke({ width: 0.9, color: OUT });
    for (let i = 0; i < 3; i++) g.moveTo(7 + i * 1.5 + l * 0.4, hipY + 8).lineTo(7 + i * 1.5 + l * 0.4, hipY + 11).stroke({ width: 0.8, color: v.sash });
  }
}

function legs(g: Graphics, v: Variant, p: Pose): void {
  const hipY = -38 + p.dip;
  const lean = p.lean * 0.4;
  const shoe = 0x2a1a12;
  const knee = (hx: number, fx: number, fy: number, side: number) => ({ x: (hx + fx) / 2 + side * (1.5 + p.dip * 0.55), y: (hipY + fy) / 2 + (fy < 0 ? fy * 0.5 : 0) });
  const Lk = knee(-4 + lean, p.lx, p.ly, -1);
  const Rk = knee(4 + lean, p.rx, p.ry, 1);
  if (v.female) {
    // etek altı şalvar paçası + ayakkabı
    for (const [fx, fy] of [
      [p.lx, p.ly],
      [p.rx, p.ry],
    ] as const) {
      limb(g, [fx * 0.8, fy - 12, fx, fy - 3], 6, v.lower);
      g.ellipse(fx + (fx < 0 ? -1 : 1), fy - 1.5, 4.6, 2.6).fill(0x8b1a1a).stroke({ width: 1, color: OUT });
    }
    // fistan (uzun etek): belden geniş eteğe
    const top = hipY - 4;
    const hem = -9;
    const sk = p.skirt;
    g.moveTo(-9 + lean, top).lineTo(9 + lean, top).quadraticCurveTo(14 + sk, hem - 12, 18 + sk, hem).quadraticCurveTo(0 + sk, hem + 4, -18 + sk, hem).quadraticCurveTo(-14 + sk, hem - 12, -9 + lean, top).fill(v.lower).stroke({ width: 1.4, color: OUT });
    // çiçek deseni
    for (let i = 0; i < 6; i++) {
      const x = -11 + i * 4.4 + sk * 0.6;
      const y = hem - 7 - (i % 2) * 7;
      g.circle(x, y, 1.1).fill(lighter(v.lower, 0.55));
    }
    // önlük
    if (v.apron) {
      g.moveTo(-5 + lean, top + 1).lineTo(5 + lean, top + 1).lineTo(6 + sk * 0.6, hem - 2).lineTo(-6 + sk * 0.6, hem - 2).closePath().fill(v.apron).stroke({ width: 1, color: OUT });
      for (let i = 1; i < 4; i++) g.moveTo(-6 + sk * 0.6, top + i * 6.5).lineTo(6 + sk * 0.6, top + i * 6.5).stroke({ width: 1.2, color: lighter(v.apron, 0.5) });
    }
    // etek ucu şeridi
    g.moveTo(-17.5 + sk, hem - 1.5).quadraticCurveTo(sk, hem + 2.2, 17.5 + sk, hem - 1.5).stroke({ width: 2.6, color: v.sash });
    g.moveTo(-17 + sk, hem - 3.6).quadraticCurveTo(sk, hem + 0.2, 17 + sk, hem - 3.6).stroke({ width: 0.8, color: v.trim });
    return;
  }
  // şalvar: bol paça — kalça→diz kalın, diz→bilek daralır
  g.poly([-9.5 + lean, hipY - 1, 9.5 + lean, hipY - 1, Rk.x + 5, Rk.y, 0 + lean, hipY + 12, Lk.x - 5, Lk.y]).fill(v.lower).stroke({ width: 1.2, color: OUT });
  limb(g, [-4.5 + lean, hipY + 1, Lk.x, Lk.y, p.lx, p.ly - 4], 10, v.lower);
  limb(g, [4.5 + lean, hipY + 1, Rk.x, Rk.y, p.rx, p.ry - 4], 10, v.lower);
  g.poly([-9 + lean, hipY, 9 + lean, hipY, 3 + lean, hipY + 10, -3 + lean, hipY + 10]).fill(v.lower);
  // kıvrım çizgileri
  g.moveTo(Lk.x - 3, Lk.y - 3).lineTo(Lk.x + 1, Lk.y + 1).stroke({ width: 0.8, color: darker(v.lower, 0.6) });
  g.moveTo(Rk.x + 3, Rk.y - 3).lineTo(Rk.x - 1, Rk.y + 1).stroke({ width: 0.8, color: darker(v.lower, 0.6) });
  // çarık
  for (const [fx, fy, s] of [
    [p.lx, p.ly, -1],
    [p.rx, p.ry, 1],
  ] as const) {
    g.moveTo(fx - 5, fy - 1).quadraticCurveTo(fx, fy - 5, fx + 5 * s + (s > 0 ? 1 : -1), fy - 2).quadraticCurveTo(fx + 6.5 * s, fy - 3.5, fx + 6.5 * s, fy - 4.5).lineTo(fx + 5.5 * s, fy).lineTo(fx - 5 * s, fy).closePath().fill(shoe).stroke({ width: 0.8, color: OUT });
  }
}

function arms(g: Graphics, v: Variant, p: Pose): void {
  const sy = shoulderY(p);
  const h = handPoints(p);
  const l = p.lean;
  const sleeve = v.shirt;
  limb(g, [-9 + l, sy + 2, h.elx, h.ely, h.lx, h.ly], 6.4, sleeve);
  limb(g, [9 + l, sy + 2, h.erx, h.ery, h.rx, h.ry], 6.4, sleeve);
  // kol ağzı işlemesi
  g.circle(h.lx, h.ly, 3.4).fill(v.skin).stroke({ width: 1, color: OUT });
  g.circle(h.rx, h.ry, 3.4).fill(v.skin).stroke({ width: 1, color: OUT });
}

/** Dansçı figürü (ayak ortası orijin) */
export function drawDancer(g: Graphics, v: Variant, p: Pose): void {
  const sy = shoulderY(p);
  const armsFront = p.arms === 'clap' || p.arms === 'up';
  legs(g, v, p);
  if (!armsFront) arms(g, v, p);
  torso(g, v, p);
  head(g, v, sy - 15 + p.lean * 0.3, { joy: p.arms === 'up' || p.dip > 10 });
  if (armsFront) arms(g, v, p);
}

// ---------------- müzisyenler ----------------

const DRUMMER: Variant = { ...(VARIANTS[1] as Variant), shirt: 0xfafafa, vest: 0x8b1a1a, lower: 0x1e1e1e, sash: 0xffb300, head: 'pusi', scarf: 0x8b1a1a, scarf2: 0xffffff };
const ZURNACI: Variant = { ...(VARIANTS[3] as Variant), shirt: 0xf3e5c0, vest: 0x0d3b66, lower: 0x263238, sash: 0xc62828, head: 'hair' };

function drawDrummer(g: Graphics, f: number): void {
  const hit = f === 1;
  const p = P(hit ? 3 : f === 2 ? 2 : 0, -8, 0, 8, 0, 0, 0, 'low');
  const v = DRUMMER;
  legs(g, v, p);
  torso(g, v, p);
  const sy = shoulderY(p);
  head(g, v, sy - 15, { joy: hit });
  // askı kayışı
  g.moveTo(-9, sy).lineTo(14, sy + 22).stroke({ width: 2.6, color: 0x5d4037 });
  // davul (iki yüzlü, yatay eksen)
  const dy = sy + 22;
  const dw = 25;
  g.rect(-dw, dy - 14, dw * 2, 28).fill(0xb71c1c).stroke({ width: 1.5, color: OUT });
  g.rect(-dw, dy - 14, dw * 2, 4).fill(0x8d6e63);
  g.rect(-dw, dy + 10, dw * 2, 4).fill(0x8d6e63);
  for (let x = -dw; x < dw; x += 8.4) g.moveTo(x, dy - 10).lineTo(x + 4.2, dy + 10).lineTo(x + 8.4, dy - 10).stroke({ width: 1.3, color: 0xfff3e0 });
  g.ellipse(-dw, dy, 5, 14.5).fill(0xf3e2c0).stroke({ width: 1.6, color: 0x6d4c41 });
  g.ellipse(dw, dy, 5, 14.5).fill(hit ? 0xfffbe6 : 0xf3e2c0).stroke({ width: 1.6, color: 0x6d4c41 });
  // tokmak (sağ el, kalın): 0 yukarıda, 1 vuruş, 2 orta, 3 yüksek
  const mallet = [
    [26, sy - 22],
    [dw + 8, dy - 6],
    [28, sy - 8],
    [22, sy - 30],
  ][f] as [number, number];
  const hand = [
    [20, sy - 6],
    [dw + 2, dy - 12],
    [22, sy + 2],
    [18, sy - 12],
  ][f] as [number, number];
  limb(g, [9, sy + 2, 16, sy + 12, hand[0], hand[1]], 6.4, v.shirt);
  limb(g, [hand[0], hand[1], mallet[0], mallet[1]], 3, 0x6d4c41);
  g.circle(mallet[0], mallet[1], 4.6).fill(0x8d6e63).stroke({ width: 1, color: OUT });
  g.circle(hand[0], hand[1], 3.4).fill(v.skin).stroke({ width: 1, color: OUT });
  // çubuk (sol el, ince): 2'de vuruş
  const stick = f === 2 ? [-dw - 4, dy + 4] : f === 3 ? [-dw - 14, dy - 22] : [-dw - 12, dy - 14];
  const lh = f === 2 ? [-dw + 4, dy - 6] : [-dw + 2, dy - 10];
  limb(g, [-9, sy + 2, -16, sy + 12, lh[0] as number, lh[1] as number], 6.4, v.shirt);
  g.moveTo(lh[0] as number, lh[1] as number).lineTo(stick[0] as number, stick[1] as number).stroke({ width: 1.6, color: 0xd7ccc8, cap: 'round' });
  g.circle(lh[0] as number, lh[1] as number, 3.4).fill(v.skin).stroke({ width: 1, color: OUT });
  if (hit) for (let i = 0; i < 3; i++) g.moveTo(dw + 9, dy - 2 + i * 6 - 6).lineTo(dw + 15, dy - 4 + i * 8 - 8).stroke({ width: 1.5, color: 0xfff59d, cap: 'round' });
  if (f === 2) g.moveTo(-dw - 7, dy + 6).lineTo(-dw - 12, dy + 10).stroke({ width: 1.4, color: 0xfff59d, cap: 'round' });
}

function drawZurna(g: Graphics, f: number): void {
  const lean = [0, 1.5, 0, -1.5][f] as number;
  const p = P(f % 2 ? 2 : 0, -7, 0, 7, 0, lean, 0, 'low');
  const v = ZURNACI;
  legs(g, v, p);
  torso(g, v, p);
  const sy = shoulderY(p);
  const hy = sy - 15 + lean * 0.3;
  head(g, v, hy, { puff: f % 2 === 1 });
  // zurna: ağızdan öne-aşağı konik boru
  const tilt = f === 1 ? -5 : f === 3 ? 3 : 0;
  const mx = 0 + lean * 0.3;
  const my = hy + 7.5;
  const bx = 17 + tilt * 0.4;
  const by = my + 34 + tilt;
  g.poly([mx - 1.2, my, mx + 1.2, my, bx + 5, by, bx - 5, by]).fill(0xc8a165).stroke({ width: 1.2, color: 0x5d4037 });
  g.ellipse(bx, by, 7.5, 3).fill(0x8d6e63).stroke({ width: 1.1, color: 0x4e342e });
  g.ellipse(bx, by, 4.5, 1.6).fill(0x3e2723);
  for (let i = 1; i < 5; i++) g.circle(mx + (bx - mx) * (i / 6), my + (by - my) * (i / 6), 0.9).fill(0x3e2723);
  g.circle(mx, my - 0.5, 1.8).fill(0xffd54f);
  // eller boruda
  const h1 = { x: mx + (bx - mx) * 0.3, y: my + (by - my) * 0.3 };
  const h2 = { x: mx + (bx - mx) * 0.62, y: my + (by - my) * 0.62 };
  limb(g, [-9 + lean, sy + 2, -12 + lean, sy + 16, h1.x - 1, h1.y], 6.4, v.shirt);
  limb(g, [9 + lean, sy + 2, 15 + lean, sy + 16, h2.x + 1, h2.y], 6.4, v.shirt);
  g.circle(h1.x - 1, h1.y, 3.4).fill(v.skin).stroke({ width: 1, color: OUT });
  g.circle(h2.x + 1, h2.y, 3.4).fill(v.skin).stroke({ width: 1, color: OUT });
}

// ---------------- gelin & damat ----------------

function drawBride(g: Graphics, f: number): void {
  const sway = [-2, 0, 2, 0][f] as number;
  const dip = f % 2 ? 2 : 0;
  const hipY = -38 + dip;
  const sy = -66 + dip;
  // arka duvak tülü
  g.poly([-12, sy - 22, 12, sy - 22, 20 + sway, -16, -20 + sway, -16]).fill({ color: 0xffffff, alpha: 0.45 });
  // gelinlik
  g.moveTo(-9, hipY - 4).lineTo(9, hipY - 4).quadraticCurveTo(18 + sway, -14, 23 + sway, -1).quadraticCurveTo(sway, 3, -23 + sway, -1).quadraticCurveTo(-18 + sway, -14, -9, hipY - 4).fill(0xfdfdfd).stroke({ width: 1.4, color: 0xa0a0a0 });
  for (let i = 0; i < 5; i++) g.moveTo(-14 + i * 7 + sway * 0.7, -24 + (i % 2) * 4).quadraticCurveTo(-12 + i * 7 + sway, -12, -17 + i * 8.5 + sway, -2).stroke({ width: 0.8, color: 0xdcdcdc });
  g.roundRect(-9.5, sy - 2, 19, hipY - sy + 2, 5).fill(0xffffff).stroke({ width: 1.3, color: 0xa0a0a0 });
  for (let i = -2; i <= 2; i++) g.circle(i * 3, sy + 5, 0.9).fill(0xe0e0e0);
  // kırmızı kuşak + fiyonk
  g.rect(-9.5, hipY - 7, 19, 5).fill(0xd50000);
  g.poly([-1, hipY - 5, -7, hipY - 10, -7, hipY]).fill(0xb71c1c);
  g.poly([1, hipY - 5, 7, hipY - 10, 7, hipY]).fill(0xb71c1c);
  g.moveTo(0, hipY - 4).lineTo(-3 + sway, hipY + 10).stroke({ width: 1.6, color: 0xd50000 });
  g.moveTo(0, hipY - 4).lineTo(3 + sway, hipY + 11).stroke({ width: 1.6, color: 0xd50000 });
  // kollar (çiçek buketi)
  limb(g, [-8, sy + 2, -12, sy + 14, -4, sy + 22], 5.5, 0xffffff);
  limb(g, [8, sy + 2, 12, sy + 14, 4, sy + 22], 5.5, 0xffffff);
  g.circle(0, sy + 22, 5).fill(0xe91e63);
  g.circle(-3, sy + 20, 3).fill(0xff8a80);
  g.circle(3, sy + 20, 3).fill(0xffd54f);
  const v: Variant = { ...(VARIANTS[0] as Variant), skin: 0xffdbac, hair: 0x3e2723, head: 'hair' };
  head(g, v, sy - 15, { noHat: true, joy: f % 2 === 1 });
  // taç + kırmızı duvak
  g.poly([-8, sy - 25, -6, sy - 30, -3, sy - 26, 0, sy - 32, 3, sy - 26, 6, sy - 30, 8, sy - 25]).fill(0xffd700).stroke({ width: 0.8, color: 0x8d6e00 });
  g.poly([-12, sy - 26, 12, sy - 26, 15 + sway * 0.5, sy - 4, -15 + sway * 0.5, sy - 4]).fill({ color: 0xe53935, alpha: 0.42 });
  g.moveTo(-12, sy - 26).lineTo(12, sy - 26).stroke({ width: 1.2, color: 0xffd54f });
}

function drawGroom(g: Graphics, f: number): void {
  const k = [0, 3, 0, -3][f] as number;
  const p = P(f % 2 ? 2 : 0, -7 - Math.max(0, k), 0, 7 + Math.max(0, -k), 0, 0, 0, 'low');
  const hipY = -38 + p.dip;
  const sy = shoulderY(p);
  const suit = 0x1f2833;
  limb(g, [-4, hipY + 1, p.lx, p.ly - 4], 8, suit);
  limb(g, [4, hipY + 1, p.rx, p.ry - 4], 8, suit);
  g.ellipse(p.lx - 1, -2, 5, 2.6).fill(0x111111);
  g.ellipse(p.rx + 1, -2, 5, 2.6).fill(0x111111);
  g.roundRect(-11, sy - 2, 22, hipY - sy + 6, 5).fill(suit).stroke({ width: 1.4, color: OUT });
  g.poly([-4, sy - 2, 4, sy - 2, 0, sy + 14]).fill(0xffffff);
  g.poly([-4, sy - 2, -1.5, sy + 10, -7, sy + 2]).fill(0x2c3e50);
  g.poly([4, sy - 2, 1.5, sy + 10, 7, sy + 2]).fill(0x2c3e50);
  g.poly([-1.6, sy + 1, 1.6, sy + 1, 2.2, sy + 11, 0, sy + 13, -2.2, sy + 11]).fill(0xc62828);
  g.circle(-6.5, sy + 4, 2).fill(0xe53935);
  g.circle(-6.5, sy + 4, 0.9).fill(0xffeb3b);
  limb(g, [-9, sy + 2, -14, sy + 14, -16, sy + 24], 6.2, suit);
  limb(g, [9, sy + 2, 14, sy + 14, 16, sy + 24], 6.2, suit);
  g.circle(-16, sy + 25, 3.2).fill(0xf1c27d).stroke({ width: 1, color: OUT });
  g.circle(16, sy + 25, 3.2).fill(0xf1c27d).stroke({ width: 1, color: OUT });
  head(g, { ...(VARIANTS[5] as Variant), skin: 0xf1c27d }, sy - 15, { joy: f % 2 === 1 });
}

// ---------------- aksesuarlar ----------------

function drawMendil(g: Graphics, f: number): void {
  // tutma noktası (0,0); kumaş yukarı-yana dalgalanır
  const shapes = [
    [0, 0, 8, -10, 20, -16, 16, -27, 4, -24, -3, -12],
    [0, 0, 10, -8, 23, -10, 21, -23, 8, -24, -2, -12],
    [0, 0, 9, -11, 18, -20, 11, -30, 1, -24, -3, -12],
    [0, 0, 11, -6, 24, -4, 24, -18, 10, -22, -2, -11],
  ][f] as number[];
  g.poly(shapes).fill(0xe53935).stroke({ width: 1.2, color: 0x7f0000, join: 'round' });
  // oya kenarı
  for (let i = 4; i < shapes.length - 2; i += 2) g.circle(shapes[i] as number, shapes[i + 1] as number, 1.6).fill(0xffeb3b);
  g.moveTo(shapes[2] as number, shapes[3] as number).lineTo(shapes[8] as number, shapes[9] as number).stroke({ width: 0.8, color: 0xff8a80 });
  g.circle(0, 0, 2).fill(0xffd54f);
}

function drawCrown(g: Graphics): void {
  g.poly([-12, 0, -13, -11, -6.5, -5, 0, -14, 6.5, -5, 13, -11, 12, 0]).fill(0xffd700).stroke({ width: 1.5, color: 0x8d6e00, join: 'round' });
  g.rect(-12, -3, 24, 3).fill(0xffb300);
  g.circle(0, -6, 2.2).fill(0xe53935);
  g.circle(-7, -4, 1.4).fill(0x1e88e5);
  g.circle(7, -4, 1.4).fill(0x43a047);
  for (const x of [-13, 0, 13]) g.circle(x, x === 0 ? -14 : -11, 1.6).fill(0xfff8e1);
}

function drawRibbon(g: Graphics): void {
  g.poly([-3.5, 0, -8, 12, -4.5, 10, -2.5, 13, -0.5, 2]).fill(0x1565c0).stroke({ width: 0.8, color: OUT });
  g.poly([3.5, 0, 8, 12, 4.5, 10, 2.5, 13, 0.5, 2]).fill(0x1565c0).stroke({ width: 0.8, color: OUT });
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    g.circle(Math.cos(a) * 5.2, -2 + Math.sin(a) * 5.2, 2.4).fill(0xe53935);
  }
  g.circle(0, -2, 4.4).fill(0xffd54f).stroke({ width: 0.8, color: 0x8d6e00 });
  g.circle(0, -2, 1.8).fill(0xffffff);
}

/** Ad → { çizim, hücre boyutu, orijin } */
type Draw = (g: Graphics) => void;
interface Item {
  name: string;
  draw: Draw;
  w: number;
  h: number;
  ox: number;
  oy: number;
}

export interface HalayTextures {
  dancer: Record<DanceSet, Texture[]>[];
  drummer: Texture[];
  zurna: Texture[];
  bride: Texture[];
  groom: Texture[];
  mendil: Texture[];
  crown: Texture;
  ribbon: Texture;
  shadow: Texture;
  glow: Texture;
  source: 'sprites' | 'procedural' | 'mixed';
  atlasSize: { w: number; h: number };
}

export async function loadHalayTextures(app: Application, base = '/assets/sprites/halay/'): Promise<HalayTextures> {
  // 1) gerçek sprite sheet var mı?
  let sheet: Spritesheet | null = null;
  try {
    const head = await fetch(`${base}atlas.json`, { method: 'HEAD', cache: 'no-cache' });
    if (head.ok) sheet = (await Assets.load(`${base}atlas.json`)) as Spritesheet;
  } catch {
    sheet = null;
  }

  // 2) procedural atlas (tek doku, raf paketleme)
  const items: Item[] = [];
  const sets = Object.keys(SET_FRAMES) as DanceSet[];
  for (let v = 0; v < DANCER_VARIANTS; v++)
    for (const s of sets)
      for (let f = 0; f < SET_FRAMES[s]; f++) {
        const name = `dancer_${v}_${s}_${f}`;
        if (sheet?.textures[name]) continue;
        items.push({ name, draw: (g) => drawDancer(g, VARIANTS[v] as Variant, POSES[s][f] as Pose), w: 68, h: 122, ox: 34, oy: 114 });
      }
  for (let f = 0; f < 4; f++) {
    items.push({ name: `drummer_${f}`, draw: (g) => drawDrummer(g, f), w: 92, h: 124, ox: 46, oy: 116 });
    items.push({ name: `zurna_${f}`, draw: (g) => drawZurna(g, f), w: 64, h: 122, ox: 28, oy: 114 });
    items.push({ name: `bride_${f}`, draw: (g) => drawBride(g, f), w: 60, h: 120, ox: 30, oy: 114 });
    items.push({ name: `groom_${f}`, draw: (g) => drawGroom(g, f), w: 52, h: 120, ox: 26, oy: 114 });
    items.push({ name: `mendil_${f}`, draw: (g) => drawMendil(g, f), w: 34, h: 36, ox: 6, oy: 32 });
  }
  items.push({ name: 'crown', draw: drawCrown, w: 32, h: 22, ox: 16, oy: 19 });
  items.push({ name: 'ribbon', draw: drawRibbon, w: 22, h: 24, ox: 11, oy: 9 });
  items.push({
    name: 'shadow',
    draw: (g) => {
      for (let i = 6; i >= 1; i--) g.ellipse(0, 0, 4 + i * 3, 1.5 + i * 1.05).fill({ color: 0x000000, alpha: 0.09 });
    },
    w: 44,
    h: 16,
    ox: 22,
    oy: 8,
  });
  items.push({
    name: 'glow',
    draw: (g) => {
      for (let r = 40; r > 2; r -= 3) g.ellipse(0, 0, r * 0.8, r).fill({ color: 0xfff3b0, alpha: 0.06 });
    },
    w: 70,
    h: 84,
    ox: 35,
    oy: 42,
  });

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
  const H = y + rowH;
  if (H * RES > 2048) console.warn(`Halay atlası 2048 sınırını aşıyor (${Math.ceil(W * RES)}x${Math.ceil(H * RES)})`);
  const root = new Container();
  for (const fr of frames.values()) {
    const g = new Graphics();
    fr.draw(g);
    g.position.set(fr.x + fr.ox, fr.y + fr.oy);
    root.addChild(g);
  }
  const atlas = app.renderer.generateTexture({ target: root, frame: new Rectangle(0, 0, W, H), resolution: RES, antialias: true });
  root.destroy({ children: true });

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
    if (!fr) return Texture.WHITE;
    return new Texture({ source: atlas.source, frame: new Rectangle(fr.x, fr.y, fr.w, fr.h), defaultAnchor: { x: fr.ox / fr.w, y: fr.oy / fr.h } });
  };
  const range = <T,>(n: number, f: (i: number) => T): T[] => Array.from({ length: n }, (_, i) => f(i));
  const tex: HalayTextures = {
    dancer: range(DANCER_VARIANTS, (v) => {
      const r = {} as Record<DanceSet, Texture[]>;
      for (const s of sets) r[s] = range(SET_FRAMES[s], (f) => get(`dancer_${v}_${s}_${f}`));
      return r;
    }),
    drummer: range(4, (f) => get(`drummer_${f}`)),
    zurna: range(4, (f) => get(`zurna_${f}`)),
    bride: range(4, (f) => get(`bride_${f}`)),
    groom: range(4, (f) => get(`groom_${f}`)),
    mendil: range(4, (f) => get(`mendil_${f}`)),
    crown: get('crown'),
    ribbon: get('ribbon'),
    shadow: get('shadow'),
    glow: get('glow'),
    source: 'procedural',
    atlasSize: { w: Math.ceil(W * RES), h: Math.ceil(H * RES) },
  };
  tex.source = used === 0 ? 'procedural' : missing === 0 ? 'sprites' : 'mixed';
  return tex;
}
