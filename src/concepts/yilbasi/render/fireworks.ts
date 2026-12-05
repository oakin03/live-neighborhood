import { BitmapText, Container, Sprite, type Texture } from 'pixi.js';
import { FONT_SMALL, FONT_UI } from '../../../../web/overlay/src/textures.js';
import { ROCKET_COLORS, type Shape } from '../shared.js';
import { glyphDots, textDots } from './glyphs.js';

/**
 * Havai fişek motoru: önceden ayrılmış sabit havuz (kare başına bellek ayırma yok), additive sprite'lar, BÜTÇELİ.
 * - `budget` (kaliteye göre: low ~150, medium/high ≤ 300) aşılmaz: patlama, boş yer kadar parçacık üretir.
 * - Şekil korunur: tüm parçacıklar aynı sürtünmeyle yavaşlar → v = yön × R × drag ile patlama R yarıçapında "donar".
 * - Uçan fişek: ease-out yükselme, kıvılcım izi, altında nick; patlayınca nick patlamanın ortasında süzülür.
 */

interface Part {
  s: Sprite;
  x: number;
  y: number;
  vx: number;
  vy: number;
  g: number;
  drag: number;
  life: number;
  max: number;
  s0: number;
  s1: number;
  a0: number;
  hold: number;
  streak: boolean;
  twinkle: boolean;
  /** crossette: ömrün bu kesrinde 3 parçaya bölünür (0 = yok) */
  split: number;
}

export interface BurstSpec {
  shape: Shape;
  /** ROCKET_COLORS indeksi */
  color: number;
  x: number;
  y: number;
  /** yarıçap ölçeği (1 = normal) */
  scale?: number;
  /** istenen parçacık sayısı (bütçe kısabilir) */
  n: number;
  /** `initial` şekli için harf */
  letter?: string;
  /** ek ışıltı izi (takipçi kurdelesi) */
  glitter?: boolean;
  /** crossette: kollar yolda üçe bölünür (şov/kapanış çeşitliliği) */
  cross?: boolean;
}

interface Flight {
  on: boolean;
  rocket: Sprite;
  label: BitmapText;
  x0: number;
  y0: number;
  tx: number;
  ty: number;
  t: number;
  T: number;
  trailAcc: number;
  big: boolean;
  glitter: boolean;
  burst: BurstSpec;
  sway: number;
}

interface Floater {
  on: boolean;
  t: BitmapText;
  life: number;
  max: number;
  vy: number;
}

const TAU = Math.PI * 2;

export class Fireworks {
  readonly container = new Container();
  /** additive parçacık katmanı (medium/high bloom buraya) */
  readonly partLayer = new Container();
  private readonly rocketLayer = new Container();
  private readonly labelLayer = new Container();
  private readonly free: Part[] = [];
  private readonly live: Part[] = [];
  private readonly flights: Flight[] = [];
  private readonly floaters: Floater[] = [];
  /** renkli flaş halkası dokusu (opsiyonel) */
  ring: Texture | null = null;
  budget = 300;
  /** en çok eş zamanlı uçan fişek */
  maxFlights = 14;
  /** düşük kalite: daha az iz/kıvılcım */
  low = false;
  /** patlama dinleyicisi (ses) */
  onBurst: ((b: BurstSpec) => void) | null = null;
  private readonly tmpDirs: number[] = [];

  constructor(
    private readonly spark: Texture,
    private readonly streak: Texture,
    private readonly soft: Texture,
    private readonly rocketTex: Texture[],
    capacity = 320,
  ) {
    this.container.addChild(this.partLayer, this.rocketLayer, this.labelLayer);
    for (let i = 0; i < capacity; i++) {
      const s = new Sprite(spark);
      s.anchor.set(0.5);
      s.blendMode = 'add';
      s.visible = false;
      this.partLayer.addChild(s);
      this.free.push({ s, x: 0, y: 0, vx: 0, vy: 0, g: 0, drag: 0, life: 0, max: 1, s0: 1, s1: 1, a0: 1, hold: 0.5, streak: false, twinkle: false, split: 0 });
    }
    for (let i = 0; i < 24; i++) {
      const rocket = new Sprite(rocketTex[0]);
      rocket.anchor.set(0.5, 0.2);
      rocket.visible = false;
      const label = new BitmapText({ text: '', style: { fontFamily: FONT_SMALL, fontSize: 15 } });
      label.anchor.set(0.5, 0);
      label.visible = false;
      this.rocketLayer.addChild(rocket);
      this.labelLayer.addChild(label);
      this.flights.push({
        on: false,
        rocket,
        label,
        x0: 0,
        y0: 0,
        tx: 0,
        ty: 0,
        t: 0,
        T: 1,
        trailAcc: 0,
        big: false,
        glitter: false,
        burst: { shape: 'peony', color: 0, x: 0, y: 0, n: 0 },
        sway: 0,
      });
    }
    for (let i = 0; i < 16; i++) {
      const t = new BitmapText({ text: '', style: { fontFamily: FONT_SMALL, fontSize: 16 } });
      t.anchor.set(0.5);
      t.visible = false;
      this.labelLayer.addChild(t);
      this.floaters.push({ on: false, t, life: 0, max: 1, vy: 0 });
    }
  }

  get count(): number {
    return this.live.length;
  }
  get freeSlots(): number {
    return Math.max(0, Math.min(this.free.length, this.budget - this.live.length));
  }
  get flying(): number {
    let n = 0;
    for (const f of this.flights) if (f.on) n++;
    return n;
  }

  spawn(
    x: number,
    y: number,
    vx: number,
    vy: number,
    o: {
      g?: number;
      drag?: number;
      life?: number;
      scale?: number;
      scaleEnd?: number;
      tint?: number;
      alpha?: number;
      hold?: number;
      streak?: boolean;
      twinkle?: boolean;
      tex?: Texture;
      split?: number;
    },
  ): boolean {
    if (this.live.length >= this.budget) return false;
    const p = this.free.pop();
    if (!p) return false;
    p.x = x;
    p.y = y;
    p.vx = vx;
    p.vy = vy;
    p.g = o.g ?? 0;
    p.drag = o.drag ?? 0;
    p.life = 0;
    p.max = o.life ?? 1;
    p.s0 = o.scale ?? 0.3;
    p.s1 = o.scaleEnd ?? p.s0;
    p.a0 = o.alpha ?? 1;
    p.hold = o.hold ?? 0.45;
    p.streak = !!o.streak;
    p.twinkle = !!o.twinkle;
    p.split = o.split ?? 0;
    const s = p.s;
    s.texture = o.tex ?? (p.streak ? this.streak : this.spark);
    s.tint = o.tint ?? 0xffffff;
    s.alpha = p.a0;
    s.rotation = 0;
    s.scale.set(p.s0);
    s.position.set(x, y);
    s.visible = true;
    this.live.push(p);
    return true;
  }

  /** Yön listesi (birim yarıçap) — şekle göre. tmpDirs'e yazar [dx, dy, hız çarpanı, ...]. */
  private dirs(shape: Shape, n: number, letter?: string, rot = 0): number[] {
    const d = this.tmpDirs;
    d.length = 0;
    switch (shape) {
      case 'ring': {
        const c = Math.cos(rot);
        const s = Math.sin(rot);
        for (let i = 0; i < n; i++) {
          const a = (i / n) * TAU;
          const x = Math.cos(a);
          const y = Math.sin(a) * 0.55;
          d.push(x * c - y * s, x * s + y * c, 1);
        }
        break;
      }
      case 'heart':
        for (let i = 0; i < n; i++) {
          const t = (i / n) * TAU;
          d.push((16 * Math.sin(t) ** 3) / 17, -(13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t)) / 17, 1);
        }
        break;
      case 'star': {
        const V: number[] = [];
        for (let i = 0; i < 10; i++) {
          const r = i % 2 ? 0.42 : 1;
          const a = -Math.PI / 2 + (i * Math.PI) / 5;
          V.push(Math.cos(a) * r, Math.sin(a) * r);
        }
        for (let i = 0; i < n; i++) {
          const u = (i / n) * 10;
          const k = Math.floor(u);
          const f = u - k;
          const ax = V[(k % 10) * 2] as number;
          const ay = V[(k % 10) * 2 + 1] as number;
          const bx = V[((k + 1) % 10) * 2] as number;
          const by = V[((k + 1) % 10) * 2 + 1] as number;
          d.push(ax + (bx - ax) * f, ay + (by - ay) * f, 1);
        }
        break;
      }
      case 'palm': {
        const arms = 7;
        const per = Math.max(2, Math.floor(n / arms));
        for (let a = 0; a < arms; a++) {
          const ang = -Math.PI / 2 + ((a - (arms - 1) / 2) / arms) * Math.PI * 1.7;
          for (let j = 0; j < per; j++) {
            const r = 1 - j * (0.55 / per);
            d.push(Math.cos(ang) * r, Math.sin(ang) * r, 1);
          }
        }
        break;
      }
      case 'initial': {
        const dots = glyphDots(letter ?? '★');
        for (const [x, y] of dots) d.push((x - 2) / 3.6, (y - 3) / 3.6, 1);
        break;
      }
      default: {
        // şakayık / söğüt: altın açı ile diske düşürülmüş küre (dolgun, düzgün)
        for (let i = 0; i < n; i++) {
          const y = 1 - (2 * (i + 0.5)) / n;
          const r = Math.sqrt(Math.max(0, 1 - y * y));
          const th = i * 2.399963 + rot;
          d.push(r * Math.cos(th), y, 0.92 + (i % 3) * 0.04);
        }
      }
    }
    return d;
  }

  /** Patlama. Dönen: üretilen parçacık sayısı. */
  burst(b: BurstSpec): number {
    const free = this.freeSlots;
    if (free < 6) return 0;
    const pal = ROCKET_COLORS[b.color % ROCKET_COLORS.length] as readonly [number, number];
    const sc = b.scale ?? 1;
    let n = Math.min(b.n, free - 2);
    const shape = b.shape;
    if (shape === 'initial') n = glyphDots(b.letter ?? '★').length;
    if (n > free - 2) return 0;
    const rot = (b.x * 0.013 + b.y * 0.007) % TAU;
    const D = this.dirs(shape, n, b.letter, rot);
    const willow = shape === 'willow';
    const palm = shape === 'palm';
    const formed = shape === 'heart' || shape === 'star' || shape === 'ring' || shape === 'initial';
    const R = (willow ? 125 : formed ? 128 : 140) * sc;
    const drag = willow ? 1.6 : formed ? 3.2 : 2.4;
    // çekirdek parlaması
    this.spawn(b.x, b.y, 0, 0, { life: 0.32, scale: 2.2 * sc, scaleEnd: 0.3, tint: pal[1], tex: this.soft, hold: 0 });
    if (this.ring && free > 30)
      this.spawn(b.x, b.y, 0, 0, { life: 0.5, scale: 1.2 * sc, scaleEnd: 5.5 * sc, tint: pal[0], tex: this.ring, hold: 0, alpha: 0.9 });
    let made = 0;
    for (let i = 0; i + 2 < D.length && made < n; i += 3) {
      const dx = D[i] as number;
      const dy = D[i + 1] as number;
      const k = (D[i + 2] as number) * R * drag;
      const tint = willow ? (i % 2 ? 0xffd27a : 0xffb347) : i % 6 === 0 ? pal[1] : pal[0];
      const ok = this.spawn(b.x, b.y, dx * k, dy * k, {
        g: willow ? 70 : formed ? 14 : palm ? 46 : 34,
        drag,
        life: willow ? 2.6 : formed ? 2.1 : 1.7,
        scale: (palm ? 1.25 : formed ? 1.05 : 1.1) * sc,
        scaleEnd: (willow ? 0.45 : 0.3) * sc,
        split: b.cross && !formed ? 0.42 : 0,
        tint,
        hold: formed ? 0.55 : 0.4,
        streak: willow || palm,
        twinkle: !this.low && (willow || shape === 'peony') && i % 2 === 0,
      });
      if (!ok) break;
      made++;
    }
    // takipçi kurdelesi: ışıltı halkası (birkaç beyaz parıltı)
    if (b.glitter && !this.low) {
      for (let i = 0; i < 8 && this.freeSlots > 4; i++) {
        const a = (i / 8) * TAU + rot;
        this.spawn(b.x, b.y, Math.cos(a) * 60, Math.sin(a) * 60, { g: 30, drag: 1.2, life: 1.6, scale: 0.22, tint: 0xfff6e8, twinkle: true, hold: 0.2 });
      }
    }
    this.onBurst?.(b);
    return made;
  }

  /** Fişek fırlat. Uçuş yuvası yoksa veya çok kalabalıksa false. */
  launch(o: {
    x0: number;
    y0: number;
    tx: number;
    ty: number;
    color: number;
    nick?: string;
    big?: boolean;
    glitter?: boolean;
    burst: BurstSpec;
    T?: number;
    scale?: number;
  }): boolean {
    let f: Flight | undefined;
    let n = 0;
    for (const x of this.flights) {
      if (x.on) n++;
      else f ??= x;
    }
    if (!f || n >= this.maxFlights) return false;
    f.on = true;
    f.x0 = o.x0;
    f.y0 = o.y0;
    f.tx = o.tx;
    f.ty = o.ty;
    f.t = 0;
    f.T = o.T ?? 1.25 + ((o.x0 * 7) % 40) / 100;
    f.trailAcc = 0;
    f.big = !!o.big;
    f.glitter = !!o.glitter;
    f.burst = o.burst;
    f.sway = ((o.x0 * 13) % 7) - 3;
    f.rocket.texture = this.rocketTex[o.color % this.rocketTex.length] as Texture;
    f.rocket.scale.set((o.scale ?? 1) * (o.big ? 1.35 : 0.95));
    f.rocket.position.set(o.x0, o.y0);
    f.rocket.rotation = 0;
    f.rocket.visible = true;
    const nick = o.nick ?? '';
    f.label.text = nick.length > 14 ? `${nick.slice(0, 13)}…` : nick;
    f.label.tint = (ROCKET_COLORS[o.color % ROCKET_COLORS.length] as readonly [number, number])[1];
    f.label.scale.set(o.big ? 1.35 : 1);
    f.label.visible = !!nick;
    f.label.alpha = 1;
    return true;
  }

  /** Metni (ör. Yılın Komşusu'nun adı) havai fişek noktalarıyla gökyüzüne yazar. Dönen: nokta sayısı (0 = bütçe yok). */
  writeText(text: string, cx: number, cy: number, maxW: number, color: number, hold = 4): number {
    const { dots, cols } = textDots(text, 12);
    if (dots.length > this.freeSlots - 4) return 0;
    const pitch = Math.min(10, maxW / Math.max(1, cols));
    const pal = ROCKET_COLORS[color % ROCKET_COLORS.length] as readonly [number, number];
    const drag = 3.4;
    let i = 0;
    for (const [x, y] of dots) {
      this.spawn(cx, cy, x * pitch * drag, y * pitch * drag, {
        drag,
        g: 0,
        life: hold,
        scale: 0.6 * (pitch / 8),
        scaleEnd: 0.5 * (pitch / 8),
        tint: i++ % 4 === 0 ? 0xfff6e8 : pal[0],
        hold: 0.8,
        twinkle: !this.low,
      });
    }
    this.spawn(cx, cy, 0, 0, { life: 0.4, scale: 2.4, scaleEnd: 0.3, tint: pal[1], tex: this.soft, hold: 0 });
    return dots.length;
  }

  /** Patlama ortasında süzülen nick */
  private floatLabel(text: string, x: number, y: number, tint: number, big: boolean): void {
    if (!text) return;
    const f = this.floaters.find((q) => !q.on);
    if (!f) return;
    f.on = true;
    f.t.text = text;
    f.t.tint = tint;
    f.t.scale.set(big ? 1.6 : 1.05);
    f.t.position.set(x, y);
    f.t.alpha = 1;
    f.t.visible = true;
    f.life = 0;
    f.max = big ? 2.6 : 1.7;
    f.vy = -12;
  }

  update(dt: number): void {
    // uçuşlar
    for (const f of this.flights) {
      if (!f.on) continue;
      f.t += dt;
      const u = Math.min(1, f.t / f.T);
      const e = 1 - (1 - u) * (1 - u);
      const x = f.x0 + (f.tx - f.x0) * e + Math.sin(u * 9) * f.sway * (1 - u);
      const y = f.y0 + (f.ty - f.y0) * e;
      const px = f.rocket.x;
      const py = f.rocket.y;
      f.rocket.position.set(x, y);
      f.rocket.rotation = Math.atan2(x - px, py - y || 0.0001) * 0.6;
      f.label.position.set(x, y + 30 * f.rocket.scale.y);
      // kıvılcım izi
      f.trailAcc += dt;
      const gap = this.low ? 0.12 : f.big ? 0.035 : 0.08;
      while (f.trailAcc >= gap) {
        f.trailAcc -= gap;
        const tint = f.glitter ? (Math.floor(f.t * 30) % 2 ? 0xff8fb1 : 0xfff6e8) : 0xffd27a;
        this.spawn(x + (Math.random() - 0.5) * 3, y + 22 * f.rocket.scale.y, (Math.random() - 0.5) * 20, 40 + Math.random() * 30, {
          g: 60,
          life: f.big ? 0.5 : 0.3,
          scale: f.big ? 0.3 : 0.2,
          scaleEnd: 0.04,
          tint,
          hold: 0.1,
        });
      }
      if (u >= 1) {
        f.on = false;
        f.rocket.visible = false;
        f.label.visible = false;
        const pal = ROCKET_COLORS[f.burst.color % ROCKET_COLORS.length] as readonly [number, number];
        this.burst({ ...f.burst, x: f.tx, y: f.ty, glitter: f.glitter || f.burst.glitter });
        this.floatLabel(f.label.text, f.tx, f.ty, pal[1], f.big);
      }
    }
    // süzülen nickler
    for (const q of this.floaters) {
      if (!q.on) continue;
      q.life += dt;
      q.t.y += q.vy * dt;
      const t = q.life / q.max;
      q.t.alpha = t < 0.65 ? 1 : Math.max(0, 1 - (t - 0.65) / 0.35);
      if (t >= 1) {
        q.on = false;
        q.t.visible = false;
      }
    }
    // parçacıklar
    for (let i = this.live.length - 1; i >= 0; i--) {
      const p = this.live[i] as Part;
      p.life += dt;
      if (p.life >= p.max) {
        p.s.visible = false;
        this.live[i] = this.live[this.live.length - 1] as Part;
        this.live.pop();
        this.free.push(p);
        continue;
      }
      if (p.split && p.life / p.max >= p.split) {
        p.split = 0;
        const sp = Math.hypot(p.vx, p.vy) * 0.9 + 40;
        const a0 = Math.atan2(p.vy, p.vx);
        for (let j = -1; j <= 1; j++) {
          const a = a0 + j * 1.25;
          this.spawn(p.x, p.y, Math.cos(a) * sp, Math.sin(a) * sp, {
            g: 40,
            drag: 2,
            life: 0.8,
            scale: p.s0 * 0.6,
            scaleEnd: 0.1,
            tint: 0xfff1c9,
            hold: 0.3,
            twinkle: !this.low,
          });
        }
        p.life = p.max - 0.001;
      }
      if (p.drag) {
        const k = Math.max(0, 1 - p.drag * dt);
        p.vx *= k;
        p.vy *= k;
      }
      p.vy += p.g * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      const s = p.s;
      s.position.set(p.x, p.y);
      const t = p.life / p.max;
      const sc = p.s0 + (p.s1 - p.s0) * t;
      if (p.streak) {
        const sp = Math.hypot(p.vx, p.vy);
        s.rotation = Math.atan2(p.vy, p.vx);
        s.scale.set(Math.min(0.9, 0.1 + sp / 400) * (sc / 0.8), sc * 0.45);
      } else s.scale.set(sc);
      let a = t < p.hold ? p.a0 : p.a0 * Math.max(0, 1 - (t - p.hold) / (1 - p.hold));
      if (p.twinkle && t > 0.5) a *= (Math.floor(p.life * 22 + p.x) & 1) === 0 ? 1 : 0.25;
      s.alpha = a;
    }
  }

  clear(): void {
    for (const p of this.live) {
      p.s.visible = false;
      this.free.push(p);
    }
    this.live.length = 0;
    for (const f of this.flights) {
      f.on = false;
      f.rocket.visible = false;
      f.label.visible = false;
    }
    for (const q of this.floaters) {
      q.on = false;
      q.t.visible = false;
    }
  }
}

/** Büyük başlık (MUTLU YILLAR) için yardımcı BitmapText. */
export function bigText(size = 30): BitmapText {
  const t = new BitmapText({ text: '', style: { fontFamily: FONT_UI, fontSize: size } });
  t.anchor.set(0.5);
  return t;
}
