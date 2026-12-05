import { BitmapFont, BitmapText, Container, NineSliceSprite, Sprite, Texture } from 'pixi.js';
import { AdvancedBloomFilter } from 'pixi-filters';
import gsap from 'gsap';
import type { Effect, Snapshot } from '../../../shared/protocol.js';
import type { ConceptScene, SceneContext } from '../../../../web/overlay/src/sceneApi.js';
import { DISPLAY_FONT, FONT_SMALL, FONT_UI } from '../../../../web/overlay/src/textures.js';
import {
  F_FLY,
  F_KOMSU,
  F_RIBBON,
  F_SPARK,
  ROCKET_COLORS,
  SHAPES,
  type Shape,
  type YilbasiSceneState,
  decodeLook,
  fmtClock,
  hashKey,
  initialOf,
} from '../shared.js';
import { Fireworks, type BurstSpec } from './fireworks.js';
import { skyText } from './glyphs.js';
import { makeSky, makeYilbasiTextures, skyGeom, type SkyGeom, type Slot, type YilbasiTextures } from './sky.js';
import { YilbasiSounds } from './sounds.js';

/**
 * Yılbaşı Gökyüzü sahnesi: gece, kar, damlarda fişek rafları (her izleyicinin adıyla bir fişek), ortada saat kulesi.
 * Bekleme: saat gece yarısına sayar, enerji çubuğu beğeniyle dolar → mini şov. Son 10 sn dev rakamlar + kalabalık zıplar.
 * Gece Yarısı finali: raftaki tüm fişekler dalga dalga (bütçeli), MUTLU YILLAR + mahalle adı, Yılın Komşusu'nun adı
 * gökyüzüne fişekle yazılır, sonda altın söğüt yağmuru.
 *
 * Test/teşhis kancası (yalnız ?debug=1): window.__yilbasi.force({ ph: 'count', ends: Date.now() + 9000 }) sahne durumunu ezer;
 * force(null) kapatır. launch(n) raftan n fişek atar.
 * Performans: havuzlu raf görünümleri, sabit parçacık havuzu (fireworks.ts), nickler BitmapText, low'da arka plan durağan.
 */

const EMPTY: YilbasiSceneState = {
  v: 1,
  ph: 'wait',
  ends: 0,
  dur: 1,
  fin: 0,
  finMs: 26000,
  en: 0,
  sync: 0,
  yr: 0,
  round: 0,
  r: [],
  g: [],
  show: null,
  yk: null,
  rain: false,
  mah: '',
  wave: 1300,
  waves: 14,
  nameAt: 7000,
};

const BIG_FONT = 'YilbasiBig';
let bigInstalled = false;

interface RackView {
  key: string;
  slot: number;
  root: Container;
  rocket: Sprite;
  ribbon: Sprite;
  glow: Sprite;
  tag: Container;
  pill: NineSliceSprite;
  label: BitmapText;
  look: number;
  flags: number;
  nick: string;
  seen: number;
  labelOn: boolean;
  prio: number;
  hiddenUntil: number;
  guest: boolean;
  sparkAcc: number;
  ph: number;
}

interface Queued {
  at: number;
  key?: string;
  x0?: number;
  y0?: number;
  look: number;
  nick: string;
  big?: boolean;
  glitter?: boolean;
  letter?: string;
  n?: number;
  cross?: boolean;
}

const upper = (s: string) => s.toLocaleUpperCase('tr');
const darken = (c: number, k = 0.45) => (Math.round(((c >> 16) & 255) * k) << 16) | (Math.round(((c >> 8) & 255) * k) << 8) | Math.round((c & 255) * k);

export class YilbasiScene implements ConceptScene {
  readonly id = 'yilbasi';
  readonly container = new Container();
  private ctx!: SceneContext;
  private G!: SkyGeom;
  private T!: YilbasiTextures;
  private fw!: Fireworks;
  private snd!: YilbasiSounds;
  private readonly world = new Container();
  private readonly rack = new Container();
  private readonly tags = new Container();
  private readonly front = new Container();
  private readonly pops = new Container();
  private readonly views = new Map<string, RackView>();
  private readonly list: RackView[] = [];
  private readonly freeViews: RackView[] = [];
  private slotBusy: (string | null)[] = [];
  private st: YilbasiSceneState = EMPTY;
  private lastSnap: Snapshot | null = null;
  private force: Partial<YilbasiSceneState> | null = null;
  private lastForce: Partial<YilbasiSceneState> | null = null;
  private seenTick = 0;
  private labelAcc = 9;
  private labelRot = 0;
  private time = 0;
  private dead = false;
  // saat kulesi
  private clockC!: Container;
  private hHour!: Sprite;
  private hMin!: Sprite;
  private hSec!: Sprite;
  private clockGlow!: Sprite;
  private plateText!: BitmapText;
  private plateSub!: BitmapText;
  private energyFill!: Sprite;
  private energyGlow!: Sprite;
  // büyük yazılar
  private countText!: BitmapText;
  private bannerText!: BitmapText;
  private yearText!: BitmapText;
  private mahText!: BitmapText;
  private showTag!: BitmapText;
  private leadTag!: Container;
  private flash!: Sprite;
  /** patlamalarda gökyüzü kısa aydınlanır */
  private skyLight!: Sprite;
  private skyLevel = 0;
  private skyTint = 0x2a2050;
  private bloom: AdvancedBloomFilter | null = null;
  private bloomQ = '';
  private lastSec = -1;
  // ortam
  private bulbs: Sprite[] = [];
  private flakes: { s: Sprite; x: number; y: number; vy: number; ph: number; light: boolean }[] = [];
  private crowd: Sprite[] = [];
  private crowdJump = 0;
  // zamanlama
  private queue: Queued[] = [];
  private finKey = 0;
  private finLead: string | null = null;
  private showKey = 0;
  private nameDone = 0;
  private grandDone = 0;
  private lastPh = '';
  private popPool: BitmapText[] = [];
  private idleAcc = 0;
  private leadKey: string | null = null;

  async init(ctx: SceneContext): Promise<void> {
    this.ctx = ctx;
    const G = skyGeom(ctx.layout);
    this.G = G;
    if (!bigInstalled) {
      BitmapFont.install({
        name: BIG_FONT,
        style: { fontFamily: DISPLAY_FONT, fontSize: 84, fill: '#ffffff', stroke: { color: '#1c0b2e', width: 9, join: 'round' } },
        chars: [['A', 'Z'], ['0', '9'], 'ÇĞİÖŞÜ!·.:-★ '],
        resolution: 1,
        padding: 6,
      });
      bigInstalled = true;
    }
    this.T = makeYilbasiTextures(ctx.app);
    this.snd = new YilbasiSounds(ctx.audio);
    const bg = makeSky(ctx.app, G);
    this.slotBusy = G.slots.map(() => null);
    this.fw = new Fireworks(this.T.ember, ctx.common.streak, ctx.common.soft, this.T.rocket, 320);
    this.fw.ring = ctx.common.ring;
    this.fw.onBurst = (b) => {
      this.snd.play('boom', b.n > 24 ? 1 : 0.8);
      this.skyLevel = Math.min(0.32, this.skyLevel + 0.09 * (b.scale ?? 1));
      this.skyTint = darken((ROCKET_COLORS[b.color % ROCKET_COLORS.length] as readonly [number, number])[0], 0.55);
    };
    this.world.addChild(bg);
    this.skyLight = new Sprite(Texture.WHITE);
    this.skyLight.width = G.W;
    this.skyLight.height = (G.rows[0]?.y ?? G.H) + 60;
    this.skyLight.blendMode = 'add';
    this.skyLight.alpha = 0;
    this.container.addChild(this.world, this.skyLight, this.fw.container, this.rack, this.tags, this.front, this.pops);
    // gökyüzü fişekleri damların ARKASINDA görünsün diye: fw katmanı world'den hemen sonra, raf ve önden önce

    // ampuller
    G.bulbs.forEach((b, i) => {
      const s = new Sprite(ctx.common.soft);
      s.anchor.set(0.5);
      s.blendMode = 'add';
      s.tint = [0xffd27a, 0xff8fb1, 0x8bd3ff, 0xa8e6c9, 0xffb347][i % 5] as number;
      s.scale.set(0.12);
      s.position.set(b.x, b.y + 3);
      this.world.addChild(s);
      this.bulbs.push(s);
    });
    this.buildClock();
    // kar
    for (let i = 0; i < 90; i++) {
      const h = hashKey(`kar${i}`);
      const light = i >= 70;
      const s = new Sprite(light ? ctx.common.spark : ctx.common.dot);
      s.anchor.set(0.5);
      if (light) {
        s.blendMode = 'add';
        s.tint = [0xffd27a, 0xff8fb1, 0x8bd3ff, 0xa8e6c9][i % 4] as number;
        s.scale.set(0.35);
      } else {
        s.tint = 0xeef3ff;
        s.scale.set(0.35 + ((h >>> 4) % 60) / 100);
        s.alpha = 0.55 + ((h >>> 12) % 40) / 100;
      }
      const f = { s, x: ((h % 1000) / 1000) * G.W, y: (((h >>> 10) % 1000) / 1000) * G.H, vy: 22 + ((h >>> 20) % 30), ph: (h % 628) / 100, light };
      s.position.set(f.x, f.y);
      this.front.addChild(s);
      this.flakes.push(f);
    }
    // kalabalık (dikeyde sokakta)
    if (G.crowd) {
      const n = Math.ceil(G.W / 118) + 1;
      for (let i = 0; i < n; i++) {
        const s = new Sprite(this.T.crowd);
        s.anchor.set(0, 1);
        s.position.set(i * 118 - 20, G.crowd.y);
        this.front.addChild(s);
        this.crowd.push(s);
      }
    }
    // büyük yazılar
    this.countText = new BitmapText({ text: '', style: { fontFamily: BIG_FONT, fontSize: 84 } });
    this.countText.anchor.set(0.5);
    this.countText.position.set(G.count.x, G.count.y);
    this.countText.visible = false;
    this.bannerText = new BitmapText({ text: 'MUTLU YILLAR!', style: { fontFamily: BIG_FONT, fontSize: 84 } });
    this.bannerText.anchor.set(0.5);
    this.bannerText.position.set(G.banner.x, G.banner.y);
    this.bannerText.tint = 0xffe066;
    this.bannerText.visible = false;
    this.yearText = new BitmapText({ text: '', style: { fontFamily: BIG_FONT, fontSize: 84 } });
    this.yearText.anchor.set(0.5);
    this.yearText.position.set(G.banner.x, G.banner.y + (G.vert ? 78 : 62));
    this.yearText.tint = 0xfff1c9;
    this.yearText.visible = false;
    this.mahText = new BitmapText({ text: '', style: { fontFamily: FONT_UI, fontSize: 30 } });
    this.mahText.anchor.set(0.5);
    this.mahText.position.set(G.plate.x, G.plate.y + (G.vert ? 4 : 2));
    this.mahText.tint = 0xffd3dc;
    this.mahText.visible = false;
    this.showTag = new BitmapText({ text: '', style: { fontFamily: FONT_SMALL, fontSize: 17 } });
    this.showTag.anchor.set(0.5);
    this.showTag.position.set(G.plate.x, G.vert ? G.rows[0]!.y - 70 : G.burst.y1 + 30);
    this.showTag.tint = 0xffe066;
    this.showTag.visible = false;
    this.flash = new Sprite(Texture.WHITE);
    this.flash.width = G.W;
    this.flash.height = G.H;
    this.flash.tint = 0xfff1c9;
    this.flash.alpha = 0;
    this.flash.blendMode = 'add';
    this.front.addChild(this.flash, this.countText, this.bannerText, this.yearText, this.mahText, this.showTag);
    // Yılın Komşusu etiketi
    this.leadTag = new Container();
    const lp = new NineSliceSprite({ texture: ctx.common.pill, leftWidth: 15, rightWidth: 15, topHeight: 15, bottomHeight: 15 });
    lp.tint = 0x5a3300;
    lp.height = 22;
    const lt = new BitmapText({ text: 'YILIN KOMŞUSU', style: { fontFamily: FONT_SMALL, fontSize: 14 } });
    lt.tint = 0xffe066;
    lt.anchor.set(0.5);
    lp.width = lt.width + 20;
    lp.position.set(-lp.width / 2, -11);
    this.leadTag.addChild(lp, lt);
    this.leadTag.visible = false;
    this.tags.addChild(this.leadTag);

    if (typeof location !== 'undefined' && new URLSearchParams(location.search).has('debug'))
      (window as unknown as Record<string, unknown>).__yilbasi = {
        force: (p: Partial<YilbasiSceneState> | null) => (this.force = p),
        launch: (n = 6) => {
          const now = Date.now();
          this.list.slice(0, n).forEach((v, i) => {
            this.enqueueRack(v, now + i * 160, false);
          });
        },
        geom: G,
        fw: () => ({ live: this.fw.count, budget: this.fw.budget, flying: this.fw.flying }),
      };
  }

  // ------------------------------------------------------------ kurulum

  private buildClock(): void {
    const G = this.G;
    const C = G.clock;
    const c = new Container();
    this.clockGlow = new Sprite(this.ctx.common.soft);
    this.clockGlow.anchor.set(0.5);
    this.clockGlow.blendMode = 'add';
    this.clockGlow.tint = 0xffd27a;
    this.clockGlow.scale.set((C.r * 2.6) / 128);
    this.clockGlow.alpha = 0.35;
    this.clockGlow.position.set(C.x, C.y);
    const hand = (len: number, w: number, tint: number) => {
      const s = new Sprite(this.T.hand);
      s.anchor.set(0.5, 0.92);
      s.scale.set(w / 8, len / 40);
      s.tint = tint;
      s.position.set(C.x, C.y);
      return s;
    };
    this.hHour = hand(C.r * 0.5, 7, 0xffffff);
    this.hMin = hand(C.r * 0.78, 5, 0xffffff);
    this.hSec = hand(C.r * 0.86, 2, 0xffffff);
    this.hHour.tint = 0x3b2a20;
    this.hMin.tint = 0x3b2a20;
    this.hSec.tint = 0xe8504a;
    const pin = new Sprite(this.ctx.common.dot);
    pin.anchor.set(0.5);
    pin.tint = 0xd9a74a;
    pin.scale.set(1.3);
    pin.position.set(C.x, C.y);
    this.plateText = new BitmapText({ text: '', style: { fontFamily: FONT_UI, fontSize: 30 } });
    this.plateText.anchor.set(0.5);
    this.plateText.tint = 0xffd27a;
    this.plateText.scale.set(G.vert ? 0.8 : 0.66);
    this.plateText.position.set(G.plate.x, G.plate.y + 1);
    this.plateSub = new BitmapText({ text: 'GECE YARISINA', style: { fontFamily: FONT_SMALL, fontSize: 12 } });
    this.plateSub.anchor.set(0.5, 1);
    this.plateSub.tint = 0xfff1c9;
    this.plateSub.position.set(G.plate.x, G.plate.y - G.plate.h / 2 - 5);
    const E = G.energy;
    this.energyFill = new Sprite(Texture.WHITE);
    this.energyFill.tint = 0xff8fb1;
    this.energyFill.position.set(E.x - E.w / 2, E.y - 4);
    this.energyFill.height = 8;
    this.energyFill.width = 0;
    this.energyGlow = new Sprite(this.ctx.common.soft);
    this.energyGlow.anchor.set(0.5);
    this.energyGlow.blendMode = 'add';
    this.energyGlow.tint = 0xff8fb1;
    this.energyGlow.scale.set(E.w / 100, 0.35);
    this.energyGlow.position.set(E.x, E.y);
    this.energyGlow.alpha = 0;
    const eLab = new BitmapText({ text: '♥ ENERJİ', style: { fontFamily: FONT_SMALL, fontSize: 11 } });
    eLab.anchor.set(0.5, 0);
    eLab.tint = 0xffd3dc;
    eLab.position.set(E.x, E.y + 7);
    c.addChild(this.clockGlow, this.hHour, this.hMin, this.hSec, pin, this.plateText, this.plateSub, this.energyGlow, this.energyFill, eLab);
    this.clockC = c;
    this.world.addChild(c);
  }

  private makeView(): RackView {
    const root = new Container();
    const glow = new Sprite(this.ctx.common.soft);
    glow.anchor.set(0.5);
    glow.blendMode = 'add';
    glow.scale.set(0.45);
    glow.y = -26;
    glow.visible = false;
    const rocket = new Sprite(this.T.rocket[0]);
    rocket.anchor.set(0.5, 0.96);
    const ribbon = new Sprite(this.T.ribbon);
    ribbon.anchor.set(0.5, 0.5);
    ribbon.position.set(0, -14);
    ribbon.scale.set(0.8);
    ribbon.visible = false;
    root.addChild(glow, rocket, ribbon);
    const tag = new Container();
    const pill = new NineSliceSprite({ texture: this.ctx.common.pill, leftWidth: 15, rightWidth: 15, topHeight: 15, bottomHeight: 15 });
    pill.alpha = 0.86;
    pill.height = 20;
    const label = new BitmapText({ text: '', style: { fontFamily: FONT_SMALL, fontSize: 14 } });
    label.anchor.set(0.5, 0);
    label.y = 2;
    tag.addChild(pill, label);
    return {
      key: '',
      slot: -1,
      root,
      rocket,
      ribbon,
      glow,
      tag,
      pill,
      label,
      look: -1,
      flags: 0,
      nick: '\u0000',
      seen: 0,
      labelOn: false,
      prio: 0,
      hiddenUntil: 0,
      guest: false,
      sparkAcc: 0,
      ph: 0,
    };
  }

  // ------------------------------------------------------------ raf senkronu

  private acquire(key: string, nick: string, look: number, flags: number, guest: boolean): RackView {
    let v = this.views.get(key);
    if (!v) {
      v = this.freeViews.pop() ?? this.makeView();
      v.key = key;
      v.guest = guest;
      v.slot = this.slotBusy.indexOf(null);
      if (v.slot >= 0) this.slotBusy[v.slot] = key;
      v.look = -1;
      v.nick = '\u0000';
      v.labelOn = false;
      v.tag.alpha = 0;
      v.hiddenUntil = 0;
      v.ph = (hashKey(key) % 628) / 100;
      v.root.visible = v.slot >= 0;
      const sl = v.slot >= 0 ? (this.G.slots[v.slot] as Slot) : null;
      if (sl) {
        v.root.position.set(sl.x, sl.y - 4);
        v.root.scale.set(sl.s * (guest ? 1 : 1.25));
        // yeni fişek rafa "tak" diye oturur
        v.root.y -= 26;
        gsap.to(v.root, { y: sl.y - 4, duration: 0.45, ease: 'bounce.out' });
      }
      this.rack.addChild(v.root);
      this.tags.addChild(v.tag);
      this.views.set(key, v);
      this.list.push(v);
    }
    v.seen = this.seenTick;
    if (v.look !== look) {
      v.look = look;
      const d = decodeLook(look);
      v.rocket.texture = this.T.rocket[d.color] as Texture;
      const pal = ROCKET_COLORS[d.color] as readonly [number, number];
      v.pill.tint = darken(pal[0], guest ? 0.3 : 0.42);
      v.glow.tint = pal[0];
    }
    v.flags = flags;
    if (v.nick !== nick) {
      v.nick = nick;
      const t = guest ? `★ ${nick}` : nick;
      v.label.text = t.length > 13 ? `${t.slice(0, 12)}…` : t;
      v.label.tint = guest ? 0xd8d0ff : 0xffffff;
      v.pill.width = v.label.width + 14;
      v.pill.position.set(-v.pill.width / 2, 0);
    }
    return v;
  }

  private release(v: RackView): void {
    this.views.delete(v.key);
    const i = this.list.indexOf(v);
    if (i >= 0) this.list.splice(i, 1);
    if (v.slot >= 0 && this.slotBusy[v.slot] === v.key) this.slotBusy[v.slot] = null;
    gsap.killTweensOf(v.root);
    v.root.removeFromParent();
    v.tag.removeFromParent();
    v.slot = -1;
    this.freeViews.push(v);
  }

  private syncRack(s: Snapshot, st: YilbasiSceneState): void {
    this.seenTick++;
    const nick = new Map<string, string>();
    for (const c of s.stage) nick.set(c.k, c.n);
    for (const [k, look, f] of st.r) this.acquire(k, nick.get(k) ?? '', look, f, false);
    for (const [id, n] of st.g) this.acquire(`g:${id}`, n, (hashKey(`g${id}`) % 8) + 0, 0, true);
    for (let i = this.list.length - 1; i >= 0; i--) {
      const v = this.list[i] as RackView;
      if (v.seen !== this.seenTick) this.release(v);
    }
  }

  /** Etiket çakışma önleyici (öncelik + dönüşümlü gösterim) */
  private cullLabels(): void {
    this.labelRot++;
    for (const v of this.list) {
      let p = 0;
      if (v.flags & F_KOMSU) p += 1000;
      if (v.flags & F_SPARK) p += 400;
      if (v.flags & F_RIBBON) p += 60;
      p += ((hashKey(v.key) + this.labelRot * 7919) % 97) * 1.5;
      v.prio = p;
    }
    const sorted = this.list.slice().sort((a, b) => b.prio - a.prio);
    const placed: number[] = [];
    for (const v of sorted) {
      if (v.slot < 0) {
        v.labelOn = false;
        continue;
      }
      const sl = this.G.slots[v.slot] as Slot;
      const w = v.pill.width + 4;
      const x0 = Math.max(2, Math.min(this.G.W - w - 2, sl.x - w / 2));
      const y0 = sl.y + 6;
      let ok = true;
      for (let i = 0; i < placed.length; i += 4)
        if (x0 < (placed[i + 2] as number) && x0 + w > (placed[i] as number) && y0 < (placed[i + 3] as number) && y0 + 22 > (placed[i + 1] as number)) {
          ok = false;
          break;
        }
      v.labelOn = ok;
      if (ok) placed.push(x0, y0, x0 + w, y0 + 22);
    }
  }

  // ------------------------------------------------------------ fırlatma

  private target(seed: number): { x: number; y: number } {
    const B = this.G.burst;
    const h = hashKey(`t${seed}`);
    return { x: B.x0 + ((h % 1000) / 1000) * (B.x1 - B.x0), y: B.y0 + (((h >>> 10) % 1000) / 1000) * (B.y1 - B.y0) };
  }

  private burstN(): number {
    const q = this.ctx.quality();
    return q === 'low' ? 14 : q === 'medium' ? 22 : 28;
  }

  private enqueueRack(v: RackView, at: number, big: boolean): void {
    this.queue.push({ at, key: v.key, look: v.look, nick: v.guest ? '' : v.nick, big, glitter: (v.flags & F_RIBBON) !== 0, letter: initialOf(v.nick) });
  }

  /** Sıradaki fırlatmalar (yuva/bütçe doluysa bekler — sıra kaymaz) */
  private pump(now: number): void {
    if (!this.queue.length) return;
    this.queue.sort((a, b) => a.at - b.at);
    let guard = 0;
    while (this.queue.length && (this.queue[0] as Queued).at <= now && guard++ < 6) {
      const q = this.queue[0] as Queued;
      if (this.fw.freeSlots < 20 && !q.big) break;
      if (!this.fire(q)) break;
      this.queue.shift();
    }
    // çok gecikenler (ör. sekme arka plandaydı) atılır
    if (this.queue.length > 120) this.queue.splice(0, this.queue.length - 120);
  }

  private fire(q: Queued): boolean {
    const v = q.key ? this.views.get(q.key) : undefined;
    let x0 = q.x0 ?? this.G.tower.x;
    let y0 = q.y0 ?? (this.G.rows[0]?.y ?? this.G.H) - 10;
    if (v && v.slot >= 0) {
      x0 = v.root.x;
      y0 = v.root.y - 20 * v.root.scale.y;
    }
    const d = decodeLook(q.look);
    const seed = hashKey(`${q.key ?? ''}${q.at}`);
    const t = this.target(seed);
    // fırlatılan fişeğe yakın hedef (sahne okunur kalsın)
    const tx = q.x0 === undefined && v ? t.x * 0.55 + Math.max(this.G.burst.x0, Math.min(this.G.burst.x1, x0)) * 0.45 : t.x;
    const burst: BurstSpec = {
      shape: d.shape,
      color: d.color,
      x: tx,
      y: t.y,
      n: q.n ?? this.burstN(),
      letter: q.letter,
      scale: q.big ? 1.3 : 1,
      cross: q.cross,
    };
    const ok = this.fw.launch({ x0, y0, tx, ty: t.y, color: d.color, nick: q.nick, big: q.big, glitter: q.glitter, burst, scale: v?.root.scale.x ?? 1 });
    if (!ok) return false;
    if (v) v.hiddenUntil = performance.now() + 4000;
    this.snd.play('launch', q.big ? 1 : 0.7);
    return true;
  }

  // ------------------------------------------------------------ final / şov planı

  /** Finali kümeler hâlinde planla: aynı anda 3–5 fişek, kümeler ~1,1 sn arayla; az kişi varsa mahalle fişekleriyle doldur. */
  private planFinale(st: YilbasiSceneState, s: Snapshot): void {
    const fin = st.fin;
    const low = this.ctx.quality() === 'low';
    const racked = this.list.filter((v) => v.slot >= 0 && !(v.flags & F_FLY));
    const per = low ? 3 : 4;
    const gap = Math.round(st.wave * 0.85);
    // kümeler finMs − 9 sn içine sığsın (kapanış ve ad yazımı için yer kalsın)
    const span = Math.max(4000, st.finMs - 9500);
    const clusters = Math.max(1, Math.ceil(racked.length / per));
    const step = Math.min(gap, span / clusters);
    racked.forEach((v, i) => {
      this.enqueueRack(v, fin + 1400 + Math.floor(i / per) * step + (i % per) * 70, false);
    });
    // gökyüzü dolu kalsın: en az ~10 küme (low 7)
    const want = (low ? 7 : 10) * per;
    for (let i = racked.length; i < want; i++) {
      const x0 = this.G.slots[(i * 7) % Math.max(1, this.G.slots.length)]?.x ?? this.G.W / 2;
      this.queue.push({
        at: fin + 1400 + Math.floor(i / per) * gap + (i % per) * 70,
        x0,
        y0: (this.G.rows[1]?.y ?? this.G.H) - 20,
        look: (i % 6) * 8 + ((i * 3) % 8),
        nick: '',
        cross: i % 3 === 0,
      });
    }
    this.finLead = this.finLead ?? st.yk?.n ?? s.lead?.n ?? null;
    this.nameDone = 0;
    this.grandDone = 0;
  }

  /** K4 şovu: 3'lü kümeler, ~2 sn arayla; renkler verenin renginden, her ikinci küme crossette. */
  private planShow(sh: NonNullable<YilbasiSceneState['show']>): void {
    const base = decodeLook(sh.look);
    const per = 3;
    const clusters = Math.ceil(sh.c / per);
    for (let i = 0; i < sh.c; i++) {
      const cl = Math.floor(i / per);
      const x0 = this.G.slots[(i * 11) % Math.max(1, this.G.slots.length)]?.x ?? this.G.W / 2;
      const shape = i % 3 === 0 ? base.si : i % 6;
      const color = i % 2 === 0 ? base.color : (base.color + i) % 8;
      this.queue.push({
        at: sh.at + Math.round((cl * sh.dur) / clusters) + (i % per) * 80,
        x0,
        y0: (this.G.rows[1]?.y ?? this.G.H) - 20,
        look: shape * 8 + color,
        nick: i % 9 === 0 ? `★ ${sh.n}` : '',
        cross: cl % 2 === 1,
      });
    }
  }

  // ------------------------------------------------------------ kare

  update(s: Snapshot, dtMs: number, nowMs: number): void {
    const dt = dtMs / 1000;
    this.time += dt;
    const fresh = s !== this.lastSnap || this.force !== this.lastForce;
    this.lastSnap = s;
    this.lastForce = this.force;
    const raw = (s.scene as YilbasiSceneState | null) ?? EMPTY;
    const st: YilbasiSceneState = !fresh ? this.st : this.force ? { ...EMPTY, ...raw, ...this.force } : raw.v === 1 && Array.isArray(raw.r) ? raw : EMPTY;
    this.st = st;
    const q = this.ctx.quality();
    const low = q === 'low';
    this.leadKey = s.lead?.k ?? null;
    // bütçe: genel 300 (ortak parçacıklarla birlikte), low'da yarısı
    this.fw.low = low;
    this.fw.budget = Math.max(60, (low ? 150 : 300) - this.ctx.particles.count);
    this.fw.maxFlights = low ? 6 : 10;

    if (fresh) this.syncRack(s, st);
    // faz geçişleri
    if (st.ph !== this.lastPh) {
      if (st.ph === 'wait' && this.lastPh === 'fin') this.endFinaleVisuals();
      if (st.ph === 'count') this.lastSec = -1;
      this.lastPh = st.ph;
    }
    if (st.ph === 'fin' && st.fin && st.fin !== this.finKey) {
      this.finKey = st.fin;
      this.startFinaleVisuals(st, s, nowMs);
      this.planFinale(st, s);
    }
    if (st.show && st.show.at !== this.showKey) {
      this.showKey = st.show.at;
      this.planShow(st.show);
    }
    this.pump(nowMs);
    this.fw.update(dt);
    // gökyüzü aydınlanması (sönümlü) + bloom yalnız medium/high
    this.skyLevel = Math.max(0, this.skyLevel - dt * 0.6);
    this.skyLight.alpha = this.skyLevel;
    this.skyLight.tint = this.skyTint;
    if (q !== this.bloomQ) {
      this.bloomQ = q;
      if (low) this.fw.partLayer.filters = null;
      else {
        this.bloom ??= new AdvancedBloomFilter({
          threshold: 0.35,
          bloomScale: q === 'high' ? 1.1 : 0.8,
          brightness: 1.05,
          blur: q === 'high' ? 6 : 4,
          quality: q === 'high' ? 4 : 3,
        });
        this.fw.partLayer.filters = [this.bloom];
      }
    }

    // raf
    const perf = performance.now();
    for (const v of this.list) {
      const hidden = (v.flags & F_FLY) !== 0 || v.hiddenUntil > perf || (st.ph === 'fin' && this.queue.every((x) => x.key !== v.key));
      v.root.visible = v.slot >= 0 && !hidden;
      const spark = (v.flags & F_SPARK) !== 0;
      const komsu = (v.flags & F_KOMSU) !== 0;
      v.ribbon.visible = (v.flags & F_RIBBON) !== 0;
      v.glow.visible = spark || komsu;
      if (v.glow.visible) {
        v.glow.tint = komsu ? 0xffd700 : v.glow.tint;
        v.glow.alpha = low ? 0.6 : 0.45 + Math.sin(this.time * 6 + v.ph) * 0.25;
      }
      if (!low) v.rocket.rotation = Math.sin(this.time * 1.6 + v.ph) * 0.03;
      if (spark && v.root.visible) {
        v.sparkAcc += dt;
        const gap = low ? 0.2 : 0.06;
        while (v.sparkAcc >= gap) {
          v.sparkAcc -= gap;
          const a = Math.random() * Math.PI * 2;
          this.fw.spawn(v.root.x, v.root.y - 44 * v.root.scale.y, Math.cos(a) * 70, Math.sin(a) * 70 - 20, {
            g: 160,
            drag: 1.5,
            life: 0.5,
            scale: 0.18,
            scaleEnd: 0.04,
            tint: a > 3 ? 0xfff6e8 : 0xffd27a,
            hold: 0.1,
          });
        }
      }
      // etiket
      const target = v.labelOn && v.root.visible ? 1 : 0;
      v.tag.alpha = target ? v.tag.alpha + (1 - v.tag.alpha) * Math.min(1, dt * 6) : 0;
      v.tag.visible = v.tag.alpha > 0.02;
      if (v.tag.visible) {
        const hw = v.pill.width / 2 + 2;
        v.tag.position.set(Math.max(hw, Math.min(this.G.W - hw, v.root.x)), v.root.y + 6);
      }
    }
    this.labelAcc += dt;
    if (this.labelAcc >= 3) {
      this.labelAcc = 0;
      this.cullLabels();
    }
    const lv = this.leadKey ? this.views.get(this.leadKey) : undefined;
    this.leadTag.visible = !!lv && lv.root.visible;
    if (lv) this.leadTag.position.set(lv.root.x, lv.root.y - 62 * lv.root.scale.y);

    this.updateClock(st, nowMs, low);
    this.updateCount(st, nowMs);
    this.updateFinale(st, s, nowMs, low);
    this.updateAmbient(st, dt, low);
  }

  private updateClock(st: YilbasiSceneState, now: number, low: boolean): void {
    const rem = st.ph === 'fin' ? 0 : Math.max(0, st.ends - now);
    // saat: gece yarısına kalan süre kadar geride (23:5x); finalde 12'de
    const secs = rem / 1000;
    const minAng = -(secs / 3600) * Math.PI * 2;
    this.hMin.rotation = minAng;
    this.hHour.rotation = -(secs / 43200) * Math.PI * 2;
    this.hSec.rotation = -((secs % 60) / 60) * Math.PI * 2;
    const fin = st.ph === 'fin';
    this.plateText.text = fin ? '00:00' : st.ph === 'count' ? `0:${String(Math.ceil(secs)).padStart(2, '0')}` : fmtClock(rem);
    this.plateText.visible = !(fin && this.mahText.visible);
    this.plateSub.text = st.sync ? 'GERÇEK GECE YARISINA' : 'GECE YARISINA';
    this.plateSub.visible = !fin;
    const E = this.G.energy;
    const en = Math.max(0, Math.min(1, st.en));
    this.energyFill.width = E.w * en;
    this.energyGlow.alpha = en >= 0.98 ? 0.5 + Math.sin(this.time * 8) * 0.3 : en * 0.2;
    this.clockGlow.alpha = low ? 0.35 : 0.3 + Math.sin(this.time * 1.4) * 0.06 + (st.ph === 'count' ? 0.25 : 0);
    // finalde kadran sönükleşir (yazılar okunsun)
    const ca = fin ? 0.35 : 1;
    this.clockC.alpha += (ca - this.clockC.alpha) * 0.1;
  }

  private updateCount(st: YilbasiSceneState, now: number): void {
    const on = st.ph === 'count';
    this.countText.visible = on;
    if (!on) return;
    const sec = Math.max(1, Math.min(10, Math.ceil((st.ends - now) / 1000)));
    if (sec !== this.lastSec) {
      this.lastSec = sec;
      this.countText.text = String(sec);
      this.countText.tint = sec <= 3 ? 0xff8fb1 : 0xffe066;
      gsap.killTweensOf(this.countText.scale);
      const base = this.G.vert ? 1.9 : 1.3;
      this.countText.scale.set(base * 1.5);
      gsap.to(this.countText.scale, { x: base, y: base, duration: 0.45, ease: 'back.out(3)' });
      this.snd.play(sec <= 3 ? 'tickFinal' : 'tick');
      this.crowdJump = 0.5;
      if (this.ctx.quality() !== 'low')
        this.fw.spawn(this.G.count.x, this.G.count.y, 0, 0, {
          life: 0.4,
          scale: 3.2,
          scaleEnd: 1,
          tint: 0xffd27a,
          tex: this.ctx.common.soft,
          hold: 0,
          alpha: 0.5,
        });
    }
    // kalan kesir: rakam hafif nefes alır
    const frac = ((st.ends - now) / 1000) % 1;
    this.countText.alpha = 0.75 + Math.max(0, frac) * 0.25;
  }

  private startFinaleVisuals(st: YilbasiSceneState, s: Snapshot, now: number): void {
    const late = now - st.fin;
    if (late > st.finMs) return;
    this.snd.play('midnight');
    this.snd.play('cheer');
    gsap.fromTo(this.flash, { alpha: 0.55 }, { alpha: 0, duration: 1.2, ease: 'power2.out' });
    this.crowdJump = 6;
    this.popText(this.G.count.x, this.G.count.y, 'GECE YARISI!', 0xfff1c9, this.G.vert ? 0.9 : 0.7);
    const mah = (st.mah || s.mahalle?.name || '').trim();
    gsap.delayedCall(Math.max(0, 0.7 - late / 1000), () => {
      if (this.dead || this.st.ph !== 'fin') return;
      const maxW = this.G.vert ? 640 : 560;
      this.bannerText.visible = true;
      const sc = Math.min(this.G.vert ? 0.95 : 0.75, maxW / Math.max(1, this.bannerText.width / this.bannerText.scale.x));
      this.bannerText.scale.set(0.2);
      gsap.to(this.bannerText.scale, { x: sc, y: sc, duration: 0.8, ease: 'elastic.out(1, 0.5)' });
      if (st.yr) {
        this.yearText.text = String(st.yr);
        this.yearText.visible = true;
        this.yearText.scale.set(0.2);
        gsap.to(this.yearText.scale, { x: this.G.vert ? 0.9 : 0.66, y: this.G.vert ? 0.9 : 0.66, duration: 0.8, delay: 0.25, ease: 'elastic.out(1, 0.5)' });
      }
      if (mah) {
        this.mahText.text = upper(mah);
        const ms = Math.min(this.G.vert ? 0.9 : 0.7, (this.G.vert ? 560 : 420) / Math.max(1, this.mahText.width / this.mahText.scale.x));
        this.mahText.scale.set(ms);
        this.mahText.visible = true;
        this.mahText.alpha = 0;
        gsap.to(this.mahText, { alpha: 1, duration: 0.6, delay: 0.5 });
      }
    });
  }

  private endFinaleVisuals(): void {
    for (const t of [this.bannerText, this.yearText, this.mahText]) {
      gsap.killTweensOf(t);
      gsap.killTweensOf(t.scale);
      t.visible = false;
    }
    this.finLead = null;
    this.queue = this.queue.filter((q) => !q.key || this.views.has(q.key));
    for (const v of this.list) {
      v.hiddenUntil = 0;
      const sl = v.slot >= 0 ? (this.G.slots[v.slot] as Slot) : null;
      if (sl) {
        // yeni fişekler rafa dizilir (soldan sağa dalga)
        v.root.y = sl.y - 30;
        gsap.to(v.root, { y: sl.y - 4, duration: 0.5, delay: (sl.x / this.G.W) * 0.6, ease: 'bounce.out' });
      }
    }
    this.snd.play('chime');
  }

  private updateFinale(st: YilbasiSceneState, s: Snapshot, now: number, low: boolean): void {
    const fin = st.ph === 'fin';
    if (this.bannerText.visible) {
      const p = 1 + Math.sin(this.time * 3) * 0.02;
      this.bannerText.alpha = p > 0 ? 1 : 1;
      this.bannerText.tint = (Math.floor(this.time * 2) % 2 ? 0xffe066 : 0xfff1c9) as number;
    }
    if (!fin) return;
    const t = now - st.fin;
    // Yılın Komşusu'nun adı gökyüzüne
    const lead = this.finLead ?? st.yk?.n ?? s.lead?.n ?? null;
    if (lead && !this.nameDone && t >= st.nameAt && t < st.finMs - 4000) {
      const txt = skyText(lead, 10);
      const n = low ? 0 : this.fw.writeText(txt, this.G.name.x, this.G.name.y, this.G.name.w, 0, 4.2);
      if (n > 0 || low || t > st.nameAt + 3000) {
        this.nameDone = 1;
        // low: basitleştirilmiş (BitmapText + birkaç kıvılcım); hepsinde altında küçük başlık
        this.popText(
          this.G.name.x,
          this.G.name.y + (low ? 0 : 44),
          low ? `★ ${upper(lead)} ★` : 'YILIN KOMŞUSU',
          low ? 0xffe066 : 0xfff1c9,
          low ? 0.75 : 0.45,
          0,
          3.2,
        );
        this.snd.play('cheer');
      }
    }
    // büyük kapanış: altın söğüt yağmuru
    if (!this.grandDone && t >= st.finMs - 7000) {
      this.grandDone = 1;
      const B = this.G.burst;
      const k = low ? 4 : 7;
      for (let i = 0; i < k; i++)
        this.queue.push({
          at: now + i * 260,
          x0: B.x0 + ((B.x1 - B.x0) * (i + 0.5)) / k,
          y0: (this.G.rows[0]?.y ?? this.G.H) - 30,
          look: (i % 2 ? 0 : 1) * 8 + (i % 2 ? (i * 3) % 8 : 0),
          nick: '',
          n: low ? 16 : 26,
          cross: i % 2 === 1,
        });
      this.crowdJump = 4;
    }
  }

  private updateAmbient(st: YilbasiSceneState, dt: number, low: boolean): void {
    // ampuller
    for (let i = 0; i < this.bulbs.length; i++) (this.bulbs[i] as Sprite).alpha = low ? 0.7 : 0.55 + Math.sin(this.time * 2.2 + i * 1.3) * 0.25;
    // kar (+ yağmurda ışık)
    const nSnow = low ? (st.rain ? 34 : 18) : st.ph === 'fin' ? 50 : st.rain ? 70 : 50;
    const nLight = st.rain ? (low ? 6 : 20) : 0;
    const W = this.G.W;
    const H = this.G.H;
    let si = 0;
    let li = 0;
    for (const f of this.flakes) {
      const on = f.light ? li++ < nLight : si++ < nSnow;
      f.s.visible = on;
      if (!on) continue;
      const fast = st.rain ? 1.8 : 1;
      f.ph += dt;
      f.y += f.vy * dt * fast * (f.light ? 1.6 : 1);
      f.x += Math.sin(f.ph * 0.9) * 12 * dt;
      if (f.y > H + 8) {
        f.y = -8;
        f.x = (f.x * 7.31 + 97) % W;
      }
      f.s.position.set(f.x, f.y);
      if (f.light) f.s.alpha = 0.5 + Math.sin(f.ph * 7) * 0.4;
    }
    // kalabalık
    if (this.crowdJump > 0) this.crowdJump = Math.max(0, this.crowdJump - dt);
    const cheer = st.ph === 'count' || st.ph === 'fin' || this.crowdJump > 0;
    const cy = this.G.crowd?.y ?? 0;
    this.crowd.forEach((c, i) => {
      c.y = cheer ? cy - Math.max(0, Math.sin(this.time * 10 + i * 1.7)) * 8 : cy;
    });
    // boşta seyrek, sakin tek fişek (medium/high) — gökyüzü hiç ölü kalmasın
    if (!low && st.ph === 'wait' && !st.show) {
      this.idleAcc += dt;
      if (this.idleAcc > 9 && this.fw.flying === 0 && this.queue.length === 0) {
        this.idleAcc = 0;
        const i = Math.floor(this.time) % Math.max(1, this.G.slots.length);
        this.queue.push({ at: Date.now(), x0: this.G.slots[i]?.x ?? W / 2, y0: (this.G.rows[1]?.y ?? H) - 20, look: (i % 6) * 8 + (i % 8), nick: '', n: 18 });
      }
    }
  }

  // ------------------------------------------------------------ efektler

  private viewPos(k?: string): { x: number; y: number; v?: RackView } {
    const v = k ? this.views.get(k) : undefined;
    if (v && v.slot >= 0) return { x: v.root.x, y: v.root.y - 40 * v.root.scale.y, v };
    return { x: this.G.clock.x, y: this.G.clock.y + this.G.clock.r + 20 };
  }

  effect(e: Effect): void {
    if (!this.fw || this.dead) return;
    const now = Date.now();
    const p = this.viewPos(e.k);
    const low = this.ctx.quality() === 'low';
    switch (e.name) {
      case 'yilbasiLaunch': {
        const keys = Array.isArray(e.data?.keys) ? (e.data.keys as string[]) : [];
        const big = !!e.data?.big;
        keys.forEach((k, i) => {
          const v = this.views.get(k);
          if (v) {
            this.enqueueRack(v, now + i * 170, big);
            v.hiddenUntil = performance.now() + 4500;
          } else
            this.queue.push({
              at: now + i * 170,
              look: Number(e.data?.look ?? 0),
              nick: String(e.data?.nick ?? ''),
              big,
              letter: initialOf(String(e.data?.nick ?? '')),
            });
        });
        if (big) this.popText(p.x, p.y - 30, 'ATEŞLE!', 0xffe066, 0.6);
        break;
      }
      case 'yilbasiMini':
        this.popText(this.G.energy.x, this.G.energy.y - 30, 'MİNİ ŞOV!', 0xff8fb1, 0.6);
        this.snd.play('chime');
        break;
      case 'yilbasiSpark':
        this.popText(p.x, p.y - 20, 'MAYTAP!', 0xffe066, 0.5);
        this.snd.play('sparkle');
        break;
      case 'yilbasiSpecial': {
        const shape = String(e.data?.shape ?? 'heart') as Shape;
        const look = Number(e.data?.look ?? 0);
        const d = decodeLook(look);
        const x = Math.max(this.G.burst.x0, Math.min(this.G.burst.x1, p.x));
        const y = Math.max(this.G.burst.y0 + 60, Math.min(this.G.burst.y1, p.y - 150));
        this.fw.burst({ shape: SHAPES.includes(shape) ? shape : 'heart', color: d.color, x, y, n: low ? 18 : 30, scale: 0.75, letter: initialOf(e.n ?? '') });
        const names: Record<string, string> = { heart: 'KALP', star: 'YILDIZ', initial: 'BAŞ HARF' };
        this.popText(x, y + 100, `${names[shape] ?? 'ÖZEL'} FİŞEK!`, 0xfff1c9, 0.5);
        break;
      }
      case 'yilbasiShow':
        this.popText(this.G.banner.x, this.G.burst.y0 + 80, 'GÖKYÜZÜ ŞOVU!', 0xffe066, this.G.vert ? 0.8 : 0.65);
        this.snd.play('cheer');
        this.crowdJump = 2;
        break;
      case 'yilbasiKomsu':
        this.fw.burst({ shape: 'star', color: 0, x: this.G.banner.x, y: this.G.burst.y0 + 140, n: low ? 20 : 34, scale: 1.1 });
        this.popText(this.G.banner.x, this.G.burst.y0 + 250, 'YILIN KOMŞUSU!', 0xffe066, this.G.vert ? 0.75 : 0.6);
        break;
      case 'yilbasiFinale':
        this.finLead = typeof e.data?.lead === 'string' ? (e.data.lead as string) : null;
        break;
      case 'yilbasiRain':
        this.popText(this.G.banner.x, this.G.burst.y0 + 120, 'KAR + IŞIK YAĞMURU!', 0x8bd3ff, this.G.vert ? 0.62 : 0.55);
        break;
      case 'yilbasiRound':
        this.popText(this.G.plate.x, this.G.plate.y - 50, 'YENİ GERİ SAYIM', 0xfff1c9, 0.5);
        break;
      case 'ribbon':
        if (p.v) {
          this.fw.burst({ shape: 'ring', color: 1, x: p.x, y: p.y - 20, n: low ? 10 : 18, scale: 0.35 });
          this.popText(p.x, p.y - 30, 'KURDELE!', 0xff8fb1, 0.45);
        }
        break;
      case 'share':
        this.popText(this.G.plate.x, this.G.plate.y - 50, '+3 MİSAFİR FİŞEK', 0xd8d0ff, 0.5);
        break;
    }
  }

  private popText(x: number, y: number, text: string, tint: number, scale: number, delay = 0, hold = 1.5): void {
    if (this.dead || this.pops.children.length > 14) return;
    const t = this.popPool.pop() ?? new BitmapText({ text: '', style: { fontFamily: FONT_UI, fontSize: 30 } });
    t.anchor.set(0.5);
    t.text = text;
    t.tint = tint;
    t.alpha = 1;
    const L = this.ctx.layout;
    const half = (t.width / Math.max(0.001, t.scale.x)) * scale * 0.5 + 10;
    t.position.set(Math.max(half, Math.min(L.width - half, x)), Math.max(L.safe.y0 + 200, y));
    t.scale.set(0.1);
    this.pops.addChild(t);
    gsap.to(t.scale, { x: scale, y: scale, duration: 0.3, delay, ease: 'back.out(2.5)' });
    gsap.to(t, {
      y: t.y - 36,
      alpha: 0,
      duration: 0.5,
      delay: delay + hold,
      ease: 'power1.in',
      onComplete: () => {
        t.removeFromParent();
        this.popPool.push(t);
      },
    });
  }

  destroy(): void {
    this.dead = true;
    for (const v of this.list) gsap.killTweensOf(v.root);
    for (const t of [this.bannerText, this.yearText, this.mahText, this.countText, this.flash])
      if (t) {
        gsap.killTweensOf(t);
        gsap.killTweensOf(t.scale);
      }
    for (const t of this.pops.children) {
      gsap.killTweensOf(t);
      gsap.killTweensOf(t.scale);
    }
    this.fw?.clear();
    this.views.clear();
    if (typeof window !== 'undefined') delete (window as unknown as Record<string, unknown>).__yilbasi;
    this.container.destroy({ children: true });
  }
}
