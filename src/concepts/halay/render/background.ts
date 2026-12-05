import { Assets, Container, FillGradient, Graphics, Rectangle, Sprite, type Application, type Texture } from 'pixi.js';
import type { Layout } from '../../../../web/overlay/src/layout.js';
import type { CommonTextures } from '../../../../web/overlay/src/sceneApi.js';

/**
 * Köy meydanı / düğün arka planı: akşam göğü, katmanlı uzak dağlar, yamaçta kerpiç evler, kavaklar,
 * ceviz ağacı, oturan düğün misafirleri, kilim, aydınlık meydan zemini, flamalar ve ampul dizileri.
 * Açılışta bir kez dokuya pişirilir (her karede yeniden çizilmez). assets/sprites/halay/background.png varsa o kullanılır.
 * Ampuller ayrı sprite'lardır: low kalitede statik, diğerlerinde titreşir; hedefte "kovalamaca" yanıp söner.
 */

function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function lin(stops: [number, string][], vertical = true): FillGradient {
  return new FillGradient({
    type: 'linear',
    start: { x: 0, y: 0 },
    end: vertical ? { x: 0, y: 1 } : { x: 1, y: 0 },
    colorStops: stops.map(([offset, color]) => ({ offset, color })),
    textureSpace: 'local',
  });
}

function ridge(g: Graphics, W: number, base: number, amp: number, freq: number, r: () => number, fill: FillGradient | number, bottom: number): void {
  const pts: number[] = [0, bottom];
  const n = Math.max(8, Math.round(W / 22));
  let ph = r() * 10;
  for (let i = 0; i <= n; i++) {
    const x = (i / n) * W;
    ph += 0.2;
    const y = base - amp * (0.55 + 0.45 * Math.sin(x * freq + ph * 0.3)) * (0.75 + 0.25 * Math.sin(x * freq * 3.1 + 1.3)) - r() * amp * 0.12;
    pts.push(x, y);
  }
  pts.push(W, bottom);
  g.poly(pts).fill(fill);
}

function house(g: Graphics, x: number, y: number, w: number, h: number, r: () => number, lit: number): void {
  const wall = [0xc9a27a, 0xb8916a, 0xd4b089, 0xa9825d][Math.floor(r() * 4)] as number;
  g.rect(x, y - h, w, h).fill(wall);
  g.rect(x + w * 0.72, y - h, w * 0.28, h).fill({ color: 0x000000, alpha: 0.18 }); // gölgeli yan
  // düz dam + dışa taşan kirişler
  g.rect(x - 3, y - h - 5, w + 6, 6).fill(0x6b4a33);
  for (let i = 0; i < 4; i++) g.rect(x + 2 + i * (w / 4), y - h + 1, 3, 3).fill(0x4e342e);
  // pencereler (bazıları ışıklı)
  const nw = Math.max(1, Math.floor(w / 16));
  for (let i = 0; i < nw; i++) {
    const wx = x + 5 + i * ((w - 10) / nw);
    const on = r() < lit;
    g.rect(wx, y - h * 0.62, 7, 9).fill(on ? 0xffd27a : 0x3a2618);
    if (on) g.rect(wx - 3, y - h * 0.62 - 3, 13, 15).fill({ color: 0xffb347, alpha: 0.16 });
  }
  if (w > 34 && r() < 0.6) g.rect(x + w * 0.4, y - 16, 10, 16).fill(0x4e342e); // kapı
}

function poplar(g: Graphics, x: number, y: number, h: number, c: number): void {
  g.rect(x - 1.5, y - h * 0.25, 3, h * 0.25).fill(0x2a1a14);
  g.ellipse(x, y - h * 0.58, h * 0.11, h * 0.45).fill(c);
}

function drawBackground(L: Layout): Graphics {
  const g = new Graphics();
  const W = L.width;
  const H = L.height;
  const hz = L.horizon;
  const r = rng(1923);
  const S = L.stage;

  // gökyüzü
  g.rect(0, 0, W, hz + 20).fill(lin([
    [0, '#140c2e'],
    [0.35, '#3d1d52'],
    [0.62, '#8a3563'],
    [0.82, '#e0703f'],
    [1, '#ffbf69'],
  ]));
  // yıldızlar
  for (let i = 0; i < 70; i++) {
    const y = r() * hz * 0.45;
    g.circle(r() * W, y, r() < 0.15 ? 1.6 : 0.9).fill({ color: 0xfff6e0, alpha: 0.35 + (1 - y / (hz * 0.45)) * 0.55 });
  }
  // dolunay (yükselen)
  const mx = W * 0.78;
  const my = hz * 0.3;
  for (let i = 8; i >= 1; i--) g.circle(mx, my, 22 + i * 7).fill({ color: 0xffe9c4, alpha: 0.035 });
  g.circle(mx, my, 22).fill(0xfff1d0);
  g.circle(mx - 6, my - 4, 4).fill({ color: 0xe8d2a8, alpha: 0.6 });
  g.circle(mx + 7, my + 6, 3).fill({ color: 0xe8d2a8, alpha: 0.5 });
  // batan güneşin ufuktaki ışığı
  for (let i = 10; i >= 1; i--) g.ellipse(W * 0.38, hz - 10, W * 0.08 * i, 14 * i).fill({ color: 0xffc46b, alpha: 0.035 });
  // ince bulutlar
  for (let i = 0; i < 6; i++) {
    const cy = hz * (0.42 + r() * 0.4);
    const cx = r() * W;
    const cw = W * (0.25 + r() * 0.3);
    g.ellipse(cx, cy, cw / 2, 3 + r() * 4).fill({ color: i % 2 ? 0xff9e7a : 0xd9667a, alpha: 0.35 });
  }
  // uzak dağlar (atmosfer perspektifi: uzak = açık/mavi)
  ridge(g, W, hz - 34, hz * 0.32, 0.006, r, lin([[0, '#7a5a8e'], [1, '#9a6c86']]), hz + 4);
  ridge(g, W, hz - 14, hz * 0.2, 0.011, r, lin([[0, '#5a3b6c'], [1, '#704660']]), hz + 4);
  // yamaçtaki köy: evler iki sıra
  ridge(g, W, hz + 4, 26, 0.017, r, 0x4a2c48, hz + 40);
  for (let row = 0; row < 2; row++) {
    let x = -10 + r() * 20;
    while (x < W) {
      const w = 26 + r() * 30;
      const h = 20 + r() * 16 - row * 4;
      if (r() < 0.82) house(g, x, hz - 6 + row * 10 - (row === 0 ? 10 : 0), w, h, r, 0.45);
      x += w + 4 + r() * 18;
    }
  }
  for (let i = 0; i < Math.round(W / 70); i++) poplar(g, r() * W, hz + 6, 50 + r() * 40, 0x2e2a2c);
  // zemin (meydan)
  g.rect(0, hz, W, H - hz).fill(lin([
    [0, '#8a5a3c'],
    [0.35, '#7a4d33'],
    [1, '#3d2618'],
  ]));
  // arka sıra: oturan düğün misafirleri (siluet)
  const guestY = S.cy - S.ry * 1.45;
  for (let x = 6; x < W; x += 15 + r() * 7) {
    const sc = [0xb71c1c, 0x1b5e20, 0x283593, 0x6a1b9a, 0xef6c00, 0x00695c, 0xf9a825][Math.floor(r() * 7)] as number;
    const yy = guestY + r() * 6;
    g.roundRect(x - 7, yy - 14, 14, 16, 5).fill(0x2a1a22);
    g.circle(x, yy - 19, 5).fill(0x2a1a22);
    if (r() < 0.5) g.ellipse(x, yy - 21, 6, 4).fill({ color: sc, alpha: 0.75 });
    else g.rect(x - 6, yy - 10, 12, 4).fill({ color: sc, alpha: 0.6 });
  }
  g.rect(0, guestY + 2, W, 5).fill({ color: 0x2a1810, alpha: 0.65 }); // sedir / tahta sıra
  // meydanın aydınlık dans alanı
  for (let i = 12; i >= 1; i--) g.ellipse(S.cx, S.cy + 8, S.rx * (0.6 + i * 0.075), S.ry * (0.75 + i * 0.1)).fill({ color: 0xffcf8a, alpha: 0.045 });
  g.ellipse(S.cx, S.cy + 8, S.rx * 1.18, S.ry * 1.6).stroke({ width: 2, color: 0xffe0b0, alpha: 0.12 });
  // çakıllar
  for (let i = 0; i < 160; i++) {
    const x = r() * W;
    const y = hz + 20 + r() * (H - hz - 20);
    const d = (y - hz) / (H - hz);
    g.ellipse(x, y, 1.2 + d * 2.4, 0.7 + d * 1.2).fill({ color: r() < 0.5 ? 0x5a3a26 : 0xb08560, alpha: 0.45 });
  }
  // ortada kilim (davul-zurna burada)
  const kw = Math.min(S.rx * 0.5, 120);
  const kh = S.ry * 0.36;
  const ky = S.cy + 4;
  g.ellipse(S.cx, ky + 3, kw + 4, kh + 3).fill({ color: 0x000000, alpha: 0.25 });
  g.poly([S.cx - kw * 0.82, ky - kh, S.cx + kw * 0.82, ky - kh, S.cx + kw, ky + kh, S.cx - kw, ky + kh]).fill(0x9c1c1c);
  g.poly([S.cx - kw * 0.74, ky - kh * 0.78, S.cx + kw * 0.74, ky - kh * 0.78, S.cx + kw * 0.9, ky + kh * 0.78, S.cx - kw * 0.9, ky + kh * 0.78]).stroke({ width: 3, color: 0xf2c14e });
  for (let i = -3; i <= 3; i++) {
    const dx = S.cx + i * kw * 0.24;
    g.poly([dx, ky - kh * 0.55, dx + kw * 0.09, ky, dx, ky + kh * 0.55, dx - kw * 0.09, ky]).fill(i % 2 ? 0x1a237e : 0xf2c14e);
    g.poly([dx, ky - kh * 0.25, dx + kw * 0.04, ky, dx, ky + kh * 0.25, dx - kw * 0.04, ky]).fill(0xfff3e0);
  }
  // ceviz ağacı (ön sol)
  const tx = L.orientation === 'vertical' ? W * 0.06 : W * 0.06;
  const ty = S.cy - S.ry * 1.2;
  g.poly([tx - 9, ty + 60, tx + 9, ty + 60, tx + 5, ty - 70, tx - 4, ty - 70]).fill(0x3b2418);
  g.moveTo(tx, ty - 40).lineTo(tx + 34, ty - 90).stroke({ width: 6, color: 0x3b2418 });
  const leaf = [0x1f3d22, 0x27492a, 0x2f5631, 0x1a331d];
  for (let i = 0; i < 18; i++) g.circle(tx - 20 + r() * 90, ty - 150 + r() * 100, 20 + r() * 18).fill(leaf[i % 4] as number);
  for (let i = 0; i < 10; i++) g.circle(tx - 10 + r() * 80, ty - 150 + r() * 60, 6 + r() * 6).fill({ color: 0xffc46b, alpha: 0.12 });
  // ampul direkleri
  const poleX = [W * 0.015, W * 0.985];
  for (const px of poleX) {
    g.rect(px - 3, hz - 120, 6, ty + 60 - (hz - 120)).fill(0x2a1a12);
  }
  return g;
}

/** Ampul telinin eğrisi (sarkık tel) */
function wireY(x0: number, y0: number, x1: number, y1: number, sag: number, t: number): { x: number; y: number } {
  return { x: x0 + (x1 - x0) * t, y: y0 + (y1 - y0) * t + Math.sin(Math.PI * t) * sag };
}

function drawWires(L: Layout, g: Graphics): { x0: number; y0: number; x1: number; y1: number; sag: number; flags: boolean }[] {
  const W = L.width;
  const hz = L.horizon;
  const wires = [
    { x0: W * 0.015, y0: hz - 118, x1: W * 0.985, y1: hz - 112, sag: L.orientation === 'vertical' ? 70 : 60, flags: false },
    { x0: W * 0.015, y0: hz - 100, x1: W * 0.985, y1: hz - 104, sag: L.orientation === 'vertical' ? 130 : 95, flags: true },
    { x0: -10, y0: hz - 210, x1: W * 0.6, y1: -10, sag: 40, flags: false },
  ];
  const colors = [0xe53935, 0xffd54f, 0x43a047, 0x1e88e5, 0xffffff, 0x8e24aa];
  for (const w of wires) {
    g.moveTo(w.x0, w.y0);
    for (let i = 1; i <= 30; i++) {
      const p = wireY(w.x0, w.y0, w.x1, w.y1, w.sag, i / 30);
      g.lineTo(p.x, p.y);
    }
    g.stroke({ width: 1.6, color: 0x1a1010 });
    if (w.flags) {
      const n = Math.round(W / 22);
      for (let i = 0; i < n; i++) {
        const a = wireY(w.x0, w.y0, w.x1, w.y1, w.sag, (i + 0.15) / n);
        const b = wireY(w.x0, w.y0, w.x1, w.y1, w.sag, (i + 0.85) / n);
        g.poly([a.x, a.y, b.x, b.y, (a.x + b.x) / 2, (a.y + b.y) / 2 + 16]).fill({ color: colors[i % colors.length] as number, alpha: 0.92 });
      }
    }
  }
  return wires;
}

export interface Background {
  container: Container;
  /** sahnenin önünde kalan katman (kenar karartma) */
  front: Container;
  update(now: number, animate: boolean): void;
  celebrate(): void;
}

export async function makeBackground(app: Application, L: Layout, common: CommonTextures, base = '/assets/sprites/halay/'): Promise<Background> {
  const container = new Container();
  const front = new Container();
  let tex: Texture | null = null;
  try {
    const head = await fetch(`${base}background.png`, { method: 'HEAD', cache: 'no-cache' });
    if (head.ok) tex = (await Assets.load(`${base}background.png`)) as Texture;
  } catch {
    tex = null;
  }
  const wireG = new Graphics();
  const wires = drawWires(L, wireG);
  if (!tex) {
    const root = new Container();
    root.addChild(drawBackground(L), wireG);
    tex = app.renderer.generateTexture({ target: root, frame: new Rectangle(0, 0, L.width, L.height), resolution: 1, antialias: true });
    root.destroy({ children: true });
  } else wireG.destroy();
  const bg = new Sprite(tex);
  bg.width = L.width;
  bg.height = L.height;
  container.addChild(bg);

  // ampuller: tel üzerinde; parıltı (additive) + çekirdek
  const glows: Sprite[] = [];
  const cores: Sprite[] = [];
  const warm = [0xffd27a, 0xffb347, 0xfff1c1, 0xff8a65, 0xffe082];
  const glowLayer = new Container();
  const coreLayer = new Container();
  for (const [wi, w] of wires.entries()) {
    const n = Math.round(L.width / (wi === 2 ? 46 : 34));
    for (let i = 1; i < n; i++) {
      const p = wireY(w.x0, w.y0, w.x1, w.y1, w.sag, i / n);
      if (p.x < -5 || p.x > L.width + 5 || p.y < -5) continue;
      const c = warm[(i + wi) % warm.length] as number;
      const gl = new Sprite(common.spark);
      gl.anchor.set(0.5);
      gl.position.set(p.x, p.y + 4);
      gl.tint = c;
      gl.scale.set(1.25);
      gl.blendMode = 'add';
      gl.alpha = 0.6;
      const co = new Sprite(common.dot);
      co.anchor.set(0.5);
      co.position.set(p.x, p.y + 4);
      co.tint = c;
      co.scale.set(0.8);
      glows.push(gl);
      cores.push(co);
      glowLayer.addChild(gl);
      coreLayer.addChild(co);
    }
  }
  container.addChild(glowLayer, coreLayer);

  // kenar karartma (sinematik vinyet) — küçük dokudan büyütülür (bellek dostu)
  const vg = new Graphics();
  const vw = 90;
  const vh = Math.round((90 * L.height) / L.width);
  for (let i = 0; i < 14; i++) {
    const t = i / 14;
    vg.rect(0, 0, vw, vh).stroke({ width: (1 - t) * 10 + 1, color: 0x0a0410, alpha: 0.05, alignment: 1 });
  }
  vg.rect(0, vh * 0.86, vw, vh * 0.14).fill({ color: 0x0a0410, alpha: 0.18 });
  const vt = app.renderer.generateTexture({ target: vg, frame: new Rectangle(0, 0, vw, vh), resolution: 1, antialias: true });
  vg.destroy();
  const vig = new Sprite(vt);
  vig.width = L.width;
  vig.height = L.height;
  front.addChild(vig);

  let celebrateUntil = 0;
  return {
    container,
    front,
    update(now, animate) {
      if (!animate) return;
      const party = now < celebrateUntil;
      for (let i = 0; i < glows.length; i++) {
        const gl = glows[i] as Sprite;
        let a: number;
        if (party) a = (Math.floor(now / 110) + i) % 3 === 0 ? 1 : 0.25;
        else a = 0.5 + 0.35 * Math.sin(now / 700 + i * 1.7) + 0.15 * Math.sin(now / 173 + i * 3.1);
        gl.alpha = a;
        (cores[i] as Sprite).alpha = 0.55 + a * 0.45;
      }
    },
    celebrate() {
      celebrateUntil = Date.now() + 6000;
    },
  };
}
