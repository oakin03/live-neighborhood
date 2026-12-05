import { BitmapText, Container, Graphics, NineSliceSprite, Sprite, Texture } from 'pixi.js';
import gsap from 'gsap';
import type { Effect, Snapshot } from '../../../shared/protocol.js';
import type { ConceptScene, SceneContext } from '../../../../web/overlay/src/sceneApi.js';
import { Pool } from '../../../../web/overlay/src/pool.js';
import { FONT_SMALL, FONT_UI } from '../../../../web/overlay/src/textures.js';
import { APRONS, F_BADGE, F_GLOW, F_SPECIAL, F_SUSAM, F_TEA, GOLD_APRON, hashKey, type SimitciSceneState } from '../shared.js';
import {
  INK,
  PERSON_ANCHOR,
  geom,
  makeBackground,
  makeBadge,
  makeCup,
  makeDough,
  makeProducts,
  makeTray,
  personTexture,
  type Geom,
  type ProductTex,
} from './art.js';
import { SimitciSounds } from './sounds.js';

/**
 * Simitçi Fırını sahnesi: sabah ışıklı taş fırın + tezgâh + iş masası + sokak. Her izleyici bir fırın çırağı (önlük rengi/şapka
 * oyuncu anahtarından, kalıcı), sokakta ortadan dışa doğru sabit yuvalara dizilir; nick etiketleri ÇAKIŞMAZ (öncelik sıralı
 * açgözlü yerleştirme, düşük öncelikliler sırayla görünür). Beğeni = hamur: iş masasında hamur topu büyür → tepsiler
 * (şekil → fırın sırası → fırın gözü → pişti/tezgâh) sunucu evrelerini AYNEN izler; dağıtılan sayaç tezgâh önündeki tahtada.
 * Menü tahtası ve yükseltmeler (susam kavanozu, poğaça/açma/pide sepetleri, ikinci göz, simit arabası, tabela, çay ocağı, tente)
 * kalıcı sunucu durumuna göre açılır. K4 şenliğinde flamalar + geri sayım bandı.
 *
 * Test kancası (yalnız ?debug=1): window.__simitci.force({ upgrades: [...], dough: 70, ... }) gelen sahne durumunu ezer;
 * force(null) kapatır. `fps()` → app.ticker.FPS.
 * Performans: havuzlu nesneler, doku önbelleği (önlük×şapka×ten), kare başına bellek ayırma yok, nickler BitmapText,
 * parçacık bütçeli, low'da duman/parıltı/ek animasyon yok.
 */

const EMPTY: SimitciSceneState = {
  v: 1,
  dough: 0,
  knead: 0,
  batches: [],
  dist: 0,
  menu: ['simit'],
  upgrades: [],
  next: null,
  ovens: 1,
  ppl: [],
  guests: [],
  fest: null,
  now: 0,
  mn: '',
};

const PIECES = [6, 4, 4, 2];
const PRODUCT_NAMES = ['Simit', 'Poğaça', 'Açma', 'Pide'];
const PRODUCT_IDS = ['simit', 'pogaca', 'acma', 'pide'];
const CONFETTI = [0xe8504a, 0xf2b630, 0x3fae6a, 0x3f8fd9, 0xa368d8, 0xff8fb1];
const STRIPES = [0xe8504a, 0xfff6e8];
const upper = (s: string) => s.toLocaleUpperCase('tr');
const cut = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));

interface Person {
  key: string;
  guest: boolean;
  root: Container;
  body: Sprite;
  badge: Sprite;
  cup: Sprite;
  gold: Sprite;
  glow: Sprite;
  sesame: Sprite;
  tag: Container;
  pill: NineSliceSprite;
  label: BitmapText;
  apron: number;
  hat: number;
  flags: number;
  nick: string;
  lastNick: string;
  slot: number;
  x: number;
  y: number;
  tx: number;
  ty: number;
  h: number;
  t: number;
  age: number;
  seen: number;
  labelOn: boolean;
  prio: number;
  leaving: boolean;
  fade: number;
  texId: number;
}

interface Tray {
  id: number;
  root: Container;
  pieces: Sprite[];
  spark: Sprite;
  bar: Sprite;
  barBg: Sprite;
  pr: number;
  baked: boolean;
  x: number;
  y: number;
  s: number;
  tx: number;
  ty: number;
  ts: number;
  seen: number;
  steam: number;
  out: boolean;
}

export class SimitciScene implements ConceptScene {
  readonly id = 'simitci';
  readonly container = new Container();
  private ctx!: SceneContext;
  private G!: Geom;
  private snd!: SimitciSounds;
  private prod!: ProductTex[];
  private texCup!: Texture;
  private texBadge!: Texture;
  private texTray!: Texture;
  private readonly bg = new Container();
  private readonly deco = new Container();
  private readonly world = new Container();
  private readonly trays = new Container();
  private readonly labels = new Container();
  private readonly fx = new Container();
  private readonly people = new Map<string, Person>();
  private readonly list: Person[] = [];
  private readonly leaving: Person[] = [];
  private readonly trayMap = new Map<number, Tray>();
  private personPool!: Pool<Person>;
  private trayPool!: Pool<Tray>;
  private readonly popPool: Pool<Container>;
  private readonly comboByKey = new Map<string, Container>();
  private slotBusy: (string | null)[] = [];
  private colOrder: number[] = [];
  private st: SimitciSceneState = EMPTY;
  private lastSnap: Snapshot | null = null;
  private force: Partial<SimitciSceneState> | null = null;
  private lastForce: Partial<SimitciSceneState> | null = null;
  private seenTick = 0;
  private labelAcc = 3;
  private labelRot = 0;
  private leadKey: string | null = null;
  private leadTag!: Container;
  private leadText!: BitmapText;
  private leadPill!: NineSliceSprite;
  private festBanner!: Container;
  private festText!: BitmapText;
  private festPill!: NineSliceSprite;
  private bunting!: Container;
  private festLeft = 0;
  private time = 0;
  private dead = false;
  private shownDist = 0;
  private distText!: BitmapText;
  private menuRows: BitmapText[] = [];
  private menuSig = '';
  private upSig = '';
  private upgradesSet = new Set<string>();
  private readonly upViews = new Map<string, Container>();
  private brick!: Container;
  private doughSprite!: Sprite;
  private doughBar!: Sprite;
  private eyeGlow: Sprite[] = [];
  private smokeAcc = 0;
  private samovarSteam = 0;
  private readonly inOvenSeen = new Set<number>();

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
    const G = geom(ctx.layout);
    this.G = G;
    this.snd = new SimitciSounds(ctx.audio);
    const app = ctx.app;
    this.prod = makeProducts(app);
    this.texCup = makeCup(app);
    this.texBadge = makeBadge(app);
    this.texTray = makeTray(app);
    this.bg.addChild(makeBackground(app, G));
    this.world.sortableChildren = true;
    this.container.addChild(this.bg, this.deco, this.trays, this.world, this.labels, this.fx);

    // yuva düzeni: ortadan dışa sütunlar
    const R = G.rows;
    const mid = Math.floor((R.cols - 1) / 2);
    this.colOrder = [];
    for (let i = 0; i < R.cols; i++) this.colOrder.push(mid + (i % 2 ? -Math.ceil(i / 2) : Math.ceil(i / 2)));
    this.slotBusy = new Array<string | null>(R.cols * R.n).fill(null);

    this.buildDeco();
    this.buildBanners();

    this.personPool = new Pool<Person>(
      () => this.makePerson(),
      (p) => {
        p.root.visible = false;
        p.root.removeFromParent();
        p.tag.removeFromParent();
        if (p.slot >= 0 && this.slotBusy[p.slot] === p.key) this.slotBusy[p.slot] = null;
        p.slot = -1;
      },
    );
    this.trayPool = new Pool<Tray>(
      () => this.makeTray(),
      (t) => {
        t.root.visible = false;
        t.root.removeFromParent();
      },
    );

    if (typeof location !== 'undefined' && new URLSearchParams(location.search).has('debug'))
      (window as unknown as Record<string, unknown>).__simitci = {
        force: (p: Partial<SimitciSceneState> | null) => (this.force = p),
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

  private bar(): { bg: Sprite; fill: Sprite } {
    const bg = new Sprite(Texture.WHITE);
    bg.tint = 0x2a1a12;
    bg.alpha = 0.7;
    const fill = new Sprite(Texture.WHITE);
    fill.tint = 0xffd27a;
    return { bg, fill };
  }

  private buildBanners(): void {
    this.leadTag = new Container();
    this.leadPill = this.pillOf(0x5a3300, 24);
    this.leadText = this.txt(FONT_SMALL, 15, 0xffe066, 0.5, 0.5);
    this.leadText.text = 'USTA SİMİTÇİ';
    this.leadPill.width = this.leadText.width + 22;
    this.leadPill.position.set(-this.leadPill.width / 2, -12);
    this.leadTag.addChild(this.leadPill, this.leadText);
    this.leadTag.visible = false;
    this.labels.addChild(this.leadTag);
    // şenlik bandı
    const G = this.G;
    this.festBanner = new Container();
    this.festPill = this.pillOf(0x7a2448, 30);
    this.festPill.alpha = 0.92;
    this.festText = this.txt(FONT_SMALL, 17, 0xffe3ec, 0.5, 0.5);
    this.festBanner.addChild(this.festPill, this.festText);
    this.festBanner.visible = false;
    this.festBanner.position.set(G.sign.x, G.sign.y + G.sign.h / 2 + 34);
    this.labels.addChild(this.festBanner);
    // flamalar (K4)
    this.bunting = new Container();
    const g = new Graphics();
    const y0 = G.wallTop + 34;
    const x0 = 26;
    const x1 = G.W - 26;
    const n = Math.floor((x1 - x0) / 34);
    g.moveTo(x0, y0).quadraticCurveTo((x0 + x1) / 2, y0 + 30, x1, y0).stroke({ width: 2, color: INK, alpha: 0.8 });
    for (let i = 0; i < n; i++) {
      const u = (i + 0.5) / n;
      const x = x0 + (x1 - x0) * u;
      const y = y0 + 60 * u * (1 - u);
      g.poly([x - 12, y, x + 12, y, x, y + 24])
        .fill(CONFETTI[i % CONFETTI.length] as number)
        .stroke({ width: 1.4, color: INK, alpha: 0.7 });
    }
    this.bunting.addChild(g);
    this.bunting.visible = false;
    this.deco.addChild(this.bunting);
  }

  private buildDeco(): void {
    const G = this.G;
    const mk = (id: string) => {
      const c = new Container();
      c.visible = false;
      this.deco.addChild(c);
      this.upViews.set(id, c);
      return c;
    };
    // fırın gözü parıltıları (kor)
    for (const e of G.eyes) {
      const s = new Sprite(this.ctx.common.soft);
      s.anchor.set(0.5);
      s.blendMode = 'add';
      s.tint = 0xff9a3c;
      s.scale.set((e.w * 1.5) / 128);
      s.position.set(e.x, e.y + 8);
      s.alpha = 0.25;
      this.deco.addChild(s);
      this.eyeGlow.push(s);
    }
    // ikinci göz kapalıyken tuğla ile örülü
    {
      const e = G.eyes[1] as Geom['eyes'][number];
      this.brick = new Container();
      const g = new Graphics();
      g.roundRect(e.x - e.w / 2 - 2, e.y - e.h / 2 - 2, e.w + 4, e.h + 4, e.w / 2).fill(0xb9a48c).stroke({ width: 2, color: INK });
      for (let y = e.y - e.h / 2 + 8; y < e.y + e.h / 2; y += 14) g.moveTo(e.x - e.w / 2, y).lineTo(e.x + e.w / 2, y).stroke({ width: 1, color: 0x8c7964, alpha: 0.8 });
      this.brick.addChild(g);
      this.deco.addChild(this.brick);
    }
    // iş masası: hamur topu + ilerleme
    {
      this.doughSprite = new Sprite(makeDough(this.ctx.app));
      this.doughSprite.anchor.set(0.5, 1);
      this.doughSprite.position.set(G.dough.x, G.dough.y);
      this.deco.addChild(this.doughSprite);
      const b = this.bar();
      b.bg.position.set(G.dough.x - 30, G.dough.y + 14);
      b.bg.width = 60;
      b.bg.height = 6;
      this.doughBar = b.fill;
      this.doughBar.position.set(G.dough.x - 30, G.dough.y + 14);
      this.doughBar.height = 6;
      this.doughBar.width = 0;
      this.deco.addChild(b.bg, this.doughBar);
    }
    // sayaç tahtası (tezgâh önü)
    {
      const B = G.board;
      const g = new Graphics();
      g.roundRect(B.x + 8, B.y, B.w - 16, B.h, 6).fill(0x2f4a3a).stroke({ width: 2.4, color: INK });
      g.roundRect(B.x + 12, B.y + 4, B.w - 24, B.h - 8, 4).stroke({ width: 1.2, color: 0xe9e2d0, alpha: 0.5 });
      this.deco.addChild(g);
      const head = this.txt(FONT_SMALL, 13, 0xe9e2d0, 0.5, 0);
      head.text = 'MAHALLEYE DAĞITILAN';
      head.position.set(B.x + B.w / 2, B.y + 6);
      this.distText = this.txt(FONT_UI, 26, 0xffd27a, 0.5, 0);
      this.distText.text = '0';
      this.distText.position.set(B.x + B.w / 2, B.y + 21);
      this.deco.addChild(head, this.distText);
    }
    // menü tahtası
    {
      const M = G.menu;
      const g = new Graphics();
      g.roundRect(M.x, M.y, M.w, M.h, 8).fill(0x2f4a3a).stroke({ width: 3, color: 0x8a5a3b });
      g.roundRect(M.x + 6, M.y + 6, M.w - 12, M.h - 12, 5).stroke({ width: 1.2, color: 0xe9e2d0, alpha: 0.4 });
      this.deco.addChild(g);
      const slim = M.h < 80;
      if (!slim) {
        const head = this.txt(FONT_UI, 20, 0xffd27a, 0.5, 0);
        head.text = 'MENÜ';
        head.position.set(M.x + M.w / 2, M.y + 8);
        this.deco.addChild(head);
      }
      const cols = slim ? 5 : 2;
      const colW = (M.w - 20) / cols;
      for (let i = 0; i < 5; i++) {
        const t = this.txt(FONT_SMALL, slim ? 13 : 15, 0xf6efdc, slim ? 0.5 : 0, 0);
        t.position.set(M.x + 10 + (slim ? colW / 2 : 6) + (i % cols) * colW, slim ? M.y + 15 : M.y + 36 + Math.floor(i / cols) * 24);
        this.deco.addChild(t);
        this.menuRows.push(t);
      }
    }
    // ---- yükseltmeler
    {
      const c = mk('susam'); // susam kavanozu
      const g = new Graphics();
      const x = G.jar.x;
      const y = G.jar.y;
      g.roundRect(x - 13, y - 44, 26, 44, 7).fill({ color: 0xd9eef3, alpha: 0.85 }).stroke({ width: 2, color: INK });
      g.roundRect(x - 11, y - 28, 22, 26, 5).fill(0xf0dcae);
      g.rect(x - 14, y - 52, 28, 9).fill(0xe8504a).stroke({ width: 2, color: INK });
      for (let i = 0; i < 9; i++) g.ellipse(x - 7 + (i % 3) * 7, y - 22 + Math.floor(i / 3) * 7, 1.6, 1).fill(0xfff1c9);
      c.addChild(g);
    }
    for (const [i, id] of ['pogaca', 'acma', 'pide'].entries()) {
      const c = mk(id);
      const b = G.baskets[i] as { x: number; y: number };
      const g = new Graphics();
      g.roundRect(b.x - 26, b.y - 16, 52, 16, 5).fill(0xb07a4f).stroke({ width: 2, color: INK });
      g.moveTo(b.x - 24, b.y - 9).lineTo(b.x + 24, b.y - 9).stroke({ width: 1, color: 0x8a5a3b });
      c.addChild(g);
      const tex = (this.prod[i + 1] as ProductTex).baked;
      for (let k = 0; k < 3; k++) {
        const s = new Sprite(tex);
        s.anchor.set(0.5, 0.8);
        s.scale.set(0.8);
        s.position.set(b.x - 14 + k * 14, b.y - 14 - (k === 1 ? 3 : 0));
        c.addChild(s);
      }
    }
    {
      const c = mk('araba'); // simit arabası
      const p = G.cart;
      const g = new Graphics();
      g.roundRect(p.x - 52, p.y - 54, 104, 38, 6).fill(0xb07a4f).stroke({ width: 2.4, color: INK });
      g.roundRect(p.x - 46, p.y - 98, 92, 46, 5).fill({ color: 0xd9eef3, alpha: 0.5 }).stroke({ width: 2, color: INK });
      g.circle(p.x - 32, p.y - 12, 14).fill(0x5a3a26).stroke({ width: 2.4, color: INK });
      g.circle(p.x + 32, p.y - 12, 14).fill(0x5a3a26).stroke({ width: 2.4, color: INK });
      g.circle(p.x - 32, p.y - 12, 5).fill(0xc8b79d);
      g.circle(p.x + 32, p.y - 12, 5).fill(0xc8b79d);
      g.moveTo(p.x + 52, p.y - 44).lineTo(p.x + 74, p.y - 34).stroke({ width: 3, color: INK });
      c.addChild(g);
      const tex = (this.prod[0] as ProductTex).baked;
      for (let i = 0; i < 6; i++) {
        const s = new Sprite(tex);
        s.anchor.set(0.5);
        s.scale.set(0.85);
        s.position.set(p.x - 32 + (i % 3) * 32, p.y - 82 + Math.floor(i / 3) * 18);
        c.addChild(s);
      }
    }
    {
      const c = mk('tabela'); // fırın tabelası
      const S = G.sign;
      const g = new Graphics();
      g.moveTo(S.x - S.w / 2 + 18, S.y - S.h / 2)
        .lineTo(S.x - S.w / 2 + 18, S.y - S.h / 2 - 22)
        .moveTo(S.x + S.w / 2 - 18, S.y - S.h / 2)
        .lineTo(S.x + S.w / 2 - 18, S.y - S.h / 2 - 22)
        .stroke({ width: 2.4, color: INK });
      g.roundRect(S.x - S.w / 2, S.y - S.h / 2, S.w, S.h, 10).fill(0x8a5a3b).stroke({ width: 3, color: INK });
      g.roundRect(S.x - S.w / 2 + 6, S.y - S.h / 2 + 6, S.w - 12, S.h - 12, 6).fill(0xf5d58a).stroke({ width: 1.6, color: INK });
      c.addChild(g);
      const t = this.txt(FONT_UI, 26, 0x5a3a26, 0.5, 0.5);
      t.text = 'SİMİT · FIRIN';
      t.position.set(S.x, S.y + 1);
      c.addChild(t);
    }
    {
      const c = mk('cay'); // çay ocağı: semaver + bardaklar
      const p = G.samovar;
      const g = new Graphics();
      g.roundRect(p.x - 20, p.y - 62, 40, 54, 14).fill(0xd98a3c).stroke({ width: 2.4, color: INK });
      g.ellipse(p.x - 8, p.y - 44, 6, 14).fill({ color: 0xffe3a0, alpha: 0.5 });
      g.rect(p.x - 14, p.y - 72, 28, 12).fill(0xc2722e).stroke({ width: 2, color: INK });
      g.rect(p.x - 4, p.y - 84, 8, 14).fill(0xa8642a).stroke({ width: 2, color: INK });
      g.rect(p.x - 12, p.y - 8, 24, 8).fill(0xa8642a).stroke({ width: 2, color: INK });
      g.moveTo(p.x + 20, p.y - 36).lineTo(p.x + 30, p.y - 32).stroke({ width: 3, color: INK });
      c.addChild(g);
      if (G.vert) {
        c.pivot.set(p.x, p.y);
        c.position.set(p.x, p.y);
        c.scale.set(0.8);
      }
      for (let i = 0; i < 2; i++) {
        const s = new Sprite(this.texCup);
        s.anchor.set(0.5, 1);
        s.scale.set(0.6);
        s.position.set(p.x - 50 - i * 22, p.y - 2);
        c.addChild(s);
      }
    }
    {
      const c = mk('tente'); // renkli tente
      const A = G.awning;
      const g = new Graphics();
      const n = Math.floor(A.w / 28);
      const sw = A.w / n;
      for (let i = 0; i < n; i++) {
        const x = A.x + i * sw;
        g.poly([x, A.y, x + sw, A.y, x + sw + 2, A.y + A.h - 10, x - 2, A.y + A.h - 10]).fill(STRIPES[i % 2] as number);
        g.ellipse(x + sw / 2, A.y + A.h - 10, sw / 2 + 1, 9)
          .fill(STRIPES[i % 2] as number)
          .stroke({ width: 1.6, color: INK });
      }
      g.rect(A.x - 2, A.y - 4, A.w + 4, 7).fill(0x8a5a3b).stroke({ width: 2, color: INK });
      c.addChild(g);
    }
  }

  private makePerson(): Person {
    const root = new Container();
    const glow = new Sprite(this.ctx.common.soft);
    glow.anchor.set(0.5);
    glow.blendMode = 'add';
    glow.tint = 0xffe08a;
    glow.scale.set(0.4);
    glow.y = -28;
    glow.visible = false;
    const body = new Sprite(Texture.EMPTY);
    body.anchor.set(PERSON_ANCHOR.x, PERSON_ANCHOR.y);
    const badge = new Sprite(this.texBadge);
    badge.anchor.set(0.5);
    badge.position.set(-5, -21);
    badge.visible = false;
    const cup = new Sprite(this.texCup);
    cup.anchor.set(0.5, 1);
    cup.scale.set(0.7);
    cup.position.set(19, -22);
    cup.visible = false;
    const gold = new Sprite((this.prod[0] as ProductTex).baked);
    gold.anchor.set(0.5);
    gold.scale.set(0.6);
    gold.tint = GOLD_APRON;
    gold.position.set(-19, -30);
    gold.visible = false;
    const sesame = new Sprite(this.ctx.common.spark);
    sesame.anchor.set(0.5);
    sesame.blendMode = 'add';
    sesame.tint = 0xfff1c9;
    sesame.position.set(0, -66);
    sesame.visible = false;
    root.addChild(glow, body, badge, cup, gold, sesame);
    const tag = new Container();
    const fs = Math.max(14, this.ctx.nickFontSize - 3);
    const pill = this.pillOf(0x2a1a12, fs + 6);
    pill.alpha = 0.86;
    const label = new BitmapText({ text: '', style: { fontFamily: this.ctx.fonts.nick, fontSize: fs } });
    label.anchor.set(0.5, 0);
    label.y = 2;
    tag.addChild(pill, label);
    return {
      key: '',
      guest: false,
      root,
      body,
      badge,
      cup,
      gold,
      glow,
      sesame,
      tag,
      pill,
      label,
      apron: 0,
      hat: 0,
      flags: 0,
      nick: '',
      lastNick: '\u0000',
      slot: -1,
      x: 0,
      y: 0,
      tx: 0,
      ty: 0,
      h: 0,
      t: 0,
      age: 0,
      seen: 0,
      labelOn: false,
      prio: 0,
      leaving: false,
      fade: 1,
      texId: -1,
    };
  }

  private makeTray(): Tray {
    const root = new Container();
    const base = new Sprite(this.texTray);
    base.anchor.set(0.5, 0.35);
    root.addChild(base);
    const pieces: Sprite[] = [];
    for (let i = 0; i < 6; i++) {
      const s = new Sprite((this.prod[0] as ProductTex).raw);
      s.anchor.set(0.5, 0.75);
      s.position.set(-24 + (i % 3) * 24, i < 3 ? -6 : 1);
      root.addChild(s);
      pieces.push(s);
    }
    const spark = new Sprite(this.ctx.common.spark);
    spark.anchor.set(0.5);
    spark.blendMode = 'add';
    spark.tint = 0xfff1c9;
    spark.position.set(0, -26);
    spark.visible = false;
    const b = this.bar();
    b.bg.position.set(-30, 16);
    b.bg.width = 60;
    b.bg.height = 5;
    b.fill.position.set(-30, 16);
    b.fill.height = 5;
    root.addChild(b.bg, b.fill, spark);
    return { id: 0, root, pieces, spark, bar: b.fill, barBg: b.bg, pr: -1, baked: false, x: 0, y: 0, s: 1, tx: 0, ty: 0, ts: 1, seen: 0, steam: 0, out: false };
  }

  // ------------------------------------------------------------ çırak yerleşimi

  private slotPos(slot: number): { x: number; y: number } {
    const R = this.G.rows;
    const row = slot % R.n;
    const col = this.colOrder[Math.floor(slot / R.n)] ?? 0;
    return { x: R.x0 + col * R.dx + (row % 2) * (R.dx / 2) - R.dx / 4, y: R.y0 + row * R.dy };
  }

  private freeSlot(): number {
    for (let i = 0; i < this.slotBusy.length; i++) if (this.slotBusy[i] === null) return i;
    return -1;
  }

  private personTex(p: Person, apron: number, hat: number): void {
    const id = (apron * 8 + hat) * 4096 + (hashKey(`${p.key}#ten`) % 4);
    if (p.texId === id) return;
    p.texId = id;
    p.body.texture = personTexture(this.ctx.app, apron, hat, p.key);
  }

  private syncPeople(s: Snapshot, st: SimitciSceneState): void {
    this.seenTick++;
    const G = this.G;
    const info = new Map<string, [number, number, number]>();
    for (const [k, a, h, f] of st.ppl) info.set(k, [a, h, f]);
    for (const sc of s.stage) {
      let p = this.people.get(sc.k);
      const inf = info.get(sc.k);
      if (!p) {
        p = this.personPool.get();
        this.initPerson(p, sc.k, false, inf?.[0] ?? hashKey(sc.k) % APRONS.length, inf?.[1] ?? hashKey(`${sc.k}#sapka`) % 4);
        p.slot = this.freeSlot();
        if (p.slot >= 0) this.slotBusy[p.slot] = sc.k;
        const sp = p.slot >= 0 ? this.slotPos(p.slot) : { x: 40 + (p.h % Math.max(1, G.W - 80)), y: G.rows.y0 + G.rows.dy * G.rows.n };
        p.x = p.tx = sp.x;
        p.y = p.ty = sp.y;
        this.world.addChild(p.root);
        this.labels.addChild(p.tag);
        this.people.set(sc.k, p);
        this.list.push(p);
      }
      if (inf) {
        p.apron = inf[0];
        p.hat = inf[1];
        p.flags = inf[2];
      }
      p.nick = sc.n;
      p.seen = this.seenTick;
    }
    for (const g of st.guests) {
      const key = `guest:${g.id}`;
      let p = this.people.get(key);
      if (!p) {
        p = this.personPool.get();
        const hh = hashKey(key);
        this.initPerson(p, key, true, hh % APRONS.length, (hh >>> 5) % 4);
        let idx = 0;
        for (const x of this.list) if (x.guest) idx++;
        const gp = G.guests;
        p.tx = gp.x + (idx % gp.per) * gp.dx;
        p.ty = gp.y + Math.floor(idx / gp.per) * gp.dy;
        p.x = G.W + 30;
        p.y = p.ty;
        p.flags = F_GLOW;
        this.world.addChild(p.root);
        this.people.set(key, p);
        this.list.push(p);
      }
      p.seen = this.seenTick;
    }
    for (let i = this.list.length - 1; i >= 0; i--) {
      const p = this.list[i] as Person;
      if (p.seen === this.seenTick) continue;
      this.list.splice(i, 1);
      this.people.delete(p.key);
      if (p.slot >= 0 && this.slotBusy[p.slot] === p.key) this.slotBusy[p.slot] = null;
      p.slot = -1;
      p.leaving = true;
      p.tag.visible = false;
      this.leaving.push(p);
    }
  }

  private initPerson(p: Person, key: string, guest: boolean, apron: number, hat: number): void {
    p.key = key;
    p.guest = guest;
    p.h = hashKey(key);
    p.apron = apron;
    p.hat = hat;
    p.flags = 0;
    p.t = (p.h % 1000) / 90;
    p.age = 0;
    p.leaving = false;
    p.fade = 1;
    p.labelOn = false;
    p.lastNick = '\u0000';
    p.texId = -1;
    p.root.visible = true;
    p.root.alpha = 1;
    p.root.scale.set(0.01);
    p.tag.alpha = 0;
    p.tag.visible = false;
  }

  // ------------------------------------------------------------ tepsiler

  private syncTrays(st: SimitciSceneState): void {
    this.seenTick++;
    const G = this.G;
    let sh = 0;
    let qu = 0;
    let ov = 0;
    let ou = 0;
    for (const [id, stage, pct, pr, susam] of st.batches) {
      let t = this.trayMap.get(id);
      const isNew = !t;
      if (!t) {
        t = this.trayPool.get();
        t.id = id;
        t.pr = -1;
        t.baked = false;
        t.steam = 0;
        t.out = false;
        this.trays.addChild(t.root);
        t.root.visible = true;
        this.trayMap.set(id, t);
      }
      t.seen = this.seenTick;
      if (t.pr !== pr) {
        t.pr = pr;
        const n = PIECES[pr] ?? 4;
        for (let i = 0; i < 6; i++) {
          const sp = t.pieces[i] as Sprite;
          sp.visible = i < n;
          sp.scale.set(pr === 3 ? 1 : 0.85);
          if (pr === 3) sp.position.set(i === 0 ? -14 : 14, -2);
          else sp.position.set(-24 + (i % 3) * 24, i < 3 ? -6 : 1);
        }
      }
      const baked = stage === 3 || (stage === 2 && pct >= 60);
      if (baked !== t.baked || isNew) {
        t.baked = baked;
        const tex = (this.prod[pr] as ProductTex)[baked ? 'baked' : 'raw'];
        for (const sp of t.pieces) sp.texture = tex;
      }
      t.spark.visible = susam === 1 && stage <= 2;
      if (stage === 0) {
        t.tx = G.shape.x + sh++ * G.shape.dx;
        t.ty = G.shape.y - 8;
        t.ts = 0.62;
      } else if (stage === 1) {
        t.tx = G.queue.x + qu++ * G.queue.dx;
        t.ty = G.queue.y - 8;
        t.ts = 0.42;
      } else if (stage === 2) {
        const e = G.eyes[Math.min(ov, G.eyes.length - 1)] as Geom['eyes'][number];
        ov++;
        t.tx = e.x;
        t.ty = e.y + e.h * 0.28;
        t.ts = 0.56;
        if (!this.inOvenSeen.has(id)) {
          this.inOvenSeen.add(id);
          this.snd.play('door');
        }
      } else {
        t.tx = G.out.x + ou++ * G.out.dx;
        t.ty = G.out.y - 4;
        t.ts = 0.85;
        if (!t.out) {
          t.out = true;
          this.snd.play('ding');
        }
      }
      if (isNew) {
        t.x = G.dough.x;
        t.y = G.dough.y - 20;
        t.s = 0.1;
      }
      t.bar.width = 60 * (stage === 1 ? 0 : pct / 100);
      t.bar.tint = stage === 2 ? 0xff9a3c : 0xffd27a;
      t.barBg.visible = t.bar.visible = stage === 0 || stage === 2;
    }
    for (const [id, t] of this.trayMap) {
      if (t.seen === this.seenTick) continue;
      this.trayMap.delete(id);
      this.inOvenSeen.delete(id);
      this.trayPool.release(t);
    }
  }

  // ------------------------------------------------------------ süsler / menü

  private syncDeco(st: SimitciSceneState): void {
    const sig = st.upgrades.join(',');
    if (sig !== this.upSig) {
      this.upSig = sig;
      this.upgradesSet = new Set(st.upgrades);
      for (const [id, c] of this.upViews) c.visible = this.upgradesSet.has(id);
      this.brick.visible = !this.upgradesSet.has('goz2');
    }
    const msig = `${st.menu.join(',')}|${this.upgradesSet.has('cay') ? 1 : 0}`;
    if (msig !== this.menuSig) {
      this.menuSig = msig;
      const rows = PRODUCT_NAMES.map((name, i) => ({ name, open: i === 0 || st.menu.includes(PRODUCT_IDS[i] as string) }));
      rows.push({ name: 'Çay', open: this.upgradesSet.has('cay') });
      rows.forEach((r, i) => {
        const t = this.menuRows[i] as BitmapText;
        t.text = r.open ? r.name : '???';
        t.alpha = r.open ? 1 : 0.35;
      });
    }
  }

  private decoAt(id: string): { x: number; y: number } {
    const G = this.G;
    switch (id) {
      case 'susam':
        return { x: G.jar.x, y: G.jar.y - 30 };
      case 'pogaca':
      case 'acma':
      case 'pide': {
        const b = G.baskets[['pogaca', 'acma', 'pide'].indexOf(id)] ?? G.baskets[0];
        return { x: b?.x ?? G.counter.x, y: G.counter.y - 20 };
      }
      case 'goz2': {
        const e = G.eyes[1] as Geom['eyes'][number];
        return { x: e.x, y: e.y };
      }
      case 'araba':
        return { x: G.cart.x, y: G.cart.y - 60 };
      case 'tabela':
        return { x: G.sign.x, y: G.sign.y };
      case 'cay':
        return { x: G.samovar.x, y: G.samovar.y - 40 };
      case 'tente':
        return { x: G.awning.x + G.awning.w / 2, y: G.awning.y + 20 };
      default:
        return { x: G.counter.x + G.counter.w / 2, y: G.counter.y };
    }
  }

  // ------------------------------------------------------------ kare

  update(s: Snapshot, dtMs: number, _nowMs: number): void {
    const dt = Math.min(0.1, dtMs / 1000);
    this.time += dt;
    const fresh = s !== this.lastSnap || this.force !== this.lastForce;
    this.lastSnap = s;
    this.lastForce = this.force;
    const raw = (s.scene as SimitciSceneState | null) ?? EMPTY;
    const st: SimitciSceneState = !fresh ? this.st : this.force ? { ...EMPTY, ...raw, ...this.force } : raw.v === 1 ? raw : EMPTY;
    this.st = st;
    const low = this.ctx.quality() === 'low';
    if (fresh) {
      const lk = s.lead?.k ?? null;
      if (lk !== this.leadKey) this.leadKey = lk;
      const ln = upper(cut(s.leadRoleName || 'Usta Simitçi', 16));
      if (this.leadText.text !== ln) {
        this.leadText.text = ln;
        this.leadPill.width = this.leadText.width + 22;
        this.leadPill.position.set(-this.leadPill.width / 2, -12);
      }
      this.festLeft = st.fest ? Math.max(0, (st.fest.until - st.now) / 1000) : 0;
      this.syncDeco(st);
      this.syncPeople(s, st);
      this.syncTrays(st);
    } else if (this.festLeft > 0) this.festLeft = Math.max(0, this.festLeft - dt);

    this.stepPeople(dt, low, st);
    this.stepTrays(dt, low);
    this.stepWorld(dt, low, st);
    this.labelAcc += dt;
    if (this.labelAcc >= 2.6) {
      this.labelAcc = 0;
      this.cullLabels();
    }
  }

  private stepPeople(dt: number, low: boolean, st: SimitciSceneState): void {
    const G = this.G;
    const hop = st.knead > 0.35 || st.fest !== null;
    const stepOne = (p: Person) => {
      p.t += dt;
      p.age += dt;
      const lead = !p.guest && p.key === this.leadKey;
      if (lead) {
        p.tx = G.lead.x;
        p.ty = G.lead.y;
      } else if (!p.guest && p.slot >= 0) {
        const sp = this.slotPos(p.slot);
        p.tx = sp.x;
        p.ty = sp.y;
      }
      if (p.leaving) {
        p.tx = -60;
        p.ty = p.y;
        p.fade -= dt * 1.2;
      }
      const k = Math.min(1, dt * (p.leaving ? 2 : 4));
      p.x += (p.tx - p.x) * k;
      p.y += (p.ty - p.y) * k;
      this.personTex(p, p.flags & F_SPECIAL ? APRONS.length : p.apron, lead ? 3 : p.hat);
      const bob = Math.sin(p.t * (hop ? 7 : 2.2) + p.h) * (hop ? 3.2 : 1.2);
      const sc = (lead ? 1.22 : 1) * (G.vert ? 0.92 : 0.9);
      const pop = Math.min(1, p.age * 4);
      p.root.position.set(Math.round(p.x), Math.round(p.y + (hop ? -Math.abs(bob) : bob * 0.5)));
      p.root.scale.set(Math.max(0.01, sc * (0.3 + 0.7 * pop)));
      p.root.alpha = p.leaving ? Math.max(0, p.fade) : 1;
      p.root.zIndex = p.y;
      const f = p.flags;
      p.badge.visible = (f & F_BADGE) !== 0;
      p.cup.visible = (f & F_TEA) !== 0;
      p.gold.visible = (f & F_SPECIAL) !== 0;
      p.sesame.visible = (f & F_SUSAM) !== 0 && !low;
      if (p.sesame.visible) p.sesame.alpha = 0.6 + Math.sin(p.t * 6) * 0.3;
      p.glow.visible = ((f & F_GLOW) !== 0 || lead) && !low;
      if (p.glow.visible) p.glow.alpha = 0.5 + Math.sin(p.t * 4) * 0.2;
      if (!p.guest) {
        if (p.nick !== p.lastNick) {
          p.lastNick = p.nick;
          p.label.text = cut(p.nick, 13);
          p.pill.width = p.label.width + 14;
          p.pill.position.set(-p.pill.width / 2, 0);
        }
        const hw = p.pill.width / 2 + 4;
        p.tag.position.set(clamp(p.root.x, hw, G.W - hw), p.root.y + 3);
        p.tag.alpha = p.labelOn && !lead && !p.leaving ? p.tag.alpha + (1 - p.tag.alpha) * Math.min(1, dt * 6) : 0;
        p.tag.visible = p.tag.alpha > 0.02;
      }
    };
    for (const p of this.list) stepOne(p);
    for (let i = this.leaving.length - 1; i >= 0; i--) {
      const p = this.leaving[i] as Person;
      stepOne(p);
      if (p.fade <= 0) {
        this.leaving.splice(i, 1);
        this.personPool.release(p);
      }
    }
    // lider etiketi
    const lead = this.leadKey ? this.people.get(this.leadKey) : undefined;
    this.leadTag.visible = !!lead;
    if (lead) this.leadTag.position.set(clamp(lead.root.x, 80, G.W - 80), lead.root.y - 84 * lead.root.scale.y);
  }

  private stepTrays(dt: number, low: boolean): void {
    const P = this.ctx.particles;
    const k = Math.min(1, dt * 6);
    for (const t of this.trayMap.values()) {
      t.x += (t.tx - t.x) * k;
      t.y += (t.ty - t.y) * k;
      t.s += (t.ts - t.s) * k;
      t.root.position.set(t.x, t.y);
      t.root.scale.set(t.s);
      if (t.spark.visible) t.spark.alpha = 0.5 + Math.sin(this.time * 7 + t.id) * 0.4;
      // pişti: tezgâhta buhar
      if (!low && t.out) {
        t.steam += dt;
        if (t.steam > 0.55 && P.free > 40) {
          t.steam = 0;
          P.spawn(this.ctx.common.soft, t.x + (Math.random() - 0.5) * 30, t.y - 20, { vy: -26, vx: 3, life: 1.6, scale: 0.05, scaleEnd: 0.14, alpha: 0.3, tint: 0xfff6e8, wobble: 8, g: 0 });
        }
      }
    }
  }

  private stepWorld(dt: number, low: boolean, st: SimitciSceneState): void {
    const G = this.G;
    const P = this.ctx.particles;
    // hamur topu: yoğurma
    const d = clamp(st.dough / 100, 0, 1);
    const kn = st.knead;
    const squash = Math.sin(this.time * (4 + kn * 8)) * (0.03 + kn * 0.07);
    const base = 0.55 + d * 0.6;
    this.doughSprite.scale.set(base * (1 + squash), base * (1 - squash));
    this.doughBar.width = 60 * d;
    // fırın gözü kor parıltısı
    const lit = new Set<number>();
    let oi = 0;
    for (const b of st.batches) if (b[1] === 2) lit.add(oi++);
    for (let i = 0; i < this.eyeGlow.length; i++) {
      const g = this.eyeGlow[i] as Sprite;
      const eyeOn = i === 0 || this.upgradesSet.has('goz2');
      const want = !eyeOn ? 0 : lit.has(i) ? 0.75 + (st.fest ? 0.15 : 0) : 0.28;
      g.alpha += (want - g.alpha) * Math.min(1, dt * 3);
    }
    // sayaç animasyonu
    if (this.shownDist !== st.dist) {
      const diff = st.dist - this.shownDist;
      this.shownDist = Math.abs(diff) <= 1 ? st.dist : this.shownDist + Math.round(Math.sign(diff) * Math.max(1, Math.abs(diff) * Math.min(1, dt * 4)));
      this.distText.text = String(this.shownDist);
    }
    // duman (baca) + semaver buharı
    if (!low) {
      this.smokeAcc += dt;
      if (this.smokeAcc > 0.8 && P.free > 40) {
        this.smokeAcc = 0;
        P.spawn(this.ctx.common.soft, G.chimney.x, G.chimney.top - 10, { vy: -26, vx: 8, life: 3, scale: 0.08, scaleEnd: 0.28, alpha: 0.28, tint: 0xe9e2d8, wobble: 10, g: 0 });
      }
      if (this.upgradesSet.has('cay')) {
        this.samovarSteam += dt;
        if (this.samovarSteam > 0.9 && P.free > 40) {
          this.samovarSteam = 0;
          P.spawn(this.ctx.common.soft, G.samovar.x, G.samovar.y - 88, { vy: -20, life: 2, scale: 0.05, scaleEnd: 0.14, alpha: 0.3, tint: 0xffffff, wobble: 8, g: 0 });
        }
      }
    }
    // şenlik
    const fest = st.fest !== null && this.festLeft > 0;
    this.bunting.visible = fest;
    if (fest && !low) this.bunting.skew.x = Math.sin(this.time * 3) * 0.015;
    this.festBanner.visible = fest;
    if (fest && st.fest) {
      const tx = `FIRIN ŞENLİĞİ · ${cut(st.fest.n, 12)} · ${Math.ceil(this.festLeft)} sn`;
      if (this.festText.text !== tx) {
        this.festText.text = tx;
        this.festPill.width = this.festText.width + 30;
        this.festPill.position.set(-this.festPill.width / 2, -15);
      }
    }
  }

  /** Etiket çakışma önleyici: öncelik sıralı açgözlü yerleştirme; düşük öncelikliler sırayla (dönüşümlü) görünür. */
  private cullLabels(): void {
    this.labelRot++;
    const cand: Person[] = [];
    for (const p of this.list) {
      p.labelOn = false;
      if (p.guest || p.key === this.leadKey) continue;
      let pr = 0;
      if (p.flags & F_GLOW) pr += 400;
      if (p.flags & F_TEA) pr += 300;
      if (p.flags & F_SUSAM) pr += 280;
      if (p.flags & F_SPECIAL) pr += 120;
      if (p.flags & F_BADGE) pr += 60;
      p.prio = pr + ((p.h + this.labelRot * 7919) % 97) * 1.2;
      cand.push(p);
    }
    cand.sort((a, b) => b.prio - a.prio);
    const placed: number[] = [];
    const h = Math.max(14, this.ctx.nickFontSize - 3) + 9;
    const W = this.G.W;
    for (const p of cand) {
      const w = p.pill.width + 6;
      const x0 = clamp(p.x - w / 2, 4, W - w - 4);
      const y0 = p.y + 2;
      let ok = true;
      for (let i = 0; i < placed.length; i += 4)
        if (x0 < (placed[i + 2] as number) && x0 + w > (placed[i] as number) && y0 < (placed[i + 3] as number) && y0 + h > (placed[i + 1] as number)) {
          ok = false;
          break;
        }
      p.labelOn = ok;
      if (ok) placed.push(x0, y0, x0 + w, y0 + h);
    }
  }

  // ------------------------------------------------------------ efektler

  private pos(k?: string): { x: number; y: number } {
    const p = k ? this.people.get(k) : undefined;
    if (p) return { x: p.root.x, y: p.root.y - 40 * p.root.scale.y };
    return { x: this.G.counter.x + this.G.counter.w / 2, y: this.G.counter.y - 30 };
  }

  effect(e: Effect): void {
    if (!this.prod || this.dead) return;
    const P = this.ctx.particles;
    const C = this.ctx.common;
    const low = this.ctx.quality() === 'low';
    const n = (x: number) => (low ? Math.ceil(x / 2) : x);
    const G = this.G;
    const p = this.pos(e.k);
    const top = G.vert ? 660 : 250;
    switch (e.name) {
      case 'simitGoal': {
        const id = String(e.data?.id ?? '');
        const v = this.upViews.get(id);
        const at = this.decoAt(id);
        if (v) {
          v.visible = true;
          gsap.fromTo(v, { alpha: 0 }, { alpha: 1, duration: 0.6 });
        }
        if (id === 'goz2') this.brick.visible = false;
        P.burst(C.confetti, at.x, at.y, n(34), { speed: 300, wobble: 40, drag: 0.8, tints: CONFETTI });
        P.burst(C.star, at.x, at.y, n(14), { speed: 200, g: 60, tints: [0xffe066, 0xffffff] });
        this.popText(G.W / 2, top, e.data?.name ? `YENİ: ${upper(String(e.data.name))}` : 'FIRIN TAM KADRO!', 0xffe066, 0.6, 0.2);
        this.snd.play('chime');
        break;
      }
      case 'simitDagit': {
        const pr = Number(e.data?.pr ?? 0);
        const count = Number(e.data?.n ?? 4);
        const tex = (this.prod[pr] ?? this.prod[0])?.baked as Texture;
        const x0 = G.out.x + 30;
        const y0 = G.out.y - 10;
        const m = Math.min(low ? 3 : 6, count);
        for (let i = 0; i < m && P.free > 30; i++) {
          const dir = i % 2 ? 1 : -1;
          P.spawn(tex, x0, y0, { vx: dir * (90 + i * 35) - 20, vy: -300 - i * 18, g: 760, life: 1.1, scale: 0.9, spin: dir * 5, fade: false });
        }
        this.snd.play('pop');
        this.popText(G.out.x + 60, y0 - 40, `+${count} ${upper(PRODUCT_NAMES[pr] ?? 'Simit')}`, 0xfff1c9, 0.4);
        break;
      }
      case 'simitMilestone':
        P.burst(C.confetti, G.board.x + G.board.w / 2, G.board.y, n(40), { speed: 320, wobble: 40, drag: 0.8, tints: CONFETTI });
        P.burst(C.star, G.board.x + G.board.w / 2, G.board.y, n(14), { speed: 220, g: 60, tints: [0xffe066, 0xffffff] });
        this.popText(G.W / 2, top, `${Number(e.data?.total ?? 0)} ÜRÜN DAĞITILDI!`, 0xffe066, 0.6);
        this.snd.play('chime');
        break;
      case 'simitSusam': {
        const x = G.shape.x + 60;
        for (let i = 0; i < n(22) && P.free > 30; i++)
          P.spawn(C.spark, x + (Math.random() - 0.5) * 120, G.shape.y - 120, { vy: 60 + Math.random() * 40, vx: (Math.random() - 0.5) * 40, g: 200, life: 0.9, scale: 0.18, tint: 0xfff1c9, additive: true });
        this.popText(p.x, p.y - 40, 'SUSAM SERPİLDİ +2', 0xfff1c9, 0.5);
        this.snd.play('sizzle');
        break;
      }
      case 'simitSicak':
        P.burst(C.spark, G.out.x + 20, G.out.y - 10, n(26), { speed: 240, g: 20, drag: 1.4, additive: true, tints: [0xffb347, 0xfff1c9] });
        this.popText(G.out.x + 60, G.out.y - 60, 'SICAK TEPSİ!', 0xffb347, 0.55);
        this.snd.play('ding');
        break;
      case 'simitOzel':
        P.burst(C.star, p.x, p.y, n(24), { speed: 200, g: 60, tints: [0xf2b630, 0xfff1c9] });
        this.popText(p.x, p.y - 50, 'ALTIN ÖNLÜK!', 0xffe066, 0.55);
        this.snd.play('chime');
        break;
      case 'simitSenlik':
        P.burst(C.confetti, G.W / 2, G.wallTop + 40, n(44), { speed: 330, wobble: 50, drag: 0.7, tints: CONFETTI });
        this.popText(G.W / 2, top, 'FIRIN ŞENLİĞİ!', 0xffb3cc, 0.8);
        this.snd.play('chime');
        break;
      case 'simitUsta':
      case 'lead':
        P.burst(C.star, p.x, p.y, n(28), { speed: 230, g: 70, tints: [0xffd700, 0xfff59d] });
        if (e.name === 'simitUsta') this.popText(p.x, p.y - 70, 'USTA SİMİTÇİ!', 0xffe066, 0.65);
        this.snd.play('chime');
        break;
      case 'simitRozet':
        P.burst(C.spark, p.x, p.y, n(14), { speed: 110, g: 0, drag: 2, additive: true, tints: [0xf2b630, 0xfff1c9] });
        this.popText(p.x, p.y - 46, 'FIRIN ROZETİ!', 0xf2b630, 0.5);
        break;
      case 'simitCay':
        P.burst(C.heart, p.x + 14, p.y, n(4), { speed: 70, g: -30, life: 1.2, scale: 0.6 });
        this.snd.play('clink');
        break;
      case 'simitHatirla':
        P.burst(C.heart, p.x, p.y, n(8), { speed: 110, g: -40, life: 1.3, scale: 0.8 });
        break;
      case 'share':
        P.burst(C.spark, G.W - 40, G.guests.y - 20, n(24), { speed: 220, g: 20, drag: 1.4, additive: true, tints: [0xfff59d, 0x9be7ff, 0xffffff] });
        this.popText(G.W - 150, G.guests.y - 60, 'MİSAFİR MÜŞTERİLER!', 0x9be7ff, 0.5);
        break;
      case 'combo': {
        const key = e.k ?? '_';
        let cc = this.comboByKey.get(key);
        const freshC = !cc;
        if (!cc) {
          if (this.fx.children.length > 30) break;
          cc = this.popPool.get();
          this.comboByKey.set(key, cc);
          this.fx.addChild(cc);
        }
        const c2 = cc;
        const big = c2.children[0] as BitmapText;
        const small = c2.children[1] as BitmapText;
        const rep = Number(e.data?.repeat ?? 1);
        big.text = `x${rep}`;
        big.tint = [0xffffff, 0xff8fb1, 0x8bd3ff, 0xffd740, 0xea80fc, 0xffd700][e.tier ?? 1] ?? 0xffffff;
        small.text = e.n ? `COMBO · ${e.n}` : 'COMBO';
        const y = Math.max(this.ctx.layout.safe.y0 + 230, p.y - 34);
        gsap.killTweensOf(c2);
        gsap.killTweensOf(c2.scale);
        c2.position.set(clamp(p.x, 70, this.ctx.layout.safe.x1 - 50), y);
        c2.alpha = 1;
        const s0 = Math.min(1.6, 0.9 + rep * 0.06);
        c2.scale.set(freshC ? 0.2 : s0 * 1.5);
        gsap.to(c2.scale, { x: s0, y: s0, duration: 0.35, ease: 'back.out(3)' });
        gsap.to(c2, {
          y: y - 40,
          alpha: 0,
          duration: 0.5,
          delay: 1.6,
          ease: 'power2.in',
          onComplete: () => {
            this.comboByKey.delete(key);
            this.popPool.release(c2);
          },
        });
        break;
      }
      case 'gift': {
        const tier = e.tier ?? 1;
        P.burst(tier >= 3 ? C.star : C.heart, p.x, p.y, n(4 + tier * 4), { speed: 110 + tier * 30, g: -10, scale: 0.8, tints: tier >= 3 ? [0xffd700, 0xffffff] : undefined });
        break;
      }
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
    c.position.set(clamp(x, half, L.width - half), Math.max(L.safe.y0 + 60, y));
    c.alpha = 1;
    c.scale.set(0.1);
    this.fx.addChild(c);
    gsap.to(c.scale, { x: scale, y: scale, duration: 0.3, delay, ease: 'back.out(2.5)' });
    gsap.to(c, { y: c.y - 40, alpha: 0, duration: 0.5, delay: delay + 1.8, ease: 'power1.in', onComplete: () => this.popPool.release(c) });
  }

  destroy(): void {
    this.dead = true;
    this.comboByKey.clear();
    for (const c of [...this.fx.children]) if (c instanceof Container && c.children.length === 2) this.popPool.release(c);
    for (const v of this.upViews.values()) gsap.killTweensOf(v);
    this.people.clear();
    this.snd.destroy();
    if (typeof window !== 'undefined') delete (window as unknown as Record<string, unknown>).__simitci;
    this.container.destroy({ children: true });
  }
}
