import { Container, Graphics, Sprite } from 'pixi.js';
import gsap from 'gsap';
import type { Effect, MahalleCornerView, MahalleView, Quality, Snapshot, VoteView } from '../../../src/shared/protocol.js';
import type { Layout } from './layout.js';
import type { Particles } from './particles.js';
import type { CommonTextures } from './sceneApi.js';
import { hex } from './textures.js';
import { Bt, C, CachedText, clamp01, displayStyle, fmt, panel, plain, textStyle, trunc } from './ui.js';

/**
 * Mahalle HUD'u (konseptten bağımsız): tüm konseptler tek bir mahallenin köşeleridir.
 *  - Rozet: mahalle adı + seviye + sonraki seviyeye ince ilerleme çubuğu (kalıcı, tüm yayınlar).
 *  - Oylama kartı: "Mahallenin hangi köşesine gidelim?" — adaylar haritada köşe olarak, oy çubuklarıyla.
 *  - Geçiş: perde yerine harita "yürüyüşü" — kamera mevcut köşeden yeni köşeye kayar, sonra yeni sahne açılır.
 *  - Seviye atlama kutlaması.
 * Harita tamamen prosedürel (Pixi Graphics, açılışta bir kez çizilir; kare başına yeniden çizim yok).
 * Kare başına bellek ayırma yok: tüm görseller havuzda/önceden üretilmiş; metinler sadece değişince güncellenir.
 */

// ---------------------------------------------------------------- harita çizimi

const PAL = {
  grass: 0x5f8f52,
  grassDark: 0x4d7a45,
  block: 0x7fa866,
  street: 0xf1dfb8,
  streetEdge: 0xb8955c,
  water: 0x58a9d6,
  waterLight: 0x9fd6f0,
  tree: [0x2f6b3a, 0x3d7f40, 0x4f9548],
  wall: [0xf6e7c8, 0xf3d9b1, 0xe8cfa4, 0xfbefd9, 0xe9d7c0],
  roof: [0xc8553d, 0xb2452f, 0xd7773f, 0x8e3b46, 0x5d6fa8, 0x3f8a83],
  window: 0xffd66b,
};

function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Küçük ev: gölge + duvar + çatı + yanan pencere + kapı */
export function houseIcon(g: Graphics, x: number, y: number, s: number, wall: number, roof: number, lit = true): Graphics {
  g.ellipse(x + 1.5 * s, y + 0.6 * s, 10 * s, 2.6 * s).fill({ color: 0x000000, alpha: 0.22 });
  g.rect(x - 7 * s, y - 9 * s, 14 * s, 9.5 * s).fill(wall).stroke({ color: 0x3a2418, width: Math.max(0.8, 0.9 * s), alpha: 0.55 });
  g.poly([x - 9.5 * s, y - 8.5 * s, x, y - 16.5 * s, x + 9.5 * s, y - 8.5 * s]).fill(roof).stroke({ color: 0x3a1a10, width: Math.max(0.8, 0.9 * s), alpha: 0.55, join: 'round' });
  g.rect(x - 1.8 * s, y - 4.5 * s, 3.6 * s, 5 * s).fill(0x6b3f26);
  if (lit) {
    g.rect(x - 5.6 * s, y - 7 * s, 3 * s, 2.6 * s).fill(PAL.window);
    g.rect(x + 2.6 * s, y - 7 * s, 3 * s, 2.6 * s).fill(PAL.window);
  }
  return g;
}

function tree(g: Graphics, x: number, y: number, r: number, c: number): void {
  g.ellipse(x + r * 0.3, y + r * 0.75, r * 0.9, r * 0.32).fill({ color: 0x000000, alpha: 0.2 });
  g.circle(x, y, r).fill(c);
  g.circle(x - r * 0.3, y - r * 0.32, r * 0.42).fill({ color: 0xffffff, alpha: 0.12 });
}

/** Sokaklar (normalize 0..1): yatay / dikey ana caddeler. Köşeler aralarındaki meydanlardır. */
const H_STREETS = [0.2, 0.42, 0.72, 0.9];
const V_STREETS = [0.1, 0.24, 0.5, 0.78, 0.92];

/**
 * Mahalle haritasının statik tabanı. `detail` (0..1) ev/ağaç yoğunluğu (düşük kalite / küçük kart için az).
 * w×h piksel; köşe konumları aynı normalize sistemle bu alana yerleşir.
 */
export function drawMahalleMap(g: Graphics, w: number, h: number, seed: number, detail: number): Graphics {
  const r = rng(seed);
  const unit = Math.min(w, h);
  const sw = Math.max(7, unit * 0.028); // sokak genişliği
  g.rect(0, 0, w, h).fill(PAL.grass);
  // çim dokusu: koyu lekeler
  const blobs = Math.round(30 * detail + 8);
  for (let i = 0; i < blobs; i++) g.ellipse(r() * w, r() * h, unit * (0.03 + r() * 0.05), unit * (0.015 + r() * 0.03)).fill({ color: PAL.grassDark, alpha: 0.35 });
  // gölet (sağ üst blok)
  g.ellipse(w * 0.86, h * 0.31, unit * 0.07, unit * 0.045).fill(PAL.water).stroke({ color: 0x2f6f95, width: 2, alpha: 0.6 });
  g.ellipse(w * 0.84, h * 0.295, unit * 0.03, unit * 0.012).fill({ color: PAL.waterLight, alpha: 0.6 });
  // sokaklar: kenar + dolgu + orta kesik çizgi
  const xs = V_STREETS.map((v) => v * w);
  const ys = H_STREETS.map((v) => v * h);
  for (const pass of [0, 1]) {
    const width = pass === 0 ? sw + 4 : sw;
    const color = pass === 0 ? PAL.streetEdge : PAL.street;
    for (const y of ys) g.moveTo(0, y).lineTo(w, y).stroke({ color, width, cap: 'round' });
    for (const x of xs) g.moveTo(x, 0).lineTo(x, h).stroke({ color, width, cap: 'round' });
    // çapraz eski yol (meydandan sokağa)
    g.moveTo(w * 0.24, h * 0.9).quadraticCurveTo(w * 0.33, h * 0.6, w * 0.5, h * 0.42).stroke({ color, width: width * 0.8, cap: 'round' });
  }
  const dash = sw * 0.9;
  for (const y of ys) for (let x = dash; x < w; x += dash * 2.4) g.moveTo(x, y).lineTo(x + dash, y).stroke({ color: 0xffffff, width: 1.4, alpha: 0.55 });
  for (const x of xs) for (let y = dash; y < h; y += dash * 2.4) g.moveTo(x, y).lineTo(x, y + dash).stroke({ color: 0xffffff, width: 1.4, alpha: 0.55 });
  // bloklar: evler ve ağaçlar sokak kenarlarına dizilir
  const bx = [0, ...xs, w];
  const by = [0, ...ys, h];
  const hs = Math.max(0.55, unit / 520);
  for (let i = 0; i < bx.length - 1; i++) {
    for (let j = 0; j < by.length - 1; j++) {
      const x0 = (bx[i] as number) + sw;
      const x1 = (bx[i + 1] as number) - sw;
      const y0 = (by[j] as number) + sw;
      const y1 = (by[j + 1] as number) - sw;
      if (x1 - x0 < 16 || y1 - y0 < 16) continue;
      // gölet bloğu boş kalsın
      const cx = (x0 + x1) / 2 / w;
      const cy = (y0 + y1) / 2 / h;
      if (Math.abs(cx - 0.85) < 0.08 && Math.abs(cy - 0.31) < 0.11) continue;
      g.roundRect(x0, y0, x1 - x0, y1 - y0, 6).fill({ color: PAL.block, alpha: 0.55 });
      // evler blok üst kenarı boyunca (yola bakar)
      const step = 26 * hs;
      for (let x = x0 + step * 0.6; x < x1 - step * 0.4; x += step) {
        if (r() > 0.55 + detail * 0.4) continue;
        houseIcon(g, x + (r() - 0.5) * 4, y1 - 2, hs * (0.85 + r() * 0.35), PAL.wall[Math.floor(r() * PAL.wall.length)] as number, PAL.roof[Math.floor(r() * PAL.roof.length)] as number, r() < 0.8);
      }
      // ağaçlar
      const trees = Math.round((2 + r() * 3) * detail);
      for (let t = 0; t < trees; t++) tree(g, x0 + 6 + r() * (x1 - x0 - 12), y0 + 6 + r() * Math.max(4, (y1 - y0) * 0.5), (4 + r() * 4) * hs, PAL.tree[Math.floor(r() * 3)] as number);
    }
  }
  return g;
}

/** Köşe meydanı (plaza): renkli halka + taş zemin */
function plaza(g: Graphics, x: number, y: number, r: number, color: number, active: boolean): void {
  g.circle(x, y, r + 5).fill({ color: 0x000000, alpha: 0.22 });
  g.circle(x, y, r).fill(0xe9d3a6).stroke({ color, width: 4 });
  g.circle(x, y, r * 0.62).stroke({ color: 0xc9ab74, width: 2, alpha: 0.9 });
  if (active) g.circle(x, y, r + 10).stroke({ color: 0xffffff, width: 2, alpha: 0.6 });
}

function dashedPath(g: Graphics, pts: readonly number[], color: number, width: number, dash: number, gap: number): void {
  for (let i = 0; i + 3 < pts.length; i += 2) {
    const ax = pts[i] as number;
    const ay = pts[i + 1] as number;
    const bx = pts[i + 2] as number;
    const by = pts[i + 3] as number;
    const len = Math.hypot(bx - ax, by - ay);
    if (len < 1) continue;
    const ux = (bx - ax) / len;
    const uy = (by - ay) / len;
    for (let d = 0; d < len; d += dash + gap) {
      const e = Math.min(len, d + dash);
      g.moveTo(ax + ux * d, ay + uy * d).lineTo(ax + ux * e, ay + uy * e);
    }
  }
  g.stroke({ color, width, cap: 'round' });
}

/** İki köşe arası sokak rotası (L biçimli: önce en yakın yatay caddeye, sonra hedefin dikey caddesine). */
function route(ax: number, ay: number, bx: number, by: number, w: number, h: number, out: number[]): number[] {
  out.length = 0;
  let street = H_STREETS[0] as number;
  let best = Infinity;
  for (const s of H_STREETS) {
    const d = Math.abs(s - ay) + Math.abs(s - by);
    if (d < best) {
      best = d;
      street = s;
    }
  }
  out.push(ax * w, ay * h, ax * w, street * h, bx * w, street * h, bx * w, by * h);
  return out;
}

function polyLength(pts: readonly number[]): number {
  let len = 0;
  for (let i = 0; i + 3 < pts.length; i += 2) len += Math.hypot((pts[i + 2] as number) - (pts[i] as number), (pts[i + 3] as number) - (pts[i + 1] as number));
  return len;
}

/** Çoklu çizgide t (0..1) konumu → out[0..1] */
function pointAt(pts: readonly number[], t: number, total: number, out: { x: number; y: number }): void {
  let d = clamp01(t) * total;
  for (let i = 0; i + 3 < pts.length; i += 2) {
    const ax = pts[i] as number;
    const ay = pts[i + 1] as number;
    const bx = pts[i + 2] as number;
    const by = pts[i + 3] as number;
    const seg = Math.hypot(bx - ax, by - ay);
    if (d <= seg || i + 4 >= pts.length) {
      const k = seg > 0 ? Math.min(1, d / seg) : 1;
      out.x = ax + (bx - ax) * k;
      out.y = ay + (by - ay) * k;
      return;
    }
    d -= seg;
  }
}

/** 12345 → "12,3B", 2_500_000 → "2,5M" (rozet için kısa) */
export function short(n: number): string {
  if (n < 10_000) return fmt(n);
  if (n < 1_000_000) return `${(n / 1000).toFixed(n < 100_000 ? 1 : 0).replace('.', ',').replace(',0', '')}B`;
  return `${(n / 1_000_000).toFixed(1).replace('.', ',').replace(',0', '')}M`;
}

// ---------------------------------------------------------------- köşe işaretleri

interface Marker {
  c: Container;
  ring: Graphics;
  pin: Graphics;
  chip: Container;
  chipNum: Bt;
  nameBg: Graphics;
  name: Bt;
  tag: Bt;
  bar: Graphics;
  num: Bt;
  key: string;
  barKey: string;
  id: string;
  candidate: number;
}

const MAX_MARKERS = 6;

// ---------------------------------------------------------------- ana sınıf

export class MahalleHud {
  /** oylama kartı (HUD katmanı) */
  readonly card = new Container();
  /** seviye kutlaması */
  readonly celebrate = new Container();
  /** tam ekran: rozet + geçiş yürüyüşü (rozet her zaman görünür, yürüyüş sadece geçişte) */
  readonly full = new Container();

  private readonly L: Layout;
  private q: Quality = 'medium';
  private on = false;

  // rozet
  private readonly badge = new Container();
  private readonly badgeTitle = new Bt('small', 13, 0, 0.5, C.gold);
  private readonly badgeLevel = new Bt('ui', 19, 0, 0.5);
  private readonly badgeLikes = new Bt('small', 13, 1, 0.5, C.pinkLight);
  private readonly badgeNext = new Bt('small', 11, 1, 0.5, C.muted);
  private readonly badgeLvNum = new Bt('ui', 14, 0.5, 0.5, 0x2a1000);
  private readonly badgeBar = new Graphics();
  private readonly badgeFlash = new Graphics();
  private badgeKey = '';
  private shownFrac = -1;
  private barFrac = -1;
  private lastTotal = -1;

  // oylama haritası
  private readonly mapView = new Container();
  private readonly mapMask = new Graphics();
  private readonly mapOverlay = new Graphics();
  private readonly mapRect: { x: number; y: number; w: number; h: number };
  private readonly markers: Marker[] = [];
  private readonly voteTitle: CachedText;
  private readonly voteSub: CachedText;
  private readonly voteMsg: CachedText;
  private readonly voteMsgBg = new Graphics();
  private readonly voteNotice: CachedText;
  private readonly voteTimer = new Bt('ui', 24, 0.5, 0.5);
  private readonly voteRing = new Graphics();
  private voteWasOn = false;
  private voteLayoutKey = '';
  private readonly routeTmp: number[] = [];
  private lastSec = -1;
  private lastVoteObj: VoteView | null = null;

  // geçiş yürüyüşü
  private readonly walk = new Container();
  private readonly world = new Container();
  private readonly worldOverlay = new Graphics();
  private readonly worldW: number;
  private readonly worldH: number;
  private readonly walker = new Container();
  private readonly walkerBody = new Graphics();
  private readonly steps: Sprite[] = [];
  private stepHead = 0;
  private stepAcc = 0;
  /** harita yürüyüşünde her ayak izinde (main.ts: ayak sesi; ses yönetmeni seyreltir) */
  onStep: (() => void) | null = null;
  private readonly walkTitle: CachedText;
  private readonly walkSub: CachedText;
  private readonly walkPlaque = new Graphics();
  private readonly walkVignette = new Graphics();
  private walkFrom = '';
  private walkTo = '';
  private walkKey = '';
  private readonly walkPath: number[] = [];
  private walkLen = 1;
  private walkPhase = '';
  private walkProg = 0;
  private readonly pt = { x: 0, y: 0 };
  private readonly camFrom = { x: 0, y: 0 };
  private readonly camTo = { x: 0, y: 0 };
  private lastConceptId = '';

  // kutlama
  private readonly rays = new Graphics();
  /** Graphics'e çocuk eklenemez (Pixi v8 uyarısı) → kap + çizim */
  private readonly medal = new Container();
  private readonly medalG = new Graphics();
  private readonly medalNum = new Bt('ui', 30, 0.5, 0.5, 0x3a1a00);
  private readonly celTitle: CachedText;
  private readonly celName: CachedText;
  private readonly celSub: CachedText;
  private celebrating = false;
  private readonly celQ: { level: number; name: string; mahalle: string }[] = [];

  constructor(
    layout: Layout,
    private readonly particles: Particles,
    private readonly tex: CommonTextures,
    fontFamily: string,
    private readonly texts: Record<string, string> = {},
  ) {
    this.L = layout;
    const L = layout;
    const vertical = L.orientation === 'vertical';
    const ff = fontFamily;

    // ---------------- rozet ----------------
    const B = L.badge;
    this.badge.position.set(B.x, B.y);
    const bg = new Graphics();
    panel(bg, 0, 0, B.w, B.h, { r: 16, alpha: 0.88, top: 0x2e1a3a, bottom: 0x160a1c });
    // madalyon + ev
    bg.circle(30, B.h / 2, 22).fill(C.goldDeep).stroke({ color: 0x5a3500, width: 2 });
    bg.circle(30, B.h / 2, 18).fill(0x3a1d40);
    houseIcon(bg, 30, B.h / 2 + 8, 1.15, 0xfbefd9, 0xd7773f);
    const chip = new Graphics().circle(0, 0, 10).fill(C.gold).stroke({ color: 0x5a3500, width: 1.5 });
    const chipC = new Container();
    chipC.addChild(chip, this.badgeLvNum.view);
    chipC.position.set(46, B.h / 2 + 14);
    this.badgeTitle.view.position.set(60, 15);
    this.badgeLikes.view.position.set(B.w - 12, 15);
    this.badgeLevel.view.position.set(60, 33);
    this.badgeNext.view.position.set(B.w - 12, 34);
    this.badgeBar.position.set(60, B.h - 11);
    this.badgeFlash.roundRect(0, 0, B.w, B.h, 16).fill(0xffffff);
    this.badgeFlash.alpha = 0;
    this.badge.addChild(bg, this.badgeBar, chipC, this.badgeTitle.view, this.badgeLevel.view, this.badgeLikes.view, this.badgeNext.view, this.badgeFlash);
    this.badge.visible = false;

    // ---------------- oylama haritası kartı ----------------
    const V = L.vote;
    this.card.position.set(V.x, V.y);
    const cbg = new Graphics();
    panel(cbg, 0, 0, V.w, V.h, { r: 18, alpha: 0.95, glow: C.gold, top: 0x34143a, bottom: 0x170818 });
    this.voteTitle = new CachedText(displayStyle(vertical ? 21 : 17, '#ffc857', { wordWrap: true, wordWrapWidth: V.w - 90, align: 'left' }), 0, 0.5);
    this.voteTitle.view.position.set(16, 26);
    this.voteSub = new CachedText(textStyle(ff, vertical ? 15 : 14, '#fff4d6', { stroke: { color: '#1a0614', width: 3 }, align: 'left' }), 0, 0.5);
    this.voteSub.view.position.set(16, 54);
    this.voteTimer.view.position.set(V.w - 36, 34);
    // dar kartta (yatay yerleşim) renk anahtarı ve hediye notu iki satır olur
    const narrow = V.w < 480;
    const footH = narrow ? 52 : 40;
    const mr = { x: 12, y: 72, w: V.w - 24, h: V.h - 72 - footH };
    this.mapRect = mr;
    const mapBase = drawMahalleMap(new Graphics(), mr.w, mr.h, 7, vertical ? 0.75 : 0.6);
    this.mapMask.roundRect(0, 0, mr.w, mr.h, 12).fill(0xffffff);
    this.mapView.position.set(mr.x, mr.y);
    this.mapView.addChild(mapBase, this.mapOverlay, this.mapMask);
    mapBase.mask = this.mapMask;
    const frame = new Graphics().roundRect(mr.x, mr.y, mr.w, mr.h, 12).stroke({ color: 0x1a0614, width: 3, alpha: 0.8 });
    // pusula gülü
    frame.circle(mr.x + mr.w - 22, mr.y + 22, 13).fill({ color: 0xfff4d6, alpha: 0.85 }).stroke({ color: 0x5a3500, width: 1.5 });
    frame.poly([mr.x + mr.w - 22, mr.y + 11, mr.x + mr.w - 18, mr.y + 22, mr.x + mr.w - 26, mr.y + 22]).fill(0xc62828);
    frame.poly([mr.x + mr.w - 22, mr.y + 33, mr.x + mr.w - 18, mr.y + 22, mr.x + mr.w - 26, mr.y + 22]).fill(0x3a2418);
    for (let i = 0; i < MAX_MARKERS; i++) this.markers.push(this.makeMarker());
    const markerLayer = new Container();
    markerLayer.position.set(mr.x, mr.y);
    for (const m of this.markers) markerLayer.addChild(m.c);
    this.voteMsg = new CachedText(displayStyle(vertical ? 28 : 24, '#ffffff', { wordWrap: true, wordWrapWidth: V.w - 60 }));
    this.voteMsg.view.position.set(V.w / 2, mr.y + mr.h - 34);
    this.voteNotice = new CachedText(textStyle(ff, 12, '#e6d5ff', { stroke: { color: '#000', width: 3 } }), narrow ? 0 : 1, 0.5);
    this.voteNotice.view.position.set(narrow ? 16 : V.w - 14, narrow ? V.h - 13 : V.h - 20);
    const keyY = narrow ? V.h - 34 : V.h - 21;
    const keyG = new Graphics();
    const keys: [number, string][] = [
      [0x4fc3f7, 'Yorum'],
      [0xff6f91, 'Beğeni'],
      [0xffd54f, 'Hediye'],
    ];
    this.card.addChild(cbg, this.mapView, frame, markerLayer, this.voteMsgBg, this.voteMsg.view, this.voteRing, this.voteTimer.view, this.voteTitle.view, this.voteSub.view, this.voteNotice.view, keyG);
    keys.forEach(([c, n], i) => {
      const x = 16 + i * 74;
      keyG.roundRect(x, keyY - 5, 13, 10, 3).fill(c);
      const t = new Bt('small', 12, 0, 0.5, C.muted);
      t.set(n);
      t.view.position.set(x + 18, keyY);
      this.card.addChild(t.view);
    });
    this.card.visible = false;

    // ---------------- geçiş: harita yürüyüşü ----------------
    this.worldW = Math.round(Math.max(L.width, L.height) * 1.5);
    this.worldH = Math.round(Math.max(L.width, L.height) * 1.3);
    const worldBase = drawMahalleMap(new Graphics(), this.worldW, this.worldH, 11, 1);
    this.world.addChild(worldBase, this.worldOverlay);
    for (let i = 0; i < 26; i++) {
      const s = new Sprite(tex.dot);
      s.anchor.set(0.5);
      s.tint = 0x3a2418;
      s.alpha = 0;
      s.scale.set(0.55, 0.4);
      this.steps.push(s);
      this.world.addChild(s);
    }
    // yürüyen küçük figür (mahalleli): baş + gövde + gölge
    this.walkerBody.ellipse(0, 2, 13, 4).fill({ color: 0x000000, alpha: 0.3 });
    this.walkerBody.roundRect(-7, -22, 14, 20, 6).fill(C.pink).stroke({ color: 0x3a0a1e, width: 2 });
    this.walkerBody.circle(0, -29, 8).fill(0xf2c79b).stroke({ color: 0x3a0a1e, width: 2 });
    this.walkerBody.arc(0, -31, 8, Math.PI, 0).fill(0x3a2418);
    this.walker.addChild(this.walkerBody);
    this.world.addChild(this.walker);
    this.walkVignette.rect(0, 0, L.width, 160).fill({ color: 0x120a1c, alpha: 0.55 });
    this.walkVignette.rect(0, L.height - 120, L.width, 120).fill({ color: 0x120a1c, alpha: 0.45 });
    const cx = vertical ? L.safe.cx : L.width / 2;
    const ty = vertical ? L.safe.y0 + 90 : 92;
    this.walkPlaque.position.set(cx, ty);
    this.walkTitle = new CachedText(displayStyle(vertical ? 36 : 40, '#ffd54f', { stroke: { color: '#3a0000', width: 8 }, wordWrap: true, wordWrapWidth: (vertical ? L.safe.x1 - L.safe.x0 : L.width) - 80 }));
    this.walkTitle.view.position.set(cx, ty + 6);
    this.walkSub = new CachedText(textStyle(ff, 16, '#fff4d6', { stroke: { color: '#1a0614', width: 4 } }));
    this.walkSub.view.position.set(cx, ty - 30);
    this.walk.addChild(this.world, this.walkVignette, this.walkPlaque, this.walkSub.view, this.walkTitle.view);
    this.walk.visible = false;

    // ---------------- seviye kutlaması ----------------
    const CL = L.celebrate;
    this.celebrate.position.set(CL.x, CL.y);
    for (let i = 0; i < 16; i++) {
      const a0 = (i / 16) * Math.PI * 2;
      const a1 = a0 + Math.PI / 22;
      this.rays.poly([0, 0, Math.cos(a0) * 330, Math.sin(a0) * 330, Math.cos(a1) * 330, Math.sin(a1) * 330]).fill({ color: i % 2 ? 0xffe08a : 0xffc857, alpha: 0.22 });
    }
    this.medalG.circle(0, 0, 56).fill({ color: 0x000000, alpha: 0.3 });
    this.medalG.circle(0, -3, 54).fill(C.goldDeep).stroke({ color: 0x5a3500, width: 3 });
    this.medalG.circle(0, -3, 45).fill(0xffe08a);
    this.medalG.circle(0, -3, 45).stroke({ color: 0xffffff, width: 2, alpha: 0.6 });
    houseIcon(this.medalG, 0, 12, 2.3, 0xfbefd9, 0xc8553d);
    const numChip = new Container();
    const nc = new Graphics().circle(0, 0, 21).fill(C.pink).stroke({ color: 0xffffff, width: 3 });
    this.medalNum.view.tint = 0xffffff;
    numChip.addChild(nc, this.medalNum.view);
    numChip.position.set(42, 34);
    this.medal.addChild(this.medalG, numChip);
    this.celTitle = new CachedText(displayStyle(vertical ? 26 : 28, '#ffffff', { stroke: { color: '#5a0a24', width: 7 } }));
    this.celTitle.view.position.set(0, 86);
    this.celName = new CachedText(displayStyle(vertical ? 40 : 44, '#ffd54f', { stroke: { color: '#3a0000', width: 9 }, wordWrap: true, wordWrapWidth: (vertical ? L.safe.x1 - L.safe.x0 : 700) - 20 }));
    this.celName.view.position.set(0, 132);
    this.celSub = new CachedText(textStyle(ff, 17, '#ffe6f0', { stroke: { color: '#1a0614', width: 4 } }));
    this.celSub.view.position.set(0, 176);
    const plate = new Graphics();
    panel(plate, -(vertical ? 270 : 320), 62, vertical ? 540 : 640, 132, { r: 22, top: 0x8a1238, bottom: 0x3a0820, border: 0xfff176, glow: 0xffd54f, alpha: 0.95 });
    this.celebrate.addChild(this.rays, plate, this.medal, this.celTitle.view, this.celName.view, this.celSub.view);
    this.celebrate.visible = false;

    this.full.addChild(this.walk, this.badge);
  }

  private makeMarker(): Marker {
    const c = new Container();
    const ring = new Graphics();
    const pin = new Graphics();
    const chip = new Container();
    const chipBg = new Graphics().circle(0, 0, 13).fill(C.gold).stroke({ color: 0x5a3500, width: 2 });
    const chipNum = new Bt('ui', 15, 0.5, 0.5, 0x2a1000);
    chip.addChild(chipBg, chipNum.view);
    chip.position.set(-24, -30);
    const nameBg = new Graphics();
    const name = new Bt('small', 15, 0.5, 0.5);
    name.view.position.set(0, 30);
    const tag = new Bt('small', 11, 0.5, 0.5, C.gold);
    tag.view.position.set(0, -42);
    const bar = new Graphics();
    bar.position.set(-56, 44);
    const num = new Bt('small', 14, 0, 0.5, C.cream);
    num.view.position.set(60, 49);
    c.addChild(ring, pin, nameBg, name.view, bar, num.view, tag.view, chip);
    c.visible = false;
    return { c, ring, pin, chip, chipNum, nameBg, name, tag, bar, num, key: '', barKey: '', id: '', candidate: -1 };
  }

  setQuality(q: Quality): void {
    this.q = q;
  }

  /** Sunucu efektleri */
  effect(e: Effect): void {
    if (e.name !== 'mahalleLevel') return;
    const d = e.data ?? {};
    if (this.celQ.length < 3) this.celQ.push({ level: Number(d.level ?? 0), name: String(d.levelName ?? e.text ?? ''), mahalle: String(d.mahalle ?? '') });
    gsap.fromTo(this.badgeFlash, { alpha: 0.85 }, { alpha: 0, duration: 0.9, ease: 'power2.out' });
    gsap.fromTo(this.badge.scale, { x: 1.25, y: 1.25 }, { x: 1, y: 1, duration: 0.8, ease: 'elastic.out(1, 0.45)' });
  }

  update(s: Snapshot | null, now: number, dtMs: number): void {
    const m = s?.mahalle ?? null;
    this.on = !!m;
    if (!s || !m) {
      this.badge.visible = false;
      this.card.visible = false;
      this.walk.visible = false;
      this.voteWasOn = false;
      return;
    }
    const walking = this.updateWalk(s, m, now, dtMs);
    // Dikeyde rozet liderlik kartının altında durur; o bölgeyi kaplayan büyük kartlar açıkken gizlenir.
    const bigCardOver =
      this.L.orientation === 'vertical' &&
      (!!s.duel || !!s.legend || s.honor.length > 0 || (!!s.vote && (s.vote.phase === 'voting' || s.vote.phase === 'result')));
    this.badge.visible = !walking && !s.paused && !bigCardOver;
    this.updateBadge(m, dtMs);
    this.updateVote(s.vote, m, now);
    this.updateCelebration();
    if (!s.transition) this.lastConceptId = s.conceptId;
  }

  get active(): boolean {
    return this.on;
  }

  // ---------------- rozet ----------------

  private updateBadge(m: MahalleView, dtMs: number): void {
    const key = `${m.name}|${m.level}|${m.levelName}|${m.levelTo ?? ''}`;
    if (key !== this.badgeKey) {
      this.badgeKey = key;
      this.badgeTitle.set(trunc(plain(m.name), 18).toLocaleUpperCase('tr'));
      this.badgeLevel.set(trunc(plain(m.levelName), 16));
      this.badgeLvNum.set(String(m.level));
      this.shownFrac = -1;
    }
    const span = m.levelTo === null ? 1 : Math.max(1, m.levelTo - m.levelFrom);
    const frac = m.levelTo === null ? 1 : clamp01((m.totalLikes - m.levelFrom) / span);
    if (this.shownFrac < 0) this.shownFrac = frac;
    this.shownFrac += (frac - this.shownFrac) * Math.min(1, dtMs / 300);
    if (m.totalLikes !== this.lastTotal) {
      this.lastTotal = m.totalLikes;
      this.badgeLikes.set(`♥ ${short(m.totalLikes)}`);
      this.badgeNext.set(m.levelTo === null ? 'SON SEVİYE' : `→ ${short(m.levelTo)}`);
    }
    const f = Math.round(this.shownFrac * 400) / 400;
    if (f !== this.barFrac) {
      this.barFrac = f;
      const w = this.L.badge.w - 60 - 12;
      const g = this.badgeBar;
      g.clear();
      g.roundRect(0, 0, w, 6, 3).fill({ color: 0x000000, alpha: 0.55 });
      if (f > 0) g.roundRect(0, 0, Math.max(6, w * f), 6, 3).fill(m.levelTo === null ? C.gold : C.pink);
      g.roundRect(0, 0, w, 6, 3).stroke({ color: 0xffffff, width: 1, alpha: 0.2 });
    }
  }

  // ---------------- oylama haritası ----------------

  private cornerOf(m: MahalleView, id: string): MahalleCornerView | undefined {
    for (const c of m.corners) if (c.id === id) return c;
    return undefined;
  }

  private updateVote(v: VoteView | null, m: MahalleView, now: number): void {
    const on = !!v && !!m.corners.length;
    if (on !== this.voteWasOn) {
      this.voteWasOn = on;
      this.card.visible = on;
      if (on) {
        gsap.fromTo(this.card, { alpha: 0 }, { alpha: 1, duration: 0.35 });
        gsap.fromTo(this.card.scale, { x: 0.85, y: 0.85 }, { x: 1, y: 1, duration: 0.5, ease: 'back.out(2)' });
        this.voteLayoutKey = '';
      }
    }
    if (!v || !on) return;
    const voting = v.phase === 'voting';
    const fresh = v !== this.lastVoteObj; // yeni anlık görüntü (10 Hz) — anahtarlar sadece o zaman hesaplanır
    this.lastVoteObj = v;
    if (fresh) this.refreshVote(v, m);
    // nabız / halka animasyonu (her kare, bellek ayırmadan)
    for (const mk of this.markers) {
      if (!mk.c.visible || mk.candidate < 0) continue;
      const pulse = voting && mk.candidate === this.leadIdx ? 1 + Math.abs(Math.sin(now / 260)) * 0.08 : 1;
      mk.pin.scale.set(pulse);
      mk.ring.alpha = voting ? 0.35 + Math.abs(Math.sin(now / 400 + mk.candidate)) * 0.5 : mk.id === v.winner ? 1 : 0.15;
      const k = voting ? 1 + ((now / 1400 + mk.candidate * 0.3) % 1) * 0.5 : 1.2;
      mk.ring.scale.set(k);
    }
    // zamanlayıcı
    const sec = Math.max(0, Math.ceil((v.endsAt - now) / 1000));
    if (sec !== this.lastSec || !voting) {
      this.lastSec = sec;
      this.voteTimer.set(voting ? String(sec) : '');
    }
    this.voteTimer.view.tint = v.countdown ? 0xff5252 : 0xffffff;
    this.voteTimer.view.scale.set(v.countdown ? 1 + Math.abs(Math.sin(now / 160)) * 0.25 : 1);
    this.voteRing.clear();
    if (voting) {
      const cx = this.L.vote.w - 36;
      const frac = clamp01((v.endsAt - now) / 60_000);
      this.voteRing.circle(cx, 34, 22).fill({ color: 0x000000, alpha: 0.45 });
      this.voteRing.arc(cx, 34, 22, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * frac).stroke({ color: v.countdown ? 0xff5252 : C.gold, width: 4, cap: 'round' });
    }
  }

  private leadIdx = -1;

  /** Yeni oylama anlık görüntüsü: düzen + oy çubukları */
  private refreshVote(v: VoteView, m: MahalleView): void {
    // köşe/aday düzeni değişince işaretleri yeniden yerleştir (seyrek)
    let lk = v.phase;
    for (const c of v.candidates) lk += `|${c.id}`;
    lk += `#${v.winner ?? ''}`;
    for (const c of m.corners) lk += `|${c.id}:${c.active ? 1 : 0}:${c.name}`;
    if (lk !== this.voteLayoutKey) {
      this.voteLayoutKey = lk;
      this.layoutMarkers(v, m);
      let digits = '';
      for (let i = 0; i < v.candidates.length; i++) digits += (i ? '/' : '') + String(i + 1);
      this.voteTitle.set('Mahallenin hangi köşesine gidelim?');
      this.voteSub.set(`💬 yorumla ${digits || '1'} ya da köşe adını yaz`);
      this.voteNotice.set(v.giftNotice ? (this.texts.voteGiftNotice ?? '') : '');
      const winner = v.winner ? this.cornerOf(m, v.winner) : undefined;
      const msg = v.phase === 'result' ? (winner ? `🏆 Kazanan: ${winner.name}!` : (v.message ?? '')) : '';
      this.voteMsg.set(msg);
      this.voteMsgBg.clear();
      if (msg) {
        const w = Math.min(this.L.vote.w - 30, this.voteMsg.view.width + 40);
        const h = this.voteMsg.view.height + 14;
        panel(this.voteMsgBg, this.L.vote.w / 2 - w / 2, this.voteMsg.view.y - h / 2, w, h, { r: h / 2, top: 0x8a1238, bottom: 0x3a0820, border: 0xfff176 });
      }
    }
    // oy çubukları
    let max = 1;
    for (const c of v.candidates) if (c.total > max) max = c.total;
    this.leadIdx = -1;
    let leadVal = 0;
    for (let i = 0; i < v.candidates.length; i++) {
      const t = (v.candidates[i] as { total: number }).total;
      if (t > leadVal) {
        leadVal = t;
        this.leadIdx = i;
      }
    }
    for (const mk of this.markers) {
      if (!mk.c.visible || mk.candidate < 0) continue;
      const c = v.candidates[mk.candidate];
      if (!c) continue;
      const bk = `${c.chat}|${c.like}|${c.gift}|${max}`;
      if (bk === mk.barKey) continue;
      mk.barKey = bk;
      const bw = 112;
      const g = mk.bar;
      g.clear();
      g.roundRect(-2, -2, bw + 4, 14, 6).fill({ color: 0x12060f, alpha: 0.85 });
      let x = 0;
      for (const [val, color] of [
        [c.chat, 0x4fc3f7],
        [c.like, 0xff6f91],
        [c.gift, 0xffd54f],
      ] as const) {
        const w = (val / max) * bw;
        if (w > 0.5) g.rect(x, 0, w, 10).fill(color);
        x += w;
      }
      mk.num.set(fmt(c.total));
    }
  }

  /** Köşe işaretlerini ve rota çizgilerini yerleştirir (aday/köşe listesi değişince). */
  private layoutMarkers(v: VoteView, m: MahalleView): void {
    const mr = this.mapRect;
    const padX = 64;
    const padY = 48;
    const px = (x: number) => padX + x * (mr.w - padX * 2);
    const py = (y: number) => padY + y * (mr.h - padY * 2 - 30);
    const ov = this.mapOverlay;
    ov.clear();
    const active = m.corners.find((c) => c.active);
    // rotalar: aktif köşeden her adaya kesik çizgi
    if (active) {
      for (const cand of v.candidates) {
        const c = this.cornerOf(m, cand.id);
        if (!c) continue;
        const pts = this.routeTmp;
        pts.length = 0;
        pts.push(px(active.x), py(active.y), px(active.x), py(c.y), px(c.x), py(c.y));
        dashedPath(ov, pts, 0xffffff, 5, 10, 8);
        dashedPath(ov, pts, hex(c.color), 3, 10, 8);
      }
    }
    for (const c of m.corners) plaza(ov, px(c.x), py(c.y), 20, hex(c.color), c.active);
    let i = 0;
    for (const c of m.corners) {
      const mk = this.markers[i++];
      if (!mk) break;
      const candIdx = v.candidates.findIndex((x) => x.id === c.id);
      mk.id = c.id;
      mk.candidate = candIdx;
      mk.barKey = '';
      mk.c.visible = true;
      mk.c.position.set(px(c.x), py(c.y));
      const col = hex(c.color);
      const isCand = candIdx >= 0;
      const dim = v.phase === 'result' && v.winner !== null && c.id !== v.winner;
      mk.c.alpha = dim ? 0.55 : 1;
      mk.ring.clear();
      mk.ring.circle(0, -12, 30).stroke({ color: isCand ? col : 0xffffff, width: 3 });
      mk.pin.clear();
      // damla biçimli iğne + ev
      mk.pin.ellipse(0, 4, 12, 4).fill({ color: 0x000000, alpha: 0.35 });
      mk.pin.poly([-15, -16, 15, -16, 0, 4]).fill(isCand ? col : 0x9a8aa8);
      mk.pin.circle(0, -18, 19).fill(isCand ? col : 0x9a8aa8).stroke({ color: 0xffffff, width: 3 });
      houseIcon(mk.pin, 0, -9, 1.05, 0xfbefd9, isCand ? 0x7a2a14 : 0x5a4a66, isCand);
      mk.chip.visible = isCand;
      if (isCand) mk.chipNum.set(String(candIdx + 1));
      mk.name.set(trunc(plain(c.name), 16));
      const nw = mk.name.view.width + 18;
      mk.nameBg.clear();
      mk.nameBg.roundRect(-nw / 2, 19, nw, 23, 11).fill({ color: 0x12060f, alpha: 0.88 }).stroke({ color: isCand ? col : 0xffffff, width: 2, alpha: isCand ? 1 : 0.4 });
      mk.tag.set(c.active ? 'BURADAYIZ' : v.phase === 'result' && c.id === v.winner ? 'KAZANAN' : '');
      mk.bar.visible = isCand && v.phase === 'voting';
      mk.num.view.visible = mk.bar.visible;
      mk.bar.clear();
    }
    for (; i < this.markers.length; i++) (this.markers[i] as Marker).c.visible = false;
  }

  // ---------------- geçiş: harita yürüyüşü ----------------

  private worldPos(c: MahalleCornerView, out: { x: number; y: number }): void {
    out.x = c.x * this.worldW;
    out.y = c.y * this.worldH;
  }

  /** true: yürüyüş ekranı açık */
  private updateWalk(s: Snapshot, m: MahalleView, now: number, dtMs: number): boolean {
    const t = s.transition;
    if (!t) {
      if (this.walk.visible) this.walk.visible = false;
      this.walkKey = '';
      this.walkPhase = '';
      return false;
    }
    const L = this.L;
    const key = `${t.nextId}`;
    if (key !== this.walkKey) {
      this.walkKey = key;
      this.walkTo = t.nextId;
      this.walkFrom = this.lastConceptId && this.lastConceptId !== t.nextId ? this.lastConceptId : (m.corners.find((c) => c.id !== t.nextId)?.id ?? t.nextId);
      const a = this.cornerOf(m, this.walkFrom);
      const b = this.cornerOf(m, this.walkTo);
      const ov = this.worldOverlay;
      ov.clear();
      for (const c of m.corners) plaza(ov, c.x * this.worldW, c.y * this.worldH, 46, hex(c.color), c.id === this.walkTo);
      if (a && b) {
        route(a.x, a.y, b.x, b.y, this.worldW, this.worldH, this.walkPath);
        dashedPath(ov, this.walkPath, 0xffffff, 12, 22, 16);
        dashedPath(ov, this.walkPath, hex(b.color), 7, 22, 16);
        this.worldPos(a, this.camFrom);
        this.worldPos(b, this.camTo);
      } else {
        this.walkPath.length = 0;
        const c = b ?? a;
        if (c) {
          this.worldPos(c, this.camFrom);
          this.worldPos(c, this.camTo);
        }
        this.walkPath.push(this.camTo.x, this.camTo.y, this.camTo.x, this.camTo.y);
      }
      // köşe adları (dünya üzerinde) — işaretleri yeniden kullan değil, sabit Text yerine plaza + iğne
      for (const c of m.corners) {
        const x = c.x * this.worldW;
        const y = c.y * this.worldH;
        ov.poly([x - 26, y - 40, x + 26, y - 40, x, y - 4]).fill(hex(c.color));
        ov.circle(x, y - 46, 30).fill(hex(c.color)).stroke({ color: 0xffffff, width: 5 });
        houseIcon(ov, x, y - 33, 1.8, 0xfbefd9, 0x7a2a14);
      }
      this.walkLen = Math.max(1, polyLength(this.walkPath));
      const nm = b?.name ?? t.nextName;
      this.walkTitle.set(nm.toLocaleUpperCase('tr'));
      this.walkSub.set(`🏘️ ${m.name} · sıradaki köşe`);
      const w = Math.min(L.width - 40, this.walkTitle.view.width + 90);
      const h = this.walkTitle.view.height + 56;
      this.walkPlaque.clear();
      panel(this.walkPlaque, -w / 2, -h / 2 - 8, w, h, { r: 22, top: 0x3a0a12, bottom: 0x1a0306, border: 0xffd54f, glow: 0xffd54f, alpha: 0.94 });
      for (const st of this.steps) st.alpha = 0;
      this.walkProg = 0;
    }
    // aşama ilerlemesi: sunucu 10 Hz gönderir → yerelde yumuşat
    if (t.phase !== this.walkPhase) {
      this.walkPhase = t.phase;
      this.walkProg = t.progress;
      if (t.phase === 'closing') gsap.fromTo(this.walkPlaque.scale, { x: 0.3, y: 0.3 }, { x: 1, y: 1, duration: 0.6, ease: 'back.out(2)' });
    } else this.walkProg += (t.progress - this.walkProg) * Math.min(1, dtMs / 120);
    const p = this.walkProg;
    this.walk.visible = true;
    // kamera: kapanırken başlangıç köşesine yakınlaş, beklemede rota boyunca yürü, açılırken hedefe dal
    let walkT = 0;
    let scale = 1;
    let alpha = 1;
    const base = L.orientation === 'vertical' ? 0.95 : 0.8;
    if (t.phase === 'closing') {
      const e = easeOut(p);
      alpha = clamp01(p * 2.2);
      scale = base * (1.5 - 0.5 * e);
      walkT = 0;
    } else if (t.phase === 'hold') {
      walkT = easeInOut(p);
      scale = base;
    } else {
      walkT = 1;
      const e = easeIn(p);
      scale = base * (1 + e * 2.2);
      alpha = 1 - clamp01((p - 0.35) / 0.65);
    }
    pointAt(this.walkPath, walkT, this.walkLen, this.pt);
    this.walk.alpha = alpha;
    this.world.scale.set(scale);
    // kamera yürüyeni takip eder (ekran merkezi biraz aşağıda: üstte başlık plakası var)
    const cy = L.height * (L.orientation === 'vertical' ? 0.55 : 0.58);
    // dünya kenarı ekrana girmesin (harita her zaman ekranı kaplar)
    let wx = L.width / 2 - this.pt.x * scale;
    let wy = cy - this.pt.y * scale;
    wx = Math.min(0, Math.max(L.width - this.worldW * scale, wx));
    wy = Math.min(0, Math.max(L.height - this.worldH * scale, wy));
    this.world.position.set(wx, wy);
    this.walker.position.set(this.pt.x, this.pt.y);
    const moving = t.phase === 'hold' && p > 0.02 && p < 0.98;
    this.walkerBody.y = moving ? -Math.abs(Math.sin(now / 110)) * 6 : 0;
    this.walkerBody.rotation = moving ? Math.sin(now / 110) * 0.08 : 0;
    // ayak izleri (havuzlu, sabit sayıda)
    if (moving) {
      this.stepAcc += dtMs;
      if (this.stepAcc > (this.q === 'low' ? 260 : 150)) {
        this.stepAcc = 0;
        const st = this.steps[this.stepHead] as Sprite;
        this.stepHead = (this.stepHead + 1) % this.steps.length;
        st.position.set(this.pt.x + (this.stepHead % 2 ? 5 : -5), this.pt.y + 2);
        st.alpha = 0.55;
        this.onStep?.();
      }
    }
    for (const st of this.steps) if (st.alpha > 0) st.alpha = Math.max(0, st.alpha - dtMs / 4000);
    // varışta küçük kutlama
    if (t.phase === 'opening' && p < 0.05 && this.q !== 'low' && this.particles.free > 40) {
      this.particles.burst(this.tex.confetti, L.width / 2, cy, 2, { speed: 300, tints: [0xffd54f, 0xff8fb1, 0x7ec8ff], wobble: 30, drag: 0.5 });
    }
    return t.phase === 'hold' || alpha > 0.6;
  }

  // ---------------- kutlama ----------------

  private updateCelebration(): void {
    if (this.celebrating || !this.celQ.length) return;
    const c = this.celQ.shift() as { level: number; name: string; mahalle: string };
    this.celebrating = true;
    this.celTitle.set('🏘️ MAHALLE SEVİYE ATLADI!');
    this.celName.set(c.name);
    this.celSub.set(`${c.mahalle} · Seviye ${c.level} — beğenileriniz sayesinde ❤️`);
    this.medalNum.set(String(c.level));
    const L = this.L;
    const el = this.celebrate;
    el.visible = true;
    el.alpha = 0;
    gsap.killTweensOf(el);
    gsap.killTweensOf(this.rays);
    gsap.killTweensOf(this.medal.scale);
    const low = this.q === 'low';
    const tl = gsap.timeline({
      onComplete: () => {
        el.visible = false;
        this.celebrating = false;
      },
    });
    tl.to(el, { alpha: 1, duration: 0.25 }, 0)
      .fromTo(this.medal.scale, { x: 0.2, y: 0.2 }, { x: 1, y: 1, duration: 0.7, ease: 'elastic.out(1, 0.45)' }, 0)
      .fromTo(this.celName.view.scale, { x: 0.4, y: 0.4 }, { x: 1, y: 1, duration: 0.6, ease: 'back.out(2.4)' }, 0.25)
      .fromTo(this.rays, { rotation: 0 }, { rotation: low ? 0 : Math.PI / 4, duration: 4.6, ease: 'none' }, 0)
      .fromTo(this.rays.scale, { x: 0.4, y: 0.4 }, { x: 1, y: 1, duration: 0.8, ease: 'power2.out' }, 0)
      .to(el, { alpha: 0, y: L.celebrate.y - 30, duration: 0.45, ease: 'power1.in' }, 4.2)
      .set(el, { y: L.celebrate.y });
    // havai fişek (bütçe dahilinde)
    const n = low ? 14 : 36;
    const bursts = low ? 2 : 4;
    for (let i = 0; i < bursts; i++) {
      tl.call(
        () => {
          const x = L.celebrate.x + (i % 2 ? 1 : -1) * (90 + i * 40);
          const y = L.celebrate.y - 60 + (i % 3) * 40;
          this.particles.burst(i % 2 ? this.tex.star : this.tex.confetti, x, y, n, { speed: 340, g: 240, tints: [0xffd700, 0xff8fb1, 0x7ec8ff, 0x9be27a, 0xffffff], life: 1.4, wobble: 30, drag: 0.4 });
        },
        undefined,
        0.15 + i * 0.45,
      );
    }
  }
}

const easeInOut = (x: number) => (x < 0.5 ? 2 * x * x : 1 - (-2 * x + 2) ** 2 / 2);
const easeOut = (x: number) => 1 - (1 - x) ** 3;
const easeIn = (x: number) => x * x * x;
