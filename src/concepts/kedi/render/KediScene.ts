import { BitmapText, Container, NineSliceSprite, Sprite, Texture } from 'pixi.js';
import gsap from 'gsap';
import type { Effect, Snapshot, StageChar } from '../../../shared/protocol.js';
import type { ConceptScene, SceneContext } from '../../../../web/overlay/src/sceneApi.js';
import { Pool } from '../../../../web/overlay/src/pool.js';
import { FONT_SMALL, FONT_UI } from '../../../../web/overlay/src/textures.js';
import { BREEDS, COLLARS, F_ASK_BREED, F_BELL, F_GLOW, F_RIBBON, F_YUMAK, hashKey, type KediCat, type KediSceneState } from '../shared.js';
import { HEAD, loadKediTextures, type CatSet, type KediTextures } from './cats.js';
import { makeBackground, makeProps, parkPerches, streetGeom, type Background, type Geom, type Perch, type PropTex } from './background.js';
import { KediSounds } from './sounds.js';

/**
 * Kedi Sokağı sahnesi. Her izleyici bir sokak kedisi; kediler kendi hâllerinde yaşar (ucuz durum makinesi):
 * yürür, oturur, yalanır, gerinir, kıvrılıp uyur, mama yer, pusuya yatıp sıçrar, birbirini kovalar,
 * duvara / pencere önüne / çay ocağı tezgâhına zıplar, mırlar (kalpler). Enerjisi dolan "zoomies" atar.
 * - Beğeni = mama: beğeni hızı arttıkça yiyen/oynayan kedi artar; kişinin beğenisi kendi kedisini besler.
 * - Kalp yağmuru = MAMA YAĞMURU: taneler yağar, bütün kediler koşar, kuyruklar havada, mutlu zıplama.
 * - Topluluk hedefleri sokağa kalıcı süs ekler (kutlamayla). K1 yumak · K2 kedi evi · K3 çan/cins · K4 park · K5 reis.
 * Performans: havuzlu nesneler, kare başına bellek ayırma yok, ≤ 60 kedi, nickler BitmapText, parçacık bütçeli.
 */

type St =
  | 'walk'
  | 'sit'
  | 'groom'
  | 'sleep'
  | 'eat'
  | 'play'
  | 'stretch'
  | 'zoom'
  | 'chase'
  | 'toPerch'
  | 'hop'
  | 'perch'
  | 'feast'
  | 'yarn'
  | 'reis'
  | 'park'
  | 'duel'
  | 'spat';
type Mode = 'free' | 'reis' | 'park' | 'feast' | 'duel' | 'yarn';

const RANK_TINT = [0xffffff, 0xd9f5d0, 0xbfe6ff, 0xffd89a, 0xffe066];
const WALK_SPEED = 42;
const RUN_SPEED = 250;
/** kişisel alan: tokluk 1, ölçek 1'deki yarım gövde genişliği (px) */
const BODY_R = 27;
/** şeritler arası y farkı bu katsayıyla "uzak" sayılır (derinlik: arka şerit kediyi kısmen örter, bu doğal) */
const LANE_SQUASH = 1.2;
/** yakın karşılaşma (fısss! + pıt!) süresi; sonunda iki kedi ayrı yönlere sıçrar */
const SPAT_DUR = 1.15;
const FUR_TINTS = [0xfff6e8, 0xe9dcc6, 0xd9c9ad, 0xffffff];
const DUST_TINTS = [0xe8dcc6, 0xd9c9ad, 0xfff6e8];
/** etiket aday kaydırmaları: [dx birimi, dy birimi] çiftleri */
const TAG_SLOTS = [0, 0, 0, 1, -1, 0, 1, 0, -1, 1, 1, 1];

interface CatView {
  key: string;
  root: Container;
  sk: Container;
  shadow: Sprite;
  glow: Sprite;
  ring: Sprite;
  body: Sprite;
  collar: Sprite;
  bell: Sprite;
  ribbon: Sprite;
  crown: Sprite;
  prop: Sprite;
  bubble: Container;
  tag: Container;
  pill: NineSliceSprite;
  label: BitmapText;
  breed: number;
  level: number;
  collarIdx: number;
  flags: number;
  sc: StageChar | null;
  guest: boolean;
  seen: number;
  x: number;
  y: number;
  /** zemindeki şerit y'si */
  laneY: number;
  /** kedinin "mahallesi": dolaşma merkezi (anahtardan, ekrana eşit yayılır) */
  homeX: number;
  tx: number;
  face: 1 | -1;
  st: St;
  stT: number;
  animT: number;
  fidget: number;
  fidgetF: number;
  pi: number;
  perch: Perch | null;
  hx0: number;
  hy0: number;
  hx1: number;
  hy1: number;
  hT: number;
  hDur: number;
  hNext: St;
  chase: CatView | null;
  mode: Mode;
  happyT: number;
  lastE: number;
  heartT: number;
  scale: number;
  pitch: number;
  set: CatSet;
  frame: number;
  lastNick: string;
  lastTint: number;
  lastPill: number;
  labelOn: boolean;
  shownT: number;
  hiddenT: number;
  prio: number;
  isLead: boolean;
  hash: number;
  /** ev şeridi (y) — evler sokağa eşit dağıtılır (assignHomes) */
  homeLane: number;
  homeSet: boolean;
  /** kişisel alan yarıçapı (ölçek × tokluk), her kare */
  rad: number;
  crowded: boolean;
  crowdT: number;
  spatWith: CatView | null;
  spatRole: 0 | 1;
  spatPhase: number;
  spatCd: number;
  /** nick etiketi kaydırması (çakışmada kademeli yerleşim) */
  tagOx: number;
  tagOy: number;
  tagTx: number;
  tagTy: number;
}

const byHash = (a: CatView, b: CatView) => a.hash - b.hash;

const GUEST = (k: string): StageChar => ({ k, n: '', p: 'm', r: '', ri: 0, e: 0.5, f: false, s: false, t: null, b: 0 });

const darken = (c: number, k: number) => (Math.round(((c >> 16) & 255) * k) << 16) | (Math.round(((c >> 8) & 255) * k) << 8) | Math.round((c & 255) * k);

export class KediScene implements ConceptScene {
  readonly id = 'kedi';
  readonly container = new Container();
  private ctx!: SceneContext;
  private tex!: KediTextures;
  private props!: PropTex;
  private bg!: Background;
  private G!: Geom;
  private snd!: KediSounds;
  private readonly world = new Container();
  private readonly labels = new Container();
  private readonly fx = new Container();
  private readonly chars = new Map<string, CatView>();
  private readonly list: CatView[] = [];
  private pool!: Pool<CatView>;
  private readonly popPool: Pool<Container>;
  private readonly comboByKey = new Map<string, Container>();
  private readonly perchBusy: (CatView | null)[] = [];
  private readonly parkBusy: (CatView | null)[] = [];
  private parkPts: { x: number; y: number }[] = [];
  private parkSprite!: Sprite;
  private parkY = 0;
  private parkOn = false;
  private parkTag!: { c: Container; pill: NineSliceSprite; t: BitmapText; last: string };
  private leadTag!: Container;
  private readonly upgradeSprites = new Map<string, Container>();
  private readonly unlocked = new Set<string>();
  private readonly houseViews: { c: Container; s: Sprite; t: BitmapText; flag: Sprite; last: string; tex: number }[] = [];
  private lastHouseSig = '';
  private lastSnap: Snapshot | null = null;
  private st: KediSceneState | null = null;
  private seenTick = 0;
  private leadKey: string | null = null;
  private rainOn = false;
  private kibbleAcc = 0;
  private ambientAcc = 0;
  private readonly catByKey = new Map<string, KediCat>();
  private readonly cullBuf: CatView[] = [];
  private readonly rectBuf: number[] = [];
  private lastCullAt = 0;
  private duelOn = false;
  private meowAcc = 0;
  private readonly sepBuf: CatView[] = [];
  private readonly homeBuf: CatView[] = [];
  private rosterDirty = true;
  private spatActive = 0;
  private spatGap = 0;
  private talkPool!: Pool<Container>;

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
    this.G = streetGeom(ctx.layout);
    this.tex = await loadKediTextures(ctx.app);
    this.props = makeProps(ctx.app, ctx.layout.orientation === 'vertical');
    this.bg = await makeBackground(ctx.app, ctx.layout, this.G, ctx.common.soft);
    this.snd = new KediSounds(ctx.audio);
    this.world.sortableChildren = true;
    this.container.addChild(this.bg.container, this.world, this.labels, this.fx, this.bg.front);
    for (let i = 0; i < this.G.perches.length; i++) this.perchBusy.push(null);

    // K4 parkı (alttan kayar)
    this.parkSprite = new Sprite(this.props.bigPark);
    this.parkSprite.visible = false;
    this.parkPts = parkPerches(this.props.bigPark.width);
    for (let i = 0; i < this.parkPts.length; i++) this.parkBusy.push(null);
    this.parkY = this.G.H + 260;
    this.world.addChild(this.parkSprite);
    this.parkTag = this.makeTag(0xffe066);
    this.parkTag.c.visible = false;

    // reis etiketi
    this.leadTag = new Container();
    const lp = new NineSliceSprite({ texture: ctx.common.pill, leftWidth: 15, rightWidth: 15, topHeight: 15, bottomHeight: 15 });
    lp.tint = 0x5a3300;
    lp.height = 24;
    const lt = new BitmapText({ text: 'SOKAĞIN REİSİ', style: { fontFamily: FONT_SMALL, fontSize: 15 } });
    lt.tint = 0xffe066;
    lt.anchor.set(0.5);
    lp.width = lt.width + 22;
    lp.position.set(-lp.width / 2, -12);
    this.leadTag.addChild(lp, lt);
    this.leadTag.visible = false;
    this.fx.addChild(this.leadTag);

    this.pool = new Pool<CatView>(
      () => this.makeCat(),
      (c) => {
        c.root.visible = false;
        c.root.removeFromParent();
        c.tag.removeFromParent();
        if (c.st === 'spat') this.spatActive = Math.max(0, this.spatActive - 1);
        c.st = 'walk';
        c.sc = null;
        c.chase = null;
        c.spatWith = null;
        if (c.pi >= 0) this.freePerch(c);
        this.rosterDirty = true;
      },
    );
    // konuşma baloncukları ("fısss!", "pıt!") — havuzlu
    this.talkPool = new Pool<Container>(
      () => {
        const c = new Container();
        const pill = new NineSliceSprite({ texture: ctx.common.pill, leftWidth: 15, rightWidth: 15, topHeight: 15, bottomHeight: 15 });
        pill.tint = 0xfffaf0;
        pill.height = 30;
        const tail = new Sprite(ctx.common.dot);
        tail.anchor.set(0.5);
        tail.tint = 0xfffaf0;
        tail.scale.set(0.5);
        const t = new BitmapText({ text: '', style: { fontFamily: FONT_UI, fontSize: 20 } });
        t.anchor.set(0.5);
        t.tint = 0x8a3a2b;
        c.addChild(pill, tail, t);
        return c;
      },
      (c) => {
        gsap.killTweensOf(c);
        gsap.killTweensOf(c.scale);
        c.removeFromParent();
      },
    );
  }

  private makeTag(tint: number): { c: Container; pill: NineSliceSprite; t: BitmapText; last: string } {
    const c = new Container();
    const pill = new NineSliceSprite({ texture: this.ctx.common.pill, leftWidth: 15, rightWidth: 15, topHeight: 15, bottomHeight: 15 });
    pill.tint = 0x2a1a12;
    pill.alpha = 0.82;
    pill.height = 26;
    const t = new BitmapText({ text: '', style: { fontFamily: FONT_SMALL, fontSize: 16 } });
    t.anchor.set(0.5);
    t.tint = tint;
    c.addChild(pill, t);
    this.labels.addChild(c);
    return { c, pill, t, last: '\u0000' };
  }

  private setTag(tag: { pill: NineSliceSprite; t: BitmapText; last: string }, text: string): void {
    if (tag.last === text) return;
    tag.last = text;
    tag.t.text = text;
    tag.pill.width = tag.t.width + 22;
    tag.pill.position.set(-tag.pill.width / 2, -13);
  }

  private makeCat(): CatView {
    const T = this.tex;
    const C = this.ctx.common;
    const sp = (t: Texture, ax = 0.5, ay = 0.5) => {
      const s = new Sprite(t);
      s.anchor.set(ax, ay);
      return s;
    };
    const root = new Container();
    const sk = new Container();
    const shadow = sp(T.shadow);
    const ring = sp(C.ring);
    ring.scale.set(0.8, 0.7);
    const glow = sp(T.glow);
    glow.blendMode = 'add';
    glow.y = -30;
    const body = new Sprite(T.cat[0]?.sit[0] ?? Texture.WHITE);
    const collar = sp(T.collar);
    const bell = sp(T.bell);
    const ribbon = sp(T.ribbon);
    ribbon.scale.set(0.75);
    const crown = sp(T.crown);
    const prop = sp(T.bowl);
    // K3: cins seçimi baloncuğu ("cins sarman yaz")
    const bubble = new Container();
    const bp = new NineSliceSprite({ texture: C.pill, leftWidth: 15, rightWidth: 15, topHeight: 15, bottomHeight: 15 });
    bp.tint = 0xfff6e8;
    bp.height = 22;
    const bt = new BitmapText({ text: '"cins sarman" yaz', style: { fontFamily: FONT_SMALL, fontSize: 13 } });
    bt.tint = 0x8a5a3b;
    bt.anchor.set(0.5);
    bp.width = bt.width + 18;
    bp.position.set(-bp.width / 2, -11);
    bubble.addChild(bp, bt);
    bubble.visible = false;
    sk.addChild(body, collar, ribbon, bell, crown);
    root.addChild(shadow, ring, glow, prop, sk, bubble);
    const tag = new Container();
    const pill = new NineSliceSprite({ texture: C.pill, leftWidth: 15, rightWidth: 15, topHeight: 15, bottomHeight: 15 });
    pill.alpha = 0.86;
    pill.height = this.ctx.nickFontSize + 6;
    const label = new BitmapText({ text: '', style: { fontFamily: this.ctx.fonts.nick, fontSize: this.ctx.nickFontSize } });
    label.anchor.set(0.5, 0);
    label.y = 2;
    tag.addChild(pill, label);
    return {
      key: '',
      root,
      sk,
      shadow,
      glow,
      ring,
      body,
      collar,
      bell,
      ribbon,
      crown,
      prop,
      bubble,
      tag,
      pill,
      label,
      breed: 0,
      level: 1,
      collarIdx: 0,
      flags: 0,
      sc: null,
      guest: false,
      seen: 0,
      x: 0,
      y: 0,
      laneY: 0,
      homeX: 0,
      tx: 0,
      face: 1,
      st: 'walk',
      stT: 0,
      animT: 0,
      fidget: 3,
      fidgetF: 0,
      pi: -1,
      perch: null,
      hx0: 0,
      hy0: 0,
      hx1: 0,
      hy1: 0,
      hT: 0,
      hDur: 1,
      hNext: 'sit',
      chase: null,
      mode: 'free',
      happyT: 0,
      lastE: 0,
      heartT: 0,
      scale: 1,
      pitch: 1,
      set: 'sit',
      frame: 0,
      lastNick: '\u0000',
      lastTint: -1,
      lastPill: -1,
      labelOn: true,
      shownT: 0,
      hiddenT: 0,
      prio: 0,
      isLead: false,
      hash: 0,
      homeLane: 0,
      homeSet: false,
      rad: BODY_R,
      crowded: false,
      crowdT: 0,
      spatWith: null,
      spatRole: 0,
      spatPhase: 0,
      spatCd: 0,
      tagOx: 0,
      tagOy: 0,
      tagTx: 0,
      tagTy: 0,
    };
  }

  // ------------------------------------------------------------ yaşam döngüsü

  private acquire(sc: StageChar): CatView {
    let c = this.chars.get(sc.k);
    if (!c) {
      c = this.pool.get();
      c.key = sc.k;
      c.guest = sc.k.startsWith('guest:');
      const h = hashKey(sc.k);
      const G = this.G;
      c.hash = h;
      c.homeSet = false;
      c.crowdT = 0;
      c.spatCd = 3;
      c.spatWith = null;
      c.tagOx = 0;
      c.tagOy = 0;
      c.tagTx = 0;
      c.tagTy = 0;
      this.rosterDirty = true;
      c.laneY = G.lanes[h % G.lanes.length] as number;
      c.homeLane = c.laneY;
      // sokağa yandan girer
      const left = (h >>> 4) % 2 === 0;
      c.x = left ? -40 : G.W + 40;
      c.y = c.laneY;
      c.tx = G.xMin + (((h >>> 8) % 1000) / 1000) * (G.xMax - G.xMin);
      c.face = left ? 1 : -1;
      c.homeX = c.tx;
      c.st = 'walk';
      c.stT = 30;
      c.animT = (h % 100) / 37;
      c.fidget = 2 + (h % 50) / 10;
      c.pitch = (c.guest ? 1.35 : 0.85) + ((h >>> 12) % 100) / 300;
      c.lastE = sc.e;
      c.mode = 'free';
      c.pi = -1;
      c.perch = null;
      c.happyT = 0;
      c.lastNick = '\u0000';
      c.lastTint = -1;
      c.lastPill = -1;
      c.labelOn = true;
      c.shownT = 0;
      c.hiddenT = 0;
      c.tag.alpha = 0;
      c.root.visible = true;
      c.root.alpha = 1;
      if (c.guest) {
        c.breed = h % BREEDS.length;
        c.level = 1;
        c.collarIdx = (h >>> 3) % COLLARS.length;
      }
      this.world.addChild(c.root);
      this.labels.addChild(c.tag);
      this.chars.set(sc.k, c);
      if (this.meowAcc <= 0 && this.chars.size > 1) {
        this.snd.play('miyav', c.pitch, 700);
        this.meowAcc = 1.2;
      }
    }
    c.sc = sc;
    c.seen = this.seenTick;
    return c;
  }

  private rebuild(s: Snapshot, st: KediSceneState): void {
    this.seenTick++;
    this.leadKey = s.lead?.k ?? null;
    this.catByKey.clear();
    for (const t of st.cats) this.catByKey.set(t[0], t);
    this.list.length = 0;
    this.duelOn = !!s.duel && s.duel.phase === 'running';
    for (const sc of s.stage) {
      const c = this.acquire(sc);
      const kc = this.catByKey.get(sc.k);
      if (kc) {
        if (kc[1] !== c.breed && c.seen > 0 && this.list.length >= 0) c.breed = kc[1];
        c.level = kc[2];
        c.collarIdx = kc[3];
        c.flags = kc[4];
      } else if (!c.guest) {
        const h = hashKey(sc.k);
        c.breed = h % BREEDS.length;
        c.collarIdx = (h >>> 3) % COLLARS.length;
      }
      c.isLead = sc.k === this.leadKey;
      // kişisel beğeni → enerjisi artar → kendi kedisi mama yer
      if (sc.e > c.lastE + 0.02 && c.mode === 'free' && (c.st === 'sit' || c.st === 'walk' || c.st === 'groom')) this.feed(c);
      c.lastE = sc.e;
      this.list.push(c);
    }
    for (const g of st.guests) {
      const c = this.acquire(GUEST(`guest:${g.id}`));
      c.flags = F_GLOW;
      this.list.push(c);
    }
    for (const [k, c] of this.chars)
      if (c.seen !== this.seenTick) {
        this.pool.release(c);
        this.chars.delete(k);
      }
    if (this.rosterDirty) this.assignHomes();
    // mod seçimi
    const parkActive = !!st.park && st.park.until > s.now;
    for (const c of this.list) {
      const sc = c.sc as StageChar;
      let m: Mode = 'free';
      if (c.isLead && !c.guest) m = 'reis';
      else if (parkActive) m = 'park';
      else if (st.rain) m = 'feast';
      else if (this.duelOn && sc.t !== null) m = 'duel';
      else if (c.flags & F_YUMAK) m = 'yarn';
      if (m !== c.mode) this.setMode(c, m);
    }
    this.syncUpgrades(st);
    this.syncHouses(st);
    this.cullLabels(this.lastCullAt > 0 ? Math.max(0, Math.min(0.5, (s.now - this.lastCullAt) / 1000)) : 0.1);
    this.lastCullAt = s.now;
  }

  private setMode(c: CatView, m: Mode): void {
    c.mode = m;
    if (c.pi >= 0 && m !== 'free') this.leavePerch(c, 'walk');
    switch (m) {
      case 'reis':
        this.go(c, 'walk', 30);
        c.tx = this.G.front.x;
        break;
      case 'park':
        this.go(c, 'walk', 30);
        break;
      case 'feast':
        this.pickSpot(c, (this.G.feast.x0 + this.G.feast.x1) / 2, (this.G.feast.x1 - this.G.feast.x0) / 2, this.G.feast.x0, this.G.feast.x1, true);
        this.go(c, 'zoom', 8);
        break;
      case 'duel':
      case 'yarn':
        this.go(c, m, 1e9);
        break;
      default:
        this.go(c, 'sit', 1 + Math.random() * 2);
    }
  }

  private go(c: CatView, st: St, t: number): void {
    if (c.st === 'spat' && st !== 'spat') {
      this.spatActive = Math.max(0, this.spatActive - 1);
      c.spatWith = null;
      c.sk.x = 0;
    }
    c.st = st;
    c.stT = t;
    c.animT = 0;
  }

  private feed(c: CatView): void {
    if (c.pi >= 0) return;
    this.go(c, 'eat', 2.2 + Math.random());
    this.snd.play('crunch', 1, 260);
    if (c.heartT <= 0) {
      c.heartT = 1.2;
      this.ctx.particles.spawn(this.tex.heart, c.x + c.face * 10, c.y - 40 * c.scale, {
        vy: -40,
        vx: (Math.random() - 0.5) * 20,
        life: 1.1,
        scale: 0.9,
        scaleEnd: 0.6,
        wobble: 16,
      });
    }
  }

  // ------------------------------------------------------------ tünekler

  private perchOk(p: Perch): boolean {
    return !p.needs || this.unlocked.has(p.needs);
  }

  private takePerch(c: CatView): boolean {
    const G = this.G;
    const n = G.perches.length;
    const start = Math.floor(Math.random() * n);
    for (let i = 0; i < n; i++) {
      const j = (start + i) % n;
      const p = G.perches[j] as Perch;
      if (this.perchBusy[j] || !this.perchOk(p)) continue;
      this.perchBusy[j] = c;
      c.pi = j;
      c.perch = p;
      c.tx = p.x - 30 * Math.sign(p.x - c.x || 1);
      this.go(c, 'toPerch', 12);
      return true;
    }
    return false;
  }

  private freePerch(c: CatView): void {
    if (c.pi >= 0 && this.perchBusy[c.pi] === c) this.perchBusy[c.pi] = null;
    c.pi = -1;
    c.perch = null;
  }

  private hop(c: CatView, x1: number, y1: number, next: St): void {
    c.hx0 = c.x;
    c.hy0 = c.y;
    c.hx1 = x1;
    c.hy1 = y1;
    c.hT = 0;
    c.hDur = 0.45 + Math.min(0.4, Math.hypot(x1 - c.x, y1 - c.y) / 500);
    c.hNext = next;
    c.face = x1 >= c.x ? 1 : -1;
    this.go(c, 'hop', 5);
  }

  private leavePerch(c: CatView, next: St): void {
    const y = this.G.lanes[0] as number;
    const x = c.x + (Math.random() - 0.5) * 60;
    this.freePerch(c);
    c.laneY = y;
    this.hop(c, x, y, next);
  }

  // ------------------------------------------------------------ karar

  private think(c: CatView): void {
    const sc = c.sc as StageChar;
    const st = this.st;
    const A = st?.appetite ?? 0;
    const e = sc.e;
    const G = this.G;
    if (sc.s && Math.random() < 0.6) {
      // enerji dolu → zoomies ya da duvara büyük zıplayış
      if (Math.random() < 0.5 || !this.takePerch(c)) {
        // karşı yarıda rastgele bir nokta (hep en uca gitmesin: kediler kenarlara yığılmasın)
        const mid = (G.xMin + G.xMax) / 2;
        c.tx = c.x < mid ? mid + Math.random() * (G.xMax - mid) : G.xMin + Math.random() * (mid - G.xMin);
        this.go(c, 'zoom', 4);
      }
      return;
    }
    // kalabalıkta oturup kalma: boş bir yere yürü (kişisel alan)
    if (c.crowdT > 0.3) {
      c.crowdT = 0;
      if (this.relocate(c)) return;
    }
    const wSleep = (e < 0.12 ? 2.2 : 0.4) * (1 - A * 0.8) + (c.guest ? 0 : 0.2);
    const wSit = 2;
    const wGroom = 1.3;
    const wWalk = 2.4;
    const wEat = 0.5 + A * 4;
    const wPlay = 0.5 + A * 2.4 + e + (c.guest ? 2 : 0);
    const wStretch = 0.5;
    const wPerch = c.guest ? 0 : 1.4;
    const wChase = 0.25 + A * 0.8 + (c.guest ? 1 : 0);
    const wZoom = 0.15 + A * 0.4;
    const sum = wSleep + wSit + wGroom + wWalk + wEat + wPlay + wStretch + wPerch + wChase + wZoom;
    let r = Math.random() * sum;
    if ((r -= wSleep) < 0) {
      this.go(c, 'sleep', 8 + Math.random() * 10);
      return;
    }
    if ((r -= wSit) < 0) {
      this.go(c, 'sit', 3 + Math.random() * 4);
      return;
    }
    if ((r -= wGroom) < 0) {
      this.go(c, 'groom', 2.5 + Math.random() * 2.5);
      return;
    }
    if ((r -= wWalk) < 0) {
      this.pickSpot(c, c.homeX, 150, G.xMin, G.xMax, Math.random() < 0.35);
      this.go(c, 'walk', 20);
      return;
    }
    if ((r -= wEat) < 0) {
      this.go(c, 'eat', 2.5 + Math.random() * 3);
      return;
    }
    if ((r -= wPlay) < 0) {
      this.go(c, 'play', 1.75);
      return;
    }
    if ((r -= wStretch) < 0) {
      this.go(c, 'stretch', 1.6);
      return;
    }
    if ((r -= wPerch) < 0) {
      if (this.takePerch(c)) return;
      this.go(c, 'sit', 3);
      return;
    }
    if ((r -= wChase) < 0) {
      const other = this.list[Math.floor(Math.random() * this.list.length)];
      if (other && other !== c && other.pi < 0 && other.mode === 'free' && (other.st === 'sit' || other.st === 'walk' || other.st === 'groom')) {
        c.chase = other;
        this.go(c, 'chase', 2.6);
        other.tx = Math.max(G.xMin, Math.min(G.xMax, other.x + (other.x >= c.x ? 1 : -1) * 260));
        this.go(other, 'zoom', 2.6);
        return;
      }
      this.go(c, 'play', 1.75);
      return;
    }
    {
      // sınırı aşan koşu ters yöne döner (kenarda kümelenme olmasın)
      const d = (Math.random() < 0.5 ? -1 : 1) * 300;
      const t = c.x + d;
      c.tx = t < G.xMin || t > G.xMax ? Math.max(G.xMin, Math.min(G.xMax, c.x - d)) : t;
    }
    this.go(c, 'zoom', 2.5);
  }

  /** hedefe yürü/koş; vardıysa true */
  private move(c: CatView, tx: number, ty: number, speed: number, dt: number): boolean {
    const dx = tx - c.x;
    const step = speed * dt;
    if (Math.abs(dx) > 2) c.face = dx > 0 ? 1 : -1;
    if (Math.abs(dx) <= step) c.x = tx;
    else c.x += Math.sign(dx) * step;
    c.y += (ty - c.y) * Math.min(1, dt * 3);
    return Math.abs(tx - c.x) < 1 && Math.abs(ty - c.y) < 3;
  }

  // ------------------------------------------------------------ kare

  update(s: Snapshot, dtMs: number, now: number): void {
    const st = s.scene as KediSceneState | null;
    if (!st || st.v !== 1 || !Array.isArray(st.cats)) return;
    this.st = st;
    const dt = Math.min(0.1, dtMs / 1000);
    const q = this.ctx.quality();
    const low = q === 'low';
    this.snd.apply(s.audio);
    this.bg.update(now, !low);
    if (s !== this.lastSnap) {
      this.lastSnap = s;
      this.rebuild(s, st);
    }
    this.meowAcc -= dt;
    this.updatePark(st, s, dt, now);
    this.separate(dt, low);
    for (const c of this.list) this.step(c, dt, now, low);
    this.updateLead(now);
    this.updateRain(st, dt, low);
    this.ambient(dt, now, low);
  }

  private step(c: CatView, dt: number, now: number, low: boolean): void {
    const G = this.G;
    const sc = c.sc as StageChar;
    c.stT -= dt;
    c.animT += dt;
    c.heartT -= dt;
    c.happyT = Math.max(0, c.happyT - dt);
    let set: CatSet = 'sit';
    let f = 0;
    let lift = 0;
    switch (c.st) {
      case 'walk': {
        const arrived = this.move(
          c,
          c.tx,
          c.laneY,
          c.mode === 'reis' ? WALK_SPEED * 2.4 : c.mode === 'park' ? WALK_SPEED * 3 : WALK_SPEED * (c.guest ? 1.4 : 1),
          dt,
        );
        set = 'walk';
        f = Math.floor(c.animT * 9) % 6;
        if (arrived || c.stT <= 0) {
          if (c.mode === 'reis') this.go(c, 'reis', 1e9);
          else if (c.mode === 'park') this.parkArrive(c);
          else this.think(c);
        }
        if (c.mode === 'reis') {
          c.tx = G.front.x;
          c.laneY = G.front.y;
        }
        break;
      }
      case 'zoom':
      case 'chase':
      case 'feast': {
        let tx = c.tx;
        if (c.st === 'chase' && c.chase?.sc) tx = c.chase.x - c.face * 24;
        const arrived = c.st === 'feast' ? true : this.move(c, tx, c.laneY, c.st === 'chase' ? RUN_SPEED * 0.9 : RUN_SPEED, dt);
        if (c.st === 'feast') {
          set = 'eat';
          f = Math.floor(c.animT * 3.2) % 2;
          lift = Math.abs(Math.sin(c.animT * 7)) * 5;
          c.y += (c.laneY - c.y) * Math.min(1, dt * 3);
          if (Math.random() < dt * 0.6) {
            c.face = c.face === 1 ? -1 : 1;
            if (Math.random() < 0.3) this.go(c, 'zoom', 1.5), (c.tx = Math.max(G.feast.x0, Math.min(G.feast.x1, c.x + (Math.random() - 0.5) * 200)));
          }
        } else {
          set = 'zoom';
          f = Math.floor(c.animT * 14) % 4;
          if (!low && Math.random() < dt * 6)
            this.ctx.particles.spawn(this.ctx.common.dot, c.x - c.face * 26 * c.scale, c.y - 3, {
              vx: -c.face * 30,
              vy: -14,
              life: 0.45,
              scale: 0.6,
              scaleEnd: 1.4,
              tint: 0xd9c9ad,
              alpha: 0.6,
            });
        }
        if (c.st !== 'feast' && (arrived || c.stT <= 0)) {
          if (c.mode === 'feast') this.go(c, 'feast', 1e9);
          else if (c.st === 'chase') {
            c.chase = null;
            this.go(c, 'play', 1.75);
          } else this.think(c);
        }
        break;
      }
      case 'sit':
      case 'reis': {
        set = 'sit';
        f = this.fidget(c, dt);
        if (c.st === 'reis') {
          this.move(c, G.front.x, G.front.y, WALK_SPEED * 2, dt);
          c.face = 1;
          if (!low && c.heartT <= 0) {
            c.heartT = 0.4;
            this.ctx.particles.spawn(this.ctx.common.spark, c.x + (Math.random() - 0.5) * 40, c.y - 70 * c.scale, {
              vy: -30,
              life: 1,
              scale: 0.5,
              scaleEnd: 0,
              tint: 0xffd54f,
              additive: true,
            });
          }
        } else {
          c.y += (c.laneY - c.y) * Math.min(1, dt * 3);
          // mırlama: enerjisi yüksek kedi kalp çıkarır
          if (sc.e > 0.55 && c.heartT <= 0 && Math.random() < dt * 0.5) {
            c.heartT = 2.5;
            this.ctx.particles.spawn(this.tex.heart, c.x + c.face * 6, c.y - 58 * c.scale, {
              vy: -30,
              vx: c.face * 8,
              life: 1.4,
              scale: 0.7,
              scaleEnd: 0.4,
              wobble: 14,
            });
            if (Math.random() < 0.15) this.snd.play('purr', 1, 3000);
          }
          if (c.stT <= 0) this.think(c);
        }
        break;
      }
      case 'groom':
        set = 'groom';
        f = [0, 1, 0, 1, 2][Math.floor(c.animT * 2.4) % 5] as number;
        if (c.stT <= 0) this.think(c);
        break;
      case 'sleep':
        set = 'sleep';
        f = Math.floor(c.animT * 0.7) % 2;
        if (!low && Math.random() < dt * 0.4)
          this.ctx.particles.spawn(this.tex.zzz, c.x + c.face * 12, c.y - 26 * c.scale, {
            vy: -18,
            vx: c.face * 6,
            life: 2,
            scale: 0.6,
            scaleEnd: 1.1,
            wobble: 10,
            tint: 0xbfe6ff,
          });
        if (c.stT <= 0) this.go(c, 'stretch', 1.6);
        break;
      case 'eat':
        set = 'eat';
        f = Math.floor(c.animT * 3) % 2;
        if (c.stT <= 0) this.think(c);
        break;
      case 'stretch':
        set = 'stretch';
        if (c.stT <= 0) this.think(c);
        break;
      case 'play':
      case 'yarn':
      case 'duel': {
        // pusu (kıpır kıpır) → sıçrama → konma döngüsü
        const T = c.st === 'yarn' ? 1.3 : 1.75;
        const t = c.animT % T;
        const crouch = T - 0.75;
        if (c.st === 'duel') {
          const mid = G.W / 2;
          const side = sc.t === 0 ? -1 : 1;
          const home = mid + side * (G.W * 0.12 + ((hashKey(c.key) % 100) / 100) * G.W * 0.3);
          if (t < 0.02) c.tx = home;
          c.face = side === -1 ? 1 : -1;
          c.x += (c.tx - c.x) * Math.min(1, dt * 2);
        }
        if (t < crouch) {
          set = 'pounce';
          f = 0;
          c.sk.x = Math.sin(now / 45) * 1.2; // popo sallama
        } else if (t < crouch + 0.35) {
          set = 'pounce';
          f = 1;
          c.sk.x = 0;
          const k = (t - crouch) / 0.35;
          lift = Math.sin(k * Math.PI) * 22;
          if (c.st !== 'yarn') c.x += c.face * 140 * dt;
        } else {
          set = 'pounce';
          f = 2;
        }
        c.x = Math.max(G.xMin, Math.min(G.xMax, c.x));
        c.y += (c.laneY - c.y) * Math.min(1, dt * 3);
        if (c.st === 'play' && c.stT <= 0) {
          c.sk.x = 0;
          this.think(c);
        }
        break;
      }
      case 'spat': {
        // yakın karşılaşma: biri kabarır + "fısss!", öbürü pusu → "pıt!" pati → ikisi ayrı yönlere sıçrar
        const o = c.spatWith?.sc ? c.spatWith : null;
        const t = c.animT;
        if (o) c.face = o.x >= c.x ? 1 : -1;
        c.y += (c.laneY - c.y) * Math.min(1, dt * 3);
        if (c.spatRole === 0) {
          set = 'sit';
          f = 0;
        } else {
          set = 'pounce';
          f = t < 0.4 ? 0 : t < 0.62 ? 1 : 2;
          c.sk.x = f === 0 ? Math.sin(now / 45) * 1.2 : 0;
          if (f === 1) lift = Math.sin(((t - 0.4) / 0.22) * Math.PI) * 6;
          if (c.spatPhase === 0 && t >= 0.48) {
            c.spatPhase = 1;
            this.swat(c, o, low);
          }
        }
        if (t >= SPAT_DUR || c.stT <= 0) this.hopApart(c, o);
        break;
      }
      case 'toPerch': {
        const p = c.perch;
        if (!p) {
          this.think(c);
          break;
        }
        const arrived = this.move(c, c.tx, Math.max(c.laneY, G.lanes[0] as number), WALK_SPEED * 2.2, dt);
        set = 'walk';
        f = Math.floor(c.animT * 12) % 6;
        if (arrived || c.stT <= 0) this.hop(c, p.x, p.y, 'perch');
        break;
      }
      case 'hop': {
        c.hT += dt;
        const k = Math.min(1, c.hT / c.hDur);
        const h = 30 + Math.abs(c.hy1 - c.hy0) * 0.35;
        c.x = c.hx0 + (c.hx1 - c.hx0) * k;
        c.y = c.hy0 + (c.hy1 - c.hy0) * k;
        lift = Math.sin(k * Math.PI) * h;
        set = k < 0.85 ? 'jump' : 'pounce';
        f = k < 0.85 ? 0 : 2;
        if (k >= 1) {
          if (c.hNext === 'perch') this.go(c, 'perch', 6 + Math.random() * 10);
          else if (c.mode === 'park') this.go(c, 'park', 3 + Math.random() * 4);
          else if (c.mode !== 'free') this.setMode(c, c.mode);
          else this.think(c);
          c.fidgetF = Math.floor(Math.random() * 3);
        }
        break;
      }
      case 'perch': {
        const p = c.perch;
        if (p) {
          c.x = p.x;
          c.y = p.y;
        }
        // tünekte: otur / yalan / uyu
        const v = c.fidgetF;
        if (v === 2 && p?.kind !== 'counter') {
          set = 'sleep';
          f = Math.floor(c.animT * 0.7) % 2;
        } else if (v === 1) {
          set = 'groom';
          f = [0, 1, 0, 1, 2][Math.floor(c.animT * 2.4) % 5] as number;
        } else {
          set = 'sit';
          f = this.fidget(c, dt);
        }
        if (c.stT <= 0) this.leavePerch(c, 'walk');
        break;
      }
      case 'park': {
        // parkta: tünekte otur ya da etrafta oyna
        const pi = this.parkBusy.indexOf(c);
        if (pi >= 0) {
          const pp = this.parkPts[pi] as { x: number; y: number };
          c.x = this.parkSprite.x + pp.x;
          c.y = this.parkSprite.y + pp.y;
          set = c.animT % 4 < 2.6 ? 'sit' : 'groom';
          f = set === 'sit' ? this.fidget(c, dt) : Math.floor(c.animT * 2.4) % 3;
        } else {
          const T = 1.6;
          const t = c.animT % T;
          set = 'pounce';
          f = t < 0.9 ? 0 : t < 1.25 ? 1 : 2;
          if (f === 1) {
            lift = Math.sin(((t - 0.9) / 0.35) * Math.PI) * 26;
            c.x += c.face * 120 * dt;
          }
          if (t > T - 0.05 && Math.random() < 0.5) c.face = c.face === 1 ? -1 : 1;
          c.x = Math.max(G.xMin, Math.min(G.xMax, c.x));
        }
        break;
      }
    }
    if (c.mode === 'free' && c.st !== 'hop' && c.st !== 'perch' && c.pi < 0 && c.st !== 'toPerch') c.y += (c.laneY - c.y) * Math.min(1, dt * 2);
    if (c.happyT > 0) lift += Math.abs(Math.sin(c.happyT * 9)) * 12;
    this.pose(c, sc, set, f, lift, now, low);
  }

  // ------------------------------------------------------------ kişisel alan

  /** evleri sokağa eşit dağıt: anahtar özetine göre sıralı, x eşit aralıklı; x-komşuları farklı şeritte */
  private assignHomes(): void {
    this.rosterDirty = false;
    const B = this.homeBuf;
    B.length = 0;
    for (const c of this.list) if (!c.guest) B.push(c);
    B.sort(byHash);
    const G = this.G;
    const L = G.lanes.length;
    let stride = 1;
    for (let s = Math.floor(L / 2); s > 1; s--)
      if (gcd(s, L) === 1) {
        stride = s;
        break;
      }
    const n = B.length;
    const x0 = G.xMin + 24;
    const span = G.xMax - 24 - x0;
    for (let i = 0; i < n; i++) {
      const c = B[i] as CatView;
      c.homeX = x0 + ((i + 0.5) / Math.max(1, n)) * span;
      c.homeLane = G.lanes[(i * stride) % L] as number;
      if (!c.homeSet) {
        c.homeSet = true;
        if (c.mode === 'free' && c.st === 'walk') {
          c.tx = c.homeX;
          c.laneY = c.homeLane;
        }
      }
    }
  }

  /** zeminde duruyor mu (itişme/kişisel alan buna uygulanır) */
  private ground(c: CatView): boolean {
    if (c.pi >= 0 || c.mode === 'park') return false;
    const s = c.st;
    // yürüyen/koşan kedi aradan geçer (itilmez; hedefi zaten boş bir yer) — itişme duran kediler arasında
    return s !== 'walk' && s !== 'hop' && s !== 'perch' && s !== 'toPerch' && s !== 'zoom' && s !== 'chase';
  }

  /**
   * Yumuşak itişme: aynı/komşu şeritte gövdeleri (ölçek × tokluk) çakışan kediler yatayda ayrılır.
   * Uzun süre sıkışan dinlenen kedi boş yere yürür; çok yakın düşen iki serbest kedi bazen "fısss! pıt!" yapar.
   * Kare başına bellek ayırma yok (ön bellekli dizi), O(n²/2) ≤ 1770 çift.
   */
  private separate(dt: number, low: boolean): void {
    const B = this.sepBuf;
    B.length = 0;
    let sumD = 0;
    for (const c of this.list) {
      c.spatCd -= dt;
      c.crowded = false;
      if (!this.ground(c)) continue;
      const fx = 1 + (c.level - 1) * 0.065;
      const long = c.set === 'walk' || c.set === 'eat' || c.set === 'stretch' || c.set === 'pounce' ? 1.12 : 1;
      c.rad = BODY_R * c.scale * fx * long;
      sumD += 2 * c.rad;
      B.push(c);
    }
    // kalabalıkta kişisel alan orantılı küçülür (sokak sığmazsa herkes sürekli itişmesin)
    const G0 = this.G;
    const cap = 0.55 * G0.lanes.length * (G0.xMax - G0.xMin);
    const dens = sumD > cap ? Math.max(0.6, cap / sumD) : 1;
    if (dens < 1) for (const c of B) c.rad *= dens;
    this.spatGap -= dt;
    const k = Math.min(1, dt * 5);
    const G = this.G;
    const maxSpat = low ? 2 : 6;
    for (let i = 0; i < B.length; i++) {
      const a = B[i] as CatView;
      for (let j = i + 1; j < B.length; j++) {
        const b = B[j] as CatView;
        const need = a.rad + b.rad;
        const dy = (b.y - a.y) * LANE_SQUASH;
        if (dy >= need || dy <= -need) continue;
        const dx = b.x - a.x;
        if (dx >= need || dx <= -need) continue;
        const d2 = dx * dx + dy * dy;
        if (d2 >= need * need) continue;
        const over = need - Math.sqrt(d2);
        if (over > need * 0.3) {
          a.crowded = true;
          b.crowded = true;
        }
        const fa = a.st === 'reis' || a.st === 'spat';
        const fb = b.st === 'reis' || b.st === 'spat';
        if (fa && fb) continue;
        const sx = dx > 0.5 ? 1 : dx < -0.5 ? -1 : a.hash < b.hash ? 1 : -1;
        const wa = fa ? 0 : fb ? 1 : 0.5;
        const push = over * k;
        a.x -= sx * push * wa;
        b.x += sx * push * (1 - wa);
        if (
          over > need * 0.45 &&
          this.spatActive < maxSpat &&
          this.spatGap <= 0 &&
          a.spatCd <= 0 &&
          b.spatCd <= 0 &&
          a.mode === 'free' &&
          b.mode === 'free' &&
          SPAT_OK.has(a.st) &&
          SPAT_OK.has(b.st) &&
          Math.random() < dt * 2.5
        )
          this.startSpat(a, b);
      }
    }
    for (const c of B) {
      if (c.x < G.xMin) c.x = G.xMin;
      else if (c.x > G.xMax) c.x = G.xMax;
      c.crowdT = c.crowded ? c.crowdT + dt : Math.max(0, c.crowdT - dt * 2);
      // dinlenirken uzun süre sıkışan kedi kalkıp boş yere yürür
      if (c.crowdT > 1.4 && c.mode === 'free' && RESTING.has(c.st)) {
        c.crowdT = 0;
        this.relocate(c);
      }
    }
  }

  /**
   * Boş bir yer seç: birkaç aday (x, şerit) içinden diğer kedilere (gittikleri yer dahil) en uzak olanı.
   * Dağıtılmış ev şeridi ilk aday; yeterince boşsa erken biter.
   */
  /** sıkışan kedi: şimdiki yerinden belirgin biçimde daha boş bir yer varsa oraya yürür */
  private relocate(c: CatView): boolean {
    const G = this.G;
    const here = this.clearance(c, c.x, c.y);
    const tx0 = c.tx;
    const ly0 = c.laneY;
    const best = this.pickSpot(c, c.homeX, 170, G.xMin, G.xMax, true);
    if (best > here + c.rad * 0.5) {
      this.go(c, 'walk', 20);
      return true;
    }
    c.tx = tx0;
    c.laneY = ly0;
    return false;
  }

  /** (x, y) noktasında diğer kedilere kalan boşluk (negatif = çakışma) */
  private clearance(c: CatView, x: number, y: number): number {
    let near = 1e9;
    for (const o of this.list) {
      if (o === c || o.pi >= 0 || o.mode === 'park') continue;
      const heading = o.st === 'walk' || o.st === 'zoom';
      const ddx = (heading ? o.tx : o.x) - x;
      const ddy = ((heading ? o.laneY : o.y) - y) * LANE_SQUASH;
      const dd = Math.sqrt(ddx * ddx + ddy * ddy) - (o.rad || BODY_R);
      if (dd < near) near = dd;
    }
    return near;
  }

  private pickSpot(c: CatView, cx: number, range: number, x0: number, x1: number, laneFree: boolean): number {
    const G = this.G;
    let bestX = c.x;
    let bestY = c.laneY;
    let best = -1e9;
    const r = c.rad || BODY_R;
    for (let k = 0; k < 8; k++) {
      const x = Math.max(x0, Math.min(x1, cx + (Math.random() * 2 - 1) * range));
      const ly = k === 0 ? c.homeLane || c.laneY : laneFree && k >= 3 ? (G.lanes[Math.floor(Math.random() * G.lanes.length)] as number) : c.laneY;
      const near = this.clearance(c, x, ly);
      if (near > best) {
        best = near;
        bestX = x;
        bestY = ly;
      }
      if (near > r * 2.4) break;
    }
    c.tx = bestX;
    c.laneY = bestY;
    return best;
  }

  private startSpat(a: CatView, b: CatView): void {
    const hisser = Math.random() < 0.5 ? a : b;
    const swatter = hisser === a ? b : a;
    for (let i = 0; i < 2; i++) {
      const c = i === 0 ? a : b;
      this.go(c, 'spat', SPAT_DUR + 0.4);
      this.spatActive++;
      c.spatPhase = 0;
      c.spatCd = 14 + Math.random() * 10;
      c.crowdT = 0;
    }
    a.spatWith = b;
    b.spatWith = a;
    hisser.spatRole = 0;
    swatter.spatRole = 1;
    this.spatGap = 0.6;
    this.talk(hisser.x, hisser.y - 74 * hisser.scale, 'fısss!', 0x8a3a2b, 1);
    this.snd.play('hiss', hisser.pitch, 500);
  }

  /** pati darbesi: "pıt!" + küçük toz/tüy bulutu (zararsız, çizgi film) */
  private swat(c: CatView, o: CatView | null, low: boolean): void {
    const mx = o ? (c.x + o.x) / 2 : c.x + c.face * 24;
    const my = (o ? (c.y + o.y) / 2 : c.y) - 22 * c.scale;
    const P = this.ctx.particles;
    P.burst(this.ctx.common.soft, mx, my, low ? 3 : 6, { speed: 70, g: -10, life: 0.55, scale: 0.08, scaleEnd: 2.2, drag: 2, tints: DUST_TINTS });
    if (!low) P.burst(this.ctx.common.dot, mx, my, 6, { speed: 110, g: 120, life: 0.6, scale: 0.45, scaleEnd: 0.35, tints: FUR_TINTS });
    P.burst(this.tex.paw, mx, my - 6, 1, { speed: 20, g: -20, life: 0.6, scale: 0.8 });
    this.talk(mx + c.face * 8, my + 8, 'pıt!', 0x3f6fb0, 0.8);
    this.snd.play('swat', 1, 250);
  }

  /** karşılaşma sonu: ikisi zıt yönlere sıçrar; pati atan komşu şeride geçer */
  private hopApart(c: CatView, o: CatView | null): void {
    const G = this.G;
    const dir = o ? (c.x > o.x ? 1 : c.x < o.x ? -1 : c.hash < o.hash ? 1 : -1) : -c.face;
    let ly = c.laneY;
    if (c.spatRole === 1) {
      let li = 0;
      let bd = 1e9;
      for (let i = 0; i < G.lanes.length; i++) {
        const dd = Math.abs((G.lanes[i] as number) - c.laneY);
        if (dd < bd) {
          bd = dd;
          li = i;
        }
      }
      const step = li === 0 ? 1 : li === G.lanes.length - 1 ? -1 : Math.random() < 0.5 ? -1 : 1;
      ly = G.lanes[li + step] as number;
    }
    let x = c.x + dir * (44 + c.rad);
    if (x < G.xMin || x > G.xMax) x = Math.max(G.xMin, Math.min(G.xMax, c.x - dir * (44 + c.rad)));
    c.laneY = ly;
    c.sk.x = 0;
    this.hop(c, x, ly, 'sit');
  }

  /** küçük konuşma baloncuğu (havuzlu) */
  private talk(x: number, y: number, text: string, tint: number, scale: number): void {
    if (this.fx.children.length > 24) return;
    const c = this.talkPool.get();
    const pill = c.children[0] as NineSliceSprite;
    const tail = c.children[1] as Sprite;
    const t = c.children[2] as BitmapText;
    t.text = text;
    t.tint = tint;
    pill.width = t.width + 22;
    pill.position.set(-pill.width / 2, -15);
    tail.position.set(-pill.width * 0.18, 16);
    c.position.set(x, y);
    c.alpha = 1;
    c.scale.set(0.2);
    c.rotation = (Math.random() - 0.5) * 0.2;
    this.fx.addChild(c);
    gsap.to(c.scale, { x: scale, y: scale, duration: 0.25, ease: 'back.out(3)' });
    gsap.to(c, { y: y - 14, alpha: 0, duration: 0.3, delay: 0.75, ease: 'power1.in', onComplete: () => this.talkPool.release(c) });
  }


  /** oturan kedi: ara sıra kuyruk kıpırdatır / göz kırpar */
  private fidget(c: CatView, dt: number): number {
    c.fidget -= dt;
    if (c.fidget <= 0) {
      c.fidgetF = c.fidgetF ? 0 : Math.random() < 0.5 ? 1 : 2;
      c.fidget = c.fidgetF ? 0.35 + Math.random() * 0.4 : 1.5 + Math.random() * 3;
    }
    return c.fidgetF % 3;
  }

  private parkArrive(c: CatView): void {
    const i = this.parkBusy.indexOf(null);
    if (i >= 0 && Math.random() < 0.6) {
      this.parkBusy[i] = c;
      const pp = this.parkPts[i] as { x: number; y: number };
      this.hop(c, this.parkSprite.x + pp.x, this.parkY + pp.y, 'park');
      c.hNext = 'park';
    } else this.go(c, 'park', 1e9);
  }

  private pose(c: CatView, sc: StageChar, set: CatSet, f: number, lift: number, now: number, low: boolean): void {
    const G = this.G;
    c.set = set;
    c.frame = f;
    const tx = this.tex.cat[c.breed]?.[set]?.[f];
    if (tx) c.body.texture = tx;
    // derinlik ölçeği
    const l0 = G.lanes[0] as number;
    const l1 = G.lanes[G.lanes.length - 1] as number;
    const d = Math.max(0, Math.min(1, (c.y - l0) / (l1 - l0)));
    let sc0 = G.laneScale[0] + (G.laneScale[1] - G.laneScale[0]) * d;
    if (c.y < l0 - 20) sc0 = G.laneScale[0] * 0.9; // duvar / pencere
    if (c.guest) sc0 *= 0.62;
    if (c.st === 'reis' || (c.isLead && c.mode === 'reis')) sc0 *= 1.4;
    c.scale = sc0;
    c.root.position.set(c.x, c.y);
    c.root.scale.set(sc0);
    c.root.zIndex = c.y + (c.st === 'hop' ? 40 : 0);
    // tokluk: gövde tombullaşır
    const lv = c.level - 1;
    const fx = 1 + lv * 0.065;
    const fy = 1 + lv * 0.035;
    if (c.st === 'spat' && c.spatRole === 0) {
      // kabarmış tüyler: gövde şişer, hafif titrer
      const k = Math.min(1, c.animT / 0.15);
      c.sk.scale.set(c.face * fx * (1 + 0.1 * k), fy * (1 + 0.16 * k));
      c.sk.x = Math.sin(now / 22) * 1.3 * k;
      if (!low && Math.random() < 0.25)
        this.ctx.particles.spawn(this.ctx.common.dot, c.x - c.face * 14 * c.scale + (Math.random() - 0.5) * 20, c.y - (34 + Math.random() * 24) * c.scale, {
          vy: -24,
          vx: (Math.random() - 0.5) * 30,
          life: 0.45,
          scale: 0.35,
          scaleEnd: 0.1,
          tint: FUR_TINTS[Math.floor(Math.random() * 4)] as number,
          alpha: 0.85,
        });
    } else c.sk.scale.set(c.face * fx, fy);
    c.sk.y = -lift;
    c.shadow.scale.set(fx * (1 - Math.min(0.5, lift / 80)), 1);
    c.shadow.alpha = 1 - Math.min(0.6, lift / 60);
    c.shadow.visible = c.st !== 'perch' || !low;
    // aksesuarlar kafa noktasından
    const hd = HEAD[set][f];
    if (hd) {
      const cs = Math.cos(hd.rot);
      const sn = Math.sin(hd.rot);
      const nx = hd.x + (-0.5 * cs - 16 * sn);
      const ny = hd.y + (-0.5 * sn + 16 * cs);
      c.collar.position.set(nx, ny);
      c.collar.rotation = hd.rot;
      c.collar.tint = COLLARS[c.collarIdx] ?? 0xe8504a;
      c.collar.visible = !c.guest;
      const bell = (c.flags & F_BELL) !== 0;
      c.bell.visible = bell;
      if (bell) c.bell.position.set(nx + 1 * cs - 2.5 * sn, ny + 1 * sn + 2.5 * cs);
      const rib = (c.flags & F_RIBBON) !== 0 && !c.guest;
      c.ribbon.visible = rib;
      if (rib) {
        c.ribbon.position.set(nx - 9 * cs, ny - 9 * sn - 1);
        c.ribbon.tint = 0x8bd3ff;
        c.ribbon.rotation = hd.rot - 0.2;
      }
      c.crown.visible = c.isLead && !c.guest;
      if (c.crown.visible) {
        c.crown.position.set(hd.x + 2 * cs + 17 * sn, hd.y + 2 * sn - 17 * cs - Math.abs(Math.sin(now / 300)) * 1.5);
        c.crown.rotation = hd.rot - 0.12;
      }
    }
    // yumak / mama kabı
    if (c.st === 'yarn') {
      c.prop.visible = true;
      c.prop.texture = this.tex.yarn;
      c.prop.tint = COLLARS[(c.collarIdx + 2) % COLLARS.length] ?? 0xff8fb1;
      const t = c.animT % 1.3;
      c.prop.position.set(c.face * (30 + Math.sin(t * 4.8) * 10), -8 - (t > 0.55 && t < 0.9 ? Math.sin(((t - 0.55) / 0.35) * Math.PI) * 10 : 0));
      c.prop.rotation += c.face * 0.15;
      c.prop.scale.set(c.face, 1);
    } else if (set === 'eat' && c.st !== 'perch') {
      c.prop.visible = true;
      c.prop.texture = this.tex.bowl;
      c.prop.tint = 0xffffff;
      c.prop.rotation = 0;
      c.prop.scale.set(1);
      c.prop.position.set(c.face * 26 * fx, -1);
    } else c.prop.visible = false;
    // parıltı (paylaşım), K3 baloncuğu, düello halkası
    const glowing = (c.flags & F_GLOW) !== 0 && !low;
    c.glow.visible = glowing || (c.isLead && !low);
    if (c.glow.visible) {
      c.glow.tint = c.isLead ? 0xffd54f : 0x9be7ff;
      c.glow.alpha = 0.55 + Math.sin(now / 130) * 0.3;
      c.glow.y = -30 - lift;
    }
    c.bubble.visible = (c.flags & F_ASK_BREED) !== 0;
    if (c.bubble.visible) {
      c.bubble.position.set(0, -92 - lift - Math.abs(Math.sin(now / 280)) * 3);
      c.bubble.scale.set(1 / Math.max(0.7, c.scale));
    }
    const duel = this.duelOn && sc.t !== null && this.lastSnap?.duel;
    c.ring.visible = !!duel;
    if (duel && this.lastSnap?.duel) c.ring.tint = Number.parseInt(this.lastSnap.duel.colors[sc.t as 0 | 1].slice(1), 16) || 0xffffff;

    // nick etiketi (tasma renginde)
    const showTag = !c.guest && sc.n !== '';
    const ta = c.tag.alpha + ((c.labelOn && showTag ? 1 : 0) - c.tag.alpha) * 0.25;
    c.tag.alpha = ta;
    c.tag.visible = ta > 0.03;
    if (c.tag.visible) {
      c.tagOx += (c.tagTx - c.tagOx) * 0.2;
      c.tagOy += (c.tagTy - c.tagOy) * 0.2;
      const ts = Math.max(0.8, Math.min(1.1, c.scale));
      // ekran kenarında etiket kırpılmasın
      const hw = (c.pill.width * ts) / 2 + 4;
      c.tag.position.set(Math.max(hw, Math.min(G.W - hw, c.x + c.tagOx)), c.y + 6 * c.scale + c.tagOy);
      c.tag.scale.set(ts);
      if (c.lastNick !== sc.n) {
        c.lastNick = sc.n;
        c.label.text = sc.n;
        c.pill.width = c.label.width + 16;
        c.pill.position.set(-c.pill.width / 2, 0);
      }
      const pt = c.isLead ? 0x5a3300 : darken(COLLARS[c.collarIdx] ?? 0x3b2a20, 0.55);
      if (pt !== c.lastPill) {
        c.lastPill = pt;
        c.pill.tint = pt;
      }
      const tint = c.isLead ? 0xffe066 : (RANK_TINT[Math.min(sc.ri, RANK_TINT.length - 1)] as number);
      if (tint !== c.lastTint) {
        c.lastTint = tint;
        c.label.tint = tint;
      }
    }
  }

  /** etiket çakışma ayıklama (10 Hz): öncelikli açgözlü yerleşim, gizli kalanın önceliği zamanla artar */
  private cullLabels(dt: number): void {
    const cand = this.cullBuf;
    cand.length = 0;
    for (const c of this.list) {
      const sc = c.sc;
      if (!sc || c.guest) continue;
      if (c.labelOn) {
        c.shownT += dt;
        c.hiddenT = 0;
      } else {
        c.hiddenT += dt;
        c.shownT = 0;
      }
      let p = sc.ri * 300 + sc.e * 200 + c.hiddenT * 220 + (c.labelOn && c.shownT < 3.5 ? 900 : 0);
      if (c.isLead) p += 1e5;
      if (c.flags & (F_GLOW | F_YUMAK | F_ASK_BREED)) p += 2e4;
      c.prio = p;
      cand.push(c);
    }
    cand.sort((a, b) => b.prio - a.prio);
    const acc = this.rectBuf;
    let na = 0;
    for (const c of cand) {
      const s = Math.max(0.8, Math.min(1.1, c.scale));
      const w = (c.pill.width + 4) * s;
      const h = 26 * s;
      // aday yerleşimler: tam alt, bir sıra aşağı, sola/sağa kaydırılmış (etiketler kademelenir, okunur kalır)
      let ok = false;
      let x0 = 0;
      let y0 = 0;
      for (let k = 0; k < TAG_SLOTS.length; k += 2) {
        const ox = (TAG_SLOTS[k] as number) * w * 0.42;
        const oy = (TAG_SLOTS[k + 1] as number) * 22 * s;
        x0 = Math.max(4, Math.min(this.G.W - 4 - w, c.x + ox - w / 2));
        y0 = c.y + 6 * c.scale + oy;
        let free = true;
        for (let i = 0; i < na * 4; i += 4) {
          if (x0 < (acc[i + 2] as number) && x0 + w > (acc[i] as number) && y0 < (acc[i + 3] as number) && y0 + h > (acc[i + 1] as number)) {
            free = false;
            break;
          }
        }
        if (free) {
          ok = true;
          c.tagTx = ox;
          c.tagTy = oy;
          break;
        }
      }
      c.labelOn = ok;
      if (ok) {
        acc[na * 4] = x0;
        acc[na * 4 + 1] = y0;
        acc[na * 4 + 2] = x0 + w;
        acc[na * 4 + 3] = y0 + h;
        na++;
      }
    }
  }

  private updateLead(now: number): void {
    const lead = this.leadKey ? this.chars.get(this.leadKey) : undefined;
    this.leadTag.visible = !!lead;
    if (lead) {
      this.leadTag.position.set(lead.x, lead.y - (96 * lead.scale + Math.abs(Math.sin(now / 300)) * 2));
      this.leadTag.scale.set(Math.max(0.9, lead.scale * 0.8));
    }
  }

  // ------------------------------------------------------------ park, süs, evler

  private updatePark(st: KediSceneState, s: Snapshot, dt: number, now: number): void {
    const active = !!st.park && st.park.until > s.now;
    const G = this.G;
    const targetY = active ? G.park.y : G.H + 260;
    this.parkOn = active;
    this.parkSprite.visible = active || this.parkY < G.H + 250;
    this.parkY += (targetY - this.parkY) * Math.min(1, dt * 3.5);
    this.parkSprite.position.set(G.park.cx, this.parkY);
    this.parkSprite.zIndex = this.parkY - 6;
    this.parkTag.c.visible = active;
    if (active && st.park) {
      const left = Math.max(0, Math.ceil((st.park.until - s.now) / 1000));
      this.setTag(this.parkTag, `KEDİ PARKI · ${st.park.n} · ${left} sn`);
      this.parkTag.c.position.set(G.park.cx, this.parkY - 236 + Math.sin(now / 400) * 2);
    }
    if (!active) for (let i = 0; i < this.parkBusy.length; i++) this.parkBusy[i] = null;
  }

  private placeUpgrade(id: string, pop: boolean): void {
    if (this.upgradeSprites.has(id)) return;
    const G = this.G;
    const P = this.props;
    const c = new Container();
    const add = (t: Texture, x: number, y: number, z?: number) => {
      const s = new Sprite(t);
      s.position.set(x, y);
      c.addChild(s);
      void z;
      return s;
    };
    let z = 0;
    const sp = G.spots[id];
    switch (id) {
      case 'su':
      case 'mama':
      case 'evler':
      case 'agac':
      case 'minder':
      case 'park':
        if (sp) {
          add(P[id], 0, 0);
          c.position.set(sp.x, sp.y);
          z = sp.y;
        }
        break;
      case 'sepet': {
        for (const p of G.perches) if (p.needs === 'sepet') add(P.sepet, p.x, p.y + 4);
        z = G.wall.top + 2;
        break;
      }
      case 'cicek': {
        for (const p of G.perches) if (p.kind === 'sill') add(P.cicek, p.x + 34, p.y + 2);
        add(P.cicek, G.wall.x0 + 40, G.wall.top + 3);
        add(P.cicek, G.wall.x1 - 40, G.wall.top + 3);
        z = G.wall.top - 40;
        break;
      }
      case 'fener': {
        add(P.fener, 0, G.houseBase - (G.H > G.W ? 210 : 150));
        z = -1000;
        break;
      }
      case 'mural': {
        add(P.mural, (G.wall.x0 + G.wall.x1) / 2, (G.wall.top + G.wall.base) / 2 + 4);
        z = G.wall.top - 1;
        break;
      }
    }
    // zıplanan noktalar üstte; zemin süsleri kedilerle derinlik sıralı
    c.zIndex = z;
    this.world.addChild(c);
    this.upgradeSprites.set(id, c);
    if (pop) {
      for (const ch of c.children) {
        const s0 = ch.scale.x;
        ch.scale.set(0.01);
        gsap.to(ch.scale, { x: s0, y: s0, duration: 0.7, ease: 'elastic.out(1, 0.45)' });
      }
    }
  }

  private syncUpgrades(st: KediSceneState): void {
    for (const id of st.upgrades) {
      if (this.unlocked.has(id)) continue;
      this.unlocked.add(id);
      this.placeUpgrade(id, false);
    }
  }

  private syncHouses(st: KediSceneState): void {
    let sig = '';
    for (const h of st.evler) sig += `${h.n}|${h.f};`;
    if (sig === this.lastHouseSig) return;
    this.lastHouseSig = sig;
    const G = this.G;
    const max = G.houses.max;
    const show = st.evler.slice(-max);
    while (this.houseViews.length < show.length) {
      const c = new Container();
      const s = new Sprite(this.props.houses[0] as Texture);
      const t = new BitmapText({ text: '', style: { fontFamily: FONT_SMALL, fontSize: 11 } });
      t.anchor.set(0.5);
      t.tint = 0x5a3a26;
      t.y = -49;
      const flag = new Sprite(this.ctx.common.star);
      flag.anchor.set(0.5);
      flag.scale.set(0.55);
      flag.position.set(20, -62);
      flag.tint = 0xffd54f;
      c.addChild(s, t, flag);
      this.world.addChild(c);
      this.houseViews.push({ c, s, t, flag, last: '', tex: 0 });
    }
    for (let i = 0; i < this.houseViews.length; i++) {
      const v = this.houseViews[i] as (typeof this.houseViews)[number];
      const h = show[i];
      v.c.visible = !!h;
      if (!h) continue;
      // ortadan dışa doğru sırala: en yenisi en önde-ortada
      v.c.position.set(G.houses.x0 + i * G.houses.step, G.houses.y);
      v.c.zIndex = G.houses.y - 2;
      v.c.scale.set(G.H > G.W ? 0.92 : 0.8);
      if (v.last !== h.n) {
        v.last = h.n;
        v.t.text = h.n;
        v.t.scale.set(Math.min(1, 36 / Math.max(1, v.t.width / v.t.scale.x)));
        v.tex = hashKey(h.n) % this.props.houses.length;
        v.s.texture = this.props.houses[v.tex] as Texture;
      }
      v.flag.visible = h.f === 1;
    }
  }

  // ------------------------------------------------------------ yağmur ve ortam

  private updateRain(st: KediSceneState, dt: number, low: boolean): void {
    this.rainOn = st.rain;
    if (!st.rain) return;
    const G = this.G;
    this.kibbleAcc += dt * (low ? 22 : 48);
    while (this.kibbleAcc >= 1) {
      this.kibbleAcc--;
      const x = G.feast.x0 - 40 + Math.random() * (G.feast.x1 - G.feast.x0 + 80);
      const y0 = G.houseBase - 120 - Math.random() * 180;
      const k = this.tex.kibble[Math.floor(Math.random() * 3)] as Texture;
      const ok = this.ctx.particles.spawn(k, x, y0, {
        vy: 120 + Math.random() * 80,
        vx: (Math.random() - 0.5) * 40,
        g: 520,
        life: 0.95 + Math.random() * 0.4,
        spin: (Math.random() - 0.5) * 8,
        scale: 2.1 + Math.random() * 0.8,
      });
      if (!ok) break;
    }
    if (Math.random() < dt * 3) this.snd.play('crunch', 1, 300);
  }

  private ambient(dt: number, now: number, low: boolean): void {
    if (low) return;
    const G = this.G;
    this.ambientAcc += dt;
    if (this.ambientAcc < 0.35) return;
    this.ambientAcc = 0;
    // çay buharı
    this.ctx.particles.spawn(this.ctx.common.soft, G.cay.x - (G.H > G.W ? 26 : 32), G.cay.y - (G.H > G.W ? 78 : 96), {
      vy: -22,
      vx: 4 + Math.sin(now / 900) * 6,
      life: 2.2,
      scale: 0.06,
      scaleEnd: 0.16,
      alpha: 0.35,
      wobble: 8,
    });
    // çınardan yaprak
    if (Math.random() < 0.12)
      this.ctx.particles.spawn(this.ctx.common.petal, 30 + Math.random() * 160, G.houseBase - 380 + Math.random() * 120, {
        vy: 30,
        vx: 20,
        g: 6,
        life: 6,
        spin: 2,
        wobble: 40,
        tint: Math.random() < 0.5 ? 0x8fbf5a : 0xf2b630,
        scale: 0.7,
      });
  }

  // ------------------------------------------------------------ efektler

  private pos(k?: string): { x: number; y: number; c?: CatView } {
    const c = k ? this.chars.get(k) : undefined;
    if (c) return { x: c.x, y: c.y - 50 * c.scale, c };
    return { x: this.G.front.x, y: this.G.front.y - 80 };
  }

  effect(e: Effect): void {
    const P = this.ctx.particles;
    const T = this.ctx.common;
    const low = this.ctx.quality() === 'low';
    const n = (x: number) => (low ? Math.ceil(x / 2) : x);
    const p = this.pos(e.k);
    const G = this.G;
    const confetti = [0xe8504a, 0xf2b630, 0x3fae6a, 0x3f8fd9, 0xa368d8, 0xff8fb1];
    switch (e.name) {
      case 'remember':
        P.burst(this.tex.paw, p.x, p.y, n(10), { speed: 120, g: -20, life: 1.4, tints: [0xffffff, 0xffd3dc], scale: 0.9 });
        this.popText(p.x, p.y - 40, 'SENİ HATIRLADI!', 0xffd3dc, 0.55);
        this.snd.play('miyav', p.c?.pitch ?? 1, 400);
        if (p.c) p.c.happyT = 1.2;
        break;
      case 'grow':
        P.burst(this.tex.heart, p.x, p.y, n(12), { speed: 140, g: -30, life: 1.3 });
        this.popText(p.x, p.y - 40, `TOKLUK ${Number(e.data?.level ?? 1)}/5`, 0xffd89a, 0.55);
        if (p.c) {
          const c = p.c;
          gsap.fromTo(c.root.scale, { x: c.scale * 1.25, y: c.scale * 0.8 }, { x: c.scale, y: c.scale, duration: 0.6, ease: 'elastic.out(1, 0.4)' });
        }
        this.snd.play('purr', 1, 1500);
        break;
      case 'yumak':
        P.burst(T.star, p.x, p.y, n(14), { speed: 150, g: 120, tints: [0xff8fb1, 0xffffff] });
        this.popText(p.x, p.y - 40, 'YUMAK!', 0xff8fb1, 0.65);
        this.snd.play('miyav', p.c?.pitch ?? 1, 300);
        break;
      case 'house': {
        const x = G.houses.x0 + Math.min(G.houses.max - 1, (this.st?.evler.length ?? 1) - 1) * G.houses.step;
        P.burst(T.confetti, x, G.houses.y - 40, n(36), { speed: 260, wobble: 40, drag: 0.8, tints: confetti });
        this.popText(x, G.houses.y - 80, 'KEDİ EVİ!', 0xffe066, 0.65);
        this.snd.play('pop');
        const v = this.houseViews[Math.min(G.houses.max - 1, (this.st?.evler.length ?? 1) - 1)];
        if (v) gsap.fromTo(v.c.scale, { x: 0.2, y: 0.2 }, { x: v.c.scale.x || 0.9, y: v.c.scale.y || 0.9, duration: 0.7, ease: 'elastic.out(1, 0.45)' });
        break;
      }
      case 'bell':
        P.burst(T.spark, p.x, p.y + 10, n(18), { speed: 120, g: 0, drag: 2, additive: true, tints: [0xffd54f, 0xfff1c9] });
        this.popText(p.x, p.y - 40, 'ALTIN ÇAN!', 0xffd54f, 0.6);
        this.snd.play('bell');
        break;
      case 'breed':
        P.burst(T.soft, p.x, p.y + 10, n(10), { speed: 90, g: -10, life: 0.8, scale: 0.12, scaleEnd: 0.3, tints: [0xffffff] });
        P.burst(T.star, p.x, p.y, n(16), { speed: 170, g: 80, tints: [0xffe066, 0xffffff] });
        this.popText(p.x, p.y - 44, String(e.data?.name ?? '').toLocaleUpperCase('tr'), 0xffe066, 0.65);
        this.snd.play('miyav', p.c?.pitch ?? 1, 200);
        break;
      case 'park':
        P.burst(T.confetti, G.park.cx, G.park.y - 120, n(60), { speed: 420, wobble: 50, drag: 0.8, tints: confetti });
        this.popText(G.park.cx, G.park.y - 260, 'KEDİ PARKI!', 0x9be7ff, 0.9);
        this.snd.play('pop');
        this.snd.play('miyav', 1.1, 100);
        break;
      case 'reis':
      case 'lead':
        P.burst(T.star, p.x, p.y, n(30), { speed: 230, g: 70, tints: [0xffd700, 0xfff59d] });
        if (!low) P.burst(T.spark, p.x, p.y, 16, { speed: 140, g: 0, drag: 2, additive: true, tints: [0xffd54f] });
        if (e.name === 'reis') this.popText(p.x, p.y - 60, 'SOKAĞIN REİSİ!', 0xffe066, 0.75);
        break;
      case 'ribbon':
        P.burst(T.heart, p.x, p.y, n(10), { speed: 120, g: -60, life: 1.3, scale: 0.7 });
        this.popText(p.x, p.y - 44, 'KURDELE!', 0x8bd3ff, 0.55);
        break;
      case 'share':
        P.burst(T.star, p.x, p.y, n(16), { speed: 120, g: -30, tints: [0x80d8ff, 0xffffff] });
        if (!low) P.burst(T.spark, p.x, p.y, 10, { speed: 80, g: -20, additive: true, tints: [0x80d8ff] });
        this.popText(p.x, p.y - 44, '+3 MİSAFİR YAVRU', 0x80d8ff, 0.55);
        break;
      case 'mamaRain':
        this.popText(G.front.x, G.houseBase - 120, 'MAMA YAĞMURU!', 0xffd89a, 1);
        for (const c of this.list) c.happyT = 0.8;
        this.snd.play('miyav', 1.15, 100);
        break;
      case 'upgrade': {
        const id = typeof e.data?.id === 'string' ? e.data.id : null;
        this.bg.celebrate();
        for (const c of this.list) c.happyT = 1.4;
        if (id) {
          this.unlocked.add(id);
          this.placeUpgrade(id, true);
          const sp = G.spots[id];
          const x = sp && sp.x ? sp.x : G.front.x;
          const y = sp && sp.y ? sp.y - 60 : G.houseBase - 60;
          P.burst(T.star, x, y, n(24), { speed: 220, g: 100, tints: [0xffe066, 0xffffff] });
          this.popText(Math.max(150, Math.min(G.W - 150, x)), y - 40, `YENİ SÜS: ${String(e.data?.name ?? '').toLocaleUpperCase('tr')}`, 0xffe066, 0.6);
        } else this.popText(G.front.x, G.houseBase - 100, 'SOKAK ŞENLİĞİ!', 0xffe066, 0.9);
        P.burst(T.confetti, 10, G.lanes[2] as number, n(45), {
          speed: 620,
          angle: -Math.PI / 3,
          spread: 0.6,
          g: 380,
          life: 2.6,
          drag: 0.9,
          wobble: 50,
          tints: confetti,
        });
        P.burst(T.confetti, G.W - 10, G.lanes[2] as number, n(45), {
          speed: 620,
          angle: (-2 * Math.PI) / 3,
          spread: 0.6,
          g: 380,
          life: 2.6,
          drag: 0.9,
          wobble: 50,
          tints: confetti,
        });
        this.snd.play('pop');
        break;
      }
      case 'combo': {
        const key = e.k ?? '_';
        let c = this.comboByKey.get(key);
        const fresh = !c;
        if (!c) {
          if (this.fx.children.length > 24) break;
          c = this.popPool.get();
          this.comboByKey.set(key, c);
          this.fx.addChild(c);
        }
        const cc = c;
        const big = cc.children[0] as BitmapText;
        const small = cc.children[1] as BitmapText;
        const rep = Number(e.data?.repeat ?? 1);
        big.text = `x${rep}`;
        big.tint = [0xffffff, 0xff8fb1, 0x8bd3ff, 0xffd740, 0xea80fc, 0xffd700][e.tier ?? 1] ?? 0xffffff;
        small.text = e.n ? `COMBO · ${e.n}` : 'COMBO';
        const y = p.y - 34;
        gsap.killTweensOf(cc);
        gsap.killTweensOf(cc.scale);
        cc.position.set(Math.max(this.ctx.layout.safe.x0 + 52, Math.min(this.ctx.layout.safe.x1 - 52, p.x)), y);
        cc.alpha = 1;
        const s0 = Math.min(1.6, 0.9 + rep * 0.06);
        cc.scale.set(fresh ? 0.2 : s0 * 1.5);
        gsap.to(cc.scale, { x: s0, y: s0, duration: 0.35, ease: 'back.out(3)' });
        gsap.to(cc, {
          y: y - 40,
          alpha: 0,
          duration: 0.5,
          delay: 1.6,
          ease: 'power2.in',
          onComplete: () => {
            this.comboByKey.delete(key);
            this.popPool.release(cc);
          },
        });
        break;
      }
      case 'gift': {
        const tier = e.tier ?? 1;
        P.burst(tier >= 3 ? T.star : this.tex.heart, p.x, p.y, n(4 + tier * 4), {
          speed: 110 + tier * 30,
          g: -10,
          scale: 0.8,
          tints: tier >= 3 ? [0xffd700, 0xffffff] : undefined,
        });
        break;
      }
    }
  }

  private popText(x: number, y: number, text: string, tint: number, scale: number): void {
    if (this.fx.children.length > 24) return;
    const c = this.popPool.get();
    const big = c.children[0] as BitmapText;
    const small = c.children[1] as BitmapText;
    big.text = text;
    big.tint = tint;
    small.text = '';
    const L = this.ctx.layout;
    const half = (big.width * scale) / 2 + 12;
    c.position.set(Math.max(L.safe.x0 + half, Math.min(L.safe.x1 - half, x)), Math.max(L.safe.y0 + 230, y));
    c.alpha = 1;
    c.scale.set(0.1);
    this.fx.addChild(c);
    gsap.to(c.scale, { x: scale, y: scale, duration: 0.3, ease: 'back.out(2.5)' });
    gsap.to(c, { y: c.y - 40, alpha: 0, duration: 0.5, delay: 1.1, ease: 'power1.in', onComplete: () => this.popPool.release(c) });
  }

  destroy(): void {
    this.comboByKey.clear();
    for (const c of [...this.fx.children]) if (c instanceof Container) this.popPool.release(c);
    this.chars.clear();
    this.snd.destroy();
    gsap.killTweensOf(this.fx.children);
    this.container.destroy({ children: true });
  }
}

const SPAT_OK = new Set<St>(['sit', 'groom', 'eat', 'stretch', 'play']);
const RESTING = new Set<St>(['sit', 'groom', 'sleep', 'eat', 'stretch']);

function gcd(a: number, b: number): number {
  let x = a;
  let y = b;
  while (y) {
    const t = x % y;
    x = y;
    y = t;
  }
  return x;
}
