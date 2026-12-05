import { BitmapText, Container, Graphics, NineSliceSprite, Rectangle, Sprite } from 'pixi.js';
import gsap from 'gsap';
import type { Effect, Snapshot } from '../../../shared/protocol.js';
import type { ConceptScene, SceneContext } from '../../../../web/overlay/src/sceneApi.js';
import { Pool } from '../../../../web/overlay/src/pool.js';
import { FONT_SMALL, FONT_UI } from '../../../../web/overlay/src/textures.js';
import { F_BADGE, F_GLOW, F_SPECIAL, F_WET, hashKey, specialFor, type BostanPlant, type BostanSceneState } from '../shared.js';
import { CROP_FRUIT, PH, loadBostanTextures, mix, type BostanTextures } from './art.js';
import { BostanSounds } from './sounds.js';

/**
 * Mahalle Bostanı sahnesi: gün batımı gökyüzü, uzaktaki mahalle evleri, çalı sırası ve toprak tarhlar. Her izleyicinin bir
 * tarhı (8x8 dikey / 12x5 yatay ızgara, perspektif: arka sıra küçük); bitki evresi sunucudan gelir (tohum → filiz → çiçek →
 * ürün), görünüm deterministik. Kalıcı süsler (çit, korkuluk, kuyu…) arka şeritte; hasat sayacı levhası her zaman görünür.
 * Beğeni = sulama (yağmur bulutu + damlalar), K4 = kelebek sürüsü, paylaşım = misafir kelebekler.
 *
 * Test kancası (yalnız ?debug=1): window.__bostan.force({ ...kısmi BostanSceneState }) gelen sahne durumunu ezer; force(null) kapatır.
 * `fps()` → app.ticker.FPS, `count()` → görünen tarh sayısı.
 * Performans: havuzlu tarhlar, kare başına bellek ayırma yok, nickler BitmapText, parçacık bütçeli, low'da sürü/bulut/salınım azaltılır.
 */

const EMPTY: BostanSceneState = {
  v: 1,
  plants: [],
  upgrades: [],
  next: null,
  total: 0,
  harvestIn: 0,
  harvestEvery: 300,
  water: 0,
  fest: null,
  guests: [],
  mn: '',
};

const CONFETTI = [0xe8504a, 0xf2b630, 0x3fae6a, 0x3f8fd9, 0xa368d8, 0xff8fb1];
const BUTTERFLY = [0xff8fb1, 0xf2b630, 0x7ec8ff, 0xa368d8, 0xffa04a, 0xfff1c9];
const upper = (s: string) => s.toLocaleUpperCase('tr');
const cut = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
const SWAY = [0, 0.03, 0.04, 0.045];
const HAT_Y = [-16, -30, -54, -76];
const MAX_BUTTERFLIES = 30;
/** süslerin yatay konumu (sol→sağ), kesir */
const DECOR_X: Record<string, number> = { korkuluk: 0.08, ari: 0.215, sera: 0.37, fici: 0.515, cardak: 0.63, kuyu: 0.77, tezgah: 0.91 };

interface Geom {
  W: number;
  H: number;
  vert: boolean;
  horizon: number;
  decorBase: number;
  cols: number;
  rows: number;
  slots: { x: number; y: number; s: number }[];
  /** doldurma sırası (orta sıralar önce) */
  order: number[];
  plaque: { x: number; y: number; w: number };
  decorX: (id: string) => number;
  bannerY: number;
}

function makeGeom(W: number, H: number, vert: boolean): Geom {
  const cols = vert ? 8 : 12;
  const rows = vert ? 8 : 5;
  const horizon = Math.round(H * (vert ? 0.35 : 0.36));
  const decorBase = horizon + (vert ? 92 : 76);
  const x0 = vert ? W * 0.092 : 130;
  const x1 = vert ? W * 0.908 : 1150;
  const rowY0 = decorBase + (vert ? 54 : 72);
  const rowStep = vert ? 48 : 58;
  const slots: Geom['slots'] = [];
  for (let r = 0; r < rows; r++)
    for (let c = 0; c < cols; c++) slots.push({ x: x0 + ((x1 - x0) * c) / (cols - 1), y: rowY0 + r * rowStep, s: 0.8 + (0.2 * r) / (rows - 1) });
  const mid = (n: number) => {
    const out: number[] = [];
    const m = (n - 1) / 2;
    for (let i = 0; i < n; i++) out.push(i);
    return out.sort((a, b) => Math.abs(a - m) - Math.abs(b - m) || a - b);
  };
  const order: number[] = [];
  for (const r of mid(rows)) for (const c of mid(cols)) order.push(r * cols + c);
  const lo = vert ? 0 : 340;
  const span = vert ? W : 870;
  return {
    W,
    H,
    vert,
    horizon,
    decorBase,
    cols,
    rows,
    slots,
    order,
    plaque: vert ? { x: W / 2, y: rowY0 + (rows - 1) * rowStep + 34, w: 340 } : { x: 18 + 170, y: 254, w: 340 },
    decorX: (id) => (vert ? (DECOR_X[id] ?? 0.5) * W : lo + (((DECOR_X[id] ?? 0.5) - 0.08) / 0.83) * span),
    bannerY: vert ? decorBase - 22 : decorBase - 30,
  };
}

interface PView {
  key: string;
  root: Container;
  spr: Sprite;
  wet: Sprite;
  special: Sprite;
  badge: Sprite;
  hat: Sprite;
  glow: Sprite;
  tag: Container;
  pill: NineSliceSprite;
  label: BitmapText;
  slot: number;
  crop: number;
  stage: number;
  flags: number;
  sp: number;
  squash: number;
  phase: number;
  seen: number;
  nickText: string;
}

interface Fly {
  s: Sprite;
  cx: number;
  cy: number;
  ax: number;
  ay: number;
  fx: number;
  fy: number;
  ph: number;
}

export class BostanScene implements ConceptScene {
  readonly id = 'bostan';
  readonly container = new Container();
  private ctx!: SceneContext;
  private T!: BostanTextures;
  private G!: Geom;
  private snd!: BostanSounds;
  private readonly bgLayer = new Container();
  private readonly deco = new Container();
  private readonly world = new Container();
  private readonly flyLayer = new Container();
  private readonly labels = new Container();
  private readonly fx = new Container();
  private readonly views = new Map<string, PView>();
  private readonly list: PView[] = [];
  private pool!: Pool<PView>;
  private busy: (string | null)[] = [];
  private readonly flies: Fly[] = [];
  private readonly clouds: { s: Sprite; v: number }[] = [];
  private rainCloud!: Sprite;
  private readonly popPool: Pool<Container>;
  private readonly decorViews = new Map<string, Sprite>();
  private readonly fenceTiles: Sprite[] = [];
  private lanterns!: Container;
  private readonly lanternGlow: Sprite[] = [];
  private plaque!: Container;
  private plaqueTotal!: BitmapText;
  private plaqueTimer!: BitmapText;
  private plaqueBar!: Graphics;
  private plaqueW = 340;
  private barSig = '';
  private leadTag!: Container;
  private festBanner!: Container;
  private festText!: BitmapText;
  private festPill!: NineSliceSprite;
  private st: BostanSceneState = EMPTY;
  private lastSnap: Snapshot | null = null;
  private force: Partial<BostanSceneState> | null = null;
  private declutterSig = '';
  private lastForce: Partial<BostanSceneState> | null = null;
  private seenTick = 0;
  private leadKey: string | null = null;
  private time = 0;
  private dropAcc = 0;
  private flyCount = 0;
  private dead = false;
  private hasFirstSync = false;

  constructor() {
    this.popPool = new Pool<Container>(
      () => {
        const c = new Container();
        const big = new BitmapText({ text: '', style: { fontFamily: FONT_UI, fontSize: 40 } });
        big.anchor.set(0.5, 1);
        const small = new BitmapText({ text: '', style: { fontFamily: FONT_SMALL, fontSize: 15 } });
        small.anchor.set(0.5, 0);
        small.y = 2;
        c.addChild(big, small);
        return c;
      },
      (c) => {
        gsap.killTweensOf(c);
        gsap.killTweensOf(c.scale);
        c.removeFromParent();
      },
    );
  }

  async init(ctx: SceneContext): Promise<void> {
    this.ctx = ctx;
    const L = ctx.layout;
    const G = makeGeom(L.width, L.height, L.orientation === 'vertical');
    this.G = G;
    this.T = loadBostanTextures(ctx.app);
    this.snd = new BostanSounds(ctx.audio);
    this.busy = G.slots.map(() => null);
    this.world.sortableChildren = true;
    this.deco.sortableChildren = true;
    this.container.addChild(this.bgLayer, this.deco, this.world, this.flyLayer, this.labels, this.fx);
    this.buildBackground();
    this.buildDecor();
    this.buildHud();
    this.buildFlies();

    this.pool = new Pool<PView>(
      () => this.makeView(),
      (v) => {
        v.root.visible = false;
        v.root.removeFromParent();
        v.tag.removeFromParent();
        if (v.slot >= 0 && this.busy[v.slot] === v.key) this.busy[v.slot] = null;
        v.slot = -1;
      },
    );

    if (typeof location !== 'undefined' && new URLSearchParams(location.search).has('debug'))
      (window as unknown as Record<string, unknown>).__bostan = {
        force: (p: Partial<BostanSceneState> | null) => (this.force = p),
        fps: () => ctx.app.ticker.FPS,
        count: () => this.list.length,
      };
  }

  // ------------------------------------------------------------ kurulum

  private txt(font: string, size: number, tint: number, ax = 0, ay = 0): BitmapText {
    const t = new BitmapText({ text: '', style: { fontFamily: font, fontSize: size } });
    t.anchor.set(ax, ay);
    t.tint = tint;
    return t;
  }

  private pillOf(tint: number, h: number): NineSliceSprite {
    const p = new NineSliceSprite({ texture: this.ctx.common.pill, leftWidth: 15, rightWidth: 15, topHeight: 15, bottomHeight: 15 });
    p.tint = tint;
    p.height = h;
    return p;
  }

  private buildBackground(): void {
    const G = this.G;
    const { W, H, horizon: hz } = G;
    const g = new Graphics();
    // gökyüzü: lavanta mavi → lavanta → şeftali → bal sarısı (altın saat)
    const stops = [0x8fb4de, 0xc9b8dc, 0xf6c99a, 0xffdda0];
    const N = 36;
    for (let i = 0; i < N; i++) {
      const t = (i / (N - 1)) * 3;
      const k = Math.min(2, Math.floor(t));
      const col = mix(stops[k] as number, stops[k + 1] as number, t - k);
      g.rect(0, (hz * i) / N, W, hz / N + 1).fill(col);
    }
    g.rect(0, hz, W, H - hz).fill(0x8fbf6a);
    const haze = (c: number, t = 0.4) => mix(c, 0xffdda0, t);
    // uzak tepeler
    g.ellipse(W * 0.2, hz + 6, W * 0.45, 46).fill(haze(0xa8c49a, 0.45));
    g.ellipse(W * 0.82, hz + 10, W * 0.5, 38).fill(haze(0x8fb88a, 0.4));
    // mahalle evleri (pastel, uzak → hafif sisli)
    const walls = [0xf3e3c3, 0xe8a593, 0xa8d5c2, 0xf5d58a, 0x9cc7e0, 0xc9b3d9];
    const n = G.vert ? 7 : 12;
    for (let i = 0; i < n; i++) {
      const x = ((i + 0.5) / n) * W + ((hashKey(`ev${i}`) % 30) - 15);
      const w = 44 + (hashKey(`ew${i}`) % 26);
      const h = 34 + (hashKey(`eh${i}`) % 22);
      g.rect(x - w / 2, hz - h + 8, w, h).fill(haze(walls[i % walls.length] as number, 0.3));
      g.poly([x - w / 2 - 4, hz - h + 9, x, hz - h - 14, x + w / 2 + 4, hz - h + 9]).fill(haze(0xc9623f, 0.3));
      g.rect(x - 5, hz - 10, 10, 18).fill(haze(0x8a5a3b, 0.3));
      if (i % 3 === 0) g.circle(x + w / 2 + 12, hz - 12, 14).fill(haze(0x5e9b5a, 0.3));
    }
    // yakın çalı sırası (bostan sınırı)
    g.rect(0, hz + 8, W, 26).fill(0x5e9b5a);
    for (let x = -10; x < W + 20; x += 26) {
      const r = 15 + (hashKey(`ch${x}`) % 6);
      g.circle(x, hz + 10, r).fill(0x5e9b5a);
      g.circle(x + 4, hz + 4, r * 0.55).fill({ color: 0x8fcf7a, alpha: 0.5 });
    }
    // çim bandı (gradyan)
    const gy0 = hz + 30;
    const lastRow = G.slots[G.slots.length - 1] as { y: number };
    const fy1 = lastRow.y + 28;
    const gn = 18;
    for (let i = 0; i < gn; i++) g.rect(0, gy0 + ((H - gy0) * i) / gn, W, (H - gy0) / gn + 1).fill(mix(0x8fbf6a, 0x5e9b5a, i / (gn - 1)));
    // tarla: toprak zemin + ahşap kenar
    const fx0 = W * 0.02;
    const fw = W * 0.96;
    const fy0 = G.decorBase + 8;
    g.roundRect(fx0 - 4, fy0 - 4, fw + 8, fy1 - fy0 + 8, 18).fill(0x5a3a26);
    g.roundRect(fx0, fy0, fw, fy1 - fy0, 15).fill(0x7a5236);
    for (let r = 0; r < G.rows; r++) {
      const s = G.slots[r * G.cols] as { y: number; s: number };
      g.roundRect(fx0 + 8, s.y - 12 * s.s, fw - 16, 20 * s.s, 8).fill({ color: 0x6a452c, alpha: 0.55 });
    }
    for (const s of G.slots) {
      g.ellipse(s.x, s.y + 1, 31 * s.s, 9 * s.s).fill(0x8d6040);
      g.ellipse(s.x - 8 * s.s, s.y - 2 * s.s, 17 * s.s, 3.6 * s.s).fill({ color: 0xb07a4f, alpha: 0.65 });
    }
    // çim tutamları ve kır çiçekleri (tarlanın altında)
    for (let i = 0; i < 40; i++) {
      const x = ((hashKey(`t${i}`) % 1000) / 1000) * W;
      const y = fy1 + 10 + ((hashKey(`u${i}`) % 1000) / 1000) * Math.max(8, H - fy1 - 20);
      g.circle(x, y, 2.2).fill(i % 3 === 0 ? 0xfff6e8 : i % 3 === 1 ? 0xf2b630 : 0xff8fb1);
      g.moveTo(x, y + 2).lineTo(x, y + 8).stroke({ width: 1.4, color: 0x467f47 });
    }
    {
      const holder = new Container();
      holder.addChild(g);
      const tex = this.ctx.app.renderer.generateTexture({ target: holder, frame: new Rectangle(0, 0, W, H), resolution: 1, antialias: true });
      holder.destroy({ children: true });
      this.bgLayer.addChild(new Sprite(tex));
    }
    // sol alçak güneşin sıcak halesi
    const sun = new Sprite(this.ctx.common.soft);
    sun.anchor.set(0.5);
    sun.blendMode = 'add';
    sun.tint = 0xffd27a;
    sun.alpha = 0.7;
    sun.scale.set(G.vert ? 2.6 : 3);
    sun.position.set(W * 0.14, hz - 30);
    this.bgLayer.addChild(sun);
    // bulutlar
    const cy = G.vert ? [120, 215, 290] : [70, 130, 190];
    cy.forEach((y, i) => {
      const s = new Sprite(this.T.cloud);
      s.alpha = 0.7;
      s.scale.set(0.9 + i * 0.1);
      s.position.set(((hashKey(`bc${i}`) % 1000) / 1000) * W, y);
      this.bgLayer.addChild(s);
      this.clouds.push({ s, v: 4 + i * 2.5 });
    });
    // yağmur bulutu (beğeni sulaması)
    this.rainCloud = new Sprite(this.T.cloud);
    this.rainCloud.tint = 0xd8e0f0;
    this.rainCloud.anchor.set(0.5, 0.2);
    this.rainCloud.alpha = 0;
    this.rainCloud.visible = false;
    this.rainCloud.scale.set(1.15);
    this.rainCloud.position.set(W / 2, G.decorBase - 22);
    this.flyLayer.addChild(this.rainCloud);
  }

  private buildDecor(): void {
    const G = this.G;
    const T = this.T;
    // çit: arka şerit boyunca tekrarlanan tahtalar
    const fenceT = T.decor.cit;
    const nTiles = Math.ceil(G.W / 96) + 1;
    if (fenceT)
      for (let i = 0; i < nTiles; i++) {
        const s = new Sprite(fenceT);
        s.anchor.set(0.5, 1);
        s.position.set(i * 96 + 48, G.decorBase + 4);
        s.visible = false;
        this.deco.addChild(s);
        this.fenceTiles.push(s);
      }
    for (const id of Object.keys(DECOR_X)) {
      const tex = T.decor[id];
      if (!tex) continue;
      const s = new Sprite(tex);
      s.anchor.set(0.5, 1);
      s.position.set(G.decorX(id), G.decorBase + 2);
      s.scale.set(0.88);
      s.visible = false;
      s.zIndex = 5;
      this.deco.addChild(s);
      this.decorViews.set(id, s);
    }
    // bostan fenerleri: tel + renkli ampuller
    this.lanterns = new Container();
    this.lanterns.visible = false;
    this.lanterns.zIndex = 20;
    const wy = G.decorBase - (G.vert ? 46 : 52);
    const wire = new Graphics();
    const x0 = 14;
    const x1 = G.W - 14;
    const sag = 18;
    const yAt = (x: number) => wy + Math.sin(((x - x0) / (x1 - x0)) * Math.PI) * sag;
    wire.moveTo(x0, wy);
    for (let i = 1; i <= 40; i++) {
      const x = x0 + ((x1 - x0) * i) / 40;
      wire.lineTo(x, yAt(x));
    }
    wire.stroke({ width: 1.6, color: 0x3b2a20, alpha: 0.8 });
    this.lanterns.addChild(wire);
    const cols = [0xe8504a, 0xf2b630, 0x3fae6a, 0xff8fb1, 0x7ec8ff];
    const nb = G.vert ? 9 : 14;
    for (let i = 0; i < nb; i++) {
      const x = x0 + ((x1 - x0) * (i + 0.5)) / nb;
      const y = yAt(x);
      const c = cols[i % cols.length] as number;
      const gl = new Sprite(this.ctx.common.soft);
      gl.anchor.set(0.5);
      gl.blendMode = 'add';
      gl.tint = mix(c, 0xffffff, 0.35);
      gl.scale.set(0.2);
      gl.position.set(x, y + 9);
      const b = new Graphics();
      b.circle(0, 0, 5.4).fill(c).stroke({ width: 1.4, color: 0x3b2a20 });
      b.circle(-1.6, -1.8, 1.4).fill({ color: 0xffffff, alpha: 0.7 });
      b.position.set(x, y + 8);
      this.lanterns.addChild(gl, b);
      this.lanternGlow.push(gl);
    }
    this.deco.addChild(this.lanterns);
  }

  private buildHud(): void {
    const G = this.G;
    // hasat levhası (her zaman görünür): mahalle sepeti + sayaç
    const pw = G.plaque.w;
    this.plaqueW = pw;
    this.plaque = new Container();
    this.plaque.position.set(G.plaque.x, G.plaque.y);
    const pill = this.pillOf(0x4a2f1e, 30);
    pill.alpha = 0.9;
    pill.width = pw;
    pill.position.set(-pw / 2, -15);
    const basket = new Sprite(this.T.basket);
    basket.anchor.set(0.5);
    basket.scale.set(0.8);
    basket.position.set(-pw / 2 + 24, -1);
    this.plaqueTotal = this.txt(FONT_SMALL, 15, 0xfff1c9, 0, 0.5);
    this.plaqueTotal.position.set(-pw / 2 + 44, 0);
    this.plaqueTimer = this.txt(FONT_SMALL, 15, 0xffe066, 1, 0.5);
    this.plaqueTimer.position.set(pw / 2 - 14, 0);
    this.plaqueBar = new Graphics();
    this.plaqueBar.position.set(-pw / 2 + 10, 17);
    this.plaque.addChild(pill, basket, this.plaqueTotal, this.plaqueTimer, this.plaqueBar);
    this.labels.addChild(this.plaque);
    // lider etiketi
    this.leadTag = new Container();
    const lp = this.pillOf(0x5a3300, 24);
    const lt = this.txt(FONT_SMALL, 15, 0xffe066, 0.5, 0.5);
    lt.text = 'BOSTAN AĞASI';
    lp.width = lt.width + 22;
    lp.position.set(-lp.width / 2, -12);
    this.leadTag.addChild(lp, lt);
    this.leadTag.visible = false;
    this.labels.addChild(this.leadTag);
    // K4 şenlik bandı
    this.festBanner = new Container();
    this.festPill = this.pillOf(0x7a2448, 30);
    this.festPill.alpha = 0.9;
    this.festText = this.txt(FONT_SMALL, 17, 0xffe3ec, 0.5, 0.5);
    this.festBanner.addChild(this.festPill, this.festText);
    this.festBanner.visible = false;
    this.festBanner.position.set(G.W / 2, G.bannerY);
    this.labels.addChild(this.festBanner);
  }

  private buildFlies(): void {
    const G = this.G;
    const top = G.decorBase - 30;
    const bottom = (G.slots[G.slots.length - 1] as { y: number }).y;
    for (let i = 0; i < MAX_BUTTERFLIES; i++) {
      const s = new Sprite(this.T.butterfly);
      s.anchor.set(0.5);
      s.tint = BUTTERFLY[i % BUTTERFLY.length] as number;
      s.visible = false;
      const h = (k: string) => (hashKey(`kel${i}${k}`) % 1000) / 1000;
      this.flies.push({
        s,
        cx: 40 + h('x') * (G.W - 80),
        cy: top + h('y') * (bottom - top),
        ax: 50 + h('a') * 110,
        ay: 22 + h('b') * 46,
        fx: 0.35 + h('c') * 0.5,
        fy: 0.5 + h('d') * 0.7,
        ph: h('e') * 6.28,
      });
      this.flyLayer.addChild(s);
    }
  }

  private makeView(): PView {
    const T = this.T;
    const root = new Container();
    const wet = new Sprite(T.wet);
    wet.anchor.set(0.5, 0.5);
    wet.visible = false;
    const special = new Sprite(T.special[0]);
    special.anchor.set(0.5, 56 / 60);
    special.position.set(31, 0);
    special.scale.set(0.8);
    special.visible = false;
    const spr = new Sprite(T.plant[0]?.[0]);
    spr.anchor.set(0.5, (PH - 4) / PH);
    const badge = new Sprite(T.badge);
    badge.anchor.set(0.5, 34 / 38);
    badge.position.set(-30, 4);
    badge.visible = false;
    const hat = new Sprite(T.hat);
    hat.anchor.set(0.5, 1);
    hat.visible = false;
    const glow = new Sprite(this.ctx.common.soft);
    glow.anchor.set(0.5, 0.6);
    glow.blendMode = 'add';
    glow.tint = 0xfff1c9;
    glow.scale.set(0.7);
    glow.visible = false;
    root.addChild(wet, special, spr, badge, hat, glow);
    const tag = new Container();
    const pill = this.pillOf(0x2a1a12, 18);
    pill.alpha = 0.6;
    const label = this.txt(FONT_SMALL, 13, 0xffffff, 0.5, 0.5);
    tag.addChild(pill, label);
    return { key: '', root, spr, wet, special, badge, hat, glow, tag, pill, label, slot: -1, crop: -1, stage: -1, flags: 0, sp: -1, squash: 0, phase: 0, seen: 0, nickText: '' };
  }

  // ------------------------------------------------------------ eşitleme

  private freeSlot(): number {
    for (const i of this.G.order) if (this.busy[i] === null) return i;
    return -1;
  }

  private syncPlants(s: Snapshot, st: BostanSceneState): void {
    this.seenTick++;
    const names = new Map<string, string>();
    for (const c of s.stage) names.set(c.k, c.n);
    const first = !this.hasFirstSync;
    for (const p of st.plants) {
      const k = p[0];
      let v = this.views.get(k);
      if (!v) {
        const slot = this.freeSlot();
        if (slot < 0) continue;
        v = this.pool.get();
        v.key = k;
        v.slot = slot;
        this.busy[slot] = k;
        v.crop = -1;
        v.stage = -1;
        v.sp = -1;
        v.flags = -1;
        v.nickText = '';
        v.phase = (hashKey(`${k}#sw`) % 628) / 100;
        v.squash = first ? 0 : 1;
        const sl = this.G.slots[slot] as { x: number; y: number; s: number };
        v.root.position.set(sl.x, sl.y);
        v.root.scale.set(sl.s);
        v.root.zIndex = sl.y;
        v.root.visible = true;
        v.tag.position.set(sl.x, sl.y + 10 * sl.s);
        v.tag.zIndex = sl.y;
        this.world.addChild(v.root);
        this.labels.addChild(v.tag);
        this.views.set(k, v);
        this.list.push(v);
      }
      v.seen = this.seenTick;
      this.applyPlant(v, p, names.get(k) ?? (this.force ? k : ''));
    }
    // sahneden çıkanlar
    for (let i = this.list.length - 1; i >= 0; i--) {
      const v = this.list[i] as PView;
      if (v.seen === this.seenTick) continue;
      this.list.splice(i, 1);
      this.views.delete(v.key);
      this.pool.release(v);
    }
    this.hasFirstSync = true;
    this.declutterSig = '';
  }

  /**
   * Nick etiketlerini seyrekleştirir: etiketler çakışıyorsa yalnız biri görünür; öncelik (lider, sonra her 5 sn'de
   * dönen karma sırası) ile açgözlü seçilir, böylece kalabalıkta hepsi sırayla okunabilir.
   */
  private declutter(): void {
    const phase = Math.floor(this.time / 5);
    const sig = `${phase}|${this.list.length}`;
    if (sig === this.declutterSig) return;
    this.declutterSig = sig;
    const order = this.list.slice();
    const pr = (v: PView): number => (v.key === this.leadKey ? -1 : hashKey(`${v.key}#${phase}`));
    order.sort((a, b) => pr(a) - pr(b));
    const taken: { x0: number; x1: number; y0: number; y1: number }[] = [];
    let shown = 0;
    for (const v of order) {
      const w = v.pill.width;
      const x = v.tag.x;
      const y = v.tag.y;
      const r = { x0: x - w / 2 - 8, x1: x + w / 2 + 8, y0: y - 30, y1: y + 30 };
      let ok = shown < 20 && v.nickText !== '';
      if (ok) for (const t of taken) if (r.x0 < t.x1 && r.x1 > t.x0 && r.y0 < t.y1 && r.y1 > t.y0) { ok = false; break; }
      if (ok) {
        taken.push(r);
        shown++;
      }
      if (v.tag.visible !== ok) v.tag.visible = ok;
    }
  }

  private applyPlant(v: PView, p: BostanPlant, nick: string): void {
    const crop = p[1];
    const stage = p[2];
    const flags = p[3];
    if (crop !== v.crop || stage !== v.stage) {
      const tex = this.T.plant[crop]?.[stage];
      if (tex) v.spr.texture = tex;
      if (v.stage >= 0 && stage > v.stage) v.squash = 1;
      v.crop = crop;
      v.stage = stage;
      v.hat.y = HAT_Y[stage] ?? -30;
    }
    if (flags !== v.flags) {
      v.flags = flags;
      v.wet.visible = (flags & F_WET) !== 0;
      v.badge.visible = (flags & F_BADGE) !== 0;
      v.glow.visible = (flags & F_GLOW) !== 0;
      const sp = (flags & F_SPECIAL) !== 0;
      v.special.visible = sp;
      if (sp && v.sp < 0) {
        v.sp = specialFor(v.key);
        const t = this.T.special[v.sp];
        if (t) v.special.texture = t;
      }
    }
    if (nick && nick !== v.nickText) {
      v.nickText = nick;
      v.label.text = cut(nick, 9);
      const w = Math.max(30, v.label.width + 12);
      v.pill.width = w;
      v.pill.position.set(-w / 2, -9);
    }
  }

  // ------------------------------------------------------------ kare

  update(s: Snapshot, dtMs: number, _nowMs: number): void {
    const dt = Math.min(0.1, dtMs / 1000);
    this.time += dt;
    const fresh = s !== this.lastSnap || this.force !== this.lastForce;
    this.lastSnap = s;
    this.lastForce = this.force;
    const raw = (s.scene as BostanSceneState | null) ?? EMPTY;
    const st: BostanSceneState = !fresh ? this.st : this.force ? { ...EMPTY, ...raw, ...this.force } : raw.v === 1 ? raw : EMPTY;
    this.st = st;
    const low = this.ctx.quality() === 'low';
    if (fresh) {
      this.leadKey = s.lead?.k ?? null;
      const ln = upper(cut(s.leadRoleName || 'Bostan Ağası', 16));
      const lt = this.leadTag.children[1] as BitmapText;
      if (lt.text !== ln) {
        lt.text = ln;
        const lp = this.leadTag.children[0] as NineSliceSprite;
        lp.width = lt.width + 22;
        lp.position.set(-lp.width / 2, -12);
      }
      this.syncPlants(s, st);
      this.syncDecor(st);
      this.syncPlaque(st);
      this.syncFlies(st, low);
    }
    this.declutter();
    const fest = st.fest !== null;
    const wetBoost = st.water > 0.15 ? 1.5 : 1;
    for (const v of this.list) {
      const a = (SWAY[v.stage] ?? 0) * (fest ? 2.4 : wetBoost);
      v.spr.rotation = a > 0 ? Math.sin(this.time * (fest ? 2.4 : 1.3) + v.phase) * a : 0;
      if (v.squash > 0.01) {
        v.squash *= Math.max(0, 1 - dt * 5);
        v.spr.scale.set(1 - 0.12 * v.squash, 1 + 0.28 * v.squash);
      } else if (v.squash !== 0) {
        v.squash = 0;
        v.spr.scale.set(1, 1);
      }
      if (fest && !low) v.spr.y = -Math.abs(Math.sin(this.time * 3 + v.phase)) * 3;
      else if (v.spr.y !== 0) v.spr.y = 0;
      if (v.glow.visible) v.glow.alpha = 0.55 + Math.sin(this.time * 5 + v.phase) * 0.25;
      const isLead = v.key === this.leadKey;
      if (v.hat.visible !== isLead) v.hat.visible = isLead;
    }
    this.updateLead();
    this.updateRain(st, dt, low);
    this.updateFlies(low);
    if (!low)
      for (const c of this.clouds) {
        c.s.x += c.v * dt;
        if (c.s.x > this.G.W + 20) c.s.x = -c.s.width - 20;
      }
    if (this.lanterns.visible && !low) for (let i = 0; i < this.lanternGlow.length; i++) (this.lanternGlow[i] as Sprite).alpha = 0.7 + Math.sin(this.time * 2 + i) * 0.2;
    // islak tarhlarda damla
    this.dropAcc += dt;
    if (this.dropAcc >= (low ? 0.5 : 0.28)) {
      this.dropAcc = 0;
      const P = this.ctx.particles;
      for (const v of this.list) {
        if ((v.flags & F_WET) === 0 || P.free < 40) continue;
        const sc = v.root.scale.y;
        P.spawn(this.ctx.common.dot, v.root.x + (Math.random() - 0.5) * 36 * sc, v.root.y - 62 * sc, { vy: 40, g: 700, life: 0.3, scale: 0.5, tint: 0x7ec8ff, fade: true });
      }
    }
    this.updateBanners(st);
  }

  private syncDecor(st: BostanSceneState): void {
    const set = new Set(st.upgrades);
    const fence = set.has('cit');
    for (const t of this.fenceTiles) if (t.visible !== fence) t.visible = fence;
    for (const [id, sp] of this.decorViews) {
      const on = set.has(id);
      if (on && !sp.visible) {
        sp.visible = true;
        if (this.hasFirstSync) {
          sp.alpha = 0;
          gsap.to(sp, { alpha: 1, duration: 0.6 });
        } else sp.alpha = 1;
      } else if (!on && sp.visible) sp.visible = false;
    }
    this.lanterns.visible = set.has('fener');
  }

  private syncPlaque(st: BostanSceneState): void {
    const tot = `MAHALLE SEPETİ: ${st.total}`;
    if (this.plaqueTotal.text !== tot) this.plaqueTotal.text = tot;
    const m = Math.floor(st.harvestIn / 60);
    const sec = String(st.harvestIn % 60).padStart(2, '0');
    const tm = `HASAT ${m}:${sec}`;
    if (this.plaqueTimer.text !== tm) this.plaqueTimer.text = tm;
    const frac = clamp(1 - st.harvestIn / Math.max(1, st.harvestEvery), 0, 1);
    const sig = `${Math.round(frac * 60)}`;
    if (sig !== this.barSig) {
      this.barSig = sig;
      const w = this.plaqueW - 20;
      this.plaqueBar.clear();
      this.plaqueBar.roundRect(0, 0, w, 4, 2).fill({ color: 0xffffff, alpha: 0.18 });
      if (frac > 0.01) this.plaqueBar.roundRect(0, 0, w * frac, 4, 2).fill(0x8fcf7a);
    }
  }

  private updateLead(): void {
    const v = this.leadKey ? this.views.get(this.leadKey) : undefined;
    this.leadTag.visible = !!v;
    if (v) this.leadTag.position.set(clamp(v.root.x, 70, this.G.W - 70), v.root.y + (HAT_Y[v.stage] ?? -30) * v.root.scale.y - 22);
  }

  private updateBanners(st: BostanSceneState): void {
    const f = st.fest;
    this.festBanner.visible = !!f;
    if (f) {
      const tx = `KELEBEK ŞENLİĞİ · ${cut(f.n, 14)}`;
      if (this.festText.text !== tx) {
        this.festText.text = tx;
        this.festPill.width = this.festText.width + 30;
        this.festPill.position.set(-this.festPill.width / 2, -15);
      }
    }
  }

  private syncFlies(st: BostanSceneState, low: boolean): void {
    const ambient = low ? 1 : 3;
    const fest = st.fest ? (low ? 10 : 22) : 0;
    this.flyCount = Math.min(MAX_BUTTERFLIES, ambient + st.guests.length + fest);
    for (let i = 0; i < MAX_BUTTERFLIES; i++) (this.flies[i] as Fly).s.visible = i < this.flyCount;
  }

  private updateFlies(low: boolean): void {
    const t = this.time;
    for (let i = 0; i < this.flyCount; i++) {
      const f = this.flies[i] as Fly;
      f.s.rotation = Math.cos(t * f.fx + f.ph) * 0.35;
      f.s.scale.set(0.5 + 0.5 * Math.abs(Math.sin(t * (low ? 9 : 13) + f.ph)), 1);
      f.s.position.set(f.cx + Math.sin(t * f.fx + f.ph) * f.ax, f.cy + Math.sin(t * f.fy + f.ph * 1.3) * f.ay);
    }
  }

  private updateRain(st: BostanSceneState, dt: number, low: boolean): void {
    const target = low ? 0 : st.water > 0.12 ? Math.min(0.85, st.water) : 0;
    this.rainCloud.alpha += (target - this.rainCloud.alpha) * Math.min(1, dt * 2);
    this.rainCloud.visible = this.rainCloud.alpha > 0.02;
    if (this.rainCloud.visible) this.rainCloud.x = this.G.W / 2 + Math.sin(this.time * 0.25) * this.G.W * 0.2;
    if (st.water <= 0.12 || this.list.length === 0) return;
    const P = this.ctx.particles;
    const per = (low ? 3 : 8) * st.water;
    if (Math.random() > per * dt || P.free < 40) return;
    const v = this.list[Math.floor(Math.random() * this.list.length)] as PView;
    const sc = v.root.scale.y;
    const y0 = this.G.decorBase - 12;
    const ty = v.root.y - 30 * sc;
    const T = Math.max(0.3, (ty - y0) / 420);
    P.spawn(this.ctx.common.dot, v.root.x + (Math.random() - 0.5) * 30, y0, { vy: (ty - y0) / T, life: T, scale: 0.5, tint: 0x7ec8ff, fade: false });
  }

  // ------------------------------------------------------------ efektler

  private pos(k?: string): { x: number; y: number; v?: PView } {
    const v = k ? this.views.get(k) : undefined;
    if (v) return { x: v.root.x, y: v.root.y - 30 * v.root.scale.y, v };
    return { x: this.G.W / 2, y: this.G.decorBase + 60 };
  }

  effect(e: Effect): void {
    if (!this.T || this.dead) return;
    const P = this.ctx.particles;
    const C = this.ctx.common;
    const low = this.ctx.quality() === 'low';
    const n = (x: number) => (low ? Math.ceil(x / 2) : x);
    const G = this.G;
    const p = this.pos(e.k);
    switch (e.name) {
      case 'bostanBuyume':
        if (p.v) p.v.squash = 1;
        P.burst(C.spark, p.x, p.y - 8, n(8), { speed: 120, g: -20, drag: 1.2, life: 0.8, tints: [0xfff1c9, 0xffe066, 0xbff0a0], additive: true, scale: 0.9 });
        this.snd.play('grow');
        break;
      case 'bostanCanSuyu':
      case 'bostanSula': {
        const big = e.name === 'bostanCanSuyu';
        const y0 = p.y - 70;
        for (let i = 0; i < n(big ? 16 : 7); i++)
          P.spawn(C.dot, p.x + (Math.random() - 0.5) * 34, y0 - Math.random() * 14, { vy: 60, g: 800, life: 0.5, scale: 0.55, tint: 0x7ec8ff, fade: false });
        if (big) P.burst(C.star, p.x, p.y, n(8), { speed: 150, g: 40, tints: [0x9fdcff, 0xffffff] });
        if (p.v) p.v.squash = 0.5;
        this.snd.play('drop');
        break;
      }
      case 'bostanGubre':
        P.burst(C.spark, p.x, p.y, n(14), { speed: 170, g: -30, drag: 1, life: 1, tints: [0xbff0a0, 0xffe066, 0xa8d5c2], additive: true });
        this.popText(p.x, p.y - 56, 'GÜBRE!', 0xbff0a0, 0.55);
        this.snd.play('grow');
        break;
      case 'bostanCicek':
        P.burst(C.petal, p.x + 30, p.y - 10, n(18), { speed: 190, g: 60, wobble: 40, drag: 0.8, life: 1.6, spin: 3, tints: [0xff8fb1, 0xfff6e8, 0xffd3dc] });
        P.burst(C.star, p.x + 30, p.y - 10, n(8), { speed: 160, g: 50, tints: [0xffe066, 0xffffff] });
        if (p.v) {
          p.v.special.scale.set(0.1);
          gsap.to(p.v.special.scale, { x: 0.8, y: 0.8, duration: 0.5, ease: 'back.out(2.5)' });
        }
        this.popText(p.x, p.y - 62, 'ÖZEL ÇİÇEK!', 0xffb3c8, 0.55);
        this.snd.play('chime');
        break;
      case 'bostanSenlik':
        this.popText(G.W / 2, G.decorBase + 20, 'BAHÇE ŞENLİĞİ!', 0xffe3ec, 0.85);
        P.burst(C.petal, G.W / 2, G.decorBase + 30, n(30), { speed: 330, g: 70, wobble: 60, drag: 0.7, life: 2.4, spin: 3, tints: [0xff8fb1, 0xfff6e8, 0xf2b630] });
        P.burst(C.confetti, G.W / 2, G.decorBase + 30, n(24), { speed: 300, g: 120, wobble: 40, drag: 0.8, tints: CONFETTI });
        this.snd.play('sparkle');
        break;
      case 'bostanAga':
        this.popText(p.x, p.y - 70, 'BOSTAN AĞASI!', 0xffe066, 0.7);
        P.burst(C.star, p.x, p.y - 40, n(16), { speed: 200, g: 50, tints: [0xffe066, 0xffffff] });
        this.snd.play('chime');
        break;
      case 'bostanRozet':
        if (p.v) {
          p.v.badge.scale.set(0.1);
          gsap.to(p.v.badge.scale, { x: 1, y: 1, duration: 0.5, ease: 'back.out(3)' });
        }
        P.burst(C.star, p.x - 30, p.y, n(8), { speed: 140, g: 50, tints: [0xffe066, 0xffffff] });
        this.snd.play('pop');
        break;
      case 'bostanGoal': {
        const id = String(e.data?.id ?? '');
        const sp = this.decorViews.get(id);
        const ax = id === 'cit' || id === 'fener' || !sp ? G.W / 2 : sp.x;
        const ay = G.decorBase - 40;
        P.burst(C.confetti, ax, ay, n(36), { speed: 300, wobble: 40, drag: 0.8, tints: CONFETTI });
        P.burst(C.star, ax, ay, n(14), { speed: 200, g: 60, tints: [0xffe066, 0xffffff] });
        if (sp) {
          gsap.killTweensOf(sp.scale);
          sp.scale.set(0.2);
          gsap.to(sp.scale, { x: 0.88, y: 0.88, duration: 0.7, ease: 'back.out(2.2)' });
        }
        const nm = e.data?.name ? `YENİ SÜS: ${upper(String(e.data.name))}` : 'BOSTAN ŞENLİKTE!';
        this.popText(G.W / 2, G.decorBase + 24, nm, 0xffe066, 0.6, 0.2);
        this.snd.play('chime');
        break;
      }
      case 'bostanHasat': {
        const keys = Array.isArray(e.data?.keys) ? (e.data?.keys as string[]) : [];
        const crops = Array.isArray(e.data?.crops) ? (e.data?.crops as number[]) : [];
        const pl = G.plaque;
        keys.forEach((k, i) => {
          const q = this.pos(k);
          const T = 0.9 + i * 0.04;
          const col = CROP_FRUIT[crops[i] ?? 0] ?? 0xe8504a;
          for (let j = 0; j < (low ? 1 : 2); j++)
            P.spawn(C.dot, q.x + j * 4, q.y, { vx: (pl.x - q.x) / T, vy: (pl.y - q.y) / T, life: T, scale: 1.2, tint: col, fade: false, scaleEnd: 0.7 });
        });
        P.burst(C.star, pl.x, pl.y, n(10), { speed: 180, g: 40, tints: [0xffe066, 0xfff1c9] });
        gsap.killTweensOf(this.plaque.scale);
        this.plaque.scale.set(1.2);
        gsap.to(this.plaque.scale, { x: 1, y: 1, duration: 0.6, delay: 0.9, ease: 'back.out(3)' });
        this.popText(G.W / 2, G.decorBase + 24, `HASAT ZAMANI! +${Number(e.data?.n ?? 0)} SEPET`, 0xbff0a0, 0.7);
        this.snd.play('harvest');
        break;
      }
      case 'bostanHatirla':
        P.burst(C.heart, p.x, p.y - 10, n(4), { speed: 90, g: -40, drag: 1, life: 1.2, scale: 0.7 });
        break;
      default:
        break;
    }
  }

  private popText(x: number, y: number, text: string, tint: number, scale: number, delay = 0): void {
    if (this.dead || this.fx.children.length > 40) return;
    const c = this.popPool.get();
    const big = c.children[0] as BitmapText;
    const small = c.children[1] as BitmapText;
    big.text = text;
    big.tint = tint;
    small.text = '';
    const L = this.ctx.layout;
    const half = (big.width * scale) / 2 + 12;
    c.position.set(clamp(x, half, L.width - half), Math.max(L.safe.y0 + (L.orientation === 'vertical' ? 400 : 200), y));
    c.alpha = 1;
    c.scale.set(0.1);
    this.fx.addChild(c);
    gsap.to(c.scale, { x: scale, y: scale, duration: 0.3, delay, ease: 'back.out(2.5)' });
    gsap.to(c, { y: c.y - 40, alpha: 0, duration: 0.5, delay: delay + 1.8, ease: 'power1.in', onComplete: () => this.popPool.release(c) });
  }

  destroy(): void {
    this.dead = true;
    for (const c of [...this.fx.children]) if (c instanceof Container && c.children.length === 2) this.popPool.release(c);
    for (const v of this.decorViews.values()) {
      gsap.killTweensOf(v);
      gsap.killTweensOf(v.scale);
    }
    gsap.killTweensOf(this.plaque.scale);
    this.views.clear();
    this.list.length = 0;
    if (typeof window !== 'undefined') delete (window as unknown as Record<string, unknown>).__bostan;
    this.container.destroy({ children: true });
  }
}
