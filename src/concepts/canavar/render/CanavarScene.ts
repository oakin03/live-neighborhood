import { BitmapText, Container, Graphics, NineSliceSprite, Sprite, Texture } from 'pixi.js';
import gsap from 'gsap';
import type { Effect, Snapshot, StageChar } from '../../../shared/protocol.js';
import type { ConceptScene, SceneContext } from '../../../../web/overlay/src/sceneApi.js';
import { Pool } from '../../../../web/overlay/src/pool.js';
import { FONT_SMALL, FONT_UI } from '../../../../web/overlay/src/textures.js';
import { ELEMENT_COLORS, KID_SHIRTS, K_FEEDING, K_GLOW, K_SCARF, hashKey, kidLook, type CanavarSceneState } from '../shared.js';
import { loadCanavarTextures, type CanavarTextures } from './parts.js';
import { MonsterRig, STAGE_SCALE } from './monster.js';
import { makeYard, yardGeom, type Slot, type YardGeom } from './yard.js';
import { CanavarSounds } from './sounds.js';

/**
 * Canavar Yuvası sahnesi: ortada mahallenin TEK canavarı (parça tabanlı rig), çevresinde izleyicilerin mahalle çocukları
 * (slot yerleşimi, çok sıra; nick etiketleri ÇAKIŞMAZ — öncelik sıralı açgözlü yerleştirme, sırayla dönüşümlü gösterim).
 * Beğeni = lokma: beğeni hızına göre çocuklardan canavarın ağzına meyve uçar, canavar çiğner; yağmur = ziyafet.
 * Sağda ahşap "BAKICILAR" tahtası (tüm zamanlar + bu yayın); aşama atlamasında aynı tahta 45 sn'lik oylama panosuna döner.
 * Önde ad levhası + bir sonraki aşamaya ilerleme çubuğu. K3 oyuncakları kalıcı, verenin adıyla.
 *
 * Test/teşhis kancası (sadece ?debug=1): window.__canavar.force({ st: 5, tr: {...} }) gelen sahne durumunu ezer
 * (ekran görüntüsü için her aşama); force(null) kapatır.
 * Performans: havuzlu çocuklar, kare başına bellek ayırma yok, nickler BitmapText, parçacık bütçeli, low'da arka plan statik.
 */

const EMPTY: CanavarSceneState = {
  v: 1,
  st: 0,
  food: 0,
  from: 0,
  to: 300,
  stName: 'Yumurta',
  nextName: 'Yavru',
  name: 'Canavarımız',
  tr: {},
  mood: 'happy',
  full: 0,
  rain: false,
  feast: null,
  hug: null,
  poll: null,
  top: [],
  now: [],
  toys: [],
  ff: [],
  kids: [],
  born: 0,
};

interface KidView {
  key: string;
  root: Container;
  sk: Container;
  shadow: Sprite;
  ring: Sprite;
  glow: Sprite;
  legs: Sprite;
  body: Sprite;
  head: Sprite;
  food: Sprite;
  scarf: Sprite;
  crown: Sprite;
  tag: Container;
  pill: NineSliceSprite;
  label: BitmapText;
  slot: number;
  x: number;
  y: number;
  tx: number;
  ty: number;
  s: number;
  face: 1 | -1;
  t: number;
  hopT: number;
  cheer: boolean;
  flags: number;
  sc: StageChar | null;
  seen: number;
  lastNick: string;
  labelOn: boolean;
  prio: number;
  shirt: number;
  look: number;
  riding: boolean;
  hugging: boolean;
}

const fmt = (n: number) => Math.round(n).toLocaleString('tr-TR');
const upper = (s: string) => s.toLocaleUpperCase('tr');
const CONFETTI = [0xe8504a, 0xf2b630, 0x3fae6a, 0x3f8fd9, 0xa368d8, 0xff8fb1];

export class CanavarScene implements ConceptScene {
  readonly id = 'canavar';
  readonly container = new Container();
  private ctx!: SceneContext;
  private T!: CanavarTextures;
  private G!: YardGeom;
  private snd!: CanavarSounds;
  private rig!: MonsterRig;
  private readonly world = new Container();
  private readonly front = new Container();
  private readonly labels = new Container();
  private readonly fx = new Container();
  private readonly kids = new Map<string, KidView>();
  private readonly list: KidView[] = [];
  private pool!: Pool<KidView>;
  private readonly popPool: Pool<Container>;
  private readonly comboByKey = new Map<string, Container>();
  private slotBusy: (string | null)[] = [];
  private st: CanavarSceneState = EMPTY;
  private lastSnap: Snapshot | null = null;
  private force: Partial<CanavarSceneState> | null = null;
  private seenTick = 0;
  private feedAcc = 0;
  private labelAcc = 1;
  private labelRot = 0;
  private duelOn = false;
  private leadKey: string | null = null;
  private leadTag!: Container;
  private nestFront!: Sprite;
  // tahta
  private sign!: Container;
  private signRows: BitmapText[] = [];
  private signTitle!: BitmapText;
  private signNowTitle!: BitmapText;
  private nowRows: BitmapText[] = [];
  private signSig = '';
  private pollC!: Container;
  private pollTitle!: BitmapText;
  private pollHint!: BitmapText;
  private pollTimer!: Sprite;
  private pollRows: { name: BitmapText; w: BitmapText; c: BitmapText; bar: Sprite; bg: Sprite }[] = [];
  private pollShown = false;
  // levha
  private plaqueName!: BitmapText;
  private plaqueProg!: BitmapText;
  private plaqueBar!: Sprite;
  private plaqueSig = '';
  private plaqueBarW = 0;
  private plaquePill!: NineSliceSprite;
  private plaqueC!: Container;
  // oyuncaklar
  private toyViews: { s: Sprite; t: BitmapText; sig: string }[] = [];
  // ateşböcekleri, ampuller, misafirler
  private ffs: { s: Sprite; x: number; y: number; ph: number; sp: number }[] = [];
  private bulbs: Sprite[] = [];
  private bugs: Sprite[] = [];
  // ziyafet + sarılma
  private feastC!: Container;
  private feastOn = false;
  private feastTag!: BitmapText;
  private hugHeart!: Container;
  private hugName!: BitmapText;
  private hugKey: string | null = null;
  private zzzAcc = 0;
  private lastMood = '';
  private rainAcc = 0;
  private time = 0;
  private dead = false;
  private lastForce: Partial<CanavarSceneState> | null = null;
  private readonly flagBuf = new Map<string, number>();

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
    const G = yardGeom(ctx.layout);
    this.G = G;
    this.T = await loadCanavarTextures(ctx.app, {
      nestW: G.nest.w,
      sign: { w: G.sign.w, h: G.sign.h },
      poll: { w: G.poll.w, h: G.poll.h },
      plaqueW: G.plaque.w,
    });
    this.snd = new CanavarSounds(ctx.audio);
    const bg = makeYard(ctx.app, G);
    this.slotBusy = G.slots.map(() => null);
    this.world.sortableChildren = true;
    this.rig = new MonsterRig(this.T, ctx.common.star);
    this.rig.root.position.set(G.nest.x, G.nest.y);
    this.rig.root.zIndex = G.nest.y;
    this.world.addChild(this.rig.root);
    this.nestFront = new Sprite(this.T.nestFront);
    this.nestFront.position.set(G.nest.x, G.nest.y + 6);
    this.nestFront.zIndex = G.nest.y + 1;
    this.world.addChild(this.nestFront);
    this.container.addChild(bg, this.world, this.front, this.labels, this.fx);

    // ampuller + ateşböcekleri (medium/high'da canlı)
    for (const b of G.bulbs) {
      const s = new Sprite(ctx.common.soft);
      s.anchor.set(0.5);
      s.tint = 0xffd27a;
      s.blendMode = 'add';
      s.scale.set(0.16);
      s.position.set(b.x, b.y + 9);
      bg.addChild(s);
      this.bulbs.push(s);
    }
    for (let i = 0; i < 14; i++) {
      const s = new Sprite(this.T.firefly);
      s.blendMode = 'add';
      const h = hashKey(`ff${i}`);
      const a = G.ffArea;
      const f = {
        s,
        x: a.x0 + ((h % 1000) / 1000) * (a.x1 - a.x0),
        y: a.y0 + (((h >>> 10) % 1000) / 1000) * (a.y1 - a.y0),
        ph: (h % 628) / 100,
        sp: 0.4 + ((h >>> 20) % 100) / 120,
      };
      s.position.set(f.x, f.y);
      this.front.addChild(s);
      this.ffs.push(f);
    }
    for (let i = 0; i < 9; i++) {
      const s = new Sprite(this.T.bug);
      s.scale.set(1.3);
      s.visible = false;
      this.fx.addChild(s);
      this.bugs.push(s);
    }

    // oyuncaklar
    for (let i = 0; i < G.toys.length; i++) {
      const p = G.toys[i] as { x: number; y: number };
      const s = new Sprite(this.T.toy.top as Texture);
      s.position.set(p.x, p.y);
      s.zIndex = p.y;
      s.visible = false;
      this.world.addChild(s);
      const t = new BitmapText({ text: '', style: { fontFamily: FONT_SMALL, fontSize: 13 } });
      t.anchor.set(0.5, 0);
      t.tint = 0xfff1c9;
      t.position.set(p.x, p.y + 2);
      t.visible = false;
      this.labels.addChild(t);
      this.toyViews.push({ s, t, sig: '' });
    }

    this.buildSign();
    this.buildPoll();
    this.buildPlaque();
    this.buildFeast();
    this.buildHug();

    // bekçi etiketi
    this.leadTag = new Container();
    const lp = new NineSliceSprite({ texture: ctx.common.pill, leftWidth: 15, rightWidth: 15, topHeight: 15, bottomHeight: 15 });
    lp.tint = 0x5a3300;
    lp.height = 24;
    const lt = new BitmapText({ text: 'YUVA BEKÇİSİ', style: { fontFamily: FONT_SMALL, fontSize: 15 } });
    lt.tint = 0xffe066;
    lt.anchor.set(0.5);
    lp.width = lt.width + 22;
    lp.position.set(-lp.width / 2, -12);
    this.leadTag.addChild(lp, lt);
    this.leadTag.visible = false;
    this.labels.addChild(this.leadTag);

    this.pool = new Pool<KidView>(
      () => this.makeKid(),
      (k) => {
        k.root.visible = false;
        k.root.removeFromParent();
        k.tag.removeFromParent();
        k.sc = null;
        if (k.slot >= 0) this.slotBusy[k.slot] = null;
        k.slot = -1;
      },
    );

    if (typeof location !== 'undefined' && new URLSearchParams(location.search).has('debug'))
      (window as unknown as Record<string, unknown>).__canavar = {
        force: (p: Partial<CanavarSceneState> | null) => (this.force = p),
        rig: this.rig,
        atlas: this.T.atlasSize,
        source: this.T.source,
      };
  }

  // ------------------------------------------------------------ kurulum yardımcıları

  private txt(font: string, size: number, tint: number, ax = 0, ay = 0): BitmapText {
    const t = new BitmapText({ text: '', style: { fontFamily: font, fontSize: size } });
    t.anchor.set(ax, ay);
    t.tint = tint;
    return t;
  }

  private buildSign(): void {
    const G = this.G;
    const c = new Container();
    c.position.set(G.sign.x, G.sign.y);
    c.addChild(new Sprite(this.T.sign));
    this.signTitle = this.txt(FONT_SMALL, 16, 0xffe9a8, 0.5, 0);
    this.signTitle.position.set(G.sign.w / 2, 9);
    this.signTitle.text = 'BAKICILAR';
    c.addChild(this.signTitle);
    const rowH = G.vert ? 17 : 19;
    for (let i = 0; i < 5; i++) {
      const t = this.txt(FONT_SMALL, G.vert ? 13 : 14, i === 0 ? 0xffe066 : 0xfff6e8);
      t.position.set(12, 30 + i * rowH);
      c.addChild(t);
      this.signRows.push(t);
    }
    this.signNowTitle = this.txt(FONT_SMALL, 12, 0xa8e6c9);
    this.signNowTitle.position.set(12, 32 + 5 * rowH);
    this.signNowTitle.text = 'BU YAYIN';
    c.addChild(this.signNowTitle);
    for (let i = 0; i < (G.vert ? 1 : 2); i++) {
      const t = this.txt(FONT_SMALL, G.vert ? 12 : 13, 0xd8f5e6);
      t.position.set(12, 46 + 5 * rowH + i * 16);
      c.addChild(t);
      this.nowRows.push(t);
    }
    this.sign = c;
    this.container.addChild(c);
  }

  private buildPoll(): void {
    const G = this.G;
    const c = new Container();
    c.position.set(G.poll.x, G.poll.y);
    c.addChild(new Sprite(this.T.pollBoard));
    this.pollTitle = this.txt(FONT_UI, 22, 0xffe066, 0.5, 0);
    this.pollTitle.position.set(G.poll.w / 2, 10);
    this.pollTitle.scale.set(0.8);
    const tb = new Sprite(Texture.WHITE);
    tb.tint = 0x2a1a12;
    tb.position.set(14, 42);
    tb.width = G.poll.w - 28;
    tb.height = 6;
    this.pollTimer = new Sprite(Texture.WHITE);
    this.pollTimer.tint = 0xffd27a;
    this.pollTimer.position.set(14, 42);
    this.pollTimer.height = 6;
    c.addChild(this.pollTitle, tb, this.pollTimer);
    const rowH = (G.poll.h - 84) / 4;
    for (let i = 0; i < 4; i++) {
      const y = 54 + i * rowH;
      const bg = new Sprite(Texture.WHITE);
      bg.tint = 0x2a1a12;
      bg.alpha = 0.55;
      bg.position.set(12, y);
      bg.width = G.poll.w - 24;
      bg.height = rowH - 6;
      const bar = new Sprite(Texture.WHITE);
      bar.tint = 0x3fae6a;
      bar.alpha = 0.75;
      bar.position.set(12, y);
      bar.height = rowH - 6;
      bar.width = 0;
      const name = this.txt(FONT_SMALL, 16, 0xffffff, 0, 0);
      name.position.set(20, y + 2);
      const w = this.txt(FONT_SMALL, 11, 0xffe9a8, 0, 0);
      w.position.set(20, y + 21);
      const cnt = this.txt(FONT_UI, 22, 0xffffff, 1, 0.5);
      cnt.scale.set(0.75);
      cnt.position.set(G.poll.w - 20, y + (rowH - 6) / 2);
      c.addChild(bg, bar, name, w, cnt);
      this.pollRows.push({ name, w, c: cnt, bar, bg });
    }
    this.pollHint = this.txt(FONT_SMALL, 12, 0xfff6e8, 0.5, 0);
    this.pollHint.position.set(G.poll.w / 2, G.poll.h - 26);
    this.pollHint.text = 'SEÇENEĞİN ADINI YAZ!';
    c.addChild(this.pollHint);
    c.visible = false;
    this.pollC = c;
    this.container.addChild(c);
  }

  private buildPlaque(): void {
    const G = this.G;
    const c = new Container();
    c.position.set(G.plaque.x, G.plaque.y);
    const p = new Sprite(this.T.plaque);
    c.addChild(p);
    const w = G.plaque.w - 24;
    this.plaqueBarW = w;
    const bb = new Sprite(Texture.WHITE);
    bb.tint = 0x3b2418;
    bb.position.set(-w / 2, 4);
    bb.width = w;
    bb.height = 6;
    this.plaqueBar = new Sprite(Texture.WHITE);
    this.plaqueBar.tint = 0xffb347;
    this.plaqueBar.position.set(-w / 2, 4);
    this.plaqueBar.height = 6;
    this.plaqueName = this.txt(FONT_SMALL, 15, 0xfff1c9, 0.5, 0.5);
    this.plaqueName.position.set(0, -5);
    this.plaqueProg = this.txt(FONT_SMALL, 12, 0xffffff, 0.5, 0);
    this.plaqueProg.position.set(0, 18);
    const pp = new NineSliceSprite({ texture: this.ctx.common.pill, leftWidth: 15, rightWidth: 15, topHeight: 15, bottomHeight: 15 });
    pp.tint = 0x2a1a12;
    pp.alpha = 0.7;
    pp.height = 18;
    pp.width = 190;
    pp.position.set(-95, 16);
    this.plaquePill = pp;
    c.addChild(bb, this.plaqueBar, this.plaqueName, pp, this.plaqueProg);
    this.plaqueC = c;
    this.front.addChild(c);
  }

  private buildFeast(): void {
    const G = this.G;
    const c = new Container();
    const g = new Graphics();
    const w = G.nest.w + (G.vert ? 60 : 120);
    // sofra bezi (kareli) + meyve tepeleri
    g.ellipse(0, 0, w / 2 + 3, 26 + 3).fill(0x3b2a20);
    g.ellipse(0, 0, w / 2, 26).fill(0xfff6e8);
    for (let x = -w / 2 + 10; x < w / 2; x += 20) g.rect(x, -24, 9, 48).fill({ color: 0xe8504a, alpha: 0.35 });
    for (let y = -20; y < 24; y += 16) g.rect(-w / 2 + 8, y, w - 16, 6).fill({ color: 0xe8504a, alpha: 0.3 });
    c.addChild(g);
    const fr = this.T.fruit;
    for (let i = 0; i < 18; i++) {
      const s = new Sprite(fr[i % 4] as Texture);
      const a = (i / 18) * Math.PI * 2;
      s.position.set(Math.cos(a) * (w / 2 - 30) * (0.5 + (i % 3) * 0.22), Math.sin(a) * 12 - 6);
      s.scale.set(1.1);
      c.addChild(s);
    }
    this.feastTag = this.txt(FONT_UI, 22, 0xffe066, 0.5, 1);
    this.feastTag.scale.set(0.8);
    this.feastTag.position.set(G.plaque.x, G.plaque.y + 14);
    this.feastTag.visible = false;
    this.front.addChild(this.feastTag);
    c.position.set(G.nest.x, G.nest.y + (G.vert ? 58 : 50));
    c.zIndex = G.nest.y + 2;
    c.visible = false;
    this.feastC = c;
    this.world.addChild(c);
  }

  private buildHug(): void {
    const c = new Container();
    const h = new Sprite(this.T.bigHeart);
    h.alpha = 0.92;
    this.hugName = this.txt(FONT_SMALL, 15, 0xffffff, 0.5, 0.5);
    this.hugName.y = -4;
    c.addChild(h, this.hugName);
    c.visible = false;
    this.hugHeart = c;
    this.world.addChild(c);
  }

  private makeKid(): KidView {
    const T = this.T;
    const sp = (t: Texture) => new Sprite(t);
    const root = new Container();
    const sk = new Container();
    const shadow = sp(T.shadow);
    shadow.scale.set(0.24, 0.5);
    const ring = new Sprite(this.ctx.common.ring);
    ring.anchor.set(0.5);
    ring.scale.set(0.5, 0.45);
    ring.visible = false;
    const glow = sp(T.glow);
    glow.blendMode = 'add';
    glow.y = -30;
    glow.visible = false;
    const legs = sp(T.kidLegs);
    const body = sp(T.kidBody.idle);
    body.y = -16;
    const head = sp(T.kidHead[0]?.[0] as Texture);
    head.y = -40;
    const food = sp(T.fruit[0] as Texture);
    food.scale.set(0.7);
    const scarf = sp(T.scarf);
    scarf.y = -40;
    scarf.visible = false;
    const crown = sp(T.crown);
    crown.y = -70;
    crown.visible = false;
    sk.addChild(legs, body, scarf, head, crown, food);
    root.addChild(shadow, ring, glow, sk);
    const tag = new Container();
    const pill = new NineSliceSprite({ texture: this.ctx.common.pill, leftWidth: 15, rightWidth: 15, topHeight: 15, bottomHeight: 15 });
    pill.alpha = 0.84;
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
      ring,
      glow,
      legs,
      body,
      head,
      food,
      scarf,
      crown,
      tag,
      pill,
      label,
      slot: -1,
      x: 0,
      y: 0,
      tx: 0,
      ty: 0,
      s: 1,
      face: 1,
      t: 0,
      hopT: 0,
      cheer: false,
      flags: 0,
      sc: null,
      seen: 0,
      lastNick: '\u0000',
      labelOn: false,
      prio: 0,
      shirt: 0,
      look: -1,
      riding: false,
      hugging: false,
    };
  }

  // ------------------------------------------------------------ çocuklar

  private pickSlot(key: string, team: 0 | 1 | null): number {
    const want = this.duelOn && team !== null ? (team === 0 ? -1 : 1) : 0;
    const slots = this.G.slots;
    for (let i = 0; i < slots.length; i++) if (this.slotBusy[i] === null && (want === 0 || (slots[i] as Slot).side === want)) return i;
    for (let i = 0; i < slots.length; i++) if (this.slotBusy[i] === null) return i;
    void key;
    return -1;
  }

  private place(k: KidView): void {
    if (k.slot >= 0) {
      const sl = this.G.slots[k.slot] as Slot;
      k.tx = sl.x;
      k.ty = sl.y;
      k.s = sl.s;
    } else {
      // yuva doluysa: deterministik "kalabalık" noktası (kenarlarda)
      const h = hashKey(k.key);
      const sl = this.G.slots[h % Math.max(1, this.G.slots.length)] as Slot | undefined;
      k.tx = (sl?.x ?? this.G.W / 2) + ((h >>> 8) % 30) - 15;
      k.ty = (sl?.y ?? this.G.nest.y) + 14;
      k.s = (sl?.s ?? 1) * 0.92;
    }
    k.face = k.tx < this.G.nest.x ? 1 : -1;
  }

  private acquire(sc: StageChar, flags: number): KidView {
    let k = this.kids.get(sc.k);
    if (!k) {
      k = this.pool.get();
      k.key = sc.k;
      k.slot = this.pickSlot(sc.k, sc.t);
      if (k.slot >= 0) this.slotBusy[k.slot] = sc.k;
      this.place(k);
      const h = hashKey(sc.k);
      // kenardan koşarak gelir
      k.x = k.tx < this.G.nest.x ? -30 : this.G.W + 30;
      k.y = k.ty;
      k.t = (h % 100) / 17;
      k.hopT = 0;
      k.lastNick = '\u0000';
      k.labelOn = false;
      k.tag.alpha = 0;
      k.look = -1;
      k.riding = false;
      k.hugging = false;
      k.root.visible = true;
      this.world.addChild(k.root);
      this.labels.addChild(k.tag);
      this.kids.set(sc.k, k);
      this.list.push(k);
    }
    k.sc = sc;
    k.flags = flags;
    k.seen = this.seenTick;
    return k;
  }

  private release(k: KidView): void {
    this.kids.delete(k.key);
    const i = this.list.indexOf(k);
    if (i >= 0) this.list.splice(i, 1);
    if (this.hugKey === k.key) this.hugKey = null;
    this.pool.release(k);
  }

  private dress(k: KidView): void {
    const look = kidLook(k.key);
    const id = look.skin * 64 + look.hair * 16 + look.food * 4;
    if (id !== k.look) {
      k.look = id;
      k.head.texture = this.T.kidHead[look.skin]?.[look.hair] as Texture;
      k.food.texture = this.T.fruit[look.food] as Texture;
      k.shirt = KID_SHIRTS[look.shirt] as number;
      k.body.tint = k.shirt;
    }
    k.scarf.visible = (k.flags & K_SCARF) !== 0;
    k.glow.visible = (k.flags & K_GLOW) !== 0;
  }

  private syncKids(s: Snapshot, st: CanavarSceneState): void {
    this.seenTick++;
    const fl = this.flagBuf;
    fl.clear();
    for (const [key, f] of st.kids) fl.set(key, f);
    const duel = !!s.duel && s.duel.phase === 'running';
    const reslot = duel !== this.duelOn;
    this.duelOn = duel;
    for (const sc of s.stage) {
      const k = this.acquire(sc, fl.get(sc.k) ?? 0);
      if (reslot) {
        if (k.slot >= 0) this.slotBusy[k.slot] = null;
        k.slot = -1;
      }
    }
    for (let i = this.list.length - 1; i >= 0; i--) {
      const k = this.list[i] as KidView;
      if (k.seen !== this.seenTick) this.release(k);
    }
    if (reslot) {
      for (const k of this.list) {
        k.slot = this.pickSlot(k.key, k.sc?.t ?? null);
        if (k.slot >= 0) this.slotBusy[k.slot] = k.key;
        this.place(k);
      }
    }
  }

  private stepKid(k: KidView, dt: number, low: boolean): void {
    const sc = k.sc as StageChar;
    this.dress(k);
    k.t += dt;
    const lead = this.leadKey === k.key;
    const hug = this.hugKey === k.key;
    k.riding = lead;
    k.hugging = hug && !lead;
    let tx = k.tx;
    let ty = k.ty;
    let s = k.s;
    let face = k.face;
    if (lead) {
      const p = this.rig.toScene(this.rig.headTopLocal());
      tx = p.x + (this.rig.stage === 0 ? 46 : 0);
      ty = p.y + (this.rig.stage === 0 ? 116 * this.rig.root.scale.x : 6);
      s = 0.95;
      face = 1;
    } else if (k.hugging) {
      const sc2 = this.rig.root.scale.x;
      tx = this.G.nest.x + 60 * sc2 + 16;
      ty = this.G.nest.y - 30 * sc2;
      s = 1.05;
      face = -1;
    } else if (this.feastOn && k.slot >= 0 && k.slot < 12) {
      // ziyafette en yakın çocuklar sofraya yaklaşır
      ty = k.ty - 6;
    }
    // hareket (yumuşak)
    const dx = tx - k.x;
    const dy = ty - k.y;
    const d = Math.hypot(dx, dy);
    const moving = d > 2;
    if (moving) {
      const v = Math.min(d, (lead || k.hugging ? 520 : 230) * dt);
      k.x += (dx / d) * v;
      k.y += (dy / d) * v;
      if (Math.abs(dx) > 4) face = dx > 0 ? 1 : -1;
    }
    const feeding = (k.flags & K_FEEDING) !== 0 || this.feastOn || this.st.rain;
    const cheer = feeding || k.hopT > 0 || lead || k.hugging;
    if (k.hopT > 0) k.hopT -= dt;
    let lift = 0;
    if (moving && !lead) lift = Math.abs(Math.sin(k.t * 12)) * 5;
    else if (cheer && !low) lift = Math.max(0, Math.sin(k.t * 9)) * (k.hopT > 0 ? 10 : 4);
    if (cheer !== k.cheer) {
      k.cheer = cheer;
      k.body.texture = cheer ? this.T.kidBody.cheer : this.T.kidBody.idle;
      k.body.y = cheer ? -14 : -16;
      k.food.position.set(cheer ? 14 : 12, cheer ? -52 : -14);
    }
    k.root.position.set(Math.round(k.x), Math.round(k.y));
    k.root.zIndex = lead ? 99999 : k.hugging ? this.G.nest.y + 3 : k.y;
    k.root.scale.set(s);
    k.sk.scale.x = face;
    k.sk.y = -lift;
    k.sk.rotation = !low && !moving ? Math.sin(k.t * 2.4) * 0.03 : 0;
    k.food.visible = !lead && !k.hugging;
    k.crown.visible = lead;
    k.shadow.visible = !lead;
    const duel = this.duelOn && sc.t !== null && this.lastSnap?.duel;
    k.ring.visible = !!duel;
    if (duel && this.lastSnap?.duel) k.ring.tint = Number.parseInt(this.lastSnap.duel.colors[sc.t as 0 | 1].slice(1), 16) || 0xffffff;
    // etiket metni
    if (k.lastNick !== sc.n) {
      k.lastNick = sc.n;
      k.label.text = sc.n;
      k.pill.width = k.label.width + 16;
      k.pill.position.set(-k.pill.width / 2, 0);
    }
    k.pill.tint = k.shirt ? (((k.shirt >> 17) & 0x7f) << 16) | (((k.shirt >> 9) & 0x7f) << 8) | ((k.shirt >> 1) & 0x7f) : 0x2a1a12;
    const hw = k.pill.width / 2 + 4;
    k.tag.position.set(Math.max(hw, Math.min(this.G.W - hw, k.root.x)), k.root.y + 4);
    const target = k.labelOn && !lead ? 1 : 0;
    // kaybolurken anında (çakışma anı olmasın), belirirken yumuşak
    k.tag.alpha = target ? k.tag.alpha + (1 - k.tag.alpha) * Math.min(1, dt * 6) : 0;
    k.tag.visible = k.tag.alpha > 0.02;
  }

  /** Etiket çakışma önleyici: öncelik sıralı açgözlü yerleştirme; düşük öncelikliler sırayla (dönüşümlü) görünür. */
  private cullLabels(): void {
    this.labelRot++;
    const L = this.list;
    for (const k of L) {
      const sc = k.sc;
      let p = 0;
      if (!sc) continue;
      if (this.hugKey === k.key) p += 1000;
      if (k.flags & K_GLOW) p += 400;
      if (k.flags & K_FEEDING) p += 200;
      p += (sc.ri ?? 0) * 40 + (sc.e ?? 0) * 60;
      // dönüşümlü: her tur farklı bir grup öne çıkar
      p += ((hashKey(k.key) + this.labelRot * 7919) % 97) * 1.2;
      k.prio = p;
    }
    const sorted = L.slice().sort((a, b) => b.prio - a.prio);
    const placed: number[] = [];
    const h = this.ctx.nickFontSize + 8;
    for (const k of sorted) {
      if (this.leadKey === k.key) {
        k.labelOn = false;
        continue;
      }
      const w = k.pill.width + 6;
      const x0 = Math.max(4, Math.min(this.G.W - w - 4, k.tx - w / 2));
      const y0 = k.ty + 4;
      let ok = true;
      for (let i = 0; i < placed.length; i += 4)
        if (x0 < (placed[i + 2] as number) && x0 + w > (placed[i] as number) && y0 < (placed[i + 3] as number) && y0 + h > (placed[i + 1] as number)) {
          ok = false;
          break;
        }
      k.labelOn = ok;
      if (ok) placed.push(x0, y0, x0 + w, y0 + h);
    }
  }

  // ------------------------------------------------------------ tahta / levha / oyuncaklar

  private updateSign(st: CanavarSceneState): void {
    const sig = JSON.stringify([st.top, st.now]);
    if (sig === this.signSig) return;
    this.signSig = sig;
    const maxC = this.G.vert ? 12 : 14;
    const cut = (n: string) => (n.length > maxC ? `${n.slice(0, maxC - 1)}…` : n);
    this.signRows.forEach((t, i) => {
      const r = st.top[i];
      t.text = r ? `${i + 1}. ${cut(r[0])}  ${fmt(r[1])}` : i === 0 ? 'İlk bakıcı sen ol!' : '';
    });
    this.nowRows.forEach((t, i) => {
      const r = st.now[i];
      t.text = r ? `${cut(r[0])}  ${fmt(r[1])}` : i === 0 ? '—' : '';
    });
  }

  private updatePoll(st: CanavarSceneState, now: number): void {
    const p = st.poll;
    const on = !!p;
    if (on !== this.pollShown) {
      this.pollShown = on;
      this.pollC.visible = on;
      this.sign.visible = !on;
      if (on) {
        this.pollC.scale.set(0.3);
        gsap.to(this.pollC.scale, { x: 1, y: 1, duration: 0.5, ease: 'back.out(2)' });
      }
    }
    if (!p) return;
    this.pollTitle.text = p.title;
    const left = Math.max(0, p.ends - now);
    this.pollTimer.width = (this.G.poll.w - 28) * Math.min(1, left / Math.max(1, p.dur));
    const total = Math.max(
      1,
      p.opts.reduce((a, o) => a + o.c, 0),
    );
    let best = -1;
    let bestC = 0;
    p.opts.forEach((o, i) => {
      if (o.c > bestC) {
        bestC = o.c;
        best = i;
      }
    });
    this.pollRows.forEach((r, i) => {
      const o = p.opts[i];
      const vis = !!o;
      r.name.visible = r.w.visible = r.c.visible = r.bar.visible = r.bg.visible = vis;
      if (!o) return;
      r.name.text = upper(o.name);
      r.w.text = `"${o.w}" yaz`;
      r.c.text = String(o.c);
      r.bar.width = (this.G.poll.w - 24) * (o.c / total);
      r.bar.tint = i === best ? 0xf2b630 : 0x3fae6a;
    });
  }

  private updatePlaque(st: CanavarSceneState): void {
    const sig = `${st.name}|${st.stName}|${st.food}|${st.to}`;
    if (sig === this.plaqueSig) return;
    this.plaqueSig = sig;
    this.plaqueName.text = `${upper(st.name)} · ${upper(st.stName)}`;
    if (st.to === null) {
      this.plaqueProg.text = `${fmt(st.food)} mama · EFSANE!`;
      this.plaqueBar.width = this.plaqueBarW;
    } else {
      this.plaqueProg.text = `${fmt(st.food)} / ${fmt(st.to)} → ${upper(st.nextName ?? '')}`;
      this.plaqueBar.width = this.plaqueBarW * Math.max(0, Math.min(1, (st.food - st.from) / Math.max(1, st.to - st.from)));
    }
    this.plaquePill.width = this.plaqueProg.width + 22;
    this.plaquePill.x = -this.plaquePill.width / 2;
  }

  private updateToys(st: CanavarSceneState): void {
    const n = Math.min(st.toys.length, this.toyViews.length);
    for (let i = 0; i < this.toyViews.length; i++) {
      const v = this.toyViews[i] as { s: Sprite; t: BitmapText; sig: string };
      const t = i < n ? st.toys[i] : undefined;
      const sig = t ? `${t[0]}|${t[1]}` : '';
      if (sig === v.sig) continue;
      v.sig = sig;
      v.s.visible = v.t.visible = !!t;
      if (!t) continue;
      v.s.texture = this.T.toy[t[0]] ?? (this.T.toy.top as Texture);
      // uçurtma havada uçar (ipi yerdeki noktaya bağlı), diğerleri yerde
      const tp = this.G.toys[i] as { x: number; y: number };
      v.s.y = t[0] === 'ucurtma' ? tp.y - 120 : tp.y;
      v.t.text = t[1].length > 12 ? `${t[1].slice(0, 11)}…` : t[1];
    }
  }

  // ------------------------------------------------------------ kare

  update(s: Snapshot, dtMs: number, nowMs: number): void {
    const dt = dtMs / 1000;
    this.time += dt;
    // yeni sunucu durumu (10 Hz) geldiyse liste/tahta senkronu; aradaki karelerde sadece animasyon
    const fresh = s !== this.lastSnap || this.force !== this.lastForce;
    this.lastSnap = s;
    this.lastForce = this.force;
    const raw = (s.scene as CanavarSceneState | null) ?? EMPTY;
    const st: CanavarSceneState = !fresh ? this.st : this.force ? { ...EMPTY, ...raw, ...this.force } : raw.v === 1 ? raw : EMPTY;
    this.st = st;
    const q = this.ctx.quality();
    const low = q === 'low';
    this.snd.apply(s.audio);
    this.leadKey = s.lead?.k ?? null;
    this.hugKey = st.hug && st.hug.until > s.now - 1000 ? st.hug.k : null;

    // canavar
    const progress = st.to === null ? 1 : Math.max(0, Math.min(1, (st.food - st.from) / Math.max(1, st.to - st.from)));
    this.rig.setLook({
      stage: st.st,
      progress,
      palette: st.tr.renk ?? 'bal',
      horn: st.tr.boynuz ?? null,
      wing: st.tr.kanat ?? null,
      element: st.tr.element ?? null,
      mood: st.mood,
      full: st.full,
    });
    const target = (STAGE_SCALE[st.st] ?? 1) * this.G.monScale;
    if (this.rig.grow <= 0) {
      const cur = this.rig.root.scale.x;
      this.rig.root.scale.set(cur + (target - cur) * Math.min(1, dt * 3));
    }
    if (this.hugKey) {
      this.rig.hug = Math.max(this.rig.hug, 0.3);
      this.rig.hugSide = 1;
    }
    this.rig.update(dt, st.mood, st.full, low);
    this.nestFront.scale.set(Math.min(1.12, 0.8 + target * 0.3), 1);

    // ruh hâli geçişleri (ses + küçük efekt)
    if (st.mood !== this.lastMood) {
      if (this.lastMood === 'sleepy' && st.mood !== 'sleepy') {
        this.rig.surprise = 0.5;
        this.rig.hop = 0.5;
        this.snd.play('grunt', this.pitch(), 400);
      }
      this.lastMood = st.mood;
    }
    if (st.mood === 'sleepy') {
      this.zzzAcc += dt;
      if (this.zzzAcc > 1.4) {
        this.zzzAcc = 0;
        const p = this.rig.toScene(this.rig.headTopLocal());
        this.ctx.particles.spawn(this.T.zzz, p.x + 30, p.y + 10, { vx: 20, vy: -30, g: 0, life: 2.4, scale: 0.8, scaleEnd: 1.6, wobble: 20 });
        if (!low) this.snd.play('snore', 1, 3000);
      }
    }

    // çocuklar
    if (fresh) this.syncKids(s, st);
    for (const k of this.list) this.stepKid(k, dt, low);
    this.labelAcc += dt;
    if (this.labelAcc >= 3) {
      this.labelAcc = 0;
      this.cullLabels();
    }
    this.updateLead();

    // beğeni → lokmalar
    this.feed(s, dt, low);
    // ziyafet
    const feast = !!st.feast && st.feast.until > s.now;
    if (feast !== this.feastOn) {
      this.feastOn = feast;
      this.feastC.visible = feast;
      this.plaqueC.visible = !feast;
      this.feastTag.visible = feast;
      if (feast) {
        this.feastTag.text = `DEV ZİYAFET · ${st.feast?.n ?? ''}`;
        this.feastC.scale.set(0.2);
        gsap.to(this.feastC.scale, { x: 1, y: 1, duration: 0.7, ease: 'elastic.out(1, 0.5)' });
      }
    }
    if (st.rain || feast) {
      this.rainAcc += dt;
      if (this.rainAcc > (low ? 0.5 : 0.22)) {
        this.rainAcc = 0;
        const x = this.G.nest.x + (Math.random() - 0.5) * this.G.nest.w * 1.4;
        this.ctx.particles.spawn(this.T.fruit[Math.floor(Math.random() * 4)] as Texture, x, this.G.fence - 40, {
          vy: 120,
          g: 500,
          life: 1.1,
          spin: 3,
          scale: 0.9,
        });
        this.rig.chomp = 0.5;
        if (!low) this.snd.play('munch', this.pitch(), 600);
      }
    }
    // sarılma kalbi
    const hk = this.hugKey ? this.kids.get(this.hugKey) : undefined;
    this.hugHeart.visible = !!hk;
    if (hk && st.hug) {
      if (this.hugName.text !== st.hug.n) this.hugName.text = st.hug.n.length > 12 ? `${st.hug.n.slice(0, 11)}…` : st.hug.n;
      const pulse = 1 + Math.sin(this.time * 6) * 0.05;
      this.hugHeart.scale.set(pulse);
      this.hugHeart.position.set(hk.root.x, hk.root.y - 46);
      this.hugHeart.zIndex = this.G.nest.y - 1;
    }

    // tahta, oylama, levha, oyuncaklar
    if (fresh) {
      this.updateSign(st);
      this.updatePlaque(st);
      this.updateToys(st);
    }
    this.updatePoll(st, s.now);
    // misafir ateşböcekleri
    const ffN = Math.min(this.bugs.length, st.ff.length);
    const c = this.rig.toScene({ x: 0, y: -110 });
    const R = 120 * this.rig.root.scale.x + 50;
    for (let i = 0; i < this.bugs.length; i++) {
      const b = this.bugs[i] as Sprite;
      b.visible = i < ffN;
      if (!b.visible) continue;
      const a = this.time * 1.2 + (i * Math.PI * 2) / Math.max(1, ffN);
      b.position.set(c.x + Math.cos(a) * R, c.y + Math.sin(a) * R * 0.45 + Math.sin(this.time * 4 + i) * 6);
      b.scale.x = Math.sin(a) > 0 ? -1.3 : 1.3;
    }
    // ortam: ateşböcekleri + ampuller
    for (const f of this.ffs) {
      f.s.visible = !low;
      if (low) continue;
      f.ph += dt * f.sp;
      f.s.position.set(f.x + Math.sin(f.ph) * 30, f.y + Math.cos(f.ph * 0.7) * 18);
      f.s.alpha = 0.35 + Math.max(0, Math.sin(f.ph * 2.3)) * 0.65;
    }
    for (let i = 0; i < this.bulbs.length; i++) (this.bulbs[i] as Sprite).alpha = low ? 0.6 : 0.5 + Math.sin(this.time * 2 + i * 0.9) * 0.2;
    void nowMs;
  }

  private pitch(): number {
    return [1.5, 1.45, 1.3, 1.1, 0.95, 0.85, 0.75][this.st.st] ?? 1;
  }

  private updateLead(): void {
    const k = this.leadKey ? this.kids.get(this.leadKey) : undefined;
    this.leadTag.visible = !!k;
    if (k) this.leadTag.position.set(k.root.x, k.root.y - 86 * k.root.scale.y);
  }

  /** Beğeni hızı → çocuklardan canavarın ağzına uçan lokmalar (balistik, bütçeli). */
  private feed(s: Snapshot, dt: number, low: boolean): void {
    const rate = s.likes.rate;
    if (rate <= 0.2 || this.list.length === 0) return;
    this.feedAcc += dt * Math.min(low ? 4 : 9, 0.8 + rate * 0.25);
    const P = this.ctx.particles;
    const m = this.rig.toScene(this.rig.mouthLocal());
    let guard = 0;
    while (this.feedAcc >= 1 && guard++ < 4) {
      this.feedAcc -= 1;
      if (P.free < 20) return;
      const k = this.list[Math.floor(Math.random() * this.list.length)] as KidView;
      if (k.riding) continue;
      const x0 = k.root.x;
      const y0 = k.root.y - 40 * k.root.scale.y;
      const T = 0.65 + Math.random() * 0.2;
      const g = 700;
      const vx = (m.x - x0) / T;
      const vy = (m.y - y0) / T - 0.5 * g * T;
      const look = kidLook(k.key);
      P.spawn(this.T.fruit[look.food] as Texture, x0, y0, { vx, vy, g, life: T, spin: 6, scale: 0.75, scaleEnd: 0.5, fade: false });
      k.hopT = 0.4;
      this.rig.chomp = Math.max(this.rig.chomp, 0.5);
      if (!low && Math.random() < 0.3) this.snd.play('munch', this.pitch(), 350);
    }
  }

  // ------------------------------------------------------------ efektler

  private pos(k?: string): { x: number; y: number; c?: KidView } {
    const c = k ? this.kids.get(k) : undefined;
    if (c) return { x: c.root.x, y: c.root.y - 40 * c.root.scale.y, c };
    const h = this.rig.toScene(this.rig.headTopLocal());
    return { x: h.x, y: h.y };
  }

  effect(e: Effect): void {
    if (!this.rig || this.dead) return;
    const P = this.ctx.particles;
    const C = this.ctx.common;
    const low = this.ctx.quality() === 'low';
    const n = (x: number) => (low ? Math.ceil(x / 2) : x);
    const p = this.pos(e.k);
    const head = this.rig.toScene(this.rig.headTopLocal());
    const mouth = this.rig.toScene(this.rig.mouthLocal());
    const G = this.G;
    switch (e.name) {
      case 'stageUp': {
        const stage = Number(e.data?.stage ?? 1);
        const helpers = Array.isArray(e.data?.helpers) ? (e.data.helpers as string[]).slice(0, low ? 6 : 10) : [];
        this.rig.shake = 1.2;
        this.rig.cheer = 4;
        this.snd.stageUp(stage, this.pitch());
        gsap.delayedCall(1.1, () => {
          if (this.dead) return;
          this.rig.grow = 1.2;
          this.rig.hop = 0.5;
          const sc = (STAGE_SCALE[stage] ?? 1) * this.G.monScale;
          gsap.fromTo(this.rig.root.scale, { x: sc * 0.7, y: sc * 0.7 }, { x: sc, y: sc, duration: 1.1, ease: 'elastic.out(1, 0.4)' });
          P.burst(C.soft, G.nest.x, head.y + 40, n(8), { speed: 60, g: 0, life: 0.9, scale: 0.25, scaleEnd: 0.9, additive: true, tints: [0xfff1c9] });
          P.burst(C.confetti, G.nest.x - 150, G.nest.y - 60, n(40), {
            speed: 560,
            angle: -Math.PI / 3,
            spread: 0.7,
            g: 380,
            life: 2.4,
            drag: 0.9,
            wobble: 50,
            tints: CONFETTI,
          });
          P.burst(C.confetti, G.nest.x + 150, G.nest.y - 60, n(40), {
            speed: 560,
            angle: (-2 * Math.PI) / 3,
            spread: 0.7,
            g: 380,
            life: 2.4,
            drag: 0.9,
            wobble: 50,
            tints: CONFETTI,
          });
          P.burst(C.star, G.nest.x, head.y, n(30), { speed: 260, g: 90, tints: [0xffe066, 0xffffff] });
          this.popText(G.nest.x, head.y - 30, stage === 1 ? 'YUMURTA ÇATLADI!' : 'CANAVARIMIZ BÜYÜDÜ!', 0xffe066, 0.85);
          this.popText(G.nest.x, head.y + 10, upper(String(e.data?.stageName ?? '')), 0xffffff, 0.6, 0.35);
          // yardım edenlerin adları halka hâlinde parlar
          // iki yanda sütun hâlinde (merkezdeki canavar ve başlıkla çakışmaz)
          helpers.forEach((nm, i) => {
            const side = i % 2 ? 1 : -1;
            const x = G.nest.x + side * (G.vert ? 232 : 360);
            const y = G.nest.y - (G.vert ? 300 : 250) + Math.floor(i / 2) * 34;
            gsap.delayedCall(0.4 + i * 0.12, () => this.popName(x, y, nm));
          });
        });
        break;
      }
      case 'pollStart':
        this.rig.surprise = 0.6;
        this.snd.play('pollStart');
        break;
      case 'trait': {
        this.rig.cheer = 2.5;
        this.rig.hop = 0.5;
        const tr = String(e.data?.trait ?? '');
        const el = tr === 'element' ? ELEMENT_COLORS[String(e.data?.id ?? '')] : undefined;
        P.burst(C.star, G.nest.x, head.y + 30, n(36), { speed: 260, g: 80, tints: el ? [el, 0xffffff] : [0xffe066, 0xff8fb1, 0xffffff] });
        if (!low) P.burst(C.spark, G.nest.x, head.y + 30, 20, { speed: 160, g: 0, drag: 2, additive: true, tints: [el ?? 0xfff1c9] });
        this.popText(G.nest.x, head.y - 20, upper(String(e.data?.name ?? '')), 0xffe066, 0.8);
        this.snd.play('pollResult');
        this.snd.play('roar', this.pitch(), 200);
        break;
      }
      case 'missed':
        this.rig.surprise = 0.7;
        gsap.delayedCall(0.7, () => {
          this.rig.hop = 0.5;
          this.rig.cheer = 2;
        });
        P.burst(this.T.heart, G.nest.x, head.y + 20, n(16), { speed: 170, g: -40, life: 1.6, scale: 1.1 });
        this.popText(G.nest.x, head.y - 20, 'SENİ ÖZLEDİM!', 0xffd3dc, 0.75);
        this.snd.play('coo', this.pitch(), 200);
        break;
      case 'fruit': {
        const f = Number(e.data?.fruit ?? 0) % 4;
        const T = 0.8;
        const g = 600;
        P.spawn(this.T.fruit[f] as Texture, p.x, p.y, {
          vx: (mouth.x - p.x) / T,
          vy: (mouth.y - p.y) / T - 0.5 * g * T,
          g,
          life: T,
          spin: 8,
          scale: 1.4,
          fade: false,
        });
        gsap.delayedCall(T, () => {
          if (this.dead) return;
          this.rig.chomp = 0.7;
          P.burst(this.T.crumb, mouth.x, mouth.y, n(10), { speed: 120, g: 400, life: 0.7, tints: [0xf5d58a, 0xe8504a, 0xfff6e8], scale: 0.9 });
          this.popText(mouth.x, mouth.y - 30, 'HAM!', 0xffe066, 0.55);
          this.snd.play('munch', this.pitch(), 100);
          gsap.delayedCall(1.6, () => this.snd.play('burp', this.pitch(), 800)); // vokal grubu ≥ 1,5 sn arayla
        });
        if (p.c) p.c.hopT = 0.6;
        break;
      }
      case 'hug':
        this.rig.hug = 8;
        P.burst(this.T.heart, p.x, p.y, n(14), { speed: 140, g: -50, life: 1.5, scale: 1 });
        this.popText(G.nest.x, head.y - 20, 'SARILMA!', 0xff8fb1, 0.7);
        this.snd.play('coo', this.pitch(), 100);
        break;
      case 'toy': {
        const i = Math.max(0, Math.min(this.toyViews.length - 1, Number(e.data?.index ?? 0)));
        const v = this.toyViews[i];
        const tp = G.toys[i] ?? { x: G.nest.x, y: G.nest.y };
        P.burst(C.confetti, tp.x, tp.y - 30, n(28), { speed: 240, wobble: 40, drag: 0.8, tints: CONFETTI });
        this.popText(tp.x, tp.y - 70, `YENİ OYUNCAK: ${upper(String(e.data?.name ?? ''))}`, 0xffe066, 0.5);
        if (v) gsap.fromTo(v.s.scale, { x: 0.2, y: 0.2 }, { x: 1, y: 1, duration: 0.7, ease: 'elastic.out(1, 0.45)' });
        this.rig.cheer = 1.5;
        this.snd.play('pop');
        break;
      }
      case 'feast':
        this.rig.cheer = 3;
        P.burst(C.confetti, G.nest.x, G.nest.y - 40, n(60), { speed: 460, wobble: 50, drag: 0.8, tints: CONFETTI });
        this.popText(G.nest.x, head.y - 30, 'DEV ZİYAFET!', 0xffd89a, 0.9);
        this.snd.play('roar', this.pitch(), 200);
        break;
      case 'bekci':
      case 'lead':
        P.burst(C.star, p.x, p.y, n(30), { speed: 230, g: 70, tints: [0xffd700, 0xfff59d] });
        if (e.name === 'bekci') this.popText(G.nest.x, head.y - 50, 'YUVA BEKÇİSİ!', 0xffe066, 0.75);
        this.rig.cheer = 1.5;
        break;
      case 'scarf':
        P.burst(this.T.heart, p.x, p.y, n(10), { speed: 120, g: -60, life: 1.3, scale: 0.8 });
        this.popText(p.x, p.y - 30, 'ATKI!', 0xff8a7a, 0.5);
        break;
      case 'share':
        this.rig.sneeze = 1.4;
        gsap.delayedCall(0.85, () => {
          if (this.dead) return;
          const m2 = this.rig.toScene(this.rig.mouthLocal());
          P.burst(C.spark, m2.x, m2.y - 10, n(26), { speed: 260, g: 40, drag: 1.4, additive: true, tints: [0xfff59d, 0x9be7ff, 0xffffff] });
          P.burst(C.star, m2.x, m2.y - 10, n(14), { speed: 200, g: 60, tints: [0xfff59d, 0xffffff] });
          this.popText(m2.x, m2.y - 50, 'HAPŞU!', 0x9be7ff, 0.7);
        });
        this.snd.play('sneeze', this.pitch(), 300);
        break;
      case 'mamaRain':
        this.popText(G.nest.x, head.y - 40, 'ZİYAFET!', 0xffd89a, 0.9);
        this.rig.cheer = 3;
        for (const k of this.list) k.hopT = 0.8;
        this.snd.play('roar', this.pitch(), 300);
        break;
      case 'combo': {
        const key = e.k ?? '_';
        let cc = this.comboByKey.get(key);
        const fresh = !cc;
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
        const y = p.y - 34;
        gsap.killTweensOf(c2);
        gsap.killTweensOf(c2.scale);
        c2.position.set(Math.max(70, Math.min(this.ctx.layout.safe.x1 - 50, p.x)), y);
        c2.alpha = 1;
        const s0 = Math.min(1.6, 0.9 + rep * 0.06);
        c2.scale.set(fresh ? 0.2 : s0 * 1.5);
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
        P.burst(tier >= 3 ? C.star : this.T.heart, p.x, p.y, n(4 + tier * 4), {
          speed: 110 + tier * 30,
          g: -10,
          scale: 0.8,
          tints: tier >= 3 ? [0xffd700, 0xffffff] : undefined,
        });
        break;
      }
    }
  }

  private popName(x: number, y: number, name: string): void {
    if (this.dead || this.fx.children.length > 40) return;
    const c = this.popPool.get();
    const big = c.children[0] as BitmapText;
    const small = c.children[1] as BitmapText;
    big.text = '';
    small.text = `♥ ${name}`;
    small.tint = 0xfff1c9;
    const L = this.ctx.layout;
    c.position.set(Math.max(80, Math.min(L.safe.x1 - 80, x)), Math.max(L.safe.y0 + 240, y));
    c.alpha = 1;
    c.scale.set(0.2);
    this.fx.addChild(c);
    gsap.to(c.scale, { x: 1.25, y: 1.25, duration: 0.35, ease: 'back.out(2.5)' });
    gsap.to(c, { y: c.y - 30, alpha: 0, duration: 0.6, delay: 2.4, ease: 'power1.in', onComplete: () => this.popPool.release(c) });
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
    c.position.set(Math.max(half, Math.min(L.width - half, x)), Math.max(L.safe.y0 + 230, y));
    c.alpha = 1;
    c.scale.set(0.1);
    this.fx.addChild(c);
    gsap.to(c.scale, { x: scale, y: scale, duration: 0.3, delay, ease: 'back.out(2.5)' });
    gsap.to(c, { y: c.y - 40, alpha: 0, duration: 0.5, delay: delay + 1.6, ease: 'power1.in', onComplete: () => this.popPool.release(c) });
  }

  destroy(): void {
    this.dead = true;
    this.comboByKey.clear();
    for (const c of [...this.fx.children]) if (c instanceof Container && c.children.length === 2) this.popPool.release(c);
    this.kids.clear();
    this.snd.destroy();
    gsap.killTweensOf(this.rig.root.scale);
    if (typeof window !== 'undefined') delete (window as unknown as Record<string, unknown>).__canavar;
    this.container.destroy({ children: true });
  }
}
