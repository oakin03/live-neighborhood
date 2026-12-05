import { BitmapText, Container, Graphics, NineSliceSprite, Rectangle, Sprite, type Texture } from 'pixi.js';
import gsap from 'gsap';
import type { Effect, Snapshot, StageChar } from '../../../shared/protocol.js';
import type { ConceptScene, SceneContext } from '../../../../web/overlay/src/sceneApi.js';
import { Pool } from '../../../../web/overlay/src/pool.js';
import { FONT_SMALL, FONT_UI } from '../../../../web/overlay/src/textures.js';
import {
  BREEDS,
  F_FANCY,
  F_GLOW,
  F_GOLD,
  F_YEM,
  FORMATIONS,
  FORMATION_NAMES,
  GOLD_RING,
  RINGS,
  breedFor,
  formationPoint,
  hashKey,
  type GuvercinSceneState,
} from '../shared.js';
import { FEET, POSE, mix, loadGuvercinTextures, type GuvercinTextures, type PoseId } from './pigeon.js';
import { makeClouds, makeRoof, roofGeom, wireY, type RoofGeom, type Slot } from './roof.js';
import { GuvercinSounds } from './sounds.js';

/**
 * Güvercinlik sahnesi: çatıdaki ahşap güvercinlik + gökyüzü sahnesi. Her izleyici bir güvercin (cins/halka deterministik),
 * tüneklerde (iniş tahtaları, çatı, teller, anten, baca, taraça) slot yerleşimi; nick etiketleri ayak halkasından sarkar ve
 * ÇAKIŞMAZ (öncelik sıralı açgözlü yerleştirme, düşük öncelikliler sırayla dönüşümlü görünür).
 * Beğeni = yem (gagalama); sunucu `mode` = fly → sürü havalanıp gökte düzen uçar (daire, V, sekiz, yıldız, dalga, K4 kalp),
 * swirl → büyük uçuş (bütçeli "boids-lite" girdap: çekici nokta + kişisel yörünge, O(n)). Enerjisi dolu güvercinler uçarken
 * takla atar. Mahallenin kendi güvercinleri (isimsiz, 10 adet) az izleyicide de düzenlerin okunmasını sağlar.
 *
 * Test/teşhis kancası (sadece ?debug=1): window.__guvercin.force({ mode: 'fly', form: 2, upgrades: [...] }) gelen sahne
 * durumunu ezer; force(null) kapatır. `fps()` → app.ticker.FPS.
 * Performans: havuzlu kuşlar, kare başına bellek ayırma yok, nickler BitmapText, parçacık bütçeli, low'da iz/bulut/fener yok.
 */

const EMPTY: GuvercinSceneState = {
  v: 1,
  mode: 'perch',
  form: 0,
  appetite: 0,
  show: null,
  solo: [],
  birds: [],
  guests: [],
  upgrades: [],
  next: null,
  mn: '',
};

const RESIDENTS = 10;
const TRAIL = 6;
const CONFETTI = [0xe8504a, 0xf2b630, 0x3fae6a, 0x3f8fd9, 0xa368d8, 0xff8fb1];
const LANTERNS = [0xe8504a, 0xf2b630, 0x2bb3b3, 0xff8fb1, 0xa368d8];
const upper = (s: string) => s.toLocaleUpperCase('tr');
const cut = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));

type Kind = 'player' | 'res' | 'guest';

interface Bird {
  key: string;
  kind: Kind;
  root: Container;
  sk: Container;
  body: Sprite;
  fan: Sprite;
  kolye: Sprite;
  crown: Sprite;
  ring: Sprite;
  glow: Sprite;
  tag: Container;
  pill: NineSliceSprite;
  label: BitmapText;
  trail: Sprite[];
  trailPts: Float32Array;
  trailHead: number;
  trailAcc: number;
  breed: number;
  ringC: number;
  flags: number;
  sc: StageChar | null;
  slot: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  /** gökte mi (true) yoksa tüneğe mi (false) gidiyor */
  sky: boolean;
  perched: boolean;
  takeoffT: number;
  squash: number;
  face: 1 | -1;
  act: 'idle' | 'bob' | 'coo' | 'peck' | 'preen';
  actT: number;
  t: number;
  flap: number;
  tumble: number;
  tumbleCd: number;
  delay: number;
  h: number;
  idx: number;
  seen: number;
  lastNick: string;
  labelOn: boolean;
  prio: number;
  leaving: boolean;
  pose: PoseId | '';
  pitch: number;
  sz: number;
}

export class GuvercinScene implements ConceptScene {
  readonly id = 'guvercin';
  readonly container = new Container();
  private ctx!: SceneContext;
  private T!: GuvercinTextures;
  private G!: RoofGeom;
  private snd!: GuvercinSounds;
  private readonly skyFx = new Container();
  private readonly deco = new Container();
  private readonly world = new Container();
  private readonly labels = new Container();
  private readonly fx = new Container();
  private readonly clouds: { s: Sprite; v: number; x0: number }[] = [];
  private readonly birds = new Map<string, Bird>();
  private readonly list: Bird[] = [];
  private readonly flock: Bird[] = [];
  private readonly leavingList: Bird[] = [];
  private pool!: Pool<Bird>;
  private readonly popPool: Pool<Container>;
  private readonly comboByKey = new Map<string, Container>();
  private slotBusy: (string | null)[] = [];
  private st: GuvercinSceneState = EMPTY;
  private lastSnap: Snapshot | null = null;
  private force: Partial<GuvercinSceneState> | null = null;
  private lastForce: Partial<GuvercinSceneState> | null = null;
  private seenTick = 0;
  private labelAcc = 3;
  private labelRot = 0;
  private leadKey: string | null = null;
  private leadTag!: Container;
  private soloBanner!: Container;
  private soloBannerText!: BitmapText;
  private soloBannerPill!: NineSliceSprite;
  private showBanner!: Container;
  private showBannerText!: BitmapText;
  private showBannerPill!: NineSliceSprite;
  private heartGlow!: Sprite;
  private mode: GuvercinSceneState['mode'] = 'perch';
  private modeAt = 0;
  private time = 0;
  private seedAcc = 0;
  private cooAcc = 0;
  private dead = false;
  private readonly soloIdx = new Map<string, { i: number; b: 0 | 1; until: number }>();
  private readonly flagBuf = new Map<string, [number, number, number]>();
  // süsler
  private readonly upViews = new Map<string, Container>();
  private upSig = '';
  private lanterns: Sprite[] = [];
  private lanternGlow: Sprite[] = [];
  private flamas: Sprite[] = [];
  private flagCloth: Container | null = null;
  private flagText: BitmapText | null = null;
  private flagName = '';
  private vane: Sprite | null = null;
  private steamAcc = 0;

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
    const G = roofGeom(ctx.layout);
    this.G = G;
    this.T = await loadGuvercinTextures(ctx.app);
    this.snd = new GuvercinSounds(ctx.audio);
    const bg = makeRoof(ctx.app, G);
    this.slotBusy = G.slots.map(() => null);
    this.world.sortableChildren = true;
    this.deco.sortableChildren = true;
    this.container.addChild(bg, this.skyFx, this.deco, this.world, this.labels, this.fx);

    // bulutlar (medium/high'da kayar)
    const ct = makeClouds(ctx.app);
    const cy = G.vert ? [150, 250, 330] : [90, 150, 60];
    ct.forEach((t, i) => {
      const s = new Sprite(t);
      s.alpha = 0.75;
      const x0 = (hashKey(`c${i}`) % 1000) / 1000;
      s.position.set(x0 * G.W, cy[i] as number);
      bg.addChild(s);
      this.clouds.push({ s, v: 5 + i * 3, x0 });
    });

    // K4 kalp ışık yolu (bir kez pişirilir)
    this.heartGlow = this.makeHeartGlow();
    this.skyFx.addChild(this.heartGlow);

    this.buildDeco();
    this.buildBanners();

    this.pool = new Pool<Bird>(
      () => this.makeBird(),
      (b) => {
        b.root.visible = false;
        b.root.removeFromParent();
        b.tag.removeFromParent();
        for (const s of b.trail) s.visible = false;
        b.sc = null;
        if (b.slot >= 0 && this.slotBusy[b.slot] === b.key) this.slotBusy[b.slot] = null;
        b.slot = -1;
      },
    );

    // mahallenin kendi güvercinleri (isimsiz) — baca, anten, zemin
    const pref = G.slots.map((s, i) => ({ s, i })).filter(({ s }) => s.kind === 'chimney' || s.kind === 'antenna' || s.kind === 'floor');
    for (let i = 0; i < RESIDENTS; i++) {
      const key = `res:${i}`;
      const b = this.pool.get();
      this.initBird(b, key, 'res', breedFor(key), hashKey(key) % RINGS.length);
      const p = pref[(i * 7) % Math.max(1, pref.length)];
      let slot = p && this.slotBusy[p.i] === null ? p.i : -1;
      if (slot < 0) slot = this.freeSlot(true);
      b.slot = slot;
      if (slot >= 0) this.slotBusy[slot] = key;
      const sl = this.slotOf(b);
      b.x = sl.x;
      b.y = sl.y;
      b.perched = true;
      b.sky = false;
      b.face = sl.face;
      this.addBird(b);
    }

    if (typeof location !== 'undefined' && new URLSearchParams(location.search).has('debug'))
      (window as unknown as Record<string, unknown>).__guvercin = {
        force: (p: Partial<GuvercinSceneState> | null) => (this.force = p),
        fps: () => ctx.app.ticker.FPS,
        count: () => this.list.length,
        atlas: this.T.atlasSize,
        source: this.T.source,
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

  private makeHeartGlow(): Sprite {
    const G = this.G;
    const R = G.sky.ry * 1.1;
    const g = new Graphics();
    const w = R * 2.6;
    const h = R * 2.6;
    for (let i = 0; i < 160; i++) {
      const p = formationPoint(FORMATIONS.indexOf('kalp'), i, 160, 0);
      const x = w / 2 + p.x * R * 1.12;
      const y = h / 2 + p.y * R;
      g.circle(x, y, 9).fill({ color: 0xff8fb1, alpha: 0.12 });
      g.circle(x, y, 4).fill({ color: 0xffd3dc, alpha: 0.35 });
    }
    const c = new Container();
    c.addChild(g);
    const tex = this.ctx.app.renderer.generateTexture({ target: c, frame: new Rectangle(0, 0, w, h), resolution: 1, antialias: true });
    c.destroy({ children: true });
    const s = new Sprite(tex);
    s.anchor.set(0.5);
    s.blendMode = 'add';
    s.position.set(G.sky.cx, G.sky.cy);
    s.alpha = 0;
    s.visible = false;
    return s;
  }

  private buildBanners(): void {
    // lider etiketi
    this.leadTag = new Container();
    const lp = this.pillOf(0x5a3300, 24);
    const lt = this.txt(FONT_SMALL, 15, 0xffe066, 0.5, 0.5);
    lt.text = 'GÜVERCİN AĞASI';
    lp.width = lt.width + 22;
    lp.position.set(-lp.width / 2, -12);
    this.leadTag.addChild(lp, lt);
    this.leadTag.visible = false;
    this.labels.addChild(this.leadTag);
    // taklacı bandı
    this.soloBanner = new Container();
    this.soloBannerPill = this.pillOf(0x2a1a12, 26);
    this.soloBannerPill.alpha = 0.85;
    this.soloBannerText = this.txt(FONT_SMALL, 16, 0xfff1c9, 0.5, 0.5);
    this.soloBanner.addChild(this.soloBannerPill, this.soloBannerText);
    this.soloBanner.visible = false;
    this.labels.addChild(this.soloBanner);
    // sürü gösterisi bandı
    this.showBanner = new Container();
    this.showBannerPill = this.pillOf(0x7a2448, 30);
    this.showBannerPill.alpha = 0.9;
    this.showBannerText = this.txt(FONT_SMALL, 17, 0xffe3ec, 0.5, 0.5);
    this.showBanner.addChild(this.showBannerPill, this.showBannerText);
    this.showBanner.visible = false;
    const G = this.G;
    this.showBanner.position.set(G.sky.cx, G.vert ? 492 : G.parapetY - 34);
    this.labels.addChild(this.showBanner);
  }

  private buildDeco(): void {
    const G = this.G;
    const D = G.deco;
    const U = this.T.up;
    const mk = (id: string) => {
      const c = new Container();
      c.visible = false;
      this.deco.addChild(c);
      this.upViews.set(id, c);
      return c;
    };
    // tünekler
    {
      const c = mk('tunek');
      for (const p of D.tunek) {
        const s = new Sprite(U.tunek);
        s.position.set(p.x, p.y);
        c.addChild(s);
      }
    }
    // saksılar
    {
      const c = mk('saksi');
      c.zIndex = 9000;
      for (const p of D.saksi) {
        const s = new Sprite(U.saksi);
        s.position.set(p.x, p.y + 1);
        c.addChild(s);
      }
      // saksılar kuşların önünde (tahta ucu / korkuluk)
      c.removeFromParent();
      this.world.addChild(c);
    }
    // yemlik
    {
      const c = mk('yemlik');
      const s = new Sprite(U.yemlik);
      s.position.set(D.yemlik.x, D.yemlik.y);
      c.addChild(s);
    }
    // fenerler
    {
      const c = mk('fener');
      const g = new Graphics();
      c.addChild(g);
      let k = 0;
      for (const w of D.fener) {
        const n = 24;
        for (let i = 0; i < n; i++) {
          const xa = w.x0 + ((w.x1 - w.x0) * i) / n;
          const xb = w.x0 + ((w.x1 - w.x0) * (i + 1)) / n;
          g.moveTo(xa, wireY(w, xa)).lineTo(xb, wireY(w, xb)).stroke({ width: 1.4, color: 0x3b2a20, alpha: 0.8 });
        }
        for (let i = 1; i <= 3; i++) {
          const x = w.x0 + ((w.x1 - w.x0) * i) / 4;
          const y = wireY(w, x);
          const gl = new Sprite(this.ctx.common.soft);
          gl.anchor.set(0.5);
          gl.blendMode = 'add';
          gl.scale.set(0.2);
          gl.position.set(x, y + 12);
          const col = LANTERNS[k++ % LANTERNS.length] as number;
          gl.tint = mix(col, 0xffffff, 0.4);
          const s = new Sprite(U.fener);
          s.position.set(x, y);
          s.tint = col;
          c.addChild(gl, s);
          this.lanterns.push(s);
          this.lanternGlow.push(gl);
        }
      }
    }
    // bayrak
    {
      const c = mk('bayrak');
      const pole = new Sprite(U.bayrak);
      pole.position.set(D.bayrak.x, D.bayrak.y);
      const cloth = new Container();
      cloth.position.set(D.bayrak.x, D.bayrak.y - 92);
      const cs = new Sprite(U.bayrakBez);
      cs.tint = 0xe8504a;
      cs.scale.x = -1;
      const t = this.txt(FONT_SMALL, 14, 0xfff6e8, 0.5, 0.5);
      t.position.set(-56, 20);
      cloth.addChild(cs, t);
      c.addChild(cloth, pole);
      this.flagCloth = cloth;
      this.flagText = t;
    }
    // rüzgâr gülü
    {
      const c = mk('ruzgar');
      const s = new Sprite(U.ruzgar);
      s.position.set(D.ruzgar.x, D.ruzgar.y);
      c.addChild(s);
      this.vane = s;
    }
    // büyük kümes katı
    {
      const c = mk('kat');
      const s = new Sprite(U.kat);
      s.position.set(D.kat.x, D.kat.y);
      c.addChild(s);
    }
    // flamalar
    {
      const c = mk('flama');
      const w = D.flama;
      let k = 0;
      for (let x = w.x0 + 14; x < w.x1 - 8; x += 22) {
        const s = new Sprite(U.flama);
        s.position.set(x, wireY(w, x) + 1);
        s.tint = CONFETTI[k++ % CONFETTI.length] as number;
        c.addChild(s);
        this.flamas.push(s);
      }
    }
    // çay köşesi
    {
      const c = mk('cay');
      const s = new Sprite(U.semaver);
      s.position.set(D.cay.x, D.cay.y);
      c.addChild(s);
      c.zIndex = 9000;
      c.removeFromParent();
      this.world.addChild(c);
    }
  }

  private makeBird(): Bird {
    const T = this.T;
    const root = new Container();
    const sk = new Container();
    sk.y = -FEET;
    const glow = new Sprite(this.ctx.common.soft);
    glow.anchor.set(0.5);
    glow.blendMode = 'add';
    glow.tint = 0xffe08a;
    glow.scale.set(0.32);
    glow.y = -FEET;
    glow.visible = false;
    const fan = new Sprite(T.fan[0] as Texture);
    fan.position.set(-13, 3);
    fan.rotation = -0.35;
    fan.visible = false;
    const body = new Sprite(T.pg[0]?.idle as Texture);
    const ring = new Sprite(T.ring);
    ring.position.set(4.6, 13);
    const kolye = new Sprite(T.kolye);
    kolye.visible = false;
    const crown = new Sprite(T.crown);
    crown.visible = false;
    sk.addChild(fan, body, ring, kolye, crown);
    root.addChild(glow, sk);
    const tag = new Container();
    const fs = Math.max(14, this.ctx.nickFontSize - 3);
    const pill = this.pillOf(0x2a1a12, fs + 6);
    pill.alpha = 0.86;
    const label = new BitmapText({ text: '', style: { fontFamily: this.ctx.fonts.nick, fontSize: fs } });
    label.anchor.set(0.5, 0);
    label.y = 2;
    const knot = new Sprite(T.ring);
    knot.anchor.set(0.5);
    knot.scale.set(0.8, 1.4);
    knot.y = -1;
    tag.addChild(knot, pill, label);
    return {
      key: '',
      kind: 'player',
      root,
      sk,
      body,
      fan,
      kolye,
      crown,
      ring,
      glow,
      tag,
      pill,
      label,
      trail: [],
      trailPts: new Float32Array(TRAIL * 2),
      trailHead: 0,
      trailAcc: 0,
      breed: 0,
      ringC: 0,
      flags: 0,
      sc: null,
      slot: -1,
      x: 0,
      y: 0,
      vx: 0,
      vy: 0,
      sky: false,
      perched: false,
      takeoffT: 0,
      squash: 0,
      face: 1,
      act: 'idle',
      actT: 0,
      t: 0,
      flap: 0,
      tumble: -1,
      tumbleCd: 0,
      delay: 0,
      h: 0,
      idx: 0,
      seen: 0,
      lastNick: '\u0000',
      labelOn: false,
      prio: 0,
      leaving: false,
      pose: '',
      pitch: 1,
      sz: 1,
    };
  }

  private initBird(b: Bird, key: string, kind: Kind, breed: number, ring: number): void {
    const h = hashKey(key);
    b.key = key;
    b.kind = kind;
    b.h = h;
    b.breed = Math.max(0, Math.min(BREEDS.length - 1, breed));
    b.ringC = RINGS[ring % RINGS.length] as number;
    b.flags = 0;
    b.t = (h % 1000) / 97;
    b.delay = ((h >>> 10) % 1000) / 900;
    b.act = 'idle';
    b.actT = 0.5 + ((h >>> 4) % 100) / 40;
    b.tumble = -1;
    b.tumbleCd = 1 + ((h >>> 6) % 100) / 40;
    b.vx = 0;
    b.vy = 0;
    b.squash = 0;
    b.takeoffT = 0;
    b.lastNick = '\u0000';
    b.labelOn = false;
    b.leaving = false;
    b.pose = '';
    b.pitch = 0.9 + ((h >>> 12) % 100) / 400;
    b.sz = 1;
    b.tag.alpha = 0;
    b.tag.visible = false;
    b.trailHead = 0;
    b.trailAcc = 0;
    b.root.visible = true;
    b.root.scale.set(this.G.bs);
    b.sk.rotation = 0;
    b.sk.scale.set(1);
    b.fan.texture = this.T.fan[b.breed] as Texture;
  }

  private addBird(b: Bird): void {
    this.world.addChild(b.root);
    if (b.kind === 'player') this.labels.addChild(b.tag);
    this.birds.set(b.key, b);
    this.list.push(b);
  }

  // ------------------------------------------------------------ yuvalar

  private upgradesSet = new Set<string>();

  private freeSlot(resident = false): number {
    const S = this.G.slots;
    for (let i = 0; i < S.length; i++) {
      const s = S[i] as Slot;
      if (this.slotBusy[i] !== null) continue;
      if (s.need && !this.upgradesSet.has(s.need)) continue;
      if (resident && s.kind === 'board') continue;
      return i;
    }
    return -1;
  }

  private slotOf(b: Bird): Slot {
    if (b.key === this.leadKey && b.kind === 'player') return this.G.lead;
    const s = b.slot >= 0 ? this.G.slots[b.slot] : undefined;
    if (s) return s;
    // yer yoksa: zeminde deterministik bir nokta
    const G = this.G;
    return { x: 40 + (b.h % Math.max(1, G.W - 80)), y: G.vert ? 1040 : 650, s: G.bs, kind: 'floor', face: b.h & 1 ? 1 : -1 };
  }

  // ------------------------------------------------------------ senkron

  private syncBirds(s: Snapshot, st: GuvercinSceneState): void {
    this.seenTick++;
    const fl = this.flagBuf;
    fl.clear();
    for (const [k, br, rg, f] of st.birds) fl.set(k, [br, rg, f]);
    const G = this.G;
    // oyuncular
    for (const sc of s.stage) {
      let b = this.birds.get(sc.k);
      const info = fl.get(sc.k);
      if (!b) {
        b = this.pool.get();
        this.initBird(b, sc.k, 'player', info?.[0] ?? breedFor(sc.k), info?.[1] ?? hashKey(sc.k));
        b.slot = this.freeSlot();
        if (b.slot >= 0) this.slotBusy[b.slot] = sc.k;
        const sl = this.slotOf(b);
        // uzaktan uçarak gelir
        b.x = sl.x < G.W / 2 ? -50 : G.W + 50;
        b.y = G.sky.cy - G.sky.ry - 40 + (b.h % 80);
        b.perched = false;
        b.sky = false;
        this.addBird(b);
      }
      if (info) {
        if (info[0] !== b.breed) {
          b.breed = info[0];
          b.fan.texture = this.T.fan[b.breed] as Texture;
          b.pose = '';
        }
        b.ringC = RINGS[info[1] % RINGS.length] as number;
        b.flags = info[2];
      }
      b.sc = sc;
      b.seen = this.seenTick;
    }
    // misafirler
    for (const g of st.guests) {
      const key = `guest:${g.id}`;
      let b = this.birds.get(key);
      if (!b) {
        b = this.pool.get();
        this.initBird(b, key, 'guest', breedFor(key), hashKey(key));
        b.slot = this.freeSlot(true);
        if (b.slot >= 0) this.slotBusy[b.slot] = key;
        b.x = G.far.x + (b.h % 60);
        b.y = G.far.y + (b.h % 50);
        b.flags = F_GLOW;
        this.addBird(b);
      }
      b.seen = this.seenTick;
    }
    for (let i = this.list.length - 1; i >= 0; i--) {
      const b = this.list[i] as Bird;
      if (b.kind === 'res' || b.seen === this.seenTick) continue;
      // ayrılan kuş uzağa uçar, sonra havuza döner
      this.list.splice(i, 1);
      this.birds.delete(b.key);
      if (b.slot >= 0 && this.slotBusy[b.slot] === b.key) this.slotBusy[b.slot] = null;
      b.slot = -1;
      b.leaving = true;
      b.tag.visible = false;
      this.leavingList.push(b);
    }
    // gösteri (solo) indeksleri
    this.soloIdx.clear();
    st.solo.forEach((so, i) => {
      this.soloIdx.set(so.k, { i, b: so.b, until: so.until });
    });
    // düzen sırası: lider → oyuncular (sahne sırası) → misafirler → mahalle güvercinleri
    const F = this.flock;
    F.length = 0;
    const lead = this.leadKey ? this.birds.get(this.leadKey) : undefined;
    if (lead) F.push(lead);
    for (const sc of s.stage) {
      const b = this.birds.get(sc.k);
      if (b && b !== lead && !this.soloIdx.has(b.key)) F.push(b);
    }
    for (const b of this.list) if (b.kind === 'guest') F.push(b);
    for (const b of this.list) if (b.kind === 'res') F.push(b);
    F.forEach((b, i) => {
      b.idx = i;
    });
  }

  // ------------------------------------------------------------ kuş adımı

  private formTarget(b: Bird, n: number, out: { x: number; y: number }): void {
    const G = this.G;
    const sk = G.sky;
    const st = this.st;
    if (this.mode === 'swirl') {
      // boids-lite girdap: dolaşan çekici + kişisel yörünge, nefes alan anizotropik ölçek
      const t = this.time;
      const ax = sk.cx + Math.sin(t * 0.37) * sk.rx * 0.3;
      const ay = sk.cy + Math.sin(t * 0.61 + 1) * sk.ry * 0.22;
      const h = b.h;
      const rr = Math.sqrt(((h >>> 3) % 1000) / 1000);
      const th = (h % 628) / 100 + t * (0.7 + ((h >>> 13) % 100) / 160) * ((h >>> 20) & 1 ? 1 : 0.6);
      const phi = t * 0.23;
      const sx = sk.rx * (0.78 + 0.2 * Math.sin(t * 0.9));
      const sy = sk.ry * (0.85 + 0.2 * Math.cos(t * 0.7));
      const lx = Math.cos(th) * rr * sx;
      const ly = Math.sin(th) * rr * sy;
      const c = Math.cos(phi) * 0.35;
      out.x = ax + lx - ly * c;
      out.y = ay + ly + lx * c * 0.4;
      return;
    }
    const form = st.form;
    const id = FORMATIONS[form] ?? 'daire';
    const caps: Record<string, number> = { daire: G.vert ? 34 : 40, v: 31, sekiz: 36, yildiz: 36, dalga: G.vert ? 22 : 32, kalp: 36 };
    const cap = caps[id] ?? 30;
    const L = Math.max(1, Math.ceil(n / cap));
    const layer = b.idx % L;
    const j = Math.floor(b.idx / L);
    const nl = Math.ceil((n - layer) / L);
    const p = formationPoint(form, j, nl, this.time + layer * 0.35);
    const closed = id === 'daire' || id === 'yildiz' || id === 'kalp';
    if (closed) {
      const R = sk.ry * (id === 'kalp' ? 1.1 : 1) * (1 - layer * 0.27);
      out.x = sk.cx + p.x * R * 1.12;
      out.y = sk.cy + p.y * R;
    } else {
      const off = layer === 0 ? 0 : (layer % 2 ? 1 : -1) * Math.ceil(layer / 2) * 34;
      out.x = sk.cx + p.x * sk.rx * (1 - layer * 0.08);
      out.y = sk.cy + p.y * sk.ry + off;
    }
    // kişisel küçük salınım (canlı görünsün)
    out.x += Math.sin(this.time * 1.7 + b.h) * 4;
    out.y += Math.cos(this.time * 1.3 + b.h * 0.7) * 3;
  }

  private readonly tgt = { x: 0, y: 0 };

  private stepBird(b: Bird, dt: number, low: boolean, now: number): void {
    const G = this.G;
    b.t += dt;
    const sc = b.sc;
    const solo = this.soloIdx.get(b.key);
    const lead = b.kind === 'player' && b.key === this.leadKey;
    // gökte mi olmalı? (sürü modu, gecikmeli; gösteri)
    let wantSky = false;
    if (b.leaving) wantSky = true;
    else if (solo) wantSky = true;
    else if (this.mode !== 'perch') wantSky = this.time - this.modeAt >= b.delay;
    else wantSky = this.time - this.modeAt < b.delay && b.sky;
    if (b.kind === 'player' && (b.flags & F_YEM) !== 0 && this.mode === 'perch') wantSky = false;
    if (wantSky && !b.sky) {
      b.sky = true;
      if (b.perched) {
        b.perched = false;
        b.takeoffT = 0.22;
        b.vy = -240;
        b.vx = b.face * 60;
        if (!low && Math.random() < 0.25) this.snd.play('flutter', b.pitch, 250);
      }
    } else if (!wantSky && b.sky) b.sky = false;

    const tg = this.tgt;
    let landing = false;
    if (b.leaving) {
      tg.x = G.far.x + 120;
      tg.y = G.far.y - 60;
    } else if (solo) {
      const sp = G.solo[solo.i % G.solo.length] as { x: number; y: number };
      if (solo.b) {
        const a = b.t * 2.6;
        tg.x = sp.x + Math.cos(a) * 60;
        tg.y = sp.y + Math.sin(a) * 34;
      } else {
        const sl = this.slotOf(b);
        tg.x = sl.x;
        tg.y = sl.y - 110;
      }
    } else if (b.sky) this.formTarget(b, this.flock.length, tg);
    else {
      const sl = this.slotOf(b);
      tg.x = sl.x;
      tg.y = sl.y;
      landing = true;
    }

    // ---- hareket
    if (b.perched) {
      const sl = this.slotOf(b);
      b.x = sl.x;
      b.y = sl.y;
    } else {
      let ty = tg.y;
      const dx = tg.x - b.x;
      const dy0 = tg.y - b.y;
      const dist = Math.hypot(dx, dy0);
      if (landing && dist > 40) ty -= Math.min(70, dist * 0.35); // yukarıdan süzülerek kon
      const k = landing ? 5.5 : 6.5;
      const d = landing ? 4.6 : 3.6;
      b.vx += ((tg.x - b.x) * k - b.vx * d) * dt;
      b.vy += ((ty - b.y) * k - b.vy * d) * dt;
      const sp = Math.hypot(b.vx, b.vy);
      const max = b.leaving ? 420 : 640;
      if (sp > max) {
        b.vx *= max / sp;
        b.vy *= max / sp;
      }
      b.x += b.vx * dt;
      b.y += b.vy * dt;
      if (landing && dist < 3 && sp < 60) {
        b.perched = true;
        b.vx = b.vy = 0;
        b.squash = 0.14;
        b.face = this.slotOf(b).face;
        b.act = 'idle';
        b.actT = 0.6 + Math.random();
      }
      if (b.takeoffT > 0) b.takeoffT -= dt;
      if (Math.abs(b.vx) > 18) b.face = b.vx > 0 ? 1 : -1;
      if (b.sky && this.mode === 'fly' && FORMATIONS[this.st.form] === 'v') b.face = 1;
    }

    // ---- taklacı (uçuşta enerji dolu / gösteri) — takla = geriye tam dönüş
    if (b.tumble >= 0) {
      b.tumble += dt / 0.72;
      if (b.tumble >= 1) b.tumble = -1;
    } else if (!b.perched) {
      b.tumbleCd -= dt;
      const special = !!sc?.s && b.sky;
      const want = (solo && b.sky) || special;
      if (want && b.tumbleCd <= 0 && !b.leaving) {
        b.tumble = 0;
        b.tumbleCd = solo?.b ? 0.5 : solo ? 4 : 2.2 + (b.h % 100) / 60;
        if (!low && (solo || Math.random() < 0.3)) this.snd.play('clap', b.pitch, 200);
        if (!low && this.ctx.particles.free > 40)
          this.ctx.particles.burst(this.ctx.common.spark, b.x, b.y - FEET, 4, { speed: 70, g: 0, drag: 2, additive: true, life: 0.5, tints: [0xfff1c9] });
      }
    }

    // ---- poz
    let pose: PoseId;
    let rot = 0;
    let sy = 1;
    if (b.perched) {
      b.actT -= dt;
      if (b.actT <= 0) this.chooseAct(b);
      const yem = (b.flags & F_YEM) !== 0;
      const act = yem ? 'peck' : b.act;
      switch (act) {
        case 'bob':
          pose = Math.floor(b.t * 5.5) % 2 ? 'bob' : 'idle';
          break;
        case 'coo':
          pose = 'coo';
          sy = 1 + Math.max(0, Math.sin(b.t * 7)) * 0.05;
          break;
        case 'peck':
          pose = Math.floor(b.t * 7) % 2 ? 'peck' : 'idle';
          if (pose === 'peck' && !low && Math.random() < dt * 2) this.snd.play('peck', b.pitch, 120);
          break;
        case 'preen':
          pose = 'preen';
          break;
        default:
          pose = (b.t + (b.h % 7)) % 3.4 < 0.13 ? 'blink' : 'idle';
      }
      if (b.squash > 0) {
        b.squash -= dt;
        sy *= 1 - Math.max(0, b.squash) * 0.6;
      }
      if (!low && act === 'idle') rot = Math.sin(b.t * 1.6 + b.h) * 0.02;
    } else {
      const sp = Math.hypot(b.vx, b.vy);
      const dLand = landing ? Math.hypot(tg.x - b.x, tg.y - b.y) : 999;
      if (b.takeoffT > 0) pose = 'takeoff';
      else if (landing && dLand < 55) pose = 'land';
      else {
        const climbing = b.vy < -40 || sp > 160;
        b.flap += dt * (climbing ? 12 : 7);
        const glide = !climbing && Math.floor(b.t * 0.6 + (b.h % 10)) % 3 === 0;
        pose = glide ? 'glide' : (`fly${Math.floor(b.flap) % 4}` as PoseId);
      }
      rot = clamp(b.vy * 0.0011, -0.35, 0.35) * b.face;
      if (b.tumble >= 0) {
        const e = b.tumble < 0.5 ? 2 * b.tumble * b.tumble : 1 - (-2 * b.tumble + 2) ** 2 / 2;
        rot = -Math.PI * 2 * e * b.face;
        if (b.tumble > 0.1 && b.tumble < 0.9) pose = 'tumble';
      }
    }
    if (pose !== b.pose) {
      b.pose = pose;
      b.body.texture = this.T.pg[b.breed]?.[pose] as Texture;
      const P = POSE[pose];
      const perchPose = pose === 'idle' || pose === 'blink' || pose === 'bob' || pose === 'coo' || pose === 'peck' || pose === 'preen';
      b.ring.visible = perchPose || pose === 'land';
      b.fan.visible = perchPose && (b.flags & F_FANCY) !== 0;
      b.kolye.position.set(P.head[0] - 3, P.head[1] + 8.5);
      b.crown.position.set(P.head[0] - 1, P.head[1] - 9);
    }
    const fancy = (b.flags & F_FANCY) !== 0;
    if (b.fan.visible !== (fancy && b.ring.visible && pose !== 'land')) b.fan.visible = fancy && b.ring.visible && pose !== 'land';
    b.kolye.visible = fancy && pose !== 'tumble';
    b.crown.visible = lead;
    b.ring.tint = (b.flags & F_GOLD) !== 0 ? GOLD_RING : b.ringC;
    const glowOn = (b.flags & (F_GLOW | F_YEM)) !== 0 || !!solo?.b || lead;
    b.glow.visible = glowOn && !low;
    if (b.glow.visible) b.glow.alpha = 0.55 + Math.sin(b.t * 5) * 0.2;

    b.root.position.set(Math.round(b.x), Math.round(b.y));
    b.root.zIndex = b.perched ? b.y : 5000 + b.y;
    const wantSz = b.sky || b.leaving ? 0.74 : 1;
    b.sz += (wantSz - b.sz) * Math.min(1, dt * 2.5);
    const sc0 = b.sz * (lead ? 1.12 : 1) * G.bs;
    b.root.scale.set(sc0);
    b.sk.scale.set(b.face, sy);
    b.sk.rotation = rot;

    // iz (K4 gösterisi / büyük uçuş) — medium/high
    const trails = !low && !b.perched && (this.st.show !== null || this.mode === 'swirl' || !!solo?.b);
    if (trails) this.stepTrail(b, dt, solo?.b ? 0xffe08a : this.st.show ? 0xff8fb1 : 0xfff1c9);
    else if (b.trail.length && (b.trail[0] as Sprite).visible) for (const s of b.trail) s.visible = false;

    // etiket
    if (b.kind === 'player' && sc) {
      if (b.lastNick !== sc.n) {
        b.lastNick = sc.n;
        b.label.text = cut(sc.n, 13);
        b.pill.width = b.label.width + 14;
        b.pill.position.set(-b.pill.width / 2, 0);
      }
      const rc = (b.flags & F_GOLD) !== 0 ? GOLD_RING : b.ringC;
      b.pill.tint = mix(rc, 0x2a1a12, 0.5);
      (b.tag.children[0] as Sprite).tint = rc;
      const hw = b.pill.width / 2 + 4;
      b.tag.position.set(clamp(b.root.x, hw, G.W - hw), b.root.y + 5);
      const target = b.labelOn && b.perched && !lead && !solo ? 1 : 0;
      b.tag.alpha = target ? b.tag.alpha + (1 - b.tag.alpha) * Math.min(1, dt * 6) : 0;
      b.tag.visible = b.tag.alpha > 0.02;
    }
    void now;
  }

  private stepTrail(b: Bird, dt: number, tint: number): void {
    if (!b.trail.length) {
      for (let i = 0; i < TRAIL; i++) {
        const s = new Sprite(this.ctx.common.soft);
        s.anchor.set(0.5);
        s.blendMode = 'add';
        s.visible = false;
        this.skyFx.addChild(s);
        b.trail.push(s);
      }
      for (let i = 0; i < TRAIL; i++) {
        b.trailPts[i * 2] = b.x;
        b.trailPts[i * 2 + 1] = b.y - FEET;
      }
    }
    b.trailAcc += dt;
    if (b.trailAcc >= 0.05) {
      b.trailAcc = 0;
      b.trailHead = (b.trailHead + 1) % TRAIL;
      b.trailPts[b.trailHead * 2] = b.x;
      b.trailPts[b.trailHead * 2 + 1] = b.y - FEET * this.G.bs;
    }
    for (let k = 0; k < TRAIL; k++) {
      const i = (b.trailHead - k + TRAIL) % TRAIL;
      const s = b.trail[k] as Sprite;
      s.visible = true;
      s.tint = tint;
      s.position.set(b.trailPts[i * 2] as number, b.trailPts[i * 2 + 1] as number);
      const f = 1 - k / TRAIL;
      s.alpha = 0.5 * f;
      s.scale.set(0.05 + 0.07 * f);
    }
  }

  private chooseAct(b: Bird): void {
    const ap = this.st.appetite;
    const r = Math.random();
    const pPeck = 0.12 + ap * 0.7;
    if (r < pPeck) {
      b.act = 'peck';
      b.actT = 0.6 + Math.random() * 0.8;
    } else if (r < pPeck + 0.18) {
      b.act = 'bob';
      b.actT = 0.8 + Math.random() * 0.6;
    } else if (r < pPeck + 0.3) {
      b.act = 'coo';
      b.actT = 1.1;
      this.cooAcc++;
    } else if (r < pPeck + 0.4) {
      b.act = 'preen';
      b.actT = 1.2 + Math.random();
    } else {
      b.act = 'idle';
      b.actT = 1.2 + Math.random() * 2.5;
    }
  }

  /** Etiket çakışma önleyici: öncelik sıralı açgözlü yerleştirme; düşük öncelikliler sırayla (dönüşümlü) görünür. */
  private cullLabels(): void {
    this.labelRot++;
    const L = this.list;
    const cand: Bird[] = [];
    for (const b of L) {
      b.labelOn = false;
      const sc = b.sc;
      if (b.kind !== 'player' || !sc || !b.perched || b.key === this.leadKey) continue;
      let p = 0;
      if (b.flags & F_GLOW) p += 400;
      if (b.flags & F_YEM) p += 300;
      if (b.flags & F_FANCY) p += 120;
      if (b.flags & F_GOLD) p += 60;
      p += (sc.ri ?? 0) * 40 + (sc.e ?? 0) * 60;
      p += ((b.h + this.labelRot * 7919) % 97) * 1.2;
      b.prio = p;
      cand.push(b);
    }
    cand.sort((a, c) => c.prio - a.prio);
    const placed: number[] = [];
    const h = Math.max(14, this.ctx.nickFontSize - 3) + 9;
    const W = this.G.W;
    for (const b of cand) {
      const w = b.pill.width + 6;
      const x0 = clamp(b.x - w / 2, 4, W - w - 4);
      const y0 = b.y + 4;
      let ok = true;
      for (let i = 0; i < placed.length; i += 4)
        if (x0 < (placed[i + 2] as number) && x0 + w > (placed[i] as number) && y0 < (placed[i + 3] as number) && y0 + h > (placed[i + 1] as number)) {
          ok = false;
          break;
        }
      b.labelOn = ok;
      if (ok) placed.push(x0, y0, x0 + w, y0 + h);
    }
  }

  // ------------------------------------------------------------ süsler

  private syncDeco(st: GuvercinSceneState): void {
    const sig = st.upgrades.join(',');
    if (sig !== this.upSig) {
      this.upSig = sig;
      this.upgradesSet = new Set(st.upgrades);
      for (const [id, c] of this.upViews) c.visible = this.upgradesSet.has(id);
    }
    const name = upper(cut(st.mn || 'Bizim Mahalle', 14));
    if (this.flagText && name !== this.flagName) {
      this.flagName = name;
      this.flagText.text = name;
      this.flagText.scale.set(Math.min(1, 96 / Math.max(1, this.flagText.width / this.flagText.scale.x)));
    }
  }

  private animDeco(dt: number, low: boolean): void {
    if (low) return;
    const t = this.time;
    if (this.flagCloth?.parent?.visible) this.flagCloth.skew.y = Math.sin(t * 3) * 0.06;
    if (this.vane?.parent?.visible) this.vane.scale.x = Math.cos(t * 0.35) * 0.9 + (Math.cos(t * 0.35) >= 0 ? 0.1 : -0.1);
    if (this.lanterns[0]?.parent?.visible)
      for (let i = 0; i < this.lanterns.length; i++) {
        (this.lanterns[i] as Sprite).rotation = Math.sin(t * 1.6 + i) * 0.08;
        (this.lanternGlow[i] as Sprite).alpha = 0.6 + Math.sin(t * 2.2 + i * 1.3) * 0.25;
      }
    if (this.flamas[0]?.parent?.visible) for (let i = 0; i < this.flamas.length; i++) (this.flamas[i] as Sprite).rotation = Math.sin(t * 2.4 + i * 0.7) * 0.18;
    const cay = this.upViews.get('cay');
    if (cay?.visible) {
      this.steamAcc += dt;
      if (this.steamAcc > 0.5) {
        this.steamAcc = 0;
        const D = this.G.deco.cay;
        this.ctx.particles.spawn(this.ctx.common.soft, D.x - 12, D.y - 90, {
          vx: 4,
          vy: -22,
          g: 0,
          life: 2,
          scale: 0.06,
          scaleEnd: 0.16,
          alpha: 0.35,
          wobble: 10,
        });
      }
    }
  }

  // ------------------------------------------------------------ kare

  update(s: Snapshot, dtMs: number, nowMs: number): void {
    const dt = Math.min(0.1, dtMs / 1000);
    this.time += dt;
    const fresh = s !== this.lastSnap || this.force !== this.lastForce;
    this.lastSnap = s;
    this.lastForce = this.force;
    const raw = (s.scene as GuvercinSceneState | null) ?? EMPTY;
    const st: GuvercinSceneState = !fresh ? this.st : this.force ? { ...EMPTY, ...raw, ...this.force } : raw.v === 1 ? raw : EMPTY;
    this.st = st;
    const low = this.ctx.quality() === 'low';
    this.snd.apply(s.audio);
    if (fresh) {
      const lk = s.lead?.k ?? null;
      if (lk !== this.leadKey) this.leadKey = lk;
      const ln = upper(cut(s.leadRoleName || 'Güvercin Ağası', 16));
      const lt = this.leadTag.children[1] as BitmapText;
      if (lt.text !== ln) {
        lt.text = ln;
        const lp = this.leadTag.children[0] as NineSliceSprite;
        lp.width = lt.width + 22;
        lp.position.set(-lp.width / 2, -12);
      }
      if (st.mode !== this.mode) {
        this.mode = st.mode;
        this.modeAt = this.time;
      }
      this.syncDeco(st);
      this.syncBirds(s, st);
    }
    for (const b of this.list) this.stepBird(b, dt, low, s.now);
    for (let i = this.leavingList.length - 1; i >= 0; i--) {
      const b = this.leavingList[i] as Bird;
      this.stepBird(b, dt, low, s.now);
      if (b.x > this.G.W + 60 || b.y < -80) {
        this.leavingList.splice(i, 1);
        this.pool.release(b);
      }
    }
    this.labelAcc += dt;
    if (this.labelAcc >= 2.6) {
      this.labelAcc = 0;
      this.cullLabels();
    }
    this.updateBanners(st);
    this.feed(s, dt, low);
    this.animDeco(dt, low);
    // ara sıra bir "hu-huu" (sakin)
    if (this.cooAcc > 0) {
      this.cooAcc = 0;
      if (!low) this.snd.play('coo', 0.9 + Math.random() * 0.2, 2600);
    }
    // bulutlar
    for (const c of this.clouds) {
      if (low) continue;
      c.s.x += c.v * dt;
      if (c.s.x > this.G.W + 20) c.s.x = -c.s.width - 20;
    }
    // K4 kalp ışık yolu
    const showOn = st.show !== null && this.mode === 'fly';
    const ha = this.heartGlow.alpha + ((showOn ? 0.9 : 0) - this.heartGlow.alpha) * Math.min(1, dt * 2);
    this.heartGlow.alpha = ha;
    this.heartGlow.visible = ha > 0.02;
    if (this.heartGlow.visible) this.heartGlow.scale.set(1 + Math.sin(this.time * 3) * 0.03);
    void nowMs;
  }

  private updateBanners(st: GuvercinSceneState): void {
    const lead = this.leadKey ? this.birds.get(this.leadKey) : undefined;
    this.leadTag.visible = !!lead;
    if (lead) this.leadTag.position.set(clamp(lead.root.x, 80, this.G.W - 80), lead.root.y - 54 * lead.root.scale.y);
    // taklacı bandı: ilk büyük gösteri
    const big = st.solo.find((x) => x.b === 1);
    const bb = big ? this.birds.get(big.k) : undefined;
    this.soloBanner.visible = !!bb;
    if (bb && big) {
      const tx = `TAKLACI · ${cut(big.n, 14)}`;
      if (this.soloBannerText.text !== tx) {
        this.soloBannerText.text = tx;
        this.soloBannerPill.width = this.soloBannerText.width + 26;
        this.soloBannerPill.position.set(-this.soloBannerPill.width / 2, -13);
      }
      const hw = this.soloBannerPill.width / 2 + 6;
      this.soloBanner.position.set(clamp(bb.root.x, hw, this.G.W - hw), bb.root.y - 62);
    }
    const show = st.show;
    this.showBanner.visible = !!show && this.mode === 'fly';
    if (show) {
      const tx = `♥ SÜRÜ GÖSTERİSİ · ${cut(show.n, 14)}`;
      if (this.showBannerText.text !== tx) {
        this.showBannerText.text = tx;
        this.showBannerPill.width = this.showBannerText.width + 30;
        this.showBannerPill.position.set(-this.showBannerPill.width / 2, -15);
      }
    }
  }

  /** Beğeni hızı → tüneklerdeki güvercinlere yem taneleri (bütçeli). */
  private feed(s: Snapshot, dt: number, low: boolean): void {
    const rate = s.likes.rate;
    if (rate <= 0.2 || this.list.length === 0) return;
    this.seedAcc += dt * Math.min(low ? 3 : 8, 0.8 + rate * 0.3);
    const P = this.ctx.particles;
    let guard = 0;
    while (this.seedAcc >= 1 && guard++ < 4) {
      this.seedAcc -= 1;
      if (P.free < 30) return;
      const b = this.list[Math.floor(Math.random() * this.list.length)] as Bird;
      if (!b.perched) continue;
      const x = b.x + b.face * 12 * this.G.bs + (Math.random() - 0.5) * 8;
      P.spawn(this.T.seed, x, b.y - 60, { vy: 40, g: 520, life: 0.42, spin: 4, scale: 1.3, fade: false });
      if (b.act !== 'peck') {
        b.act = 'peck';
        b.actT = 0.7 + Math.random() * 0.5;
      }
    }
  }

  // ------------------------------------------------------------ efektler

  private pos(k?: string): { x: number; y: number; b?: Bird } {
    const b = k ? this.birds.get(k) : undefined;
    if (b) return { x: b.root.x, y: b.root.y - FEET * b.root.scale.y, b };
    return { x: this.G.loft.cx, y: this.G.loft.peak - 20 };
  }

  effect(e: Effect): void {
    if (!this.T || this.dead) return;
    const P = this.ctx.particles;
    const C = this.ctx.common;
    const low = this.ctx.quality() === 'low';
    const n = (x: number) => (low ? Math.ceil(x / 2) : x);
    const G = this.G;
    const p = this.pos(e.k);
    const skyTop = G.sky.cy - G.sky.ry * (G.vert ? 0.75 : 0.6);
    switch (e.name) {
      case 'guvercinFormation': {
        const f = Number(e.data?.form ?? 0);
        const nm = String(e.data?.name ?? FORMATION_NAMES[FORMATIONS[f] ?? 'daire']);
        this.popText(G.sky.cx, skyTop, `${upper(nm)} UÇUŞU!`, 0xfff1c9, 0.8);
        this.snd.play('flutter', 1, 400);
        break;
      }
      case 'guvercinGoal': {
        const id = String(e.data?.id ?? '');
        const v = this.upViews.get(id);
        const at = this.decoAt(id);
        if (v) {
          v.visible = true;
          gsap.fromTo(v, { alpha: 0 }, { alpha: 1, duration: 0.6 });
        }
        P.burst(C.confetti, at.x, at.y - 30, n(36), { speed: 300, wobble: 40, drag: 0.8, tints: CONFETTI });
        P.burst(C.star, at.x, at.y - 30, n(16), { speed: 200, g: 60, tints: [0xffe066, 0xffffff] });
        const nm = e.data?.name ? `YENİ SÜS: ${upper(String(e.data.name))}` : 'GÜVERCİNLİK ŞENLİKTE!';
        this.popText(G.loft.cx, G.loft.peak - 70, nm, 0xffe066, 0.6, 0.2);
        this.snd.play('chime', 1, 200);
        break;
      }
      case 'guvercinBuyukUcus':
        this.popText(G.sky.cx, skyTop, 'BÜYÜK UÇUŞ!', 0xffd89a, 0.95);
        if (!low) P.burst(this.T.feather, G.loft.cx, G.loft.top, 24, { speed: 260, g: 40, drag: 1, wobble: 40, life: 2.6, spin: 3, scale: 1.2 });
        this.snd.play('whoosh', 1, 1000);
        break;
      case 'guvercinTakla':
        if (e.data?.big) {
          this.popText(p.x, p.y - 60, 'TAKLACI GÖSTERİSİ!', 0xffe066, 0.6);
          P.burst(C.star, p.x, p.y, n(20), { speed: 200, g: 60, tints: [0xffe066, 0xffffff] });
        }
        this.snd.play('clap', 1, 150);
        break;
      case 'guvercinYem': {
        // bir avuç yem: aşağıdan kavisle kuşun önüne saçılır
        const x0 = p.x + (p.x < G.W / 2 ? 140 : -140);
        const y0 = G.H * (G.vert ? 0.78 : 0.95);
        const Tt = 0.7;
        const g = 700;
        for (let i = 0; i < n(18); i++) {
          const tx = p.x + (Math.random() - 0.5) * 40;
          const ty = p.y + FEET;
          P.spawn(this.T.seed, x0, y0, {
            vx: (tx - x0) / Tt,
            vy: (ty - y0) / Tt - 0.5 * g * Tt + (Math.random() - 0.5) * 40,
            g,
            life: Tt,
            spin: 6,
            scale: 1.4,
            fade: false,
          });
        }
        P.burst(C.spark, p.x, p.y, n(14), { speed: 120, g: -20, drag: 1.5, additive: true, tints: [0xfff1c9, 0xffe08a] });
        this.popText(p.x, p.y - 50, 'BİR AVUÇ YEM!', 0xfff1c9, 0.5);
        this.snd.play('pop', 1, 100);
        break;
      }
      case 'guvercinTuy':
        P.burst(this.T.feather, p.x, p.y, n(16), { speed: 160, g: 30, drag: 1.2, wobble: 30, life: 2, spin: 3, scale: 1.1 });
        P.burst(C.star, p.x, p.y, n(18), { speed: 180, g: 50, tints: [0xf2b630, 0x7ec8ff, 0xffffff] });
        this.popText(p.x, p.y - 56, 'HÜNKARİ KUYRUK!', 0xffe066, 0.55);
        this.snd.play('chime', 1.2, 200);
        break;
      case 'guvercinSuru':
        this.popText(G.sky.cx, skyTop, 'SÜRÜ GÖSTERİSİ!', 0xffb3cc, 0.9);
        P.burst(this.T.feather, G.sky.cx, G.sky.cy, n(20), { speed: 240, g: 30, drag: 1, wobble: 40, life: 2.4, spin: 3 });
        this.snd.play('whoosh', 1.1, 400);
        break;
      case 'guvercinAga':
      case 'lead':
        P.burst(C.star, p.x, p.y, n(30), { speed: 230, g: 70, tints: [0xffd700, 0xfff59d] });
        if (e.name === 'guvercinAga') this.popText(p.x, p.y - 70, 'GÜVERCİN AĞASI!', 0xffe066, 0.7);
        this.snd.play('chime', 0.9, 300);
        break;
      case 'guvercinHalka':
        P.burst(C.spark, p.x, p.y + FEET, n(14), { speed: 110, g: 0, drag: 2, additive: true, tints: [0xf2b630, 0xfff1c9] });
        this.popText(p.x, p.y - 46, 'ALTIN HALKA!', 0xf2b630, 0.5);
        this.snd.play('pop', 1.2, 200);
        break;
      case 'guvercinHatirla':
        P.burst(this.ctx.common.heart, p.x, p.y, n(10), { speed: 120, g: -40, life: 1.4, scale: 0.9 });
        break;
      case 'share':
        P.burst(C.spark, G.W - 60, G.far.y + 40, n(26), { speed: 220, g: 20, drag: 1.4, additive: true, tints: [0xfff59d, 0x9be7ff, 0xffffff] });
        this.popText(G.W - 140, G.far.y + 10, 'MİSAFİR GÜVERCİNLER!', 0x9be7ff, 0.5);
        this.snd.play('flutter', 1.1, 200);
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
        P.burst(tier >= 3 ? C.star : this.ctx.common.heart, p.x, p.y, n(4 + tier * 4), {
          speed: 110 + tier * 30,
          g: -10,
          scale: 0.8,
          tints: tier >= 3 ? [0xffd700, 0xffffff] : undefined,
        });
        break;
      }
    }
  }

  private decoAt(id: string): { x: number; y: number } {
    const D = this.G.deco;
    switch (id) {
      case 'tunek':
        return D.tunek[0] ?? D.yemlik;
      case 'saksi':
        return D.saksi[0] ?? D.yemlik;
      case 'fener': {
        const w = D.fener[0];
        return w ? { x: (w.x0 + w.x1) / 2, y: wireY(w, (w.x0 + w.x1) / 2) + 20 } : D.yemlik;
      }
      case 'bayrak':
        return { x: D.bayrak.x - 50, y: D.bayrak.y - 70 };
      case 'ruzgar':
        return { x: D.ruzgar.x, y: D.ruzgar.y - 40 };
      case 'kat':
        return { x: D.kat.x, y: D.kat.y - 60 };
      case 'flama':
        return { x: (D.flama.x0 + D.flama.x1) / 2, y: wireY(D.flama, (D.flama.x0 + D.flama.x1) / 2) + 10 };
      case 'cay':
        return { x: D.cay.x, y: D.cay.y - 40 };
      default:
        return D.yemlik;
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
    this.comboByKey.clear();
    for (const c of [...this.fx.children]) if (c instanceof Container && c.children.length === 2) this.popPool.release(c);
    for (const v of this.upViews.values()) gsap.killTweensOf(v);
    this.birds.clear();
    this.snd.destroy();
    if (typeof window !== 'undefined') delete (window as unknown as Record<string, unknown>).__guvercin;
    this.container.destroy({ children: true });
  }
}
