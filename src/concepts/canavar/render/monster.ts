import { Container, Sprite, type Texture } from 'pixi.js';
import { ELEMENT_COLORS, PALETTES, type Mood } from '../shared.js';
import type { CanavarTextures, Eyes, Mouth } from './parts.js';

/**
 * Canavar iskeleti (rig): parçalardan kurulur, aşama + özellikler = parça görünürlüğü/dokusu, animasyon = dönüşüm.
 * Kare başına bellek ayırma yok. Koordinatlar parts.ts başlığındaki gibi (ayak ortası 0,0).
 *
 * Aşamalar: 0 yumurta (çatlaklar ilerlemeye göre) · 1 yavru (kafada kabuk + perçem) · 2 minik (renk) · 3 genç (boynuz)
 *           4 koca (yele + element benekleri) · 5 muhteşem (kanat) · 6 efsane (hale + daha büyük)
 */

export const STAGE_SCALE = [1.15, 0.46, 0.6, 0.74, 0.86, 0.96, 1.06];
const HEAD_SCALE = [1, 1.24, 1.13, 1.05, 1, 1, 1];
const SPOTS: [number, number, number][] = [
  [-34, -66, 1],
  [30, -40, 0.8],
  [-8, -92, 0.7],
  [40, -78, 0.6],
  [-44, -34, 0.6],
];

export interface RigInput {
  stage: number;
  /** 0..1 aşama ilerlemesi (yumurta çatlakları) */
  progress: number;
  palette: string;
  horn: string | null;
  wing: string | null;
  element: string | null;
  mood: Mood;
  full: number;
}

const sp = (t: Texture) => {
  const s = new Sprite(t);
  return s;
};

export class MonsterRig {
  readonly root = new Container();
  private readonly sk = new Container();
  private readonly aura: Sprite;
  private readonly shadow: Sprite;
  private readonly wingL: Sprite;
  private readonly wingR: Sprite;
  private readonly tail: Sprite;
  private readonly body: Sprite;
  private readonly belly: Sprite;
  private readonly footL: Sprite;
  private readonly footR: Sprite;
  private readonly armL: Sprite;
  private readonly armR: Sprite;
  private readonly mane: Sprite;
  private readonly spots: Sprite[] = [];
  readonly head = new Container();
  private readonly headSpr: Sprite;
  private readonly earL: Sprite;
  private readonly earR: Sprite;
  private readonly hornL: Sprite;
  private readonly hornR: Sprite;
  private readonly eyes: Sprite;
  private readonly mouth: Sprite;
  private readonly blush: Sprite;
  private readonly shell: Sprite;
  private readonly tuft: Sprite;
  private readonly egg: Sprite;
  private readonly crack: Sprite;
  private readonly creature = new Container();
  /** efsane: başın çevresinde dönen yıldız tacı */
  private readonly stars: Sprite[] = [];
  private sig = '';
  stage = 0;
  private t = 0;
  private blinkT = 2.5;
  private blinking = 0;
  /** dışarıdan tetiklenen anlık hareketler (sn) */
  chomp = 0;
  hop = 0;
  hug = 0;
  hugSide: 1 | -1 = 1;
  sneeze = 0;
  surprise = 0;
  grow = 0;
  shake = 0;
  cheer = 0;
  baseScale = 1;
  private eyesNow: Eyes = 'open';
  private mouthNow: Mouth = 'smile';

  constructor(
    private readonly T: CanavarTextures,
    star: Texture,
  ) {
    const m = T.mon.bal as CanavarTextures['mon'][string];
    this.aura = sp(T.aura);
    this.aura.blendMode = 'add';
    this.aura.position.set(0, -110);
    this.shadow = sp(T.shadow);
    this.shadow.position.set(0, 2);
    this.wingL = sp(T.wing.tuy as Texture);
    this.wingR = sp(T.wing.tuy as Texture);
    this.wingL.position.set(-46, -100);
    this.wingR.position.set(46, -100);
    this.wingL.scale.set(1.45);
    this.wingR.scale.set(-1.45, 1.45);
    this.tail = sp(m.tail);
    this.tail.position.set(46, -36);
    this.body = sp(m.body);
    this.body.position.set(0, -62);
    this.belly = sp(m.belly);
    this.belly.position.set(0, -50);
    this.footL = sp(m.foot);
    this.footR = sp(m.foot);
    this.footL.position.set(-32, -8);
    this.footR.position.set(32, -8);
    this.armL = sp(m.arm);
    this.armR = sp(m.arm);
    this.armL.position.set(-56, -84);
    this.armR.position.set(56, -84);
    this.armR.scale.x = -1;
    this.mane = sp(m.mane);
    this.mane.position.set(0, -92);
    for (const [x, y, s] of SPOTS) {
      const d = sp(T.spot);
      d.position.set(x, y);
      d.scale.set(s);
      d.blendMode = 'add';
      this.spots.push(d);
    }
    this.headSpr = sp(m.head);
    this.headSpr.position.set(0, -28);
    this.earL = sp(m.ear);
    this.earR = sp(m.ear);
    this.earL.position.set(-46, -58);
    this.earR.position.set(46, -58);
    this.earR.scale.x = -1;
    this.hornL = sp(T.horn.tomurcuk as Texture);
    this.hornR = sp(T.horn.tomurcuk as Texture);
    this.hornL.position.set(-24, -70);
    this.hornR.position.set(24, -70);
    this.hornR.scale.x = -1;
    this.eyes = sp(T.eyes.open);
    this.eyes.position.set(0, -32);
    this.mouth = sp(T.mouth.smile);
    this.mouth.position.set(0, -4);
    this.blush = sp(T.blush);
    this.blush.position.set(0, -14);
    this.shell = sp(T.shellHat);
    this.shell.position.set(0, -68);
    this.tuft = sp(T.tuft);
    this.tuft.position.set(0, -76);
    this.head.position.set(0, -100);
    this.head.addChild(this.earL, this.earR, this.hornL, this.hornR, this.headSpr, this.eyes, this.blush, this.mouth, this.tuft, this.shell);
    this.creature.addChild(
      this.wingL,
      this.wingR,
      this.tail,
      this.mane,
      this.body,
      this.belly,
      ...this.spots,
      this.footL,
      this.footR,
      this.armL,
      this.armR,
      this.head,
    );
    this.egg = sp(T.egg);
    this.crack = sp(T.crack[0] as Texture);
    this.sk.addChild(this.creature, this.egg, this.crack);
    for (let i = 0; i < 5; i++) {
      const s = sp(star);
      s.anchor.set(0.5);
      s.tint = 0xffe066;
      s.visible = false;
      this.stars.push(s);
      this.creature.addChild(s);
    }
    this.root.addChild(this.aura, this.shadow, this.sk);
  }

  /** Görünüşü ayarla (sadece imza değişince dokular değişir). */
  setLook(i: RigInput): void {
    const crackN = i.stage === 0 ? Math.min(3, Math.floor(i.progress * 4)) : 0;
    const sig = `${i.stage}|${i.palette}|${i.horn}|${i.wing}|${i.element}|${crackN}`;
    if (sig === this.sig) return;
    this.sig = sig;
    this.stage = i.stage;
    const T = this.T;
    const m = T.mon[i.palette] ?? (T.mon.bal as CanavarTextures['mon'][string]);
    const egg = i.stage === 0;
    this.egg.visible = egg;
    this.crack.visible = egg && crackN > 0;
    if (crackN > 0) this.crack.texture = T.crack[crackN - 1] as Texture;
    this.creature.visible = !egg;
    this.body.texture = m.body;
    this.belly.texture = m.belly;
    this.headSpr.texture = m.head;
    this.earL.texture = this.earR.texture = m.ear;
    this.armL.texture = this.armR.texture = m.arm;
    this.footL.texture = this.footR.texture = m.foot;
    this.tail.texture = m.tail;
    this.mane.texture = m.mane;
    this.shell.visible = i.stage === 1;
    this.tuft.visible = i.stage >= 1 && i.stage <= 2;
    const hornOn = i.stage >= 3 && !!i.horn && !!T.horn[i.horn];
    this.hornL.visible = this.hornR.visible = hornOn;
    if (hornOn) this.hornL.texture = this.hornR.texture = T.horn[i.horn as string] as Texture;
    this.mane.visible = i.stage >= 4;
    const el = i.element ? ELEMENT_COLORS[i.element] : undefined;
    for (const s of this.spots) {
      s.visible = i.stage >= 4 && el !== undefined;
      if (el !== undefined) s.tint = el;
    }
    const wingOn = i.stage >= 5 && !!i.wing && !!T.wing[i.wing];
    this.wingL.visible = this.wingR.visible = wingOn;
    if (wingOn) this.wingL.texture = this.wingR.texture = T.wing[i.wing as string] as Texture;
    for (const s of this.stars) s.visible = i.stage >= 6;
    this.aura.visible = i.stage >= 6 || (i.stage >= 4 && el !== undefined);
    this.aura.tint = i.stage >= 6 ? (el ?? 0xfff1c9) : (el ?? 0xffffff);
    const hs = HEAD_SCALE[i.stage] ?? 1;
    this.head.scale.set(hs);
    this.body.scale.set(1);
    this.tail.scale.set(i.stage <= 1 ? 0.7 : i.stage === 2 ? 0.85 : 1);
    this.palette = PALETTES[i.palette] ? i.palette : 'bal';
  }

  palette = 'bal';

  /** Kafa merkezinin (kök koordinatında) y'si — bekçi binme noktası, ağız hedefi */
  headTopLocal(): { x: number; y: number } {
    if (this.stage === 0) return { x: 0, y: -116 };
    const hs = HEAD_SCALE[this.stage] ?? 1;
    return { x: this.head.x, y: this.head.y + -74 * hs };
  }

  mouthLocal(): { x: number; y: number } {
    if (this.stage === 0) return { x: 0, y: -60 };
    const hs = HEAD_SCALE[this.stage] ?? 1;
    return { x: this.head.x, y: this.head.y - 4 * hs };
  }

  /** dünya koordinatı (sahne container'ı içinde) */
  toScene(p: { x: number; y: number }): { x: number; y: number } {
    const s = this.root.scale.x;
    return { x: this.root.x + p.x * s, y: this.root.y + p.y * s };
  }

  private setFace(e: Eyes, m: Mouth): void {
    if (e !== this.eyesNow) {
      this.eyesNow = e;
      this.eyes.texture = this.T.eyes[e];
    }
    if (m !== this.mouthNow) {
      this.mouthNow = m;
      this.mouth.texture = this.T.mouth[m];
    }
  }

  update(dt: number, mood: Mood, full: number, low: boolean): void {
    this.t += dt;
    const t = this.t;
    for (const k of ['chomp', 'hop', 'hug', 'sneeze', 'surprise', 'grow', 'shake', 'cheer'] as const) if (this[k] > 0) this[k] = Math.max(0, this[k] - dt);
    const sleepy = mood === 'sleepy';
    const eating = mood === 'eat' || mood === 'feast';
    const speed = eating ? 1.6 : sleepy ? 0.45 : 1;
    // nefes + zıplama (squash & stretch)
    const br = Math.sin(t * 2.2 * speed) * (sleepy ? 0.035 : 0.022);
    let sy = 1 + br;
    let sx = 1 - br * 0.6;
    let y = 0;
    if (this.hop > 0) {
      const p = 1 - this.hop / 0.5;
      const h = Math.sin(p * Math.PI);
      y = -h * 22;
      sy += h * 0.08 - (p > 0.85 ? 0.1 : 0);
      sx -= h * 0.05 - (p > 0.85 ? 0.08 : 0);
    }
    if (this.grow > 0) {
      const p = this.grow / 1.2;
      const k = Math.sin(p * Math.PI * 6) * p * 0.12;
      sx += k;
      sy -= k;
    }
    if (this.shake > 0) this.sk.x = Math.sin(t * 60) * 3 * Math.min(1, this.shake);
    else this.sk.x = 0;
    this.sk.scale.set(sx, sy);
    this.sk.y = y;
    this.shadow.scale.set(1 - -y / 200, 1);
    // yumurta: sallanma (beslendikçe daha çok)
    if (this.stage === 0) {
      const w = Math.sin(t * (eating ? 9 : 3)) * (eating ? 0.09 : 0.04) + (this.chomp > 0 ? Math.sin(t * 30) * 0.05 : 0);
      this.egg.rotation = this.crack.rotation = w;
      this.aura.alpha = 0;
      return;
    }
    // göbek tokluğu
    const fb = 1 + full * 0.12 + (eating ? Math.sin(t * 10) * 0.015 : 0);
    this.belly.scale.set(fb, fb * 0.98);
    this.body.scale.set(1 + full * 0.05, 1);
    // kafa
    let hr = Math.sin(t * 1.3 * speed) * 0.04;
    let hy = -100 + Math.sin(t * 2.2 * speed + 0.6) * 1.5;
    if (sleepy) hr = 0.14 + Math.sin(t * 0.8) * 0.02;
    if (this.chomp > 0) hy += Math.sin(this.chomp * 30) * 2.5;
    if (this.hug > 0) hr = 0.16 * this.hugSide;
    if (this.sneeze > 0) {
      const p = 1 - this.sneeze / 1.4;
      hr = p < 0.6 ? -0.18 * (p / 0.6) : 0.22 * Math.sin(((p - 0.6) / 0.4) * Math.PI);
      hy += p < 0.6 ? -4 * (p / 0.6) : 4;
    }
    this.head.rotation = hr;
    this.head.y = hy;
    // kulaklar, kuyruk, kollar, kanatlar
    const ear = Math.sin(t * 2.4) * 0.07 + (this.hop > 0 ? 0.15 : 0);
    this.earL.rotation = -ear;
    this.earR.rotation = ear;
    this.tail.rotation = Math.sin(t * (eating ? 7 : sleepy ? 1 : 3)) * (sleepy ? 0.05 : 0.16);
    let arm = Math.sin(t * 2) * 0.05;
    if (eating || this.cheer > 0) arm = -0.5 + Math.sin(t * 12) * 0.25;
    if (this.hug > 0) arm = -1.1;
    this.armL.rotation = arm;
    this.armR.rotation = -arm;
    if (this.wingL.visible) {
      const f = low ? 0 : Math.sin(t * (eating ? 6 : 2)) * 0.12;
      this.wingL.rotation = f;
      this.wingR.rotation = -f;
    }
    if (!low)
      for (let i = 0; i < this.spots.length; i++) {
        const s = this.spots[i] as Sprite;
        s.alpha = 0.6 + Math.sin(t * 2.5 + i * 1.3) * 0.35;
      }
    if (this.stage >= 6) {
      const top = this.head.y - 92 * (HEAD_SCALE[6] ?? 1);
      for (let i = 0; i < this.stars.length; i++) {
        const s = this.stars[i] as Sprite;
        const a = t * 0.9 + (i * Math.PI * 2) / this.stars.length;
        s.position.set(Math.cos(a) * 62, top + Math.sin(a) * 14);
        s.scale.set(0.55 + Math.sin(a) * 0.15);
        s.alpha = 0.75 + Math.sin(a) * 0.25;
        s.rotation = t;
      }
    }
    this.aura.alpha = (this.stage >= 6 ? 0.55 : 0.25) + Math.sin(t * 1.6) * 0.12;
    this.aura.scale.set(1 + Math.sin(t * 1.6) * 0.04);
    // yüz
    this.blinkT -= dt;
    if (this.blinkT <= 0) {
      this.blinking = 0.13;
      this.blinkT = 2.4 + ((t * 7.3) % 3);
    }
    if (this.blinking > 0) this.blinking -= dt;
    let e: Eyes = 'open';
    let m: Mouth = 'smile';
    if (mood === 'happy') {
      e = Math.sin(t * 0.7) > 0.75 ? 'happy' : 'open';
    } else if (mood === 'pout') {
      e = 'pout';
      m = 'pout';
    } else if (sleepy) {
      e = 'closed';
      m = 'o';
    } else if (eating) {
      e = 'happy';
      m = Math.sin(t * 11) > 0 ? 'open' : 'munch';
    }
    if (this.chomp > 0) {
      m = this.chomp > 0.25 ? 'open' : 'munch';
      e = 'happy';
    }
    if (this.hug > 0 || this.cheer > 0) {
      e = 'happy';
      m = this.cheer > 0 ? 'open' : 'smile';
    }
    if (this.surprise > 0) {
      e = 'wide';
      m = 'o';
    }
    if (this.sneeze > 0) {
      const p = 1 - this.sneeze / 1.4;
      e = p < 0.6 ? 'wide' : 'closed';
      m = p < 0.6 ? 'o' : 'open';
    }
    if (this.blinking > 0 && e === 'open') e = 'closed';
    this.setFace(e, m);
    this.blush.alpha = mood === 'pout' ? 1 : 0.75;
  }
}
