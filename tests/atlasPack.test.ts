import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PNG } from 'pngjs';
import { afterEach, describe, expect, it } from 'vitest';
import { packDir, packFrames } from '../tools/atlas-pack.js';

/** Test fikstürü: w×h, içinde (bx,by,bw,bh) renkli dikdörtgen olan şeffaf PNG */
function framePng(w: number, h: number, color: [number, number, number], box = { x: 0, y: 0, w, h }): Buffer {
  const p = new PNG({ width: w, height: h });
  p.data.fill(0);
  for (let y = box.y; y < box.y + box.h; y++)
    for (let x = box.x; x < box.x + box.w; x++) {
      const i = (y * w + x) * 4;
      p.data[i] = color[0];
      p.data[i + 1] = color[1];
      p.data[i + 2] = color[2];
      p.data[i + 3] = 255;
    }
  return PNG.sync.write(p);
}

const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

describe('atlas-pack', () => {
  it('kareleri tek atlasa paketler, Pixi JSON üretir, pikselleri doğru yere kopyalar', () => {
    const d = mkdtempSync(join(tmpdir(), 'halay-atlas-'));
    dirs.push(d);
    mkdirSync(join(d, 'frames'));
    const colors: [number, number, number][] = [
      [255, 0, 0],
      [0, 255, 0],
      [0, 0, 255],
    ];
    // dans_0..2: 64×96 kare, ortasında 20×40 dolu alan (kırpılmalı)
    colors.forEach((c, i) => {
      writeFileSync(join(d, 'frames', `dans_${i}.png`), framePng(64, 96, c, { x: 22, y: 50, w: 20, h: 40 }));
    });
    writeFileSync(join(d, 'frames', 'tac.png'), framePng(30, 20, [255, 255, 0]));
    writeFileSync(join(d, 'frames', 'bos.png'), framePng(8, 8, [0, 0, 0], { x: 0, y: 0, w: 0, h: 0 }));
    writeFileSync(join(d, 'frames', 'anchors.json'), JSON.stringify({ tac: { x: 15, y: 10 } }));
    writeFileSync(join(d, 'frames', 'not.txt'), 'yoksay');

    const r = packDir(d);
    expect(r.count).toBe(5);
    const sheet = JSON.parse(readFileSync(join(d, 'atlas.json'), 'utf8'));
    expect(sheet.meta).toMatchObject({ image: 'atlas.png', format: 'RGBA8888', scale: 1 });
    expect(sheet.meta.size.w).toBeLessThanOrEqual(2048);
    expect(Object.keys(sheet.frames).sort()).toEqual(['bos', 'dans_0', 'dans_1', 'dans_2', 'tac']);
    expect(sheet.animations).toEqual({ dans: ['dans_0', 'dans_1', 'dans_2'] });
    const f = sheet.frames.dans_1;
    expect(f).toMatchObject({
      trimmed: true,
      rotated: false,
      spriteSourceSize: { x: 22, y: 50, w: 20, h: 40 },
      sourceSize: { w: 64, h: 96 },
      anchor: { x: 0.5, y: 1 },
    });
    expect(sheet.frames.tac.anchor).toEqual({ x: 0.5, y: 0.5 });
    expect(sheet.frames.tac.trimmed).toBe(false);

    // atlas piksellerini doğrula: dans_1 karesinin ortası yeşil, kareler çakışmıyor
    const atlas = PNG.sync.read(readFileSync(join(d, 'atlas.png')));
    expect(atlas.width).toBe(sheet.meta.size.w);
    const px = (x: number, y: number) => Array.from(atlas.data.subarray((y * atlas.width + x) * 4, (y * atlas.width + x) * 4 + 4));
    expect(px(f.frame.x + 10, f.frame.y + 20)).toEqual([0, 255, 0, 255]);
    const rects = Object.values(sheet.frames).map((v) => (v as { frame: { x: number; y: number; w: number; h: number } }).frame);
    for (let i = 0; i < rects.length; i++)
      for (let j = i + 1; j < rects.length; j++) {
        const a = rects[i]!;
        const b = rects[j]!;
        const overlap = a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
        expect(overlap).toBe(false);
      }
  });

  it('2048² sınırı aşılırsa açık hata', () => {
    const big = framePng(1500, 1500, [1, 2, 3]);
    expect(() =>
      packFrames(
        [
          { name: 'a', data: big },
          { name: 'b', data: big },
        ],
        { trim: false },
      ),
    ).toThrow(/sığmıyor/);
    expect(() => packFrames([])).toThrow(/kare yok/);
    const small = framePng(4, 4, [1, 1, 1]);
    expect(() =>
      packFrames([
        { name: 'a', data: small },
        { name: 'a', data: small },
      ]),
    ).toThrow(/Aynı adlı/);
    expect(() => packDir(join(tmpdir(), 'olmayan-klasor-xyz'))).toThrow(/Kare klasörü yok/);
  });

  it('trim kapalı ve özel orijin/padding', () => {
    const r = packFrames([{ name: 'x_0', data: framePng(10, 10, [9, 9, 9], { x: 2, y: 2, w: 3, h: 3 }) }], { trim: false, padding: 0, anchor: { x: 0, y: 0 } });
    expect(r.sheet.frames.x_0).toMatchObject({ frame: { x: 0, y: 0, w: 10, h: 10 }, trimmed: false, anchor: { x: 0, y: 0 } });
    expect(r.size).toEqual({ w: 64, h: 64 });
  });
});
