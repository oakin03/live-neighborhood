import { Container, Sprite, type Texture } from 'pixi.js';
import { Pool } from './pool.js';

/**
 * Parçacık sistemi: havuzlu sprite'lar + sabit bütçe (varsayılan 300; low kalitede yarısı).
 * Kalp yağmuru dahil hiçbir efekt bütçeyi aşmaz — bütçe doluysa yeni parçacık üretilmez.
 * Kare başına bellek ayırma yok: tüm durum havuzdaki nesnelerde tutulur.
 */
interface P {
  s: Sprite;
  vx: number;
  vy: number;
  g: number;
  drag: number;
  life: number;
  max: number;
  spin: number;
  fade: boolean;
  s0: number;
  s1: number;
  wob: number;
  wobPh: number;
  a0: number;
}

export interface SpawnOpts {
  vx?: number;
  vy?: number;
  g?: number;
  life?: number;
  spin?: number;
  scale?: number;
  /** ömür sonundaki ölçek (varsayılan: scale) */
  scaleEnd?: number;
  tint?: number;
  alpha?: number;
  fade?: boolean;
  /** hava sürtünmesi (1/sn) */
  drag?: number;
  /** yatay salınım genliği (px/sn) — konfeti/yaprak süzülmesi */
  wobble?: number;
  additive?: boolean;
  rotation?: number;
}

export interface BurstOpts {
  speed?: number;
  g?: number;
  life?: number;
  tints?: number[];
  scale?: number;
  scaleEnd?: number;
  drag?: number;
  wobble?: number;
  additive?: boolean;
  /** yön (radyan) ve yayılma; verilmezse her yöne */
  angle?: number;
  spread?: number;
  spin?: number;
}

export class Particles {
  readonly container = new Container();
  private readonly live: P[] = [];
  private readonly pool: Pool<P>;
  budget: number;

  constructor(baseBudget: number) {
    this.budget = baseBudget;
    this.pool = new Pool<P>(
      () => {
        const s = new Sprite();
        s.anchor.set(0.5);
        s.visible = false;
        this.container.addChild(s);
        return { s, vx: 0, vy: 0, g: 0, drag: 0, life: 0, max: 1, spin: 0, fade: true, s0: 1, s1: 1, wob: 0, wobPh: 0, a0: 1 };
      },
      (p) => {
        p.s.visible = false;
      },
    );
  }

  get count(): number {
    return this.live.length;
  }

  get free(): number {
    return Math.max(0, this.budget - this.live.length);
  }

  spawn(tex: Texture, x: number, y: number, o: SpawnOpts = {}): boolean {
    if (this.live.length >= this.budget) return false;
    const p = this.pool.get();
    const s = p.s;
    s.texture = tex;
    s.position.set(x, y);
    s.rotation = o.rotation ?? 0;
    p.a0 = o.alpha ?? 1;
    s.alpha = p.a0;
    s.tint = o.tint ?? 0xffffff;
    p.s0 = o.scale ?? 1;
    p.s1 = o.scaleEnd ?? p.s0;
    s.scale.set(p.s0);
    s.blendMode = o.additive ? 'add' : 'normal';
    s.visible = true;
    p.vx = o.vx ?? 0;
    p.vy = o.vy ?? 0;
    p.g = o.g ?? 0;
    p.drag = o.drag ?? 0;
    p.life = 0;
    p.max = o.life ?? 1.5;
    p.spin = o.spin ?? 0;
    p.fade = o.fade ?? true;
    p.wob = o.wobble ?? 0;
    p.wobPh = Math.random() * 6.28;
    this.live.push(p);
    return true;
  }

  /** Patlama: n parçacık (her yöne veya `angle ± spread/2` yönüne) */
  burst(tex: Texture, x: number, y: number, n: number, o: BurstOpts = {}): void {
    const sp = o.speed ?? 260;
    const all = o.angle === undefined;
    for (let i = 0; i < n; i++) {
      const a = all ? Math.random() * Math.PI * 2 : (o.angle as number) + (Math.random() - 0.5) * (o.spread ?? 0.8);
      const v = sp * (0.4 + Math.random() * 0.6);
      const tint = o.tints ? (o.tints[i % o.tints.length] as number) : 0xffffff;
      const sc = (o.scale ?? 1) * (0.6 + Math.random() * 0.6);
      const ok = this.spawn(tex, x, y, {
        vx: Math.cos(a) * v,
        vy: Math.sin(a) * v - (all ? sp * 0.3 : 0),
        g: o.g ?? 380,
        life: (o.life ?? 1.4) * (0.7 + Math.random() * 0.5),
        spin: (Math.random() - 0.5) * (o.spin ?? 8),
        scale: sc,
        scaleEnd: o.scaleEnd !== undefined ? o.scaleEnd * sc : undefined,
        drag: o.drag,
        wobble: o.wobble,
        additive: o.additive,
        rotation: Math.random() * 6.28,
        tint,
      });
      if (!ok) break;
    }
  }

  update(dtSec: number): void {
    for (let i = this.live.length - 1; i >= 0; i--) {
      const p = this.live[i] as P;
      p.life += dtSec;
      if (p.life >= p.max) {
        this.live[i] = this.live[this.live.length - 1] as P;
        this.live.pop();
        this.pool.release(p);
        continue;
      }
      if (p.drag) {
        const k = Math.max(0, 1 - p.drag * dtSec);
        p.vx *= k;
        p.vy *= k;
      }
      p.vy += p.g * dtSec;
      const s = p.s;
      s.x += p.vx * dtSec;
      s.y += p.vy * dtSec;
      if (p.wob) {
        p.wobPh += dtSec * 5;
        s.x += Math.sin(p.wobPh) * p.wob * dtSec;
      }
      s.rotation += p.spin * dtSec;
      const t = p.life / p.max;
      if (p.s0 !== p.s1) s.scale.set(p.s0 + (p.s1 - p.s0) * t);
      if (p.fade) s.alpha = p.a0 * Math.min(1, 2.5 * (1 - t));
    }
  }

  clear(): void {
    for (const p of this.live) this.pool.release(p);
    this.live.length = 0;
  }
}
