import { Container, FillGradient, Graphics, Rectangle, Sprite, type Application, type Texture } from 'pixi.js';
import type { Layout } from '../../../../web/overlay/src/layout.js';
import { bake, softDisc } from '../../../../web/overlay/src/textures.js';
import { ROCKET_COLORS } from '../shared.js';

/**
 * Yılbaşı Gökyüzü arka planı — mahallenin damları gece yarısından önce (docs/mahalle-stil.md paleti, gece tonuna kaydırılmış):
 * lacivert→mor gökyüzü (tek dokuya pişirilir), yıldızlar, hilal ay, uzak tepeler; damlarda karlı korkuluk + fişek rafları,
 * pastel duvarlarda sıcak sarı pencereler, bacalar; ortada saat kulesi (dini yapı DEĞİL: mahalle saat kulesi).
 * Saat kadranı ve kollar, ampuller, kar ve kalabalık sahnede ayrı sprite'tır (low'da durağan).
 */

export interface Slot {
  x: number;
  /** korkuluk (rafın) y'si — fişek bunun üstünde durur */
  y: number;
  s: number;
  row: number;
}

export interface SkyGeom {
  W: number;
  H: number;
  vert: boolean;
  clock: { x: number; y: number; r: number };
  tower: { x: number; w: number; top: number; bottom: number };
  plate: { x: number; y: number; w: number; h: number };
  energy: { x: number; y: number; w: number };
  rows: { y: number; s: number }[];
  slots: Slot[];
  burst: { x0: number; x1: number; y0: number; y1: number };
  banner: { x: number; y: number };
  count: { x: number; y: number };
  name: { x: number; y: number; w: number };
  bulbs: { x: number; y: number }[];
  moon: { x: number; y: number };
  crowd: { y: number; n: number } | null;
  safeBottom: number;
}

function catenary(out: { x: number; y: number }[], x0: number, y0: number, x1: number, y1: number, sag: number, n: number): void {
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    out.push({ x: x0 + (x1 - x0) * t, y: y0 + (y1 - y0) * t + sag * 4 * t * (1 - t) });
  }
}

export function skyGeom(L: Layout): SkyGeom {
  const W = L.width;
  const H = L.height;
  const vert = L.orientation === 'vertical';
  const cx = Math.round(W / 2);
  const clock = vert ? { x: cx, y: 590, r: 64 } : { x: cx, y: 286, r: 52 };
  const tower = vert ? { x: cx, w: 156, top: 500, bottom: H } : { x: cx, w: 124, top: 218, bottom: H };
  const plate = vert ? { x: cx, y: 682, w: 146, h: 34 } : { x: cx, y: 362, w: 120, h: 28 };
  const energy = vert ? { x: cx, y: 724, w: 132 } : { x: cx, y: 400, w: 108 };
  const rows = vert
    ? [
        { y: 800, s: 0.9 },
        { y: 888, s: 0.96 },
        { y: 976, s: 1 },
        { y: 1064, s: 1.04 },
        { y: 1152, s: 1.08 },
      ]
    : [
        { y: 474, s: 0.86 },
        { y: 548, s: 0.92 },
        { y: 622, s: 0.98 },
        { y: 694, s: 1.02 },
      ];
  const step = vert ? 50 : 52;
  const x0 = vert ? 40 : 38;
  const x1 = W - x0;
  const towerHalf = tower.w / 2 + 14;
  const cand: (Slot & { pr: number })[] = [];
  rows.forEach((r, ri) => {
    const off = ri % 2 ? step / 2 : 0;
    for (let x = x0 + off; x <= x1; x += step) {
      // en arka sıra kulenin arkasında kalır → kule bölgesi boş
      if (ri === 0 && Math.abs(x - cx) < towerHalf) continue;
      // öncelik: önce üst sıralar, sıra içinde merkezden dışa (saat kulesine yakın olanlar önce)
      const pr = ri * 1000 + Math.abs(x - cx);
      cand.push({ x, y: r.y, s: r.s, row: ri, pr });
    }
  });
  cand.sort((a, b) => a.pr - b.pr);
  const slots = cand.map(({ x, y, s, row }) => ({ x, y, s, row }));

  const bulbs: { x: number; y: number }[] = [];
  if (vert) {
    catenary(bulbs, cx - 78, 640, 0, 720, 34, 9);
    catenary(bulbs, cx + 78, 640, W, 720, 34, 9);
    catenary(bulbs, 0, 838, cx - 80, 826, 26, 7);
    catenary(bulbs, cx + 80, 826, W, 838, 26, 7);
  } else {
    catenary(bulbs, cx - 62, 330, 40, 410, 30, 11);
    catenary(bulbs, cx + 62, 330, W - 40, 410, 30, 11);
  }
  return {
    W,
    H,
    vert,
    clock,
    tower,
    plate,
    energy,
    rows,
    slots,
    burst: vert ? { x0: 100, x1: W - 100, y0: 400, y1: 700 } : { x0: 150, x1: W - 150, y0: 80, y1: 330 },
    banner: { x: cx, y: clock.y - (vert ? 34 : 22) },
    count: vert ? { x: cx, y: 590 } : { x: cx, y: 286 },
    name: vert ? { x: cx, y: 472, w: 560 } : { x: cx, y: 414, w: 640 },
    bulbs,
    moon: vert ? { x: 610, y: 560 } : { x: 1120, y: 300 },
    crowd: vert ? { y: H - 10, n: 22 } : null,
    safeBottom: vert ? Math.round(H * 0.8) : H - 8,
  };
}

/** basit deterministik LCG (yıldız/pencere yerleşimi — her açılışta aynı) */
function lcg(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

const WALLS = [0x6e6a8a, 0x7d5f73, 0x5f7a86, 0x7f7462, 0x5d6f8a, 0x76668f];
const ROOF = 0x6a3d3a;
const SNOW = 0xe7edf8;
const SNOW_SH = 0xb9c4dd;
const WIN_ON = 0xffd27a;
const WIN_OFF = 0x3a3555;

export function makeSky(app: Application, G: SkyGeom): Container {
  const { W, H, vert } = G;
  const rnd = lcg(20261231);
  const root = new Container();
  const g = new Graphics();
  // gökyüzü
  const horizon = G.rows[0]?.y ?? H * 0.6;
  const sky = new FillGradient({
    type: 'linear',
    start: { x: 0, y: 0 },
    end: { x: 0, y: 1 },
    colorStops: [
      { offset: 0, color: '#0b1030' },
      { offset: 0.45, color: '#1d2557' },
      { offset: 0.78, color: '#3b2f63' },
      { offset: 1, color: '#6b4a76' },
    ],
    textureSpace: 'local',
  });
  g.rect(0, 0, W, horizon + 40).fill(sky);
  // yıldızlar
  for (let i = 0; i < (vert ? 120 : 150); i++) {
    const x = rnd() * W;
    const y = rnd() * horizon * 0.85;
    const r = rnd() < 0.12 ? 1.6 : 0.9;
    g.circle(x, y, r).fill({ color: 0xfff6e8, alpha: 0.35 + rnd() * 0.5 });
  }
  root.addChild(g);
  // ay halesi + hilal
  const halo = softDisc(new Graphics(), 90, 0xfff1c9, 20, 1.6);
  halo.alpha = 0.22;
  halo.position.set(G.moon.x, G.moon.y);
  root.addChild(halo);
  const moon = new Graphics();
  moon.circle(G.moon.x, G.moon.y, 26).fill(0xfff1c9);
  moon.circle(G.moon.x + 11, G.moon.y - 7, 23).fill(0x2a2a5c);
  root.addChild(moon);

  // uzak tepeler + uzak damlar (atmosferle açılmış, hatsız)
  const far = new Graphics();
  far.moveTo(0, horizon - 40);
  for (let x = 0; x <= W; x += 40) far.lineTo(x, horizon - 50 - Math.sin(x / 90) * 18 - Math.sin(x / 33) * 6);
  far
    .lineTo(W, horizon + 40)
    .lineTo(0, horizon + 40)
    .closePath()
    .fill(0x2c2756);
  let fx = -10;
  while (fx < W) {
    const w = 40 + rnd() * 50;
    const h = 20 + rnd() * 34;
    far.rect(fx, horizon - h - 8, w - 4, h + 60).fill(0x332c5c);
    far.poly([fx - 4, horizon - h - 8, fx + w / 2 - 2, horizon - h - 26, fx + w, horizon - h - 8]).fill(0x3a2f5e);
    if (rnd() < 0.6) far.rect(fx + w * 0.3, horizon - h + 2, 6, 7).fill({ color: WIN_ON, alpha: 0.55 });
    fx += w;
  }
  root.addChild(far);

  // saat kulesi (en arka sıranın önünde, diğer sıraların arkasında)
  const tw = new Graphics();
  const T = G.tower;
  const tl = T.x - T.w / 2;
  tw.rect(tl, T.top, T.w, T.bottom - T.top).fill(0x7a5a4c);
  tw.rect(tl, T.top, 10, T.bottom - T.top).fill({ color: 0xffd8a8, alpha: 0.12 });
  tw.rect(tl + T.w - 14, T.top, 14, T.bottom - T.top).fill({ color: 0x2a1e3a, alpha: 0.25 });
  for (let y = T.top + 16; y < T.bottom; y += 18) {
    const o = ((y / 18) | 0) % 2 ? 14 : 0;
    for (let x = tl + o; x < tl + T.w; x += 28) tw.rect(x, y, 26, 1.5).fill({ color: 0x5a3e34, alpha: 0.5 });
  }
  // korniş + çatı (sivri külah) + rüzgâr gülü yıldızı
  tw.rect(tl - 10, T.top - 12, T.w + 20, 14).fill(0x5a3e34);
  tw.rect(tl - 10, T.top - 14, T.w + 20, 5).fill(SNOW);
  const peak = T.top - (vert ? 96 : 80);
  tw.poly([tl - 6, T.top - 12, T.x, peak, tl + T.w + 6, T.top - 12]).fill(0x4f2f36);
  tw.poly([tl - 6, T.top - 12, T.x, peak, T.x - 6, T.top - 12]).fill({ color: 0xffd8a8, alpha: 0.1 });
  tw.poly([T.x - 16, peak + 22, T.x, peak, T.x + 16, peak + 22]).fill(SNOW);
  tw.rect(T.x - 1.5, peak - 22, 3, 24).fill(0xc9a46a);
  // kadran
  const C = G.clock;
  tw.circle(C.x, C.y, C.r + 10).fill(0x5a3e34);
  tw.circle(C.x, C.y, C.r + 6).fill(0xd9a74a);
  tw.circle(C.x, C.y, C.r).fill(0xfff3d6);
  tw.circle(C.x, C.y, C.r * 0.94).stroke({ color: 0xe8cf9e, width: 2 });
  for (let i = 0; i < 60; i++) {
    const a = (i / 60) * Math.PI * 2;
    const big = i % 5 === 0;
    const r0 = C.r * (big ? 0.78 : 0.86);
    const r1 = C.r * 0.92;
    tw.moveTo(C.x + Math.cos(a) * r0, C.y + Math.sin(a) * r0)
      .lineTo(C.x + Math.cos(a) * r1, C.y + Math.sin(a) * r1)
      .stroke({ color: 0x3b2a20, width: big ? 3 : 1, alpha: big ? 1 : 0.6 });
  }
  // dijital levha + enerji yuvası
  const P = G.plate;
  tw.roundRect(P.x - P.w / 2 - 4, P.y - P.h / 2 - 4, P.w + 8, P.h + 8, 10).fill(0x3b2a20);
  tw.roundRect(P.x - P.w / 2, P.y - P.h / 2, P.w, P.h, 8).fill(0x14122b);
  const E = G.energy;
  tw.roundRect(E.x - E.w / 2 - 3, E.y - 7, E.w + 6, 14, 7).fill(0x3b2a20);
  tw.roundRect(E.x - E.w / 2, E.y - 4, E.w, 8, 4).fill(0x14122b);
  // kule penceresi (sıcak)
  tw.roundRect(T.x - 12, P.y + (vert ? 64 : 52), 24, 34, 12).fill(WIN_ON);
  root.addChild(tw);

  // damlar: arkadan öne her sıra bir ev şeridi (üst kenar = karlı korkuluk = raf)
  G.rows.forEach((r, ri) => {
    const band = new Graphics();
    const next = G.rows[ri + 1]?.y ?? H + 40;
    const top = r.y;
    const bottom = Math.min(H, next + 40);
    const dark = 0.55 - ri * 0.07; // arka sıralar daha mavi/koyu
    let x = -20 + (ri % 2) * 30;
    let hi = ri * 3;
    while (x < W + 20) {
      const w = (vert ? 110 : 130) + rnd() * 70;
      const wall = WALLS[hi++ % WALLS.length] as number;
      // kule bölgesindeki en arka sıra kulenin arkasında: çizme
      const behindTower = ri === 0 && x + w > T.x - T.w / 2 && x < T.x + T.w / 2;
      // kırma çatı (bazı evlerde, rafın arkasında yükselen)
      if (!behindTower && rnd() < 0.55) {
        const rh = 26 + rnd() * 20;
        band.poly([x + 6, top + 2, x + w / 2, top - rh, x + w - 6, top + 2]).fill(ROOF);
        band.poly([x + w / 2 - 14, top - rh + 12, x + w / 2, top - rh, x + w / 2 + 14, top - rh + 12]).fill(SNOW);
        band.poly([x + 6, top + 2, x + w / 2, top - rh, x + w / 2 - 4, top + 2]).fill({ color: 0xffd8a8, alpha: 0.08 });
      }
      if (!behindTower && rnd() < 0.5) {
        const cxh = x + 18 + rnd() * (w - 40);
        band.rect(cxh, top - 30, 14, 32).fill(0x5a3a3a);
        band.rect(cxh - 2, top - 34, 18, 6).fill(SNOW);
      }
      band.rect(x, top, w, bottom - top).fill(wall);
      band.rect(x, top, w, bottom - top).fill({ color: 0x141433, alpha: dark });
      band.rect(x, top, 3, bottom - top).fill({ color: 0x141433, alpha: 0.35 });
      // pencereler: sıcak sarı (çoğu yanıyor), perde çizgisi
      const wy = top + 12;
      const ww = 16;
      for (let px = x + 18; px < x + w - 24; px += 34) {
        const on = rnd() < 0.72;
        band.roundRect(px, wy, ww, 20, 3).fill(on ? WIN_ON : WIN_OFF);
        if (on) {
          band.rect(px, wy, ww, 20).fill({ color: 0xffb347, alpha: 0.25 });
          band.rect(px + ww / 2 - 0.5, wy, 1.5, 20).fill({ color: 0x8a5a3b, alpha: 0.6 });
        }
        band.rect(px - 2, wy + 20, ww + 4, 3).fill(SNOW);
      }
      x += w;
    }
    // karlı korkuluk + ahşap raf
    band.rect(0, top - 3, W, 9).fill(0x5a3a26);
    band.rect(0, top - 6, W, 5).fill(SNOW);
    for (let sx = 0; sx < W; sx += 22) band.ellipse(sx + 8, top - 5, 10, 3.2).fill(SNOW);
    band.rect(0, top + 5, W, 3).fill({ color: SNOW_SH, alpha: 0.5 });
    // en arka damda izleyen mahalleli siluetleri (kafa + omuz)
    if (ri === 0) {
      for (let i = 0; i < (vert ? 7 : 12); i++) {
        const sx = 20 + rnd() * (W - 40);
        if (Math.abs(sx - T.x) < T.w / 2 + 20) continue;
        band.roundRect(sx - 9, top - 22, 18, 18, 7).fill(0x231d3e);
        band.circle(sx, top - 28, 7).fill(0x231d3e);
      }
    }
    root.addChild(band);
  });

  // ampul kabloları
  const wires = new Graphics();
  for (let i = 1; i < G.bulbs.length; i++) {
    const a = G.bulbs[i - 1] as { x: number; y: number };
    const b = G.bulbs[i] as { x: number; y: number };
    if (Math.hypot(b.x - a.x, b.y - a.y) > 120) continue;
    wires.moveTo(a.x, a.y).lineTo(b.x, b.y).stroke({ color: 0x1b1530, width: 1.6, alpha: 0.9 });
  }
  root.addChild(wires);

  const tex = bake(app, root, new Rectangle(0, 0, W, H), 1);
  const out = new Container();
  out.addChild(new Sprite(tex));
  return out;
}

export interface YilbasiTextures {
  rocket: Texture[];
  ribbon: Texture;
  crowd: Texture;
  hand: Texture;
  /** parlak çekirdekli kıvılcım (additive) */
  ember: Texture;
}

/** Fişek gövdeleri (8 renk), kurdele, kalabalık silueti, saat kolu. */
export function makeYilbasiTextures(app: Application): YilbasiTextures {
  const rocket = ROCKET_COLORS.map(([main, sec]) => {
    const g = new Graphics();
    // çubuk
    g.rect(7, 26, 2, 22).fill(0x8a5a3b);
    // gövde (dış hat koyu kahve)
    g.roundRect(2, 8, 12, 22, 3).fill(0x3b2a20);
    g.roundRect(3.5, 9.5, 9, 19, 2).fill(main);
    g.rect(3.5, 16, 9, 3).fill(sec);
    g.rect(3.5, 22, 9, 2).fill(sec);
    g.rect(4.5, 10, 2, 17).fill({ color: 0xffffff, alpha: 0.35 });
    // külah
    g.poly([1, 9, 8, -1, 15, 9]).fill(0x3b2a20);
    g.poly([3, 8, 8, 1, 13, 8]).fill(sec);
    // fitil
    g.rect(7.4, 30, 1.2, 4).fill(0xffd27a);
    return bake(app, g, new Rectangle(0, -2, 16, 50), 2);
  });
  const rb = new Graphics();
  rb.poly([10, 6, 0, 0, 2, 12]).fill(0xff8fb1);
  rb.poly([10, 6, 20, 0, 18, 12]).fill(0xff8fb1);
  rb.circle(10, 6, 3).fill(0xffd27a);
  rb.poly([9, 7, 4, 18, 7, 18, 10, 9]).fill(0xe8504a);
  rb.poly([11, 7, 16, 18, 13, 18, 10, 9]).fill(0xe8504a);
  const ribbon = bake(app, rb, new Rectangle(0, 0, 20, 19), 2);
  const cr = new Graphics();
  for (let i = 0; i < 9; i++) {
    const x = 6 + i * 13 + (i % 2) * 3;
    const h = 18 + ((i * 7) % 5) * 2;
    cr.roundRect(x - 6, 30 - h + 10, 13, h + 10, 6).fill(0x1c1734);
    cr.circle(x, 30 - h + 4, 6).fill(0x1c1734);
  }
  const crowd = bake(app, cr, new Rectangle(0, 0, 124, 42), 1);
  const hd = new Graphics().roundRect(0, 0, 8, 40, 4).fill(0x3b2a20);
  const hand = bake(app, hd, new Rectangle(0, 0, 8, 40), 2);
  const em = softDisc(new Graphics(), 12, 0xffffff, 12, 1.1);
  em.circle(0, 0, 3.2).fill(0xffffff);
  em.circle(0, 0, 5).fill({ color: 0xffffff, alpha: 0.5 });
  const ember = bake(app, em, new Rectangle(-12, -12, 24, 24), 2);
  return { rocket, ribbon, crowd, hand, ember };
}
