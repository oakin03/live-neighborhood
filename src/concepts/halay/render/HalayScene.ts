import { BitmapText, Container, Graphics, NineSliceSprite, Rectangle, Sprite, Texture } from 'pixi.js';
import gsap from 'gsap';
import type { Effect, Snapshot, StageChar } from '../../../shared/protocol.js';
import type { HalaySceneState } from '../shared.js';
import type { ConceptScene, SceneContext } from '../../../../web/overlay/src/sceneApi.js';
import { Pool } from '../../../../web/overlay/src/pool.js';
import { FONT_SMALL, FONT_UI } from '../../../../web/overlay/src/textures.js';
import { loadHalayTextures, DANCER_VARIANTS, HANDS, SKIN, SLEEVE, type DanceSet, type HalayTextures } from './characters.js';
import { makeBackground, type Background } from './background.js';

/**
 * Halay sahnesi: köy meydanı, ortada kilim üstünde davul-zurna, el ele (serçe parmak) tutuşmuş dansçılar bir yay üzerinde.
 * - Halay başı yayın sağ ucunda, mendil sallar; yay uzadıkça halka kapanır, kalabalıkta omuz omuza sıklaşır.
 * - Tüm halka senkron adım atar (sağ-sol-vuruş-diz kırma); adım hızı = sunucudaki tempo (beğeni hızı).
 * - Kalp yağmurunda "omuz omuza coşma" (kollar omuzlarda, titreme). Enerjisi dolu olan zıplar / diz kırar.
 * - K1 mendil · K2 öne çıkıp figür (spot ışığı) · K3 davulcu/zurnacı (nickli) · K4 gelin-damat girişi · K5 efsane spotu.
 * - Takip: göğüste rozet · Paylaşım: parıltı + 3 misafir · Onur turu: dünün kalp ustaları halkanın dışında tur atar.
 */

const RANK_TINT = [0xffffff, 0xc8f7c5, 0x9fe3ff, 0xffc977, 0xffd700];
const BEATS_PER_TEMPO = 2.1; // tempo 1 → saniyede 2.1 vuruş

interface CharView {
  key: string;
  root: Container;
  shadow: Sprite;
  ring: Sprite;
  glow: Sprite;
  armA: Sprite;
  armB: Sprite;
  clasp: Sprite;
  body: Sprite;
  ribbon: Sprite;
  mendil: Sprite;
  tag: Container;
  pill: NineSliceSprite;
  label: BitmapText;
  badge: Sprite;
  eBg: Sprite;
  eFill: Sprite;
  variant: number;
  x: number;
  y: number;
  scale: number;
  lastNick: string;
  lastTint: number;
  lastPlat: string;
  guest: boolean;
  honor: boolean;
  seen: number;
  set: DanceSet;
  frame: number;
  bx: number;
  by: number;
  sc: StageChar | null;
  prio: number;
  /** etiket görünürlüğü (çakışma ayıklama + adil sırayla gösterim) */
  labelOn: boolean;
  /** 0 = ayak altı, 1 = bir satır aşağı (kalabalıkta iki sıra etiket) */
  labelRow: number;
  shownT: number;
  hiddenT: number;
}

function hashKey(k: string): number {
  let h = 2166136261;
  for (let i = 0; i < k.length; i++) h = Math.imul(h ^ k.charCodeAt(i), 16777619);
  return h >>> 0;
}

const GUEST_CHAR = (k: string): StageChar => ({ k, n: 'misafir', p: 'm', r: '', ri: 0, e: 0, f: false, s: false, t: null, b: 0 });

export class HalayScene implements ConceptScene {
  readonly id = 'halay';
  readonly container = new Container();
  private ctx!: SceneContext;
  private tex!: HalayTextures;
  private bg!: Background;
  private readonly world = new Container();
  private readonly fx = new Container();
  /** nick etiketleri ayrı katmanda: gövdeler etiketleri örtmez (çakışmalar zaten ayıklanıyor) */
  private readonly labels = new Container();
  private readonly chars = new Map<string, CharView>();
  private pool!: Pool<CharView>;
  private armTex!: Texture;
  private spotTex!: Texture;
  private drummer!: Sprite;
  private zurna!: Sprite;
  private drummerTag!: { c: Container; pill: NineSliceSprite; t: BitmapText; last: string };
  private zurnaTag!: { c: Container; pill: NineSliceSprite; t: BitmapText; last: string };
  private bride!: Sprite;
  private groom!: Sprite;
  private weddingTag!: { c: Container; pill: NineSliceSprite; t: BitmapText; last: string };
  private weddingX = -200;
  private weddingOut = false;
  private leadTag!: Container;
  private leadCrown!: Sprite;
  private leadKey: string | null = null;
  private legendKey: string | null = null;
  private legendSpot!: Sprite;
  private featuredSpots: Sprite[] = [];
  private readonly comboPool: Pool<Container>;
  /** oyuncu başına tek combo sayacı: yeni seri gelince aynı sayaç büyüyüp "vurur" */
  private readonly comboByKey = new Map<string, Container>();
  private phase = 0;
  private lastCount = -1;
  private drumBoost = 0;
  private jumpAll = 0;
  private drift = 0;
  private readonly fireworks: { at: number; x: number; y: number; launched: boolean }[] = [];
  private lastSnap: Snapshot | null = null;
  private readonly line: CharView[] = [];
  private readonly feat: CharView[] = [];
  private readonly honors: CharView[] = [];
  private readonly featuredSet = new Set<string>();
  private readonly mendilSet = new Set<string>();
  private readonly glowSet = new Set<string>();
  private seenTick = 0;
  private noteAcc = 0;
  private slotCache = { n: -1, span: 0, spacing: 32, crowded: false };
  private readonly cullBuf: CharView[] = [];
  private readonly rectBuf: number[] = [];
  private lastCullAt = 0;

  constructor() {
    this.comboPool = new Pool<Container>(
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
    this.tex = await loadHalayTextures(ctx.app);
    this.bg = await makeBackground(ctx.app, ctx.layout, ctx.common);
    const app = ctx.app;
    // kol (el ele tutuşma) için yuvarlak uçlu çubuk; tint ile kol rengini alır
    const ag = new Graphics().roundRect(0, 0, 32, 9, 4.5).fill(0x26140c).roundRect(1.3, 1.3, 29.4, 6.4, 3.2).fill(0xffffff);
    this.armTex = app.renderer.generateTexture({ target: ag, resolution: 2, antialias: true });
    ag.destroy();
    // spot ışığı konisi
    const sg = new Graphics();
    for (let i = 0; i < 16; i++) {
      const t = i / 16;
      sg.poly([60 - 12 - t * 10, 0, 60 + 12 + t * 10, 0, 60 + 58 - t * 30, 400, 60 - 58 + t * 30, 400]).fill({ color: 0xfff3c4, alpha: 0.035 });
    }
    sg.ellipse(60, 400, 58, 16).fill({ color: 0xfff3c4, alpha: 0.25 });
    this.spotTex = app.renderer.generateTexture({ target: sg, frame: new Rectangle(0, 0, 120, 420), resolution: 0.5, antialias: true });
    sg.destroy();

    this.world.sortableChildren = true;
    this.container.addChild(this.bg.container, this.world, this.labels, this.fx, this.bg.front);
    const L = ctx.layout.stage;

    const mk = (t: Texture, x: number, y: number) => {
      const s = new Sprite(t);
      s.position.set(x, y);
      s.zIndex = y;
      s.scale.set(L.scale * 1.18);
      this.world.addChild(s);
      return s;
    };
    this.drummer = mk(this.tex.drummer[0] as Texture, L.cx - 38, L.cy + 2);
    this.zurna = mk(this.tex.zurna[0] as Texture, L.cx + 38, L.cy + 2);
    for (const m of [this.drummer, this.zurna]) {
      const sh = new Sprite(this.tex.shadow);
      sh.anchor.set(0.5);
      sh.scale.set(1.4);
      sh.position.set(m.x, m.y);
      sh.zIndex = m.y - 1;
      this.world.addChild(sh);
    }
    this.drummerTag = this.makeTag(0xffd54f);
    this.zurnaTag = this.makeTag(0x80d8ff);
    this.weddingTag = this.makeTag(0xff8fb1);
    const wy = L.cy + 8;
    this.bride = mk(this.tex.bride[0] as Texture, -200, wy);
    this.groom = mk(this.tex.groom[0] as Texture, -200, wy);
    this.bride.visible = this.groom.visible = false;
    this.weddingTag.c.visible = false;

    // halay başı etiketi (tek nesne, lideri takip eder)
    this.leadTag = new Container();
    const lp = new NineSliceSprite({ texture: ctx.common.pill, leftWidth: 15, rightWidth: 15, topHeight: 15, bottomHeight: 15 });
    lp.tint = 0xffc23d;
    lp.height = 22;
    const lt = new BitmapText({ text: 'HALAY BAŞI', style: { fontFamily: FONT_SMALL, fontSize: 13 } });
    lt.tint = 0x3a1200;
    lt.anchor.set(0.5);
    lp.width = lt.width + 22;
    lp.position.set(-lp.width / 2, -11);
    this.leadCrown = new Sprite(this.tex.crown);
    this.leadCrown.anchor.set(0.5, 1);
    this.leadCrown.y = -10;
    this.leadTag.addChild(lp, lt, this.leadCrown);
    this.leadTag.zIndex = 1e6;
    this.leadTag.visible = false;
    this.world.addChild(this.leadTag);

    this.legendSpot = new Sprite(this.spotTex);
    this.legendSpot.anchor.set(0.5, 1);
    this.legendSpot.blendMode = 'add';
    this.legendSpot.visible = false;
    this.container.addChildAt(this.legendSpot, 1);

    this.pool = new Pool<CharView>(
      () => this.makeChar(),
      (c) => {
        c.root.visible = false;
        c.root.removeFromParent();
        c.tag.removeFromParent();
        c.sc = null;
      },
    );
  }

  private makeTag(tint: number): { c: Container; pill: NineSliceSprite; t: BitmapText; last: string } {
    const c = new Container();
    const pill = new NineSliceSprite({ texture: this.ctx.common.pill, leftWidth: 15, rightWidth: 15, topHeight: 15, bottomHeight: 15 });
    pill.tint = 0x1a0b14;
    pill.alpha = 0.78;
    pill.height = 24;
    const t = new BitmapText({ text: '', style: { fontFamily: FONT_SMALL, fontSize: 15 } });
    t.anchor.set(0.5);
    t.tint = tint;
    c.addChild(pill, t);
    this.labels.addChild(c);
    return { c, pill, t, last: '\u0000' };
  }

  private setTag(tag: { c: Container; pill: NineSliceSprite; t: BitmapText; last: string }, text: string): void {
    if (tag.last === text) return;
    tag.last = text;
    tag.t.text = text;
    tag.pill.width = tag.t.width + 20;
    tag.pill.position.set(-tag.pill.width / 2, -12);
  }

  private makeChar(): CharView {
    const t = this.tex;
    const C = this.ctx.common;
    const root = new Container();
    const sp = (tex: Texture, ax = 0.5, ay = 0.5) => {
      const s = new Sprite(tex);
      s.anchor.set(ax, ay);
      return s;
    };
    const shadow = sp(t.shadow);
    const ring = sp(C.ring);
    ring.scale.set(0.85);
    const glow = sp(t.glow);
    glow.y = -48;
    glow.blendMode = 'add';
    glow.scale.set(1.3);
    const armA = sp(this.armTex, 0, 0.5);
    const armB = sp(this.armTex, 0, 0.5);
    const clasp = sp(C.dot);
    clasp.scale.set(0.9);
    const body = new Sprite(t.dancer[0]?.el[0] ?? Texture.WHITE); // orijin: dokunun defaultAnchor'ı (ayak ortası)
    const ribbon = sp(t.ribbon);
    ribbon.scale.set(0.8);
    const mendil = sp(t.mendil[0] as Texture, 0.18, 0.89);
    const tag = new Container();
    tag.y = 8;
    const pill = new NineSliceSprite({ texture: C.pill, leftWidth: 15, rightWidth: 15, topHeight: 15, bottomHeight: 15 });
    pill.tint = 0x12060f;
    pill.alpha = 0.55;
    pill.height = this.ctx.nickFontSize + 6;
    const label = new BitmapText({ text: '', style: { fontFamily: this.ctx.fonts.nick, fontSize: this.ctx.nickFontSize } });
    label.anchor.set(0.5, 0);
    label.y = 2;
    const badge = sp(C.platform.m);
    badge.scale.set(0.8);
    badge.y = 3 + this.ctx.nickFontSize / 2;
    const eBg = sp(Texture.WHITE, 0, 0.5);
    eBg.tint = 0x000000;
    eBg.alpha = 0.6;
    eBg.width = 34;
    eBg.height = 5;
    eBg.position.set(-17, this.ctx.nickFontSize + 9);
    const eFill = sp(Texture.WHITE, 0, 0.5);
    eFill.height = 3;
    eFill.position.set(-16, this.ctx.nickFontSize + 9);
    tag.addChild(pill, label, badge, eBg, eFill);
    root.addChild(shadow, ring, glow, armA, armB, body, clasp, ribbon, mendil);
    return { key: '', root, shadow, ring, glow, armA, armB, clasp, body, ribbon, mendil, tag, pill, label, badge, eBg, eFill, variant: 0, x: 0, y: 0, scale: 1, lastNick: '', lastTint: -1, lastPlat: '', guest: false, honor: false, seen: 0, set: 'el', frame: 0, bx: 0, by: 0, sc: null, prio: 0, labelOn: true, labelRow: 0, shownT: 0, hiddenT: 0 };
  }

  private acquire(sc: StageChar, enterX: number, enterY: number): CharView {
    let c = this.chars.get(sc.k);
    if (!c) {
      c = this.pool.get();
      c.key = sc.k;
      c.guest = sc.k.startsWith('guest:');
      c.honor = sc.k.startsWith('honor:');
      c.variant = hashKey(sc.k) % DANCER_VARIANTS;
      c.x = enterX;
      c.y = enterY;
      c.lastNick = '\u0000';
      c.lastTint = -1;
      c.lastPlat = '';
      c.root.visible = true;
      c.root.alpha = 1;
      c.labelOn = true;
      c.labelRow = 0;
      c.shownT = 0;
      c.hiddenT = 0;
      c.tag.alpha = 0;
      this.world.addChild(c.root);
      this.labels.addChild(c.tag);
      this.chars.set(sc.k, c);
    }
    c.sc = sc;
    c.seen = this.seenTick;
    return c;
  }

  /** Sunucudan yeni durum gelince (10 Hz) dizilim yeniden kurulur; karede bellek ayırma yapılmaz. */
  private rebuild(s: Snapshot, st: HalaySceneState): void {
    this.seenTick++;
    const L = this.ctx.layout.stage;
    this.leadKey = s.lead?.k ?? null;
    this.featuredSet.clear();
    for (const k of st.featured) this.featuredSet.add(k);
    this.mendilSet.clear();
    for (const k of st.mendil) this.mendilSet.add(k);
    this.glowSet.clear();
    for (const k of st.glow) this.glowSet.add(k);
    this.line.length = 0;
    this.feat.length = 0;
    this.honors.length = 0;
    const ex = -40;
    const ey = L.cy + L.ry * 0.9;
    // lider en başta
    if (this.leadKey) {
      const lc = s.stage.find((c) => c.k === this.leadKey);
      if (lc && !this.featuredSet.has(lc.k)) this.line.push(this.acquire(lc, ex, ey));
    }
    for (const sc of s.stage) {
      if (sc.k === this.leadKey && !this.featuredSet.has(sc.k)) continue;
      if (this.featuredSet.has(sc.k)) this.feat.push(this.acquire(sc, ex, ey));
      else this.line.push(this.acquire(sc, ex, ey));
    }
    for (const g of st.guests) this.line.push(this.acquire(GUEST_CHAR(`guest:${g.id}`), this.ctx.layout.width + 40, ey));
    for (const n of s.honor.slice(0, 3)) this.honors.push(this.acquire({ k: `honor:${n}`, n, p: 'm', r: '', ri: 4, e: 1, f: false, s: false, t: null, b: 0 }, ex, ey));
    for (const [k, c] of this.chars)
      if (c.seen !== this.seenTick) {
        this.pool.release(c);
        this.chars.delete(k);
      }
    // yay aralığı (n değişince)
    const n = this.line.length;
    if (n !== this.slotCache.n || st.cosku !== this.slotCache.crowded) {
      const rx = L.rx;
      const ry = L.ry;
      const circ = Math.PI * (3 * (rx + ry) - Math.sqrt((3 * rx + ry) * (rx + 3 * ry)));
      const maxSpan = Math.PI * 2 * 0.93;
      const want = (st.cosku ? 25 : 33) * L.scale;
      const spacing = Math.max(20 * L.scale, Math.min(want, (circ * 0.93) / Math.max(1, n)));
      this.slotCache = { n, span: Math.min(maxSpan, (n * spacing * Math.PI * 2) / circ), spacing, crowded: st.cosku };
    }
    this.cullLabels(this.lastCullAt > 0 ? Math.max(0, Math.min(0.5, (s.now - this.lastCullAt) / 1000)) : 0.1);
    this.lastCullAt = s.now;
  }

  /**
   * Nick etiketi çakışma ayıklama (10 Hz): öncelik sırasına göre açgözlü yerleşim; çakışan etiket gizlenir.
   * Gizli kalan etiketin önceliği zamanla artar → kalabalıkta herkesin nicki sırayla görünür (en az ~3 sn).
   */
  private cullLabels(dt: number): void {
    const cand = this.cullBuf;
    cand.length = 0;
    for (const c of this.chars.values()) {
      const sc = c.sc;
      if (!sc) continue;
      if (c.labelOn) {
        c.shownT += dt;
        c.hiddenT = 0;
      } else {
        c.hiddenT += dt;
        c.shownT = 0;
      }
      let p = sc.ri * 300 + sc.e * 200 + (sc.s ? 400 : 0) + c.hiddenT * 220 + (c.labelOn && c.shownT < 3.5 ? 900 : 0);
      if (sc.k === this.leadKey) p += 1e5;
      if (c.honor) p += 5e4;
      if (this.featuredSet.has(sc.k) || this.mendilSet.has(sc.k) || this.glowSet.has(sc.k)) p += 2e4;
      if (c.guest) p -= 2000;
      c.prio = p;
      cand.push(c);
    }
    cand.sort((a, b) => b.prio - a.prio);
    const acc = this.rectBuf;
    let na = 0;
    // rol etiketleri (davulcu/zurnacı/gelin-damat) sabit engel sayılır
    for (const tg of [this.drummerTag, this.zurnaTag, this.weddingTag]) {
      if (!tg.c.visible) continue;
      acc[na * 4] = tg.c.x - tg.pill.width / 2;
      acc[na * 4 + 1] = tg.c.y - 13;
      acc[na * 4 + 2] = tg.c.x + tg.pill.width / 2;
      acc[na * 4 + 3] = tg.c.y + 13;
      na++;
    }
    for (const c of cand) {
      const w = (c.pill.width + 4) * c.scale;
      const h = 28 * c.scale;
      const x0 = c.root.x - w / 2;
      let ok = false;
      let y0 = 0;
      // önce ayak altına, olmazsa bir sıra aşağıya dene (önceki sırayı tercih et → zıplama olmasın)
      for (let attempt = 0; attempt < 2 && !ok; attempt++) {
        const row = attempt === 0 ? c.labelRow : 1 - c.labelRow;
        if (row === 1 && c.guest) continue;
        y0 = c.root.y + (6 + row * 25) * c.scale;
        ok = true;
        for (let i = 0; i < na * 4; i += 4) {
          if (x0 < (acc[i + 2] as number) && x0 + w > (acc[i] as number) && y0 < (acc[i + 3] as number) && y0 + h > (acc[i + 1] as number)) {
            ok = false;
            break;
          }
        }
        if (ok) c.labelRow = row;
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

  update(s: Snapshot, dtMs: number, now: number): void {
    const dt = dtMs / 1000;
    const st = s.scene as HalaySceneState | null;
    if (!st || !Array.isArray(st.guests)) return;
    const q = this.ctx.quality();
    const low = q === 'low';
    const L = this.ctx.layout.stage;
    this.bg.update(now, !low);
    if (s !== this.lastSnap) {
      this.lastSnap = s;
      this.rebuild(s, st);
    }

    // --- ritim ---
    const prevPhase = this.phase;
    this.phase += dt * st.tempo * BEATS_PER_TEMPO;
    const count = Math.floor(this.phase);
    const frac = this.phase - count;
    if (count !== this.lastCount) {
      this.lastCount = count;
      const strong = count % 2 === 0;
      this.ctx.audio.beat(strong ? 'dum' : 'tek', strong ? 1 : 0.7);
    }
    if (this.drumBoost > 0 && Math.floor(prevPhase * 2) !== Math.floor(this.phase * 2) && Math.floor(this.phase * 2) % 2 === 1) this.ctx.audio.beat('tek', 0.6);
    // hat iki adım sağa, iki adım sola salınır (halay yürüyüşü)
    const c8 = this.phase % 8;
    const target = c8 < 3 ? -0.03 * (c8 / 3) : c8 < 4 ? -0.03 : c8 < 7 ? -0.03 + 0.03 * ((c8 - 4) / 3) : 0;
    this.drift += (target - this.drift) * Math.min(1, dt * 6);
    this.jumpAll = Math.max(0, this.jumpAll - dt);
    const crowdedOmuz = st.cosku || this.slotCache.spacing < 24 * L.scale || st.step === 'shoulder';
    const yTop = L.cy - L.ry;
    const yBot = L.cy + L.ry;
    const lerpK = Math.min(1, dt * 3.2);

    // --- halka ---
    const n = this.line.length;
    const span = this.slotCache.span;
    const th0 = Math.PI / 2 - span / 2 + this.drift;
    const spacing = this.slotCache.spacing;
    for (let k = 0; k < n; k++) {
      const c = this.line[k] as CharView;
      const sc = c.sc as StageChar;
      const th = n === 1 ? Math.PI / 2 : th0 + (span * k) / (n - 1);
      const tx = L.cx + Math.cos(th) * L.rx;
      const ty = L.cy + Math.sin(th) * L.ry;
      c.x += (tx - c.x) * lerpK;
      c.y += (ty - c.y) * lerpK;
      const depth = Math.max(0, Math.min(1, (c.y - yTop) / (yBot - yTop)));
      c.scale = L.scale * (0.74 + depth * 0.36);
      const moving = Math.abs(tx - c.x) + Math.abs(ty - c.y) > 30;
      // figür seçimi
      const ph = this.phase - k * 0.035; // baştan sona çok hafif dalga
      const cnt = Math.floor(ph);
      const fr = ph - cnt;
      let set: DanceSet = 'el';
      let frame = ((cnt % 8) + 8) % 8;
      let jump = 0;
      if (moving) {
        frame = cnt % 2 === 0 ? 1 : 6;
      } else if (sc.s || this.jumpAll > 0) {
        const c8i = frame;
        if (c8i === 3 || c8i === 7) {
          set = 'jump';
          frame = 0;
          jump = Math.sin(fr * Math.PI) * (this.jumpAll > 0 ? 22 : 16);
        } else if (c8i === 5) {
          set = 'diz';
          frame = 0;
        } else if (crowdedOmuz) {
          set = 'omuz';
          frame = c8i % 4;
        }
      } else if (crowdedOmuz) {
        set = 'omuz';
        frame = frame % 4;
      } else if (st.step === 'clap' && (frame === 3 || frame === 7)) {
        set = 'clap';
        frame = fr < 0.5 ? 0 : 1;
      }
      let bob = 0;
      let bx = 0;
      let rot = 0;
      if (st.step === 'bounce') bob = -Math.abs(Math.sin(ph * Math.PI)) * 4;
      if (st.step === 'sway') bx = Math.sin(ph * Math.PI * 0.5) * 1.5;
      if (set === 'omuz') {
        // omuz omuza titreme (shimmy)
        rot = Math.sin(now / 45 + k) * (st.cosku ? 0.05 : 0.03);
        bx += Math.sin(now / 38 + k * 0.7) * (st.cosku ? 1.6 : 0.8);
        if (st.cosku) bob -= Math.abs(Math.sin(ph * Math.PI * 2)) * 3;
      }
      this.pose(c, sc, set, frame, bx, bob - jump, rot, now, q, k);
      c.root.zIndex = c.y;
    }

    // --- el ele kollar ---
    for (let k = 0; k < n; k++) {
      const a = this.line[k] as CharView;
      a.armA.visible = false;
      a.armB.visible = false;
      a.clasp.visible = false;
    }
    for (let k = 0; k + 1 < n; k++) {
      const a = this.line[k] as CharView;
      const b = this.line[k + 1] as CharView;
      const ha = HANDS[a.set][a.frame];
      const hb = HANDS[b.set][b.frame];
      if (!ha?.linked || !hb?.linked) continue;
      const dxw = b.x - a.x;
      const dist = Math.abs(dxw) + Math.abs(b.y - a.y);
      if (dist > spacing * 2.4 || dist < 2) continue;
      const right = dxw >= 0;
      const ax = a.root.x + ((right ? ha.rx : ha.lx) + a.bx) * a.scale;
      const ay = a.root.y + ((right ? ha.ry : ha.ly) + a.by) * a.scale;
      const bxw = b.root.x + ((right ? hb.lx : hb.rx) + b.bx) * b.scale;
      const byw = b.root.y + ((right ? hb.ly : hb.ry) + b.by) * b.scale;
      const mx = (ax + bxw) / 2;
      const my = (ay + byw) / 2 - 1.5;
      this.arm(a.armA, a, ax, ay, mx, my, SLEEVE[a.variant] as number);
      this.arm(b.armB, b, bxw, byw, mx, my, SLEEVE[b.variant] as number);
      a.clasp.visible = true;
      a.clasp.tint = SKIN[a.variant] as number;
      a.clasp.position.set((mx - a.root.x) / a.scale, (my - a.root.y) / a.scale);
    }

    // --- öne çıkanlar (K2) ---
    const fslots = [-1, 1, -2, 2, -3, 3];
    for (let i = 0; i < this.feat.length; i++) {
      const c = this.feat[i] as CharView;
      const sc = c.sc as StageChar;
      const off = fslots[i % fslots.length] as number;
      const tx = L.cx + off * 100 * L.scale;
      const ty = L.cy + L.ry * 0.62;
      c.x += (tx - c.x) * lerpK;
      c.y += (ty - c.y) * lerpK;
      c.scale = L.scale * 1.2;
      const cnt = Math.floor(this.phase);
      const fr = this.phase - cnt;
      const c8i = cnt % 8;
      let set: DanceSet = 'el';
      let frame = c8i;
      let jump = 0;
      if (c8i < 2) {
        set = 'diz';
        frame = 0;
      } else if (c8i < 4) {
        set = 'jump';
        frame = 0;
        jump = Math.sin(fr * Math.PI) * 24;
      }
      this.pose(c, sc, set, frame, 0, -jump, 0, now, q, i);
      c.root.zIndex = c.y + 1;
      c.armA.visible = c.armB.visible = c.clasp.visible = false;
      let spot = this.featuredSpots[i];
      if (!spot) {
        spot = new Sprite(this.spotTex);
        spot.anchor.set(0.5, 1);
        spot.blendMode = 'add';
        this.container.addChildAt(spot, 1);
        this.featuredSpots[i] = spot;
      }
      spot.visible = !low;
      spot.position.set(c.x, c.y + 10);
      spot.scale.set(0.9, 1.1);
      spot.alpha = 0.75 + Math.sin(now / 200 + i) * 0.15;
    }
    for (let i = this.feat.length; i < this.featuredSpots.length; i++) (this.featuredSpots[i] as Sprite).visible = false;

    // --- onur turu: dünün kalp ustaları halkanın dışında tur atar ---
    for (let i = 0; i < this.honors.length; i++) {
      const c = this.honors[i] as CharView;
      const sc = c.sc as StageChar;
      const th = now / 3200 - i * 0.55;
      const tx = L.cx + Math.cos(th) * L.rx * 1.14;
      const ty = L.cy + Math.sin(th) * L.ry * 1.32;
      c.x += (tx - c.x) * lerpK;
      c.y += (ty - c.y) * lerpK;
      const depth = Math.max(0, Math.min(1, (c.y - yTop) / (yBot - yTop)));
      c.scale = L.scale * (0.78 + depth * 0.36);
      const cnt = Math.floor(this.phase * 1.2);
      this.pose(c, sc, 'el', cnt % 2 === 0 ? 1 : 6, 0, -Math.abs(Math.sin(this.phase * Math.PI * 1.2)) * 3, 0, now, q, i);
      c.glow.visible = !low;
      c.glow.tint = 0xff8fb1;
      c.glow.alpha = 0.55;
      c.root.zIndex = c.y;
      c.armA.visible = c.armB.visible = c.clasp.visible = false;
    }

    // --- halay başı etiketi ---
    const lead = this.leadKey ? this.chars.get(this.leadKey) : undefined;
    this.leadTag.visible = !!lead;
    if (lead) {
      const top = lead.root.y + (lead.by - 112) * lead.scale;
      this.leadTag.position.set(lead.root.x, top - 6);
      this.leadTag.scale.set(Math.max(0.85, lead.scale));
      this.leadCrown.y = -10 - Math.abs(Math.sin(now / 260)) * 3;
    }

    // --- efsane spotu ---
    const legendOn = !!s.legend && !low;
    let legend: CharView | undefined;
    if (legendOn) {
      legend = this.legendKey ? this.chars.get(this.legendKey) : undefined;
      if (!legend) for (const c of this.chars.values()) if (c.sc?.n === s.legend?.n) legend = c;
    }
    this.legendSpot.visible = !!legend;
    if (legend) {
      this.legendSpot.position.set(legend.root.x, legend.root.y + 12);
      this.legendSpot.scale.set(1, 0.9);
      this.legendSpot.tint = 0xffd54f;
      this.legendSpot.alpha = 0.8 + Math.sin(now / 150) * 0.2;
      legend.glow.visible = true;
      legend.glow.tint = 0xffd54f;
      legend.glow.alpha = 0.7 + Math.sin(now / 120) * 0.3;
      if (Math.random() < dt * 8) this.ctx.particles.spawn(this.ctx.common.spark, legend.root.x + (Math.random() - 0.5) * 40, legend.root.y - 50 * legend.scale, { vy: -40, life: 1, scale: 0.5, scaleEnd: 0, tint: 0xffd54f, additive: true });
    }

    this.updateMusicians(st, dt, now, frac, q);
    this.updateWedding(st, dt, now, q);
    this.updateFireworks(now, low);
  }

  /** Bir karakteri verilen figür karesine yerleştirir (konum, ölçek, aksesuarlar, nick). */
  private pose(c: CharView, sc: StageChar, set: DanceSet, frame: number, bx: number, by: number, rot: number, now: number, q: string, idx: number): void {
    const low = q === 'low';
    c.set = set;
    c.frame = frame;
    c.bx = bx;
    c.by = by;
    const tex = this.tex.dancer[c.variant]?.[set]?.[frame];
    if (tex) c.body.texture = tex;
    c.body.position.set(bx, by);
    c.body.rotation = rot;
    c.root.position.set(c.x, c.y);
    c.root.scale.set(c.scale);
    c.root.alpha = c.guest ? 0.85 : 1;
    c.shadow.visible = !low;
    const ta = c.tag.alpha + ((c.labelOn ? 1 : 0) - c.tag.alpha) * 0.25;
    c.tag.alpha = ta;
    c.tag.visible = ta > 0.03;
    c.tag.position.set(c.x, c.y + (8 + c.labelRow * 25) * c.scale);
    c.tag.scale.set(Math.max(0.82, c.scale));
    if (!low) c.shadow.scale.set(1 + by * 0.012);

    const isLead = sc.k === this.leadKey;
    // mendil: halay başı her zaman, K1 gönderenler süre boyunca
    const hasMendil = isLead || this.mendilSet.has(sc.k);
    c.mendil.visible = hasMendil;
    if (hasMendil) {
      const h = HANDS[set][frame];
      // lider: dış eli (komşusuz taraf) — yayın sağ ucu → sağ el
      const right = true;
      const hx = h ? (right ? h.rx : h.lx) : 17;
      const hy = h ? (right ? h.ry : h.ly) : -66;
      c.mendil.texture = this.tex.mendil[Math.floor(now / 110 + idx) % 4] as Texture;
      c.mendil.position.set(hx + bx, hy + by - 2);
      c.mendil.rotation = Math.sin(now / 160 + idx) * 0.45 - 0.25;
      c.mendil.scale.set(1.05);
    }
    c.ribbon.visible = sc.f;
    if (sc.f) c.ribbon.position.set(bx - 6, by - 58);
    const glowing = this.glowSet.has(sc.k);
    c.glow.visible = glowing && !low;
    if (glowing) {
      c.glow.tint = 0x9be7ff;
      c.glow.alpha = 0.6 + Math.sin(now / 110) * 0.35;
      c.glow.y = by - 48;
    }
    const duel = this.lastSnap?.duel;
    c.ring.visible = sc.t !== null && !!duel;
    if (c.ring.visible && duel) c.ring.tint = Number.parseInt(duel.colors[sc.t as 0 | 1].slice(1), 16) || 0xffffff;

    // nick (BitmapText) — sadece değişince güncellenir
    if (c.lastNick !== sc.n) {
      c.lastNick = sc.n;
      c.label.text = sc.n;
      const lw = c.label.width;
      const showBadge = !c.guest && !c.honor;
      c.pill.width = lw + (showBadge ? 30 : 16);
      c.pill.position.set(-c.pill.width / 2 + (showBadge ? -6 : 0), 0);
      c.label.x = showBadge ? 6 : 0;
      c.badge.x = -lw / 2 - 5;
    }
    if (c.lastPlat !== sc.p) {
      c.lastPlat = sc.p;
      c.badge.texture = this.ctx.common.platform[sc.p];
    }
    const tint = c.honor ? 0xffb6c8 : c.guest ? 0xb0bec5 : isLead ? 0xffd700 : (RANK_TINT[Math.min(sc.ri, RANK_TINT.length - 1)] as number);
    if (tint !== c.lastTint) {
      c.lastTint = tint;
      c.label.tint = tint;
    }
    c.badge.visible = !c.guest && !c.honor;
    c.pill.tint = isLead ? 0x3a1a00 : 0x12060f;
    const showEnergy = !c.guest && !c.honor;
    c.eBg.visible = c.eFill.visible = showEnergy;
    if (showEnergy) {
      const e = Math.max(0, Math.min(1, sc.e));
      c.eFill.width = Math.max(0.01, 32 * e);
      c.eFill.tint = e >= 1 ? (Math.floor(now / 150) % 2 ? 0xffd700 : 0xfff59d) : e > 0.6 ? 0xff7a59 : 0xff3d6e;
    }
  }

  private arm(s: Sprite, c: CharView, x0: number, y0: number, x1: number, y1: number, tint: number): void {
    const lx = (x0 - c.root.x) / c.scale;
    const ly = (y0 - c.root.y) / c.scale;
    const dx = (x1 - x0) / c.scale;
    const dy = (y1 - y0) / c.scale;
    const len = Math.sqrt(dx * dx + dy * dy);
    if (len < 1) return;
    s.visible = true;
    s.position.set(lx, ly);
    s.rotation = Math.atan2(dy, dx);
    s.scale.set((len + 4) / 32, 0.8);
    s.tint = tint;
  }

  private updateMusicians(st: HalaySceneState, dt: number, now: number, frac: number, q: string): void {
    const L = this.ctx.layout.stage;
    this.drumBoost = Math.max(0, this.drumBoost - dt);
    const boost = this.drumBoost > 0;
    const ph = boost ? this.phase * 2 : this.phase;
    const cnt = Math.floor(ph);
    const fr = ph - cnt;
    const df = fr < 0.32 ? (cnt % 2 === 0 ? 1 : 2) : cnt % 2 === 0 ? 3 : 0;
    this.drummer.texture = this.tex.drummer[df] as Texture;
    this.zurna.texture = this.tex.zurna[Math.floor(this.phase) % 4] as Texture;
    const wed = !!st.wedding;
    const spread = wed ? 92 : 0;
    const dX = L.cx - 38 * L.scale - spread;
    const zX = L.cx + 38 * L.scale + spread;
    this.drummer.x += (dX - this.drummer.x) * Math.min(1, dt * 3);
    this.zurna.x += (zX - this.zurna.x) * Math.min(1, dt * 3);
    const pulse = boost ? 1 + Math.abs(Math.sin(now / 90)) * 0.08 : 1 + (df === 1 ? 0.025 : 0);
    this.drummer.scale.set(L.scale * 1.18 * pulse);
    this.zurna.scale.set(L.scale * 1.18 * (boost ? pulse : 1));
    this.zurna.rotation = Math.sin(this.phase * Math.PI * 0.5) * 0.03;
    // nickli roller (K3) — boşsa bilgi
    this.setTag(this.drummerTag, st.drummer ? `DAVULCU ${st.drummer.n}` : 'K3 → DAVULCU OL');
    this.setTag(this.zurnaTag, st.zurna ? `ZURNACI ${st.zurna.n}` : 'K3 → ZURNACI OL');
    this.drummerTag.c.alpha = st.drummer ? 1 : 0.7;
    this.zurnaTag.c.alpha = st.zurna ? 1 : 0.7;
    // iki rol etiketi merkezin iki yanına (çakışmasın)
    this.drummerTag.c.position.set(Math.min(this.drummer.x, L.cx - 6 - this.drummerTag.pill.width / 2), this.drummer.y - 136 * L.scale);
    this.zurnaTag.c.position.set(Math.max(this.zurna.x, L.cx + 6 + this.zurnaTag.pill.width / 2), this.zurna.y - 136 * L.scale);
    // notalar
    if (q !== 'low') {
      this.noteAcc += dt * (boost ? 4 : 1.6) * Math.min(2, st.tempo);
      while (this.noteAcc >= 1) {
        this.noteAcc--;
        const tints = [0xfff59d, 0xffffff, 0x80d8ff, 0xffab91];
        this.ctx.particles.spawn(this.ctx.common.note, this.zurna.x + 22, this.zurna.y - 44, { vx: 20 + Math.random() * 30, vy: -60 - Math.random() * 30, life: 1.6, scale: 0.9 + Math.random() * 0.5, tint: tints[Math.floor(Math.random() * 4)] as number, wobble: 30, spin: 0 });
      }
      if (df === 1 && fr < 0.08 && boost) this.ctx.particles.burst(this.ctx.common.spark, this.drummer.x + 32, this.drummer.y - 54, 3, { speed: 90, g: 0, life: 0.35, additive: true, tints: [0xfff59d] });
    }
    void frac;
  }

  private updateWedding(st: HalaySceneState, dt: number, now: number, q: string): void {
    const L = this.ctx.layout.stage;
    const w = st.wedding;
    const wy = L.cy + 8;
    if (w) {
      this.weddingOut = true;
      this.bride.visible = this.groom.visible = true;
      this.weddingX += (L.cx - this.weddingX) * Math.min(1, dt * 1.1);
      const arrived = Math.abs(L.cx - this.weddingX) < 6;
      const f = arrived ? Math.floor(this.phase) % 4 : Math.floor(now / 200) % 4;
      this.bride.texture = this.tex.bride[f] as Texture;
      this.groom.texture = this.tex.groom[f] as Texture;
      const hop = arrived ? Math.abs(Math.sin(this.phase * Math.PI)) * 2 : Math.abs(Math.sin(now / 140)) * 2;
      this.bride.position.set(this.weddingX - 17 * L.scale, wy - hop);
      this.groom.position.set(this.weddingX + 17 * L.scale, wy - hop);
      this.bride.scale.set(L.scale * 1.22);
      this.groom.scale.set(L.scale * 1.22);
      this.bride.zIndex = this.groom.zIndex = wy + 2;
      this.setTag(this.weddingTag, `GELİN & DAMAT · ${w.n}`);
      this.weddingTag.c.visible = true;
      this.weddingTag.c.position.set(this.weddingX, wy - 168 * L.scale);
      if (q !== 'low' && Math.random() < dt * 5) this.ctx.particles.spawn(this.ctx.common.heart, this.weddingX + (Math.random() - 0.5) * 60, wy - 120 * L.scale, { vy: -45, vx: (Math.random() - 0.5) * 20, life: 1.8, scale: 0.6 + Math.random() * 0.4, wobble: 20 });
    } else if (this.weddingOut) {
      // sahneden sağa çıkış
      this.weddingX += 160 * dt;
      this.bride.position.x = this.weddingX - 17;
      this.groom.position.x = this.weddingX + 17;
      this.weddingTag.c.visible = false;
      if (this.weddingX > this.ctx.layout.width + 80) {
        this.weddingOut = false;
        this.bride.visible = this.groom.visible = false;
        this.weddingX = -200;
      }
    }
  }

  private updateFireworks(now: number, low: boolean): void {
    const P = this.ctx.particles;
    const T = this.ctx.common;
    for (let i = this.fireworks.length - 1; i >= 0; i--) {
      const fw = this.fireworks[i] as (typeof this.fireworks)[number];
      if (!fw.launched && now >= fw.at - 650) {
        fw.launched = true;
        P.spawn(T.spark, fw.x, this.ctx.layout.horizon, { vy: -(this.ctx.layout.horizon - fw.y) / 0.65, life: 0.65, scale: 0.7, tint: 0xfff3c4, additive: true, fade: false });
      }
      if (now >= fw.at) {
        const tints = [[0xffd740, 0xffab40], [0xff5252, 0xff80ab], [0x40c4ff, 0xb388ff], [0x69f0ae, 0xffff8d]][i % 4] as number[];
        P.burst(T.spark, fw.x, fw.y, low ? 16 : 36, { speed: 230, g: 70, drag: 1.4, life: 1.5, tints, additive: true, scale: 0.8, scaleEnd: 0.2 });
        if (!low) P.burst(T.star, fw.x, fw.y, 12, { speed: 140, g: 90, life: 1.6, tints: [0xffffff, tints[0] as number], scale: 0.6 });
        this.ctx.audio.play('firework');
        this.fireworks.splice(i, 1);
      }
    }
  }

  private charPos(k?: string): { x: number; y: number; c?: CharView } {
    const c = k ? this.chars.get(k) : undefined;
    if (c) return { x: c.root.x, y: c.root.y - 58 * c.scale, c };
    const L = this.ctx.layout.stage;
    return { x: L.cx, y: L.cy - 70 };
  }

  effect(e: Effect): void {
    const P = this.ctx.particles;
    const T = this.ctx.common;
    const low = this.ctx.quality() === 'low';
    const p = this.charPos(e.k);
    const L = this.ctx.layout;
    const n = (x: number) => (low ? Math.ceil(x / 2) : x);
    const rainbow = [0xff5252, 0xffd740, 0x69f0ae, 0x40c4ff, 0xe040fb, 0xff9100];
    switch (e.name) {
      case 'mendil': // K1
        P.burst(T.confetti, p.x, p.y - 10, n(18), { speed: 170, tints: [0xe53935, 0xffeb3b, 0xffffff], wobble: 40, drag: 0.8 });
        this.popText(p.x, p.y - 40, 'MENDİL!', 0xff8a80, 0.6);
        break;
      case 'featured': // K2
        P.burst(T.star, p.x, p.y, n(22), { speed: 190, g: 120, tints: [0xffd700, 0xffffff] });
        this.popText(p.x, p.y - 50, 'ÖNE ÇIKTI!', 0x80d8ff, 0.7);
        break;
      case 'lead': {
        P.burst(T.star, p.x, p.y, n(26), { speed: 200, g: 80, tints: [0xffd700, 0xfff59d] });
        if (!low) P.burst(T.spark, p.x, p.y, 14, { speed: 120, g: 0, drag: 2, additive: true, tints: [0xffd54f] });
        break;
      }
      case 'confetti': {
        // K3: davulcu/zurnacı — yukarıdan konfeti yağar
        const cnt = n(70);
        for (let i = 0; i < cnt; i++) P.spawn(T.confetti, Math.random() * L.width, -10 - Math.random() * 60, { vy: 120 + Math.random() * 120, vx: (Math.random() - 0.5) * 60, g: 40, life: 3.2, spin: (Math.random() - 0.5) * 10, wobble: 60, tint: rainbow[i % rainbow.length] as number, scale: 0.8 + Math.random() * 0.6 });
        this.drumBoost = Math.max(this.drumBoost, 3);
        break;
      }
      case 'fireworks': // K4
      case 'legend': {
        // K5
        const now = Date.now();
        const count = e.name === 'legend' ? 7 : 4;
        for (let i = 0; i < count; i++) this.fireworks.push({ at: now + 400 + i * 420, x: L.width * (0.15 + Math.random() * 0.6), y: L.horizon * (0.25 + Math.random() * 0.45), launched: false });
        if (e.name === 'legend') {
          this.legendKey = e.k ?? null;
          P.burst(T.star, p.x, p.y, n(40), { speed: 260, g: 60, life: 2, tints: [0xffd700, 0xfff8e1] });
        } else {
          for (let i = 0; i < n(30); i++) P.spawn(T.petal, L.stage.cx + (Math.random() - 0.5) * 200, L.stage.cy - 200 - Math.random() * 80, { vy: 60 + Math.random() * 60, vx: (Math.random() - 0.5) * 40, life: 3.5, spin: (Math.random() - 0.5) * 6, wobble: 50, tint: [0xff80ab, 0xffffff, 0xff1744][i % 3] as number });
        }
        break;
      }
      case 'ribbon': // takip
        P.burst(T.heart, p.x, p.y, n(10), { speed: 120, g: -60, life: 1.3, scale: 0.7 });
        this.popText(p.x, p.y - 44, 'TAKİPÇİ ROZETİ', 0x90caf9, 0.55);
        break;
      case 'share':
        P.burst(T.star, p.x, p.y, n(16), { speed: 120, g: -30, tints: [0x80d8ff, 0xffffff] });
        if (!low) P.burst(T.spark, p.x, p.y, 10, { speed: 80, g: -20, additive: true, tints: [0x80d8ff] });
        this.popText(p.x, p.y - 44, '+3 MİSAFİR', 0x80d8ff, 0.6);
        break;
      case 'cosku':
        P.burst(T.heart, L.stage.cx, L.stage.cy - 40, n(40), { speed: 280, g: 160 });
        break;
      case 'goal': {
        this.drumBoost = 6;
        this.jumpAll = 2.4;
        this.bg.celebrate();
        // iki köşeden konfeti topu
        const y0 = L.stage.cy + L.stage.ry * 1.2;
        P.burst(T.confetti, 10, y0, n(45), { speed: 620, angle: -Math.PI / 3, spread: 0.6, g: 380, life: 2.6, drag: 0.9, wobble: 50, tints: rainbow });
        P.burst(T.confetti, L.width - 10, y0, n(45), { speed: 620, angle: (-2 * Math.PI) / 3, spread: 0.6, g: 380, life: 2.6, drag: 0.9, wobble: 50, tints: rainbow });
        break;
      }
      case 'combo': {
        const key = e.k ?? '_';
        let c = this.comboByKey.get(key);
        const fresh = !c;
        if (!c) {
          if (this.fx.children.length > 24) break;
          c = this.comboPool.get();
          this.comboByKey.set(key, c);
          this.fx.addChild(c);
        }
        const cc = c;
        const big = cc.children[0] as BitmapText;
        const small = cc.children[1] as BitmapText;
        const rep = Number(e.data?.repeat ?? 1);
        big.text = `x${rep}`;
        big.tint = [0xffffff, 0xff8a80, 0x80d8ff, 0xffd740, 0xea80fc, 0xffd700][e.tier ?? 1] ?? 0xffffff;
        small.text = e.n ? `COMBO · ${e.n}` : 'COMBO';
        small.tint = 0xffffff;
        const y = p.y - 34;
        gsap.killTweensOf(cc);
        gsap.killTweensOf(cc.scale);
        cc.position.set(Math.max(L.safe.x0 + 52, Math.min(L.safe.x1 - 52, p.x)), y);
        cc.alpha = 1;
        const s0 = Math.min(1.6, 0.9 + rep * 0.06);
        if (fresh) cc.scale.set(0.2);
        else cc.scale.set(s0 * 1.5);
        gsap.to(cc.scale, { x: s0, y: s0, duration: 0.35, ease: 'back.out(3)' });
        if (!low && rep >= 3) P.burst(T.spark, cc.x, y - 20, 6, { speed: 140, g: 0, drag: 2, life: 0.5, additive: true, tints: [big.tint] });
        gsap.to(cc, {
          y: y - 40,
          alpha: 0,
          duration: 0.5,
          delay: 1.6,
          ease: 'power2.in',
          onComplete: () => {
            this.comboByKey.delete(key);
            this.comboPool.release(cc);
          },
        });
        break;
      }
      case 'gift': {
        const tier = e.tier ?? 1;
        P.burst(tier >= 3 ? T.star : T.heart, p.x, p.y, n(4 + tier * 4), { speed: 110 + tier * 30, g: -10, scale: 0.8, tints: tier >= 3 ? [0xffd700, 0xffffff] : undefined });
        break;
      }
    }
  }

  private popText(x: number, y: number, text: string, tint: number, scale: number): void {
    if (this.fx.children.length > 24) return;
    const c = this.comboPool.get();
    const big = c.children[0] as BitmapText;
    const small = c.children[1] as BitmapText;
    big.text = text;
    big.tint = tint;
    small.text = '';
    c.position.set(Math.max(this.ctx.layout.safe.x0 + 62, Math.min(this.ctx.layout.safe.x1 - 62, x)), y);
    c.alpha = 1;
    c.scale.set(0.1);
    this.fx.addChild(c);
    gsap.to(c.scale, { x: scale, y: scale, duration: 0.3, ease: 'back.out(2.5)' });
    gsap.to(c, { y: y - 40, alpha: 0, duration: 0.5, delay: 0.9, ease: 'power1.in', onComplete: () => this.comboPool.release(c) });
  }

  destroy(): void {
    this.comboByKey.clear();
    for (const c of [...this.fx.children]) if (c instanceof Container) this.comboPool.release(c);
    this.chars.clear();
    gsap.killTweensOf(this.fx.children);
    this.container.destroy({ children: true });
  }
}
