import { Assets, Container, Graphics, Rectangle, Texture, type Application, type Spritesheet } from 'pixi.js';

/**
 * Sokak Maçı dokuları — "Sevimli Mahalle" stili (docs/mahalle-stil.md). Konsept başına TEK atlas (≤ 2048×2048).
 * Açılışta Pixi Graphics ile çizilip tek atlasa pişirilir (takım renkleri mac.json'dan geldiği için ilk sahne durumuyla).
 * Gerçek çizimler aynı kare adlarıyla `assets/sprites/mac/atlas.json` (`npm run atlas-pack -- mac`) üzerinden
 * KARE KARE ezilebilir; eksikler procedural kalır.
 *
 * Kare adları (orijin = iki ayağın ortasındaki yer noktası, çocuk SAĞA bakar, 1 birim = 1 px @1x):
 *   kid_<takım 0|1>_<ten 0..2>_<saç 0..3>_<set>_<f>
 *     set = run (0..5 koşu) · idle (0..1 nefes) · kick (0..2: geri çekiş, vuruş, takip) · cheer (0..2: kollar yukarı, zıplama)
 *          · gk (0..1: kaleci hazır duruş, eldivenli) · dive (0: kaleci uzanış, yatay)
 *   ball_0..3 (dönen top, orijin merkez) · shadow · band (kaptan pazubandı) · star (rozet yıldızı) · glow
 *   flag_<takım> (taraftar bayrağı, orijin sap dibi) · scarf_<takım> (atkı) · bag_0..2 (kale direği okul çantası, orijin alt orta)
 */

const RES = 1.25;
const OW = 2.2;
const OUT = 0x3b2a20;
const SHADE = 0x6b4a7a;
const RIM = 0xfff1d0;
const BLUSH = 0xff8fa3;

export const SKINS = [0xf6d2b4, 0xe2ad84, 0xb57e55];
export const HAIRS = [
  { style: 0, color: 0x3b2418 }, // kısa
  { style: 1, color: 0x7a4a2a }, // at kuyruğu
  { style: 2, color: 0x1d1820 }, // kıvırcık
  { style: 3, color: 0xc98a3c }, // kasket + perçem
];
export const KID_SETS = { run: 6, idle: 2, kick: 3, cheer: 3, gk: 2, dive: 1 } as const;
export type KidSet = keyof typeof KID_SETS;
const SET_NAMES = Object.keys(KID_SETS) as KidSet[];

export const mix = (a: number, b: number, t: number) => {
  const r = Math.round(((a >> 16) & 255) * (1 - t) + ((b >> 16) & 255) * t);
  const g = Math.round(((a >> 8) & 255) * (1 - t) + ((b >> 8) & 255) * t);
  const bl = Math.round((a & 255) * (1 - t) + (b & 255) * t);
  return (r << 16) | (g << 8) | bl;
};
export const hexNum = (css: string): number => Number.parseInt(css.replace('#', ''), 16) || 0xffffff;

// ---------------------------------------------------------------- poz

interface Limb {
  /** kök (kalça / omuz) */
  x0: number;
  y0: number;
  /** orta (diz / dirsek) */
  x1: number;
  y1: number;
  /** uç (ayak / el) */
  x2: number;
  y2: number;
}
interface Pose {
  /** gövde (bel) noktası */
  bx: number;
  by: number;
  lean: number;
  legs: [far: Limb, near: Limb];
  arms: [far: Limb, near: Limb];
  head: { x: number; y: number; rot: number; mouth: 'smile' | 'open' | 'o'; eyes: 'open' | 'happy' | 'focus' };
  gloves?: boolean;
}

const HIP_Y = -21;
const SH_Y = -36;

function leg(hx: number, fx: number, fy: number, bend: number, by = 0): Limb {
  const y0 = HIP_Y + by;
  return { x0: hx, y0, x1: (hx + fx) / 2 + bend, y1: (y0 + fy) / 2, x2: fx, y2: fy };
}
function arm(sx: number, hx: number, hy: number, bend: number, by = 0): Limb {
  const y0 = SH_Y + by;
  return { x0: sx, y0, x1: (sx + hx) / 2 + bend * 0.6, y1: (y0 + hy) / 2 + Math.abs(bend) * 0.5, x2: hx, y2: hy };
}

function poseFor(set: KidSet, f: number): Pose {
  switch (set) {
    case 'run': {
      const p = (f / 6) * Math.PI * 2;
      const bob = -Math.abs(Math.sin(p)) * 2.5;
      const sw = Math.sin(p);
      const lift = (s: number) => -Math.max(0, s) * 6;
      return {
        bx: 0,
        by: bob,
        lean: 0.12,
        legs: [leg(-2, -9 * sw, lift(-Math.cos(p)), 3, bob), leg(2, 9 * sw, lift(Math.cos(p)), 3, bob)],
        arms: [arm(-3, 9 * sw - 2, SH_Y + 14 + bob, -5, bob), arm(3, -9 * sw + 2, SH_Y + 14 + bob, -5, bob)],
        head: { x: 3, y: -52 + bob, rot: 0.06, mouth: 'smile', eyes: 'focus' },
      };
    }
    case 'idle': {
      const b = f === 1 ? -0.8 : 0;
      return {
        bx: 0,
        by: b,
        lean: 0,
        legs: [leg(-3, -5, 0, 1, b), leg(3, 5, 0, 1, b)],
        arms: [arm(-6, -9, SH_Y + 16 + b, -2, b), arm(6, 9, SH_Y + 16 + b, 2, b)],
        head: { x: 1.5, y: -52 + b, rot: f === 1 ? 0.04 : 0, mouth: 'smile', eyes: 'open' },
      };
    }
    case 'kick': {
      if (f === 0)
        return {
          bx: 0,
          by: 0,
          lean: -0.06,
          legs: [leg(-2, -1, 0, 2), leg(2, -14, -10, -4)],
          arms: [arm(-3, 10, SH_Y + 6, 4), arm(3, -12, SH_Y + 10, -4)],
          head: { x: 2, y: -52, rot: -0.05, mouth: 'o', eyes: 'focus' },
        };
      if (f === 1)
        return {
          bx: 0,
          by: -1,
          lean: 0.05,
          legs: [leg(-2, -3, 0, 2, -1), leg(3, 18, -12, 4, -1)],
          arms: [arm(-3, -14, SH_Y + 4, -4, -1), arm(3, 12, SH_Y + 8, 4, -1)],
          head: { x: 3, y: -53, rot: 0.05, mouth: 'open', eyes: 'focus' },
        };
      return {
        bx: 0,
        by: -2,
        lean: 0.14,
        legs: [leg(-2, -4, 0, 2, -2), leg(3, 14, -20, 6, -2)],
        arms: [arm(-3, -14, SH_Y + 2, -4, -2), arm(3, 13, SH_Y + 12, 3, -2)],
        head: { x: 3.5, y: -54, rot: 0.08, mouth: 'smile', eyes: 'happy' },
      };
    }
    case 'cheer': {
      const up = f === 1 ? -8 : f === 2 ? -3 : 0;
      const spread = f === 2 ? 15 : 10;
      return {
        bx: 0,
        by: up,
        lean: 0,
        legs: f === 1 ? [leg(-3, -6, up - 2, -2, up), leg(3, 6, up - 2, 2, up)] : [leg(-3, -6, 0, 1, up), leg(3, 6, 0, 1, up)],
        arms: [arm(-6, -spread, SH_Y - 18 + up, -3, up), arm(6, spread, SH_Y - 18 + up, 3, up)],
        head: { x: 1.5, y: -52 + up, rot: 0, mouth: 'open', eyes: 'happy' },
      };
    }
    case 'gk': {
      const b = f === 1 ? -1.5 : 0;
      return {
        bx: 0,
        by: 3 + b,
        lean: 0.08,
        legs: [leg(-5, -11, 0, -4, 3 + b), leg(5, 11, 0, 4, 3 + b)],
        arms: [arm(-6, -16, SH_Y + 12 + b, -5, 3 + b), arm(6, 17, SH_Y + 12 + b, 5, 3 + b)],
        head: { x: 2, y: -49 + b, rot: 0, mouth: 'o', eyes: 'focus' },
        gloves: true,
      };
    }
    default:
      // uzanış (sahnede döndürülür değil — kare içinde yatay çizilir)
      return {
        bx: 0,
        by: 0,
        lean: 0,
        legs: [leg(-2, -8, 0, 2), leg(2, -4, -2, 2)],
        arms: [arm(-3, 8, SH_Y - 20, 3), arm(3, 14, SH_Y - 22, 3)],
        head: { x: 3, y: -52, rot: 0.1, mouth: 'open', eyes: 'focus' },
        gloves: true,
      };
  }
}

// ---------------------------------------------------------------- çizim

interface Look {
  skin: number;
  hair: (typeof HAIRS)[number];
  jersey: number;
  trim: number;
  team: 0 | 1;
  keeper: boolean;
}

function limb(g: Graphics, L: Limb, w: number, c1: number, c2: number, split: number, outline: boolean): void {
  // kök→orta (c1), orta→uç (c2); split: orta noktadan sonra renk değişimi oranı
  const mx = L.x1 + (L.x2 - L.x1) * split;
  const my = L.y1 + (L.y2 - L.y1) * split;
  if (outline) {
    g.moveTo(L.x0, L.y0)
      .lineTo(L.x1, L.y1)
      .lineTo(L.x2, L.y2)
      .stroke({ width: w + OW * 2, color: OUT, cap: 'round', join: 'round' });
    return;
  }
  g.moveTo(L.x0, L.y0).lineTo(L.x1, L.y1).lineTo(mx, my).stroke({ width: w, color: c1, cap: 'round', join: 'round' });
  g.moveTo(mx, my).lineTo(L.x2, L.y2).stroke({ width: w, color: c2, cap: 'round', join: 'round' });
}

function drawKid(c: Container, look: Look, pose: Pose, dive: boolean): void {
  const root = new Container();
  const g = new Graphics();
  root.addChild(g);
  const sk = look.skin;
  const jer = look.keeper ? mix(look.jersey, 0x2f5e35, 0.55) : look.jersey;
  const trim = look.trim;
  const shorts = mix(look.jersey, 0x3b2a20, 0.55);
  const sock = 0xfff6e8;
  const shoe = 0x5a3a26;
  const glove = 0xf2b630;
  const far = 0.18;

  for (const pass of [0, 1] as const) {
    const o = pass === 0;
    // uzak kol, uzak bacak (biraz koyu: derinlik)
    limb(g, pose.arms[0], 5.2, mix(jer, OUT, far), mix(sk, OUT, far), 0.15, o);
    if (!o) g.circle(pose.arms[0].x2, pose.arms[0].y2, pose.gloves ? 3.8 : 3).fill(pose.gloves ? mix(glove, OUT, far) : mix(sk, OUT, far));
    else g.circle(pose.arms[0].x2, pose.arms[0].y2, (pose.gloves ? 3.8 : 3) + OW).fill(OUT);
    limb(g, pose.legs[0], 6, mix(sk, OUT, far), mix(sock, OUT, far), 0.35, o);
    const fl = pose.legs[0];
    if (o) g.ellipse(fl.x2 + 2, fl.y2 - 1, 5 + OW, 3 + OW).fill(OUT);
    else g.ellipse(fl.x2 + 2, fl.y2 - 1, 5, 3).fill(mix(shoe, OUT, far));
    // yakın bacak
    limb(g, pose.legs[1], 6.4, sk, sock, 0.35, o);
    const nl = pose.legs[1];
    if (o) g.ellipse(nl.x2 + 2, nl.y2 - 1, 5.4 + OW, 3.2 + OW).fill(OUT);
    else {
      g.ellipse(nl.x2 + 2, nl.y2 - 1, 5.4, 3.2).fill(shoe);
      g.ellipse(nl.x2 + 0.5, nl.y2 - 2.2, 2.6, 1).fill({ color: RIM, alpha: 0.35 });
    }
    // şort
    const by = pose.by;
    if (o) g.roundRect(-8.5 - OW, HIP_Y - 5 + by - OW, 17 + OW * 2, 9 + OW * 2, 4).fill(OUT);
    else {
      g.roundRect(-8.5, HIP_Y - 5 + by, 17, 9, 4).fill(shorts);
      g.rect(-8.5, HIP_Y + 1.6 + by, 17, 1.6).fill({ color: trim, alpha: 0.7 });
    }
    // gövde (forma)
    const tx = pose.lean * 10;
    if (o) g.roundRect(-9.5 + tx - OW, SH_Y - 3 + by - OW, 19 + OW * 2, 20 + OW * 2, 7).fill(OUT);
    else {
      g.roundRect(-9.5 + tx, SH_Y - 3 + by, 19, 20, 7).fill(mix(jer, SHADE, 0.22));
      g.roundRect(-10 + tx, SH_Y - 3.6 + by, 17.5, 18.4, 7).fill(jer);
      // takım deseni: Takım 0 kaplan çizgileri, Takım 1 şimşek
      if (!look.keeper) {
        if (look.team === 0) {
          const st = mix(jer, 0x5a2a10, 0.45);
          for (const [x, y] of [
            [-8, -30],
            [-8, -25],
            [6, -31],
          ] as const) {
            g.moveTo(x + tx, y + by)
              .lineTo(x + tx + 4, y + by - 1.6)
              .stroke({ width: 1.8, color: st, cap: 'round' });
          }
        } else {
          g.poly([1 + tx, -34 + by, -3 + tx, -27 + by, 0 + tx, -27 + by, -2 + tx, -21 + by, 4 + tx, -29 + by, 1 + tx, -29 + by, 3 + tx, -34 + by]).fill(
            0xffe9a8,
          );
        }
      } else {
        g.rect(-9 + tx, -29 + by, 17, 2.4).fill({ color: trim, alpha: 0.8 });
      }
      // yaka (V)
      g.moveTo(-3 + tx, SH_Y - 3 + by)
        .lineTo(0.5 + tx, SH_Y + 1 + by)
        .lineTo(4 + tx, SH_Y - 3 + by)
        .stroke({ width: 1.8, color: trim, cap: 'round', join: 'round' });
      g.ellipse(-5 + tx, SH_Y + 1 + by, 3.4, 5).fill({ color: RIM, alpha: 0.22 });
    }
    // yakın kol
    limb(g, pose.arms[1], 5.6, jer, sk, 0.15, o);
    const ha = pose.arms[1];
    if (o) g.circle(ha.x2, ha.y2, (pose.gloves ? 4 : 3.2) + OW).fill(OUT);
    else {
      g.circle(ha.x2, ha.y2, pose.gloves ? 4 : 3.2).fill(pose.gloves ? glove : sk);
      // kol manşeti
      const mx = ha.x0 + (ha.x1 - ha.x0) * 0.85;
      const my = ha.y0 + (ha.y1 - ha.y0) * 0.85;
      g.circle(mx, my, 3).fill(trim);
    }
  }
  // kafa (ayrı grafik: döndürülebilir)
  const hd = new Graphics();
  drawHead(hd, look, pose.head);
  hd.position.set(pose.head.x, pose.head.y);
  hd.rotation = pose.head.rot;
  root.addChild(hd);
  if (dive) {
    root.rotation = -1.25;
    root.position.set(-6, -16);
  }
  c.addChild(root);
}

function drawHead(g: Graphics, look: Look, h: Pose['head']): void {
  const sk = look.skin;
  const hc = look.hair.color;
  const st = look.hair.style;
  const R = 12.5;
  // arka saç (at kuyruğu)
  if (st === 1) {
    g.ellipse(-12, 2, 5 + OW, 7 + OW).fill(OUT);
    g.ellipse(-12, 2, 5, 7).fill(hc);
  }
  g.circle(0, 0, R + OW).fill(OUT);
  // kulak (arka tarafta)
  g.circle(-9, 2, 3.6 + OW).fill(OUT);
  g.circle(-9, 2, 3.6).fill(mix(sk, SHADE, 0.12));
  g.circle(0, 0, R).fill(mix(sk, SHADE, 0.16));
  g.circle(-0.8, -0.8, R - 1).fill(sk);
  g.circle(-9, 2, 3.6).fill(sk);
  g.circle(-9, 2, 1.6).fill(mix(sk, BLUSH, 0.4));
  // saç
  if (st === 0) {
    g.moveTo(-R, 1)
      .bezierCurveTo(-R - 1, -R - 5, R, -R - 5, R + 0.5, -3)
      .quadraticCurveTo(6, -8, 0, -7)
      .quadraticCurveTo(-5, -6, -7, -2)
      .quadraticCurveTo(-10, 2, -R, 1)
      .fill(hc);
  } else if (st === 1) {
    g.moveTo(-R, 2)
      .bezierCurveTo(-R - 1, -R - 6, R + 1, -R - 5, R + 0.5, -2)
      .quadraticCurveTo(4, -9, -2, -6)
      .quadraticCurveTo(-7, -2, -R, 2)
      .fill(hc);
    g.circle(-11, -4, 2.4).fill(0xe8504a);
  } else if (st === 2) {
    for (let i = 0; i < 7; i++) {
      const a = Math.PI * (1.05 + i * 0.15);
      g.circle(Math.cos(a) * 11, Math.sin(a) * 11 - 1, 5).fill(hc);
    }
  } else {
    // kasket (perçem)
    g.moveTo(-R - 0.5, -1)
      .bezierCurveTo(-R, -R - 6, R, -R - 6, R + 0.5, -2)
      .closePath()
      .fill(0x3f8fd9);
    g.ellipse(9, -2.5, 9, 3).fill(0x2f6fb0);
    g.circle(-1, -13, 2).fill(0xfff6e8);
    g.moveTo(-10, 0).quadraticCurveTo(-8, 4, -6, 0).fill(hc);
  }
  g.ellipse(-4, -6, 4, 2.4).fill({ color: RIM, alpha: 0.25 });
  // yüz (3/4 sağa dönük)
  const ex = [2, 8.5];
  if (h.eyes === 'happy') {
    for (const x of ex)
      g.moveTo(x - 2, 1.2)
        .quadraticCurveTo(x, -1.6, x + 2, 1.2)
        .stroke({ width: 1.6, color: OUT, cap: 'round' });
  } else {
    const ry = h.eyes === 'focus' ? 2.1 : 2.5;
    for (const x of ex) {
      g.ellipse(x, 0.6, 1.9, ry).fill(OUT);
      g.circle(x - 0.6, -0.4, 0.75).fill(0xffffff);
    }
    if (h.eyes === 'focus')
      for (const x of ex)
        g.moveTo(x - 2.2, -3.4)
          .lineTo(x + 2, -2.6)
          .stroke({ width: 1.2, color: OUT, cap: 'round' });
  }
  g.circle(0, 5.5, 2.6).fill({ color: BLUSH, alpha: 0.45 });
  g.circle(11, 5, 2).fill({ color: BLUSH, alpha: 0.45 });
  if (h.mouth === 'smile') g.moveTo(4, 6).quadraticCurveTo(6, 8.4, 8.2, 6).stroke({ width: 1.5, color: OUT, cap: 'round' });
  else if (h.mouth === 'open') {
    g.moveTo(3.5, 5.5).quadraticCurveTo(6, 11, 8.8, 5.5).closePath().fill(0x8a3a2b);
    g.ellipse(6.2, 8, 1.6, 0.9).fill(0xf28a9a);
  } else g.ellipse(6.3, 7, 1.6, 2).fill(0x8a3a2b);
}

function drawBall(g: Graphics, f: number): void {
  const r = 7.5;
  g.circle(0, 0, r + 2).fill(OUT);
  g.circle(0, 0, r).fill(0xe9dcc6);
  g.circle(-0.6, -0.6, r - 0.8).fill(0xfbf3e4);
  const a0 = (f / 4) * (Math.PI / 2.5);
  for (let i = 0; i < 5; i++) {
    const a = a0 + (i * Math.PI * 2) / 5;
    const x = Math.cos(a) * 5.2;
    const y = Math.sin(a) * 5.2;
    if (x * x + y * y < 49) g.circle(x, y, 1.9).fill(0x5a3a26);
  }
  g.circle(0, 0, 2.3).fill(0x5a3a26);
  g.ellipse(-2.6, -3, 2.6, 1.6).fill({ color: 0xffffff, alpha: 0.55 });
}

function drawBag(g: Graphics, i: number): void {
  // okul çantası (kale direği) — sırt çantası, öndeki cep, askı
  const col = [0xe8504a, 0x3f8fd9, 0x3fae6a][i % 3] as number;
  g.roundRect(-13 - OW, -28 - OW, 26 + OW * 2, 28 + OW * 2, 8).fill(OUT);
  g.roundRect(-13, -28, 26, 28, 8).fill(mix(col, SHADE, 0.25));
  g.roundRect(-13.5, -28.5, 24, 26, 8).fill(col);
  g.roundRect(-8, -13, 16, 11, 4).fill(mix(col, 0xffffff, 0.2));
  g.roundRect(-8, -13, 16, 11, 4).stroke({ width: 1.4, color: OUT });
  g.moveTo(-4, -13).lineTo(4, -13).stroke({ width: 1.2, color: 0xf2b630 });
  g.moveTo(-6, -28).quadraticCurveTo(0, -36, 6, -28).stroke({ width: 3, color: OUT });
  g.ellipse(-6, -22, 4, 3).fill({ color: RIM, alpha: 0.3 });
}

function drawFlag(g: Graphics, color: number, trim: number, team: 0 | 1): void {
  g.moveTo(0, 0).lineTo(0, -40).stroke({ width: 2.6, color: 0x5a3a26, cap: 'round' });
  g.poly([1, -40, 26, -35, 22, -29, 26, -23, 1, -22]).fill(color).stroke({ width: 1.8, color: OUT, join: 'round' });
  if (team === 0)
    for (const y of [-36, -30, -25])
      g.moveTo(6, y)
        .lineTo(13, y + 1)
        .stroke({ width: 1.6, color: mix(color, 0x5a2a10, 0.45) });
  else g.poly([12, -38, 8, -31, 11, -31, 9, -25, 15, -33, 12, -33, 14, -38]).fill(0xffe9a8);
  g.rect(1, -40, 3, 18).fill({ color: trim, alpha: 0.6 });
}

function drawScarf(g: Graphics, color: number, trim: number): void {
  g.roundRect(-16, -4, 32, 8, 4).fill(color).stroke({ width: 1.6, color: OUT });
  for (const x of [-10, -2, 6]) g.rect(x, -4, 3, 8).fill({ color: trim, alpha: 0.9 });
}

function drawBand(g: Graphics): void {
  g.roundRect(-5, -3, 10, 6, 2).fill(0xf2b630).stroke({ width: 1.4, color: OUT });
  g.rect(-1.5, -2, 3, 4).fill(0xfff6e8);
}

function drawStar(g: Graphics): void {
  const pts: number[] = [];
  for (let i = 0; i < 10; i++) {
    const r = i % 2 ? 3.6 : 8;
    const a = -Math.PI / 2 + (i * Math.PI) / 5;
    pts.push(Math.cos(a) * r, Math.sin(a) * r);
  }
  g.poly(pts).fill(0xf2b630).stroke({ width: 1.6, color: OUT, join: 'round' });
  g.circle(-2, -2, 1.6).fill({ color: 0xffffff, alpha: 0.6 });
}

interface Item {
  name: string;
  draw: (c: Container) => void;
  w: number;
  h: number;
  ox: number;
  oy: number;
}

export interface MacTextures {
  /** kid[team][skin][hair][set][f] */
  kid: Record<KidSet, Texture[]>[][][];
  ball: Texture[];
  shadow: Texture;
  band: Texture;
  star: Texture;
  glow: Texture;
  flag: Texture[];
  scarf: Texture[];
  bag: Texture[];
  source: 'procedural' | 'sprites' | 'mixed';
  atlasSize: { w: number; h: number };
}

const gfx = (fn: (g: Graphics) => void) => (c: Container) => {
  const g = new Graphics();
  fn(g);
  c.addChild(g);
};

/** Takım renkleri `colors` = [[forma, şerit], [forma, şerit]] */
export async function loadMacTextures(app: Application, colors: [[number, number], [number, number]], base = '/assets/sprites/mac/'): Promise<MacTextures> {
  let sheet: Spritesheet | null = null;
  try {
    const head = await fetch(`${base}atlas.json`, { method: 'HEAD', cache: 'no-cache' });
    if (head.ok && (head.headers.get('content-type') ?? '').includes('json')) sheet = (await Assets.load(`${base}atlas.json`)) as Spritesheet;
  } catch {
    sheet = null;
  }
  const items: Item[] = [];
  for (const team of [0, 1] as const)
    for (let s = 0; s < SKINS.length; s++)
      for (let h = 0; h < HAIRS.length; h++)
        for (const set of SET_NAMES)
          for (let f = 0; f < KID_SETS[set]; f++) {
            const name = `kid_${team}_${s}_${h}_${set}_${f}`;
            if (sheet?.textures[name]) continue;
            const keeper = set === 'gk' || set === 'dive';
            const look: Look = {
              skin: SKINS[s] as number,
              hair: HAIRS[h] as (typeof HAIRS)[number],
              jersey: colors[team][0],
              trim: colors[team][1],
              team,
              keeper,
            };
            const dive = set === 'dive';
            items.push({
              name,
              draw: (c) => drawKid(c, look, poseFor(set, f), dive),
              w: dive ? 70 : 54,
              h: dive ? 60 : 80,
              ox: dive ? 30 : 27,
              oy: dive ? 50 : 72,
            });
          }
  for (let f = 0; f < 4; f++) items.push({ name: `ball_${f}`, draw: gfx((g) => drawBall(g, f)), w: 22, h: 22, ox: 11, oy: 11 });
  for (let i = 0; i < 3; i++) items.push({ name: `bag_${i}`, draw: gfx((g) => drawBag(g, i)), w: 34, h: 40, ox: 17, oy: 36 });
  for (const t of [0, 1] as const) {
    items.push({ name: `flag_${t}`, draw: gfx((g) => drawFlag(g, colors[t][0], colors[t][1], t)), w: 32, h: 46, ox: 3, oy: 43 });
    items.push({ name: `scarf_${t}`, draw: gfx((g) => drawScarf(g, colors[t][0], colors[t][1])), w: 38, h: 14, ox: 19, oy: 7 });
  }
  items.push({ name: 'band', draw: gfx(drawBand), w: 14, h: 10, ox: 7, oy: 5 });
  items.push({ name: 'star', draw: gfx(drawStar), w: 22, h: 22, ox: 11, oy: 11 });
  items.push({
    name: 'shadow',
    draw: gfx((g) => {
      for (let i = 6; i >= 1; i--) g.ellipse(0, 0, 4 + i * 3, 1.4 + i * 0.9).fill({ color: 0x3b2418, alpha: 0.08 });
    }),
    w: 48,
    h: 16,
    ox: 24,
    oy: 8,
  });
  items.push({
    name: 'glow',
    draw: gfx((g) => {
      for (let r = 36; r > 2; r -= 3) g.ellipse(0, 0, r, r * 0.8).fill({ color: 0xfff3b0, alpha: 0.06 });
    }),
    w: 76,
    h: 62,
    ox: 38,
    oy: 31,
  });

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
  if (Hh * RES > 2048) console.warn(`Maç atlası 2048 sınırını aşıyor (${Math.ceil(W * RES)}x${Math.ceil(Hh * RES)})`);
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
  const kid = ([0, 1] as const).map((team) =>
    SKINS.map((_, s) =>
      HAIRS.map((_, h) => {
        const r = {} as Record<KidSet, Texture[]>;
        for (const set of SET_NAMES) r[set] = Array.from({ length: KID_SETS[set] }, (_, f) => get(`kid_${team}_${s}_${h}_${set}_${f}`));
        return r;
      }),
    ),
  );
  const tex: MacTextures = {
    kid,
    ball: [0, 1, 2, 3].map((f) => get(`ball_${f}`)),
    shadow: get('shadow'),
    band: get('band'),
    star: get('star'),
    glow: get('glow'),
    flag: [get('flag_0'), get('flag_1')],
    scarf: [get('scarf_0'), get('scarf_1')],
    bag: [0, 1, 2].map((i) => get(`bag_${i}`)),
    source: 'procedural',
    atlasSize: { w: Math.ceil(W * RES), h: Math.ceil(Hh * RES) },
  };
  tex.source = used === 0 ? 'procedural' : missing === 0 ? 'sprites' : 'mixed';
  return tex;
}
