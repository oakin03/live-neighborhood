import { BitmapText, Container, Graphics, NineSliceSprite, Rectangle, Sprite, type Texture } from 'pixi.js';
import gsap from 'gsap';
import type { Effect, Snapshot } from '../../../shared/protocol.js';
import type { ConceptScene, SceneContext } from '../../../../web/overlay/src/sceneApi.js';
import { Pool } from '../../../../web/overlay/src/pool.js';
import { FONT_SMALL, FONT_UI } from '../../../../web/overlay/src/textures.js';
import { F_BADGE, F_GLOW, F_NECKLACE, F_SOLO, hashKey, type KurbagaSceneState, type NoteEffectData } from '../shared.js';
import { FROG_AX, FROG_AY, makeFrogTextures, mix, type FrogTextures } from './frog.js';
import { KurbagaSounds } from './sounds.js';

/**
 * Kurbağa Korosu sahnesi: ay ışığında mahalle çeşmesinin havuzu. Her izleyici bir kurbağa (renk/şapka/perde sunucudan, anahtardan
 * deterministik) nilüfer yaprağında oturur; nick etiketleri öncelik sıralı ve yaprak sütunlarına göre kademelidir (çakışmaz).
 * Sunucu `kurbagaNota` efektiyle hangi kurbağanın hangi perdeyi söylediğini bildirir: kurbağa gerdan kesesini şişirir, nota
 * kabarcığı çıkar, suda halka açılır, WebAudio "vırak" çalar. Beğeni hedeflerinde açılan öğeler (ateş böcekleri, fenerler,
 * şef kürsüsü, nota panosu, sahne ışıkları, nilüfer çiçekleri, çeşme ışığı, flamalar, taş sahne) kalıcıdır.
 *
 * Test/teşhis kancası (yalnız ?debug=1): window.__kurbaga.force({ mode:'sing', upgrades:[...], frogs:[...] }) gelen sahne durumunu ezer;
 * force(null) kapatır; note(pitch, key?) nota çaldırır; fps().
 * Performans: havuzlu kurbağalar, kare başına bellek ayırma yok, nickler BitmapText, parçacık bütçeli, low'da yıldız/yansıma/hüzme yok.
 */

const EMPTY: KurbagaSceneState = {
  v: 1,
  mode: 'rest',
  bpm: 62,
  song: '',
  step: -1,
  concert: null,
  solo: [],
  frogs: [],
  guests: [],
  upgrades: [],
  next: null,
  nextSong: '',
  mn: '',
};

const NOTE_TINTS = [0xff8fb1, 0xf2b630, 0x7fe0a8, 0x7ec8ff, 0xc9a3f2, 0xffb36b, 0xff8fb1, 0xf2b630, 0x7fe0a8, 0x7ec8ff];
const UPGRADE_IDS = ['atesbocegi', 'fener', 'kursu', 'pano', 'isik', 'cicek', 'cesme', 'flama', 'tas'] as const;
const upper = (s: string) => s.toLocaleUpperCase('tr');
const cut = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

interface Slot {
  x: number;
  y: number;
  s: number;
  col: number;
}

interface Frog {
  key: string;
  kind: 'player' | 'res' | 'guest';
  root: Container;
  glow: Sprite;
  body: Sprite;
  sac: Sprite;
  mouth: Sprite;
  neck: Sprite;
  badge: Sprite;
  hat: Sprite;
  baton: Sprite;
  spot: Sprite;
  lbl: Container;
  pill: NineSliceSprite;
  text: BitmapText;
  slot: number;
  x: number;
  y: number;
  tx: number;
  ty: number;
  scale: number;
  hop: number;
  hopCd: number;
  singT: number;
  phase: number;
  color: number;
  hatIdx: number;
  flags: number;
  seen: number;
  seq: number;
  lastNick: string;
  labelOn: boolean;
  lblDy: number;
  leaving: boolean;
  fade: number;
  lastSang: number;
  voice: number;
}

interface Firefly {
  s: Sprite;
  bx: number;
  by: number;
  ax: number;
  ay: number;
  fx: number;
  fy: number;
  ph: number;
}

interface Ripple {
  s: Sprite;
  t: number;
  sc: number;
}

interface RainDrop {
  s: Sprite;
  vy: number;
  ph: number;
  on: boolean;
}

export class KurbagaScene implements ConceptScene {
  readonly id = 'kurbaga';
  readonly container = new Container();
  private ctx!: SceneContext;
  private T!: FrogTextures;
  private snd!: KurbagaSounds;
  private readonly sky = new Container();
  private readonly deco = new Container();
  private readonly padLayer = new Container();
  private readonly world = new Container();
  private readonly labels = new Container();
  private readonly flyLayer = new Container();
  private readonly fx = new Container();
  private readonly top = new Container();
  private readonly frogs = new Map<string, Frog>();
  private readonly residents: Frog[] = [];
  private readonly guestFrogs = new Map<string, Frog>();
  private readonly nickOf = new Map<string, string>();
  private readonly pool: Pool<Frog>;
  private slots: Slot[] = [];
  private slotOrder: number[] = [];
  private slotBusy: (string | null)[] = [];
  private pond = { cx: 0, cy: 0, rx: 0, ry: 0 };
  private horizon = 0;
  private leadSpot = { x: 0, y: 0 };
  private st: KurbagaSceneState = EMPTY;
  private lastSnap: Snapshot | null = null;
  private force: Partial<KurbagaSceneState> | null = null;
  private seenTick = 0;
  private seqCounter = 0;
  private labelAcc = 9;
  private leadKey: string | null = null;
  private time = 0;
  private dead = false;
  private resRot = 0;
  private singLevel = 0;
  private lastStep = -2;
  // dekor
  private readonly ups = new Map<string, Container>();
  private upSig = '';
  private upKnown = new Set<string>();
  private moonGlow!: Sprite;
  private lampGlow!: Sprite;
  private fountainGlow!: Sprite;
  private reflection!: Sprite;
  private readonly twinkle: Sprite[] = [];
  private readonly drops: { s: Sprite; ph: number }[] = [];
  private readonly flies: Firefly[] = [];
  private readonly rain: RainDrop[] = [];
  private rainOn = false;
  private fliesBase = 4;
  private fliesBonus = 0;
  private readonly lanternSprites: { s: Sprite; g: Sprite; ph: number }[] = [];
  private readonly beams: Sprite[] = [];
  private readonly flowers: Sprite[] = [];
  private flagLine: Container | null = null;
  private boardText!: BitmapText;
  private readonly boardDots: Sprite[] = [];
  private readonly ripples: Ripple[] = [];
  private banner!: Container;
  private bannerPill!: NineSliceSprite;
  private bannerBig!: BitmapText;
  private bannerSmall!: BitmapText;
  private bannerKey = '';
  private conductT = 0;

  constructor() {
    this.pool = new Pool<Frog>(
      () => this.makeFrog(),
      (f) => {
        f.root.removeFromParent();
        f.lbl.removeFromParent();
        gsap.killTweensOf(f.root);
      },
    );
  }

  // ---------- kurulum ----------

  async init(ctx: SceneContext): Promise<void> {
    this.ctx = ctx;
    const L = ctx.layout;
    const W = L.width;
    const H = L.height;
    const vert = L.orientation === 'vertical';
    this.pond = vert ? { cx: W / 2, cy: H * 0.6, rx: W * 0.45, ry: H * 0.165 } : { cx: W / 2, cy: H * 0.68, rx: W * 0.4, ry: H * 0.165 };
    this.horizon = L.horizon;
    this.T = makeFrogTextures(ctx.app);
    this.snd = new KurbagaSounds(ctx.audio);
    this.world.sortableChildren = true;
    this.container.addChild(this.sky, this.deco, this.padLayer, this.world, this.labels, this.flyLayer, this.fx, this.top);
    this.buildBackground();
    this.buildSlots();
    this.buildDecor();
    this.buildResidents();
    this.buildFlies();
    this.buildBanner();
    if (new URLSearchParams(location.search).has('debug')) {
      (window as unknown as { __kurbaga: unknown }).__kurbaga = {
        force: (p: Partial<KurbagaSceneState> | null) => {
          this.force = p;
          this.lastSnap = null;
        },
        note: (pitch: number, key = '') => this.playNote(key, pitch, 0),
        fps: () => this.ctx.app.ticker.FPS,
        frogs: () => this.frogs.size,
      };
    }
  }

  private spr(tex: Texture, ax = 0.5, ay = 0.5): Sprite {
    const s = new Sprite(tex);
    s.anchor.set(ax, ay);
    return s;
  }

  private buildBackground(): void {
    const { width: W, height: H } = this.ctx.layout;
    const vert = this.ctx.layout.orientation === 'vertical';
    const hz = this.horizon;
    const { cx, cy, rx, ry } = this.pond;
    const pondTop = cy - ry;
    const g = new Graphics();
    // gökyüzü (gece: çivit → mor → ufukta sıcak şeftali izi)
    const stops = [0x0f1538, 0x1c2250, 0x2f2d68, 0x5a4a86, 0x8d6c93];
    const N = 24;
    const skyH = hz + 30;
    for (let i = 0; i < N; i++) {
      const t = i / (N - 1);
      const f = t * (stops.length - 1);
      const a = Math.floor(f);
      const c = mix(stops[a] as number, stops[Math.min(stops.length - 1, a + 1)] as number, f - a);
      g.rect(0, (i * skyH) / N, W, skyH / N + 1).fill(c);
    }
    // yıldızlar (deterministik)
    for (let i = 0; i < 80; i++) {
      const h = hashKey(`yildiz${i}`);
      const x = (h % 1000) * 0.001 * W;
      const y = ((h >>> 10) % 1000) * 0.001 * hz * 0.8;
      g.circle(x, y, 0.8 + ((h >>> 20) % 3) * 0.5).fill({ color: 0xfff1d0, alpha: 0.5 + ((h >>> 22) % 5) * 0.1 });
    }
    // ay
    const mx = W * 0.8;
    const my = vert ? H * 0.2 : hz * 0.4;
    const mr = vert ? 34 : 30;
    g.circle(mx, my, mr).fill(0xfff1c9);
    g.circle(mx - 9, my - 6, 6).fill({ color: 0xe8d6a4, alpha: 0.6 });
    g.circle(mx + 10, my + 8, 4.5).fill({ color: 0xe8d6a4, alpha: 0.55 });
    g.circle(mx + 4, my - 14, 3).fill({ color: 0xe8d6a4, alpha: 0.5 });
    // mahalle silueti (evler, ağaçlar, minik pencereler)
    let x = -10;
    let i = 0;
    while (x < W + 20) {
      const h = hashKey(`ev${i++}`);
      const w = 44 + (h % 46);
      const bh = 34 + ((h >>> 8) % 52);
      const col = (h >>> 16) % 2 ? 0x1d2147 : 0x242a58;
      g.rect(x, hz - bh, w, bh + 30).fill(col);
      g.poly([x - 3, hz - bh, x + w / 2, hz - bh - 20, x + w + 3, hz - bh]).fill(mix(col, 0x3a2a4a, 0.4));
      for (let k = 0; k < 3; k++) {
        const wx = x + 8 + k * ((w - 16) / 3);
        const lit = ((h >>> (20 + k)) & 1) === 1;
        g.rect(wx, hz - bh + 12 + ((h >>> 4) % 14), 7, 9).fill(lit ? 0xffd27a : mix(col, 0x0f1538, 0.4));
      }
      x += w + 4 + ((h >>> 12) % 10);
    }
    for (let k = 0; k < 4; k++) {
      const tx = (hashKey(`agac${k}`) % 1000) * 0.001 * W;
      g.circle(tx, hz - 14, 26).fill(0x16253a);
      g.circle(tx + 20, hz - 6, 20).fill(0x1b2c40);
    }
    // duvar (taş bloklar) ve zemin
    const wallBottom = pondTop + 14;
    g.rect(0, hz, W, wallBottom - hz).fill(0x34365f);
    for (let r = 0; r * 22 < wallBottom - hz; r++) {
      const yy = hz + r * 22;
      g.rect(0, yy, W, 1.6).fill({ color: 0x1d1d3a, alpha: 0.55 });
      for (let c = (r % 2) * 30; c < W; c += 60) g.rect(c, yy, 1.6, 22).fill({ color: 0x1d1d3a, alpha: 0.5 });
    }
    g.rect(0, hz, W, 6).fill(0x4a4b78);
    g.rect(0, wallBottom, W, H - wallBottom).fill(0x2a2a52);
    for (let r = 0; r < 16; r++) {
      const yy = wallBottom + 6 + r * 36;
      if (yy > H) break;
      g.rect(0, yy, W, 1.4).fill({ color: 0x1d1d3a, alpha: 0.4 });
    }
    // sokak lambası (sol)
    const lx = W * 0.07;
    g.rect(lx - 2.5, hz - 78, 5, 80).fill(0x1d1820);
    g.roundRect(lx - 10, hz - 92, 20, 16, 4)
      .fill(0xffe2a0)
      .stroke({ width: 2, color: 0x1d1820 });
    // çeşme nişi + ağız + tekne
    const fy = pondTop - 52;
    g.roundRect(cx - 38, fy - 40, 76, 92, 6).fill(0x1d1d3a);
    g.moveTo(cx - 38, fy - 24)
      .quadraticCurveTo(cx, fy - 70, cx + 38, fy - 24)
      .closePath()
      .fill(0x1d1d3a);
    g.moveTo(cx - 38, fy - 24)
      .quadraticCurveTo(cx, fy - 70, cx + 38, fy - 24)
      .stroke({ width: 3, color: 0x6e6a8e });
    g.roundRect(cx - 9, fy - 14, 18, 8, 3)
      .fill(0xc9a45a)
      .stroke({ width: 2, color: 0x3b2a20 });
    g.ellipse(cx, pondTop + 2, 46, 11)
      .fill(0x6e6a8e)
      .stroke({ width: 2, color: 0x1d1d3a });
    // havuz: taş kenar + su
    g.ellipse(cx, cy + 6, rx + 18, ry + 14).fill({ color: 0x0f1030, alpha: 0.5 });
    g.ellipse(cx, cy, rx + 16, ry + 12)
      .fill(0x77739a)
      .stroke({ width: 2.4, color: 0x1d1d3a });
    for (let k = 0; k < 40; k++) {
      const a = (k / 40) * Math.PI * 2;
      g.moveTo(cx + Math.cos(a) * (rx + 3), cy + Math.sin(a) * (ry + 3))
        .lineTo(cx + Math.cos(a) * (rx + 16), cy + Math.sin(a) * (ry + 12))
        .stroke({ width: 1.4, color: 0x1d1d3a, alpha: 0.55 });
    }
    g.ellipse(cx, cy - 4, rx + 12, ry + 6).fill({ color: 0xc9c4e8, alpha: 0.25 });
    g.ellipse(cx, cy, rx, ry).fill(0x16305a);
    g.ellipse(cx, cy + ry * 0.04, rx * 0.93, ry * 0.9).fill(0x1d4070);
    g.ellipse(cx, cy + ry * 0.08, rx * 0.7, ry * 0.7).fill({ color: 0x2a5a94, alpha: 0.7 });
    g.ellipse(cx, cy + ry * 0.12, rx * 0.42, ry * 0.45).fill({ color: 0x3a74ac, alpha: 0.4 });
    const bake = new Container();
    bake.addChild(g);
    const tex = this.ctx.app.renderer.generateTexture({ target: bake, frame: new Rectangle(0, 0, W, H), resolution: 1, antialias: true });
    bake.destroy({ children: true });
    this.sky.addChild(new Sprite(tex));
    const C = this.ctx.common;
    this.moonGlow = this.spr(C.soft);
    this.moonGlow.position.set(mx, my);
    this.moonGlow.scale.set(mr * 0.1);
    this.moonGlow.tint = 0xfff1c9;
    this.moonGlow.alpha = 0.7;
    this.moonGlow.blendMode = 'add';
    this.lampGlow = this.spr(C.soft);
    this.lampGlow.position.set(lx, hz - 84);
    this.lampGlow.scale.set(1.5);
    this.lampGlow.tint = 0xffc566;
    this.lampGlow.alpha = 0.55;
    this.lampGlow.blendMode = 'add';
    this.fountainGlow = this.spr(C.soft);
    this.fountainGlow.position.set(cx, fy - 6);
    this.fountainGlow.scale.set(1.6);
    this.fountainGlow.tint = 0xffd9a0;
    this.fountainGlow.alpha = 0;
    this.fountainGlow.blendMode = 'add';
    this.reflection = this.spr(C.streak);
    this.reflection.position.set(mx - (mx - cx) * 0.3, cy - ry * 0.25);
    this.reflection.scale.set(1.2, 0.7);
    this.reflection.tint = 0xfff1c9;
    this.reflection.alpha = 0.3;
    this.reflection.blendMode = 'add';
    this.sky.addChild(this.moonGlow, this.lampGlow, this.fountainGlow, this.reflection);
    // titreyen yıldızlar (low'da yok)
    for (let k = 0; k < 14; k++) {
      const h = hashKey(`tw${k}`);
      const s = this.spr(C.spark);
      s.position.set((h % 1000) * 0.001 * W, ((h >>> 10) % 1000) * 0.001 * hz * 0.7);
      s.scale.set(0.35);
      s.tint = 0xfff1d0;
      s.blendMode = 'add';
      this.twinkle.push(s);
      this.sky.addChild(s);
    }
    // çeşme suyu (damlalar)
    for (let k = 0; k < 8; k++) {
      const d = this.spr(C.dot);
      d.tint = 0xbfe4ff;
      d.scale.set(0.42);
      d.position.set(cx, fy);
      this.drops.push({ s: d, ph: k / 8 });
      this.deco.addChild(d);
    }
    this.leadSpot = { x: cx + Math.cos(-1.08) * rx * 1.03, y: cy + Math.sin(-1.08) * ry * 1.03 };
  }

  private buildSlots(): void {
    const { cx, cy, rx, ry } = this.pond;
    const rows = Math.max(3, Math.floor((2 * ry * 0.78) / 62) + 1);
    const out: Slot[] = [];
    for (let r = 0; r < rows; r++) {
      const t = r / (rows - 1);
      const y = cy - ry * 0.74 + t * ry * 1.5;
      const dy = (y - cy) / ry;
      const halfW = rx * Math.sqrt(Math.max(0.05, 1 - dy * dy)) * 0.9;
      const s = 0.68 + 0.36 * t;
      const sp = 74 * s;
      const cols = Math.max(1, Math.floor((2 * halfW) / sp));
      for (let c = 0; c < cols; c++) {
        const off = r % 2 ? sp * 0.22 : -sp * 0.22;
        out.push({ x: cx + (c - (cols - 1) / 2) * sp + (cols > 2 ? off : 0), y, s, col: c });
      }
    }
    this.slots = out;
    // dolum sırası: öndeki orta yaprak önce
    this.slotOrder = out
      .map((sl, i) => ({ i, d: Math.hypot((sl.x - cx) / rx, ((sl.y - (cy + ry * 0.25)) / ry) * 1.1) }))
      .sort((a, b) => a.d - b.d || a.i - b.i)
      .map((x) => x.i);
    this.slotBusy = out.map(() => null);
    // nilüfer yaprakları + (kilit açılınca) çiçekler
    out.forEach((sl, i) => {
      const p = this.spr(this.T.pad[i % 2] as Texture);
      p.position.set(sl.x, sl.y - 1);
      p.scale.set(sl.s * 0.9);
      p.rotation = ((hashKey(`pad${i}`) % 100) - 50) * 0.002;
      this.padLayer.addChild(p);
      if (i % 5 === 2) {
        const f = this.spr(this.T.flower);
        f.position.set(sl.x + sl.s * 30, sl.y - 4);
        f.scale.set(sl.s * 0.7);
        f.visible = false;
        this.flowers.push(f);
        this.padLayer.addChild(f);
      }
    });
  }

  private buildDecor(): void {
    const { cx, cy, rx, ry } = this.pond;
    const { width: W } = this.ctx.layout;
    const C = this.ctx.common;
    const pondTop = cy - ry;
    const mk = (id: string) => {
      const c = new Container();
      c.visible = false;
      this.ups.set(id, c);
      this.deco.addChild(c);
      return c;
    };
    // fenerler: kenarda direkler
    const fe = mk('fener');
    const pts: [number, number][] = [
      [cx - rx * 0.98, cy - ry * 0.1],
      [cx + rx * 0.98, cy - ry * 0.1],
      [cx - rx * 0.78, cy + ry * 0.78],
      [cx + rx * 0.78, cy + ry * 0.78],
      [cx, cy + ry * 1.04],
    ];
    for (const [px, py] of pts) {
      const pole = new Graphics();
      pole
        .moveTo(px, py - 70)
        .lineTo(px, py + 8)
        .stroke({ width: 3, color: 0x1d1820 });
      const lan = this.spr(this.T.lantern, 0.5, 0);
      lan.position.set(px, py - 70);
      const gl = this.spr(C.soft);
      gl.position.set(px, py - 54);
      gl.scale.set(1.0);
      gl.tint = 0xffc566;
      gl.alpha = 0.6;
      gl.blendMode = 'add';
      fe.addChild(pole, lan, gl);
      this.lanternSprites.push({ s: lan, g: gl, ph: hashKey(`${px}`) % 6 });
    }
    // şef kürsüsü
    const ku = mk('kursu');
    const pod = this.spr(this.T.podium, 0.5, 0.78);
    pod.position.set(this.leadSpot.x, this.leadSpot.y + 6);
    ku.addChild(pod);
    // nota panosu (duvarda, sol)
    const pa = mk('pano');
    const bw = 150;
    const bh = 66;
    const bx = this.ctx.layout.orientation === 'vertical' ? W * 0.23 : W * 0.2;
    const by = pondTop - 54;
    const frame = new Graphics();
    frame
      .roundRect(bx - bw / 2, by - bh / 2, bw, bh, 6)
      .fill(0x4a3626)
      .stroke({ width: 3, color: 0x1d1820, join: 'round' });
    frame.roundRect(bx - bw / 2 + 5, by - bh / 2 + 5, bw - 10, bh - 10, 4).fill(0x1d2a22);
    pa.addChild(frame);
    this.boardText = new BitmapText({ text: '', style: { fontFamily: FONT_SMALL, fontSize: 14 } });
    this.boardText.anchor.set(0.5, 0.5);
    this.boardText.position.set(bx, by - 12);
    this.boardText.tint = 0xfff1d0;
    pa.addChild(this.boardText);
    for (let i = 0; i < 16; i++) {
      const d = this.spr(C.dot);
      d.position.set(bx - 55 + i * 7.3, by + 16);
      d.scale.set(0.2);
      d.tint = 0x58705f;
      this.boardDots.push(d);
      pa.addChild(d);
    }
    // sahne ışıkları (iki hüzme, çapraz)
    const is = mk('isik');
    for (const side of [-1, 1]) {
      const b = this.spr(this.T.cone, 0.5, 0);
      const px = cx + side * rx * 1.05;
      const py = pondTop - 40;
      b.position.set(px, py);
      b.rotation = -Math.atan2(cx - px, cy - py);
      b.scale.set(1.9, 2.8);
      b.tint = side < 0 ? 0xffe4a0 : 0xb7d8ff;
      b.alpha = 0.5;
      b.blendMode = 'add';
      this.beams.push(b);
      const lamp = new Graphics();
      lamp
        .roundRect(px - 9, py - 8, 18, 14, 3)
        .fill(0x2a2a3a)
        .stroke({ width: 2, color: 0x1d1820 });
      is.addChild(lamp, b);
    }
    // çeşme ışığı / çiçekler / ateş böcekleri: animasyonda sunucu durumundan okunur
    mk('cesme');
    mk('cicek');
    mk('atesbocegi');
    // flamalar (iki direk arasında zincir)
    const fl = mk('flama');
    const line = new Container();
    const lg = new Graphics();
    const y0 = this.horizon + 24;
    const colors = [0xe8504a, 0xf2b630, 0x3fae6a, 0x3f8fd9, 0xa368d8, 0xff8fb1];
    lg.moveTo(0, y0)
      .quadraticCurveTo(W / 2, y0 + 46, W, y0)
      .stroke({ width: 2, color: 0x1d1820 });
    for (let i = 1; i < 16; i++) {
      const t = i / 16;
      const y = y0 + 46 * t * (1 - t);
      lg.poly([W * t - 9, y + 1, W * t + 9, y + 1, W * t, y + 22])
        .fill(colors[i % colors.length] as number)
        .stroke({ width: 1.2, color: 0x1d1820 });
    }
    line.addChild(lg);
    fl.addChild(line);
    this.flagLine = line;
    // büyük taş sahne: havuzun gerisinde basamaklı taş zemin
    const ta = mk('tas');
    const tg = new Graphics();
    tg.roundRect(cx - rx * 0.5, pondTop - 22, rx, 22, 6)
      .fill(0x8a86a8)
      .stroke({ width: 2.4, color: 0x1d1d3a });
    tg.roundRect(cx - rx * 0.4, pondTop - 40, rx * 0.8, 18, 6)
      .fill(0x9a96b8)
      .stroke({ width: 2.4, color: 0x1d1d3a });
    ta.addChild(tg);
  }

  private buildResidents(): void {
    const { cx, cy, rx, ry } = this.pond;
    const angles = [-2.6, -0.54, 2.95, 0.19];
    angles.forEach((a, i) => {
      const f = this.pool.get();
      this.resetFrog(f, 'res', `res${i}`);
      f.color = [1, 3, 0, 4][i] as number;
      f.hatIdx = 0;
      f.body.texture = this.T.body[f.color] as Texture;
      f.hat.visible = false;
      f.x = f.tx = cx + Math.cos(a) * rx * 1.05;
      f.y = f.ty = cy + Math.sin(a) * ry * 1.05;
      f.scale = 0.78;
      f.voice = i;
      f.fade = 1;
      f.root.alpha = 1;
      f.root.zIndex = f.y;
      this.world.addChild(f.root);
      this.residents.push(f);
    });
  }

  private buildFlies(): void {
    const { width: W } = this.ctx.layout;
    const C = this.ctx.common;
    const { cy, ry } = this.pond;
    const top = this.horizon * 0.7;
    const bot = cy + ry * 1.1;
    for (let i = 0; i < 18; i++) {
      const h = hashKey(`ates${i}`);
      const s = this.spr(C.spark);
      s.tint = i % 3 ? 0xd9ff7a : 0xffe98a;
      s.blendMode = 'add';
      s.scale.set(0.5);
      s.visible = false;
      this.flyLayer.addChild(s);
      this.flies.push({
        s,
        bx: (h % 1000) * 0.001 * W,
        by: top + ((h >>> 10) % 1000) * 0.001 * (bot - top),
        ax: 14 + ((h >>> 4) % 30),
        ay: 8 + ((h >>> 8) % 20),
        fx: 0.3 + ((h >>> 12) % 10) * 0.05,
        fy: 0.4 + ((h >>> 14) % 10) * 0.05,
        ph: (h % 628) * 0.01,
      });
    }
    for (let i = 0; i < 30; i++) {
      const s = this.spr(C.spark);
      s.tint = i % 2 ? 0xd9ff7a : 0xffe98a;
      s.blendMode = 'add';
      s.scale.set(0.55);
      s.visible = false;
      this.flyLayer.addChild(s);
      this.rain.push({ s, vy: 36 + (hashKey(`yag${i}`) % 40), ph: (hashKey(`yp${i}`) % 628) * 0.01, on: false });
    }
  }

  private buildBanner(): void {
    this.banner = new Container();
    this.bannerPill = new NineSliceSprite({ texture: this.ctx.common.pill, leftWidth: 15, rightWidth: 15, topHeight: 15, bottomHeight: 15 });
    this.bannerPill.tint = 0x14183c;
    this.bannerPill.alpha = 0.7;
    this.bannerBig = new BitmapText({ text: '', style: { fontFamily: FONT_UI, fontSize: 20 } });
    this.bannerBig.anchor.set(0.5, 0);
    this.bannerBig.tint = 0xfff1c9;
    this.bannerSmall = new BitmapText({ text: '', style: { fontFamily: FONT_SMALL, fontSize: 15 } });
    this.bannerSmall.anchor.set(0.5, 0);
    this.bannerSmall.tint = 0xc9d8ff;
    this.banner.addChild(this.bannerPill, this.bannerBig, this.bannerSmall);
    // dikeyde çekirdek HUD'daki "+N kişi sırada" göstergesi (safe.y1-22) havuz altına denk geldiği için bant havuzun üst kenarına alınır
    const vertB = this.ctx.layout.orientation === 'vertical';
    this.banner.position.set(this.pond.cx, vertB ? this.pond.cy - this.pond.ry + 2 : this.pond.cy + this.pond.ry + 16);
    this.banner.alpha = 0;
    this.banner.visible = false;
    this.top.addChild(this.banner);
  }

  // ---------- kurbağa nesneleri ----------

  private makeFrog(): Frog {
    const T = this.T;
    const root = new Container();
    const glow = this.spr(this.ctx.common.soft);
    glow.tint = 0xfff1c9;
    glow.blendMode = 'add';
    glow.scale.set(0.9);
    glow.position.set(0, -26);
    glow.visible = false;
    const body = this.spr(T.body[0] as Texture, FROG_AX, FROG_AY);
    const sac = this.spr(T.sac);
    sac.position.set(0, -17);
    sac.visible = false;
    const mouth = this.spr(T.mouth);
    mouth.position.set(0, -22);
    mouth.visible = false;
    const neck = this.spr(T.neck, 0.5, 0);
    neck.position.set(0, -25);
    neck.visible = false;
    const badge = this.spr(T.badge);
    badge.position.set(19, -9);
    badge.scale.set(0.7);
    badge.visible = false;
    const hat = this.spr(T.body[0] as Texture, 0.5, 0.9);
    hat.position.set(0, -43);
    hat.visible = false;
    const baton = this.spr(T.baton, 0.5, 0.9);
    baton.position.set(24, -20);
    baton.visible = false;
    const spot = this.spr(T.cone, 0.5, 0);
    spot.position.set(0, -150);
    spot.scale.set(1.4, 1.3);
    spot.tint = 0xfff1c9;
    spot.blendMode = 'add';
    spot.visible = false;
    root.addChild(glow, spot, body, sac, mouth, neck, badge, hat, baton);
    const lbl = new Container();
    const pill = new NineSliceSprite({ texture: this.ctx.common.pill, leftWidth: 15, rightWidth: 15, topHeight: 15, bottomHeight: 15 });
    pill.tint = 0x14183c;
    pill.alpha = 0.55;
    const text = new BitmapText({ text: '', style: { fontFamily: this.ctx.fonts.nick, fontSize: Math.max(14, Math.round(this.ctx.nickFontSize * 0.75)) } });
    text.anchor.set(0.5, 0.5);
    lbl.addChild(pill, text);
    return {
      key: '',
      kind: 'player',
      root,
      glow,
      body,
      sac,
      mouth,
      neck,
      badge,
      hat,
      baton,
      spot,
      lbl,
      pill,
      text,
      slot: -1,
      x: 0,
      y: 0,
      tx: 0,
      ty: 0,
      scale: 1,
      hop: 0,
      hopCd: 3,
      singT: 0,
      phase: 0,
      color: 0,
      hatIdx: 0,
      flags: 0,
      seen: 0,
      seq: 0,
      lastNick: '',
      labelOn: false,
      lblDy: 0,
      leaving: false,
      fade: 1,
      lastSang: -1e9,
      voice: 0,
    };
  }

  private resetFrog(f: Frog, kind: Frog['kind'], key: string): void {
    f.key = key;
    f.kind = kind;
    f.slot = -1;
    f.hop = 0;
    f.hopCd = 2 + (hashKey(key) % 70) * 0.1;
    f.singT = 0;
    f.phase = (hashKey(key) % 628) * 0.01;
    f.flags = 0;
    f.leaving = false;
    f.fade = 0;
    f.labelOn = false;
    f.lastNick = '';
    f.voice = hashKey(`${key}#ses`) % 5;
    f.glow.visible = false;
    f.spot.visible = false;
    f.sac.visible = false;
    f.mouth.visible = false;
    f.neck.visible = false;
    f.badge.visible = false;
    f.baton.visible = false;
    f.root.alpha = 0;
    f.lbl.visible = false;
    f.lastSang = -1e9;
  }

  private takeSlot(key: string): number {
    for (const i of this.slotOrder) {
      if (this.slotBusy[i] === null) {
        this.slotBusy[i] = key;
        return i;
      }
    }
    return -1; // dolu: havuzda serpiştirilmiş taşan kurbağa
  }

  private place(f: Frog): void {
    if (f.slot >= 0) {
      const sl = this.slots[f.slot] as Slot;
      f.tx = sl.x;
      f.ty = sl.y;
      f.scale = sl.s;
      f.lblDy = sl.col % 2 ? 14 : 0;
    } else {
      const h = hashKey(`tasan${f.key}`);
      const { cx, cy, rx, ry } = this.pond;
      const a = (h % 628) * 0.01;
      f.tx = cx + Math.cos(a) * rx * 0.75;
      f.ty = cy + Math.sin(a) * ry * 0.6 + ry * 0.2;
      f.scale = 0.85;
      f.lblDy = 0;
    }
  }

  private frogFor(key: string): Frog | undefined {
    if (!key) {
      this.resRot = (this.resRot + 1) % Math.max(1, this.residents.length);
      return this.residents[this.resRot];
    }
    return this.frogs.get(key) ?? this.guestFrogs.get(key);
  }

  private syncFrogs(rows: KurbagaSceneState['frogs']): void {
    this.seenTick++;
    const cap = this.ctx.maxVisible;
    for (let i = 0; i < rows.length && i < cap; i++) {
      const r = rows[i] as KurbagaSceneState['frogs'][number];
      const key = r[0];
      let f = this.frogs.get(key);
      if (!f) {
        f = this.pool.get();
        this.resetFrog(f, 'player', key);
        f.seq = ++this.seqCounter;
        f.slot = this.takeSlot(key);
        this.place(f);
        f.x = f.tx;
        f.y = f.ty - 70;
        this.frogs.set(key, f);
        this.world.addChild(f.root);
        this.labels.addChild(f.lbl);
      }
      f.seen = this.seenTick;
      if (f.leaving) f.leaving = false;
      const tex = this.T.body[r[1]] ?? (this.T.body[0] as Texture);
      if (f.body.texture !== tex || f.hatIdx !== r[2]) {
        f.color = r[1];
        f.hatIdx = r[2];
        f.body.texture = tex;
        const ht = this.T.hats[r[2]];
        f.hat.visible = !!ht;
        if (ht) f.hat.texture = ht;
      }
      if (f.flags !== r[4]) {
        f.flags = r[4];
        f.neck.visible = (r[4] & F_NECKLACE) !== 0;
        f.badge.visible = (r[4] & F_BADGE) !== 0;
        f.spot.visible = (r[4] & F_SOLO) !== 0 && this.ctx.quality() !== 'low';
        f.glow.visible = (r[4] & (F_GLOW | F_SOLO)) !== 0;
      }
      const nick = this.nickOf.get(key) ?? '';
      if (nick !== f.lastNick) {
        f.lastNick = nick;
        f.text.text = cut(nick, 10);
        f.pill.width = f.text.width + 12;
        f.pill.height = f.text.height + 6;
        f.pill.position.set(-f.pill.width / 2, -f.pill.height / 2);
      }
    }
    for (const f of this.frogs.values()) {
      if (f.seen !== this.seenTick && !f.leaving) {
        f.leaving = true;
        if (f.slot >= 0) this.slotBusy[f.slot] = null;
        f.slot = -1;
        f.lbl.visible = false;
      }
    }
  }

  private syncGuests(guests: KurbagaSceneState['guests']): void {
    const { cx, cy, rx, ry } = this.pond;
    const live = new Set<string>();
    guests.forEach((g, i) => {
      const key = `g${g.id}`;
      live.add(key);
      if (this.guestFrogs.has(key)) return;
      const f = this.pool.get();
      this.resetFrog(f, 'guest', key);
      f.color = 3;
      f.body.texture = this.T.body[3] as Texture;
      f.hat.visible = false;
      f.glow.visible = true;
      const side = i % 2 ? 1 : -1;
      f.tx = cx + side * (rx * 0.35 + (i % 3) * 40);
      f.ty = cy + ry * 1.0;
      f.scale = 0.95;
      f.x = cx + side * (rx + 80);
      f.y = f.ty - 30;
      this.guestFrogs.set(key, f);
      this.world.addChild(f.root);
    });
    for (const [key, f] of this.guestFrogs) if (!live.has(key)) f.leaving = true;
  }

  private syncLabels(): void {
    const list: { f: Frog; p: number }[] = [];
    for (const f of this.frogs.values()) {
      if (f.leaving) continue;
      let p = f.seq * 0.01;
      if (f.key === this.leadKey) p += 100;
      if (f.flags & F_SOLO) p += 90;
      if (this.time - f.lastSang < 4) p += 70;
      if (f.flags & F_NECKLACE) p += 30;
      if (f.flags & F_BADGE) p += 20;
      list.push({ f, p });
    }
    list.sort((a, b) => b.p - a.p);
    const cap = this.ctx.quality() === 'low' ? 8 : 12;
    list.forEach((e, i) => {
      e.f.labelOn = i < cap && e.f.lastNick !== '';
    });
  }

  // ---------- notalar ----------

  private playNote(key: string, pitch: number, delay: number): void {
    const f = this.frogFor(key);
    if (f) {
      f.singT = 0.5;
      f.lastSang = this.time;
      f.sac.visible = true;
      f.mouth.visible = true;
      const tint = NOTE_TINTS[Math.max(0, Math.min(9, Math.round(pitch)))] as number;
      this.ctx.particles.spawn(this.ctx.common.note, f.x + (Math.random() - 0.5) * 12, f.y - 64 * f.scale, {
        vy: -64,
        vx: (Math.random() - 0.5) * 24,
        g: 0,
        life: 1.3,
        scale: 0.55 + f.scale * 0.2,
        wobble: 16,
        tint,
      });
      this.ripple(f.x, f.y + 2, f.scale);
    }
    this.snd.virak(pitch, f?.voice ?? 0, delay);
  }

  private ripple(x: number, y: number, s: number): void {
    let r = this.ripples.find((e) => e.t <= 0);
    if (!r) {
      if (this.ripples.length >= (this.ctx.quality() === 'low' ? 8 : 16)) return;
      const sp = this.spr(this.ctx.common.ring);
      sp.blendMode = 'add';
      sp.tint = 0xcfe6ff;
      sp.visible = false;
      this.fx.addChild(sp);
      r = { s: sp, t: 0, sc: 1 };
      this.ripples.push(r);
    }
    r.t = 0.9;
    r.sc = s;
    r.s.position.set(x, y);
    r.s.scale.set(0.3 * s);
    r.s.alpha = 0.5;
    r.s.visible = true;
  }

  // ---------- Snapshot ----------

  update(s: Snapshot, dtMs: number): void {
    if (this.dead) return;
    const dt = Math.min(0.1, dtMs / 1000);
    this.time += dt;
    if (s !== this.lastSnap) {
      this.lastSnap = s;
      const base = (s.scene as KurbagaSceneState | null) ?? EMPTY;
      this.st = this.force ? { ...base, ...this.force } : base;
      this.onFresh(s);
    }
    this.animate(dt);
  }

  private onFresh(s: Snapshot): void {
    const st = this.st;
    this.nickOf.clear();
    for (const c of s.stage) this.nickOf.set(c.k, c.n);
    this.leadKey = s.lead?.k ?? null;
    if (this.force?.frogs) for (const r of this.force.frogs) if (!this.nickOf.has(r[0])) this.nickOf.set(r[0], r[0]);
    this.syncFrogs(st.frogs);
    this.syncGuests(st.guests);
    this.syncUpgrades(st.upgrades);
    this.labelAcc += 0.1;
    if (this.labelAcc >= 1.2) {
      this.labelAcc = 0;
      this.syncLabels();
    }
    this.updateBanner(st);
    this.rainOn = !!st.concert;
    if (st.step !== this.lastStep) {
      this.lastStep = st.step;
      this.conductT = 0.3;
      this.updateBoard(st.step);
    }
  }

  private updateBanner(st: KurbagaSceneState): void {
    let big = '';
    let small = '';
    if (st.concert) {
      big = 'BÜYÜK KONSER';
      small = cut(st.concert.n, 16);
    } else if (st.solo.length) {
      big = 'SOLO';
      small = cut((st.solo[st.solo.length - 1] as { n: string }).n, 16);
    } else if (st.song) {
      big = cut(upper(st.song), 18);
      small = st.mode === 'rest' ? 'KORO HAZIR' : `TEMPO ${st.bpm}`;
    }
    const key = `${big}|${small}`;
    if (key === this.bannerKey) return;
    this.bannerKey = key;
    this.bannerBig.text = small ? `${big} · ${small}` : big;
    const w = this.bannerBig.width + 36;
    this.bannerPill.width = w;
    this.bannerPill.height = 34;
    this.bannerPill.position.set(-w / 2, -4);
    this.bannerBig.position.set(0, 0);
    this.banner.visible = big !== '';
  }

  private updateBoard(step: number): void {
    this.boardText.text = cut(upper(this.st.song), 16);
    this.boardDots.forEach((d, i) => {
      d.tint = i === step ? 0xffe066 : i < step ? 0x8fb89a : 0x58705f;
      d.scale.set(i === step ? 0.3 : 0.2);
    });
  }

  private syncUpgrades(ids: string[]): void {
    const sig = ids.join(',');
    if (sig === this.upSig) return;
    this.upSig = sig;
    const have = new Set(ids);
    for (const id of UPGRADE_IDS) {
      const c = this.ups.get(id);
      if (!c) continue;
      const on = have.has(id);
      const was = c.visible;
      c.visible = on;
      if (on && !was && this.upKnown.size > 0 && !this.upKnown.has(id)) {
        c.alpha = 0;
        gsap.to(c, { alpha: 1, duration: 1.2 });
      }
    }
    for (const f of this.flowers) f.visible = have.has('cicek');
    this.fliesBonus = have.has('atesbocegi') ? 14 : 0;
    this.upKnown = have;
    this.updateBoard(this.st.step);
  }

  effect(e: Effect, _s: Snapshot | null): void {
    if (this.dead) return;
    const P = this.ctx.particles;
    const C = this.ctx.common;
    const low = this.ctx.quality() === 'low';
    const at = (k?: string) => {
      const f = k ? this.frogs.get(k) : undefined;
      return f ? { x: f.x, y: f.y - 40 * f.scale } : { x: this.pond.cx, y: this.pond.cy - this.pond.ry * 0.3 };
    };
    switch (e.name) {
      case 'kurbagaNota': {
        const d = e.data as unknown as NoteEffectData | undefined;
        if (!d?.notes) return;
        for (const [i, [k, p]] of d.notes.entries()) this.playNote(k, p, i * 0.022);
        return;
      }
      case 'kurbagaGoal':
        this.snd.chime();
        P.burst(C.star, this.pond.cx, this.pond.cy - this.pond.ry * 0.9, low ? 10 : 24, {
          speed: 240,
          g: 120,
          tints: [0xffe066, 0xfff1c9, 0xd9ff7a],
          additive: true,
          life: 1.4,
        });
        return;
      case 'kurbagaSarki':
        this.bannerKey = '';
        gsap.fromTo(this.banner.scale, { x: 1.2, y: 1.2 }, { x: 1, y: 1, duration: 0.5, ease: 'back.out(2)' });
        return;
      case 'kurbagaSolo':
      case 'kurbagaDalga':
      case 'kurbagaKolye':
      case 'kurbagaSef':
      case 'kurbagaRozet': {
        const p = at(e.k);
        P.burst(C.star, p.x, p.y, low ? 8 : 16, { speed: 200, g: 100, tints: [0xffe066, 0xffffff, 0xff8fb1], additive: true, life: 1.1 });
        return;
      }
      case 'kurbagaKonser':
        P.burst(C.spark, this.pond.cx, this.pond.cy - this.pond.ry * 0.5, low ? 14 : 36, {
          speed: 320,
          g: 60,
          tints: [0xd9ff7a, 0xffe98a],
          additive: true,
          life: 1.6,
          scale: 1.2,
        });
        for (const r of this.rain) if (!r.on) this.resetRain(r, true);
        return;
      case 'share': {
        const p = at(e.k);
        P.burst(C.heartWhite, p.x, p.y, low ? 6 : 12, { speed: 180, g: 80, tints: [0x7ec8ff, 0xcfe6ff], life: 1.2 });
        return;
      }
    }
  }

  private resetRain(r: RainDrop, spread: boolean): void {
    r.on = true;
    r.s.visible = true;
    r.s.x = Math.random() * this.ctx.layout.width;
    r.s.y = spread ? Math.random() * (this.pond.cy + this.pond.ry) * 0.9 : -20;
  }

  // ---------- animasyon ----------

  private animate(dt: number): void {
    const t = this.time;
    const st = this.st;
    const low = this.ctx.quality() === 'low';
    const singing = st.mode !== 'rest';
    this.singLevel += ((singing ? 1 : 0) - this.singLevel) * Math.min(1, dt * 2);
    // ay / lamba / çeşme ışığı
    this.moonGlow.alpha = 0.55 + Math.sin(t * 0.4) * 0.08 + this.singLevel * 0.12;
    this.lampGlow.alpha = 0.5 + Math.sin(t * 1.7) * 0.05;
    const water = this.upKnown.has('cesme');
    this.fountainGlow.alpha += ((water ? 0.55 + this.singLevel * 0.15 : 0) - this.fountainGlow.alpha) * Math.min(1, dt * 2);
    this.reflection.visible = !low;
    if (!low) {
      this.reflection.alpha = 0.22 + Math.sin(t * 1.3) * 0.08;
      this.reflection.scale.x = 1.1 + Math.sin(t * 0.8) * 0.08;
    }
    for (let i = 0; i < this.twinkle.length; i++) {
      const s = this.twinkle[i] as Sprite;
      s.visible = !low;
      if (!low) s.alpha = 0.3 + 0.7 * Math.max(0, Math.sin(t * 1.2 + i * 1.7)) ** 2;
    }
    // çeşme damlaları
    const nd = low ? 4 : this.drops.length;
    const fyTop = this.pond.cy - this.pond.ry - 52;
    for (let i = 0; i < this.drops.length; i++) {
      const d = this.drops[i] as { s: Sprite; ph: number };
      d.s.visible = i < nd;
      if (i >= nd) continue;
      const u = (t * 0.9 + d.ph) % 1;
      d.s.position.set(this.pond.cx + Math.sin(d.ph * 9) * 1.5, fyTop + u * 62);
      d.s.alpha = 0.85 * (1 - u * 0.4);
    }
    // fenerler, ışık hüzmeleri
    if (this.upKnown.has('fener')) {
      for (const l of this.lanternSprites) {
        l.s.rotation = Math.sin(t * 1.1 + l.ph) * 0.05;
        l.g.alpha = 0.5 + Math.sin(t * 3 + l.ph * 2) * 0.1;
      }
    }
    if (this.upKnown.has('isik')) {
      this.beams.forEach((b, i) => {
        b.visible = !low;
        b.alpha = 0.28 + this.singLevel * 0.3 + Math.sin(t * 1.4 + i * 2) * 0.04;
      });
    }
    if (this.flagLine && !low) this.flagLine.skew.x = Math.sin(t * 0.9) * 0.02;
    // ateş böcekleri
    const nOn = low ? 3 + Math.min(6, this.fliesBonus) : this.fliesBase + this.fliesBonus;
    for (let i = 0; i < this.flies.length; i++) {
      const f = this.flies[i] as Firefly;
      const on = i < nOn;
      f.s.visible = on;
      if (!on) continue;
      f.s.position.set(f.bx + Math.sin(t * f.fx + f.ph) * f.ax, f.by + Math.cos(t * f.fy + f.ph * 1.3) * f.ay);
      f.s.alpha = 0.15 + 0.85 * Math.max(0, Math.sin(t * 0.9 + f.ph * 3)) ** 2;
    }
    const nRain = low ? 10 : this.rain.length;
    const floor = this.pond.cy + this.pond.ry * 0.95;
    for (let i = 0; i < this.rain.length; i++) {
      const r = this.rain[i] as RainDrop;
      if (!r.on) continue;
      if (i >= nRain) {
        r.on = false;
        r.s.visible = false;
        continue;
      }
      r.s.y += r.vy * dt;
      r.s.x += Math.sin(t * 1.3 + r.ph) * 14 * dt;
      r.s.alpha = 0.3 + 0.7 * Math.max(0, Math.sin(t * 2 + r.ph * 3)) ** 2;
      if (r.s.y > floor) {
        if (this.rainOn) this.resetRain(r, false);
        else {
          r.on = false;
          r.s.visible = false;
        }
      }
    }
    // halkalar
    for (const r of this.ripples) {
      if (r.t <= 0) continue;
      r.t -= dt;
      if (r.t <= 0) {
        r.s.visible = false;
        continue;
      }
      const u = 1 - r.t / 0.9;
      r.s.scale.set((0.3 + u) * r.sc);
      r.s.alpha = 0.5 * (1 - u);
    }
    this.conductT = Math.max(0, this.conductT - dt);
    // kurbağalar
    for (const f of this.frogs.values()) this.animFrog(f, dt, t);
    for (const f of this.guestFrogs.values()) this.animFrog(f, dt, t);
    for (const f of this.residents) this.animFrog(f, dt, t);
    const bt = this.banner.visible ? (singing || st.solo.length || st.concert ? 1 : 0.6) : 0;
    this.banner.alpha += (bt - this.banner.alpha) * Math.min(1, dt * 4);
  }

  private animFrog(f: Frog, dt: number, t: number): void {
    if (f.leaving && f.kind !== 'res') {
      f.fade -= dt * 2.5;
      f.root.alpha = Math.max(0, f.fade);
      f.lbl.visible = false;
      if (f.fade <= 0) {
        if (f.kind === 'player') this.frogs.delete(f.key);
        else this.guestFrogs.delete(f.key);
        this.pool.release(f);
      }
      return;
    }
    if (f.fade < 1) f.fade = Math.min(1, f.fade + dt * 2.5);
    f.root.alpha = f.fade;
    const isLead = f.kind === 'player' && f.key === this.leadKey;
    if (f.kind === 'player') {
      if (isLead) {
        f.tx = this.leadSpot.x;
        f.ty = this.leadSpot.y;
        f.scale = 1.12;
      } else this.place(f);
    }
    const k = Math.min(1, dt * 5);
    f.x += (f.tx - f.x) * k;
    f.y += (f.ty - f.y) * k;
    // zıplama
    let h = 0;
    f.hopCd -= dt;
    if (f.hop > 0) {
      f.hop -= dt;
      h = Math.sin(Math.PI * (1 - Math.max(0, f.hop) / 0.4)) * 13 * f.scale;
    } else if (f.hopCd <= 0) {
      f.hop = 0.4;
      f.hopCd = 6 + (hashKey(f.key) % 90) * 0.1 + Math.random() * 4;
    }
    // şarkı
    let puff = 0;
    if (f.singT > 0) {
      f.singT -= dt;
      puff = Math.sin(Math.PI * Math.min(1, (1 - Math.max(0, f.singT) / 0.5) * 1.1));
      if (f.singT <= 0) {
        f.sac.visible = false;
        f.mouth.visible = false;
      } else f.sac.scale.set(0.5 + puff * 0.75);
    }
    f.body.scale.set(1 + puff * 0.06, 1 - puff * 0.03 + Math.sin(t * 2.2 + f.phase) * 0.018);
    f.root.scale.set(f.scale);
    f.root.position.set(f.x, f.y - h - puff * 4 * f.scale);
    f.root.zIndex = f.y;
    if (f.glow.visible) f.glow.alpha = 0.5 + Math.sin(t * 4 + f.phase) * 0.15;
    if (f.spot.visible) f.spot.alpha = 0.7 + Math.sin(t * 2) * 0.1;
    if (f.kind === 'player') {
      f.baton.visible = isLead;
      if (isLead) f.baton.rotation = -0.5 + Math.sin(t * (this.st.bpm / 60) * Math.PI) * 0.45 + this.conductT * 0.6;
      const show = f.labelOn && f.fade > 0.5;
      f.lbl.visible = show;
      if (show) f.lbl.position.set(f.x, f.y + 11 * f.scale + f.lblDy);
    }
  }

  destroy(): void {
    this.dead = true;
    for (const f of [...this.frogs.values(), ...this.guestFrogs.values(), ...this.residents]) gsap.killTweensOf(f.root);
    gsap.killTweensOf(this.banner.scale);
    for (const c of this.ups.values()) gsap.killTweensOf(c);
    this.container.destroy({ children: true });
    const w = window as unknown as { __kurbaga?: unknown };
    if (w.__kurbaga) w.__kurbaga = undefined;
  }
}
