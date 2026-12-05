/**
 * Sprite karelerini tek atlasa paketler (şartname §10: konsept başına tek atlas, en fazla 2048×2048).
 *
 *   npm run atlas-pack -- halay            → assets/sprites/halay/frames/*.png → assets/sprites/halay/atlas.png + atlas.json
 *   npm run atlas-pack -- --all            → assets/sprites/ altındaki tüm konseptler
 *   seçenekler: --padding 2  --no-trim  --max 2048  --anchor 0.5,1
 *
 * Çıktı Pixi v8 Spritesheet JSON biçimidir (frames + animations + meta). Kare adı = dosya adı (uzantısız).
 * `ad_0.png, ad_1.png …` gibi sonu `_<sayı>` olan kareler `animations.ad` listesine sıralı eklenir.
 * Orijin: varsayılan `--anchor` (0.5,1 = ayak ortası). Kareye özel orijin için `frames/anchors.json`:
 *   { "dancer_0_el_0": { "x": 34, "y": 114 } }   (piksel, kırpılmamış kare koordinatı)
 * Şeffaf kenarlar kırpılır (trim); Pixi `spriteSourceSize`/`sourceSize` ile orijinal boyutu korur.
 */
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { PNG } from 'pngjs';
import { PROJECT_ROOT } from '../src/config/loadConfig.js';

export interface PackOptions {
  padding?: number;
  trim?: boolean;
  maxSize?: number;
  anchor?: { x: number; y: number };
}

interface Frame {
  name: string;
  png: PNG;
  /** kırpılmış bölge (kaynak koordinatı) */
  sx: number;
  sy: number;
  w: number;
  h: number;
  x: number;
  y: number;
}

export interface PixiSheet {
  frames: Record<
    string,
    {
      frame: { x: number; y: number; w: number; h: number };
      rotated: false;
      trimmed: boolean;
      spriteSourceSize: { x: number; y: number; w: number; h: number };
      sourceSize: { w: number; h: number };
      anchor: { x: number; y: number };
    }
  >;
  animations: Record<string, string[]>;
  meta: { app: string; version: string; image: string; format: 'RGBA8888'; size: { w: number; h: number }; scale: 1 };
}

function trimBounds(png: PNG): { x: number; y: number; w: number; h: number } {
  const { width, height, data } = png;
  let minX = width;
  let minY = height;
  let maxX = -1;
  let maxY = -1;
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      if ((data[(y * width + x) * 4 + 3] as number) === 0) continue;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
  if (maxX < 0) return { x: 0, y: 0, w: 1, h: 1 }; // tamamen şeffaf: 1×1 bırak
  return { x: minX, y: minY, w: maxX - minX + 1, h: maxY - minY + 1 };
}

/** Raf (shelf) paketleme: yüksekliğe göre sıralı. Sığarsa true, konumlar frame.x/y'ye yazılır. */
function shelfPack(frames: Frame[], W: number, H: number, pad: number): boolean {
  let x = pad;
  let y = pad;
  let shelf = 0;
  for (const f of frames) {
    if (f.w + 2 * pad > W) return false;
    if (x + f.w + pad > W) {
      x = pad;
      y += shelf + pad;
      shelf = 0;
    }
    if (y + f.h + pad > H) return false;
    f.x = x;
    f.y = y;
    x += f.w + pad;
    shelf = Math.max(shelf, f.h);
  }
  return true;
}

const natural = (a: string, b: string) => a.localeCompare(b, 'en', { numeric: true });

/** Bir kare klasörünü paketler; atlas PNG tamponu ve Pixi JSON döndürür. */
export function packFrames(
  files: { name: string; data: Buffer }[],
  opts: PackOptions = {},
  anchors: Record<string, { x: number; y: number }> = {},
  imageName = 'atlas.png',
) {
  const pad = opts.padding ?? 2;
  const max = opts.maxSize ?? 2048;
  const trim = opts.trim ?? true;
  const anchor = opts.anchor ?? { x: 0.5, y: 1 };
  if (files.length === 0) throw new Error('Paketlenecek kare yok');
  const frames: Frame[] = files.map(({ name, data }) => {
    const png = PNG.sync.read(data);
    const b = trim ? trimBounds(png) : { x: 0, y: 0, w: png.width, h: png.height };
    return { name, png, sx: b.x, sy: b.y, w: b.w, h: b.h, x: 0, y: 0 };
  });
  const names = new Set<string>();
  for (const f of frames) {
    if (names.has(f.name)) throw new Error(`Aynı adlı kare: ${f.name}`);
    names.add(f.name);
  }
  frames.sort((a, b) => b.h - a.h || b.w - a.w || natural(a.name, b.name));

  // En küçük 2'nin kuvveti boyutu bul (önce genişlik, sonra yükseklik büyür)
  let W = 64;
  let H = 64;
  while (!shelfPack(frames, W, H, pad)) {
    if (W <= H) W *= 2;
    else H *= 2;
    if (W > max || H > max) {
      const area = frames.reduce((s, f) => s + (f.w + pad) * (f.h + pad), 0);
      throw new Error(`Kareler ${max}×${max} atlasa sığmıyor (toplam alan ≈ ${Math.round(Math.sqrt(area))}² px). Kareleri küçültün veya azaltın.`);
    }
  }

  const out = new PNG({ width: W, height: H });
  out.data.fill(0);
  const sheet: PixiSheet = {
    frames: {},
    animations: {},
    meta: { app: 'live-neighborhood/tools/atlas-pack.ts', version: '1', image: imageName, format: 'RGBA8888', size: { w: W, h: H }, scale: 1 },
  };
  for (const f of [...frames].sort((a, b) => natural(a.name, b.name))) {
    PNG.bitblt(f.png, out, f.sx, f.sy, f.w, f.h, f.x, f.y);
    const srcW = f.png.width;
    const srcH = f.png.height;
    const a = anchors[f.name];
    sheet.frames[f.name] = {
      frame: { x: f.x, y: f.y, w: f.w, h: f.h },
      rotated: false,
      trimmed: f.w !== srcW || f.h !== srcH,
      spriteSourceSize: { x: f.sx, y: f.sy, w: f.w, h: f.h },
      sourceSize: { w: srcW, h: srcH },
      anchor: a ? { x: round4(a.x / srcW), y: round4(a.y / srcH) } : anchor,
    };
    const m = /^(.*)_(\d+)$/.exec(f.name);
    if (m) (sheet.animations[m[1] as string] ??= []).push(f.name);
  }
  for (const list of Object.values(sheet.animations)) list.sort(natural);
  return { png: PNG.sync.write(out), sheet, size: { w: W, h: H }, count: frames.length };
}

const round4 = (n: number) => Math.round(n * 1e4) / 1e4;

/** `<dir>/frames/*.png` → `<dir>/atlas.png` + `<dir>/atlas.json` */
export function packDir(dir: string, opts: PackOptions = {}) {
  const framesDir = join(dir, 'frames');
  if (!existsSync(framesDir)) throw new Error(`Kare klasörü yok: ${framesDir}`);
  const files = readdirSync(framesDir)
    .filter((f) => f.toLowerCase().endsWith('.png'))
    .sort(natural)
    .map((f) => ({ name: basename(f, '.png').replace(/\.PNG$/i, ''), data: readFileSync(join(framesDir, f)) }));
  const anchorsFile = join(framesDir, 'anchors.json');
  const anchors = existsSync(anchorsFile) ? (JSON.parse(readFileSync(anchorsFile, 'utf8')) as Record<string, { x: number; y: number }>) : {};
  const r = packFrames(files, opts, anchors);
  writeFileSync(join(dir, 'atlas.png'), r.png);
  writeFileSync(join(dir, 'atlas.json'), `${JSON.stringify(r.sheet, null, 1)}\n`);
  return r;
}

function parseCli(argv: string[]) {
  const opts: PackOptions = {};
  const targets: string[] = [];
  let all = false;
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i] as string;
    if (k === '--padding') opts.padding = Number(argv[++i]);
    else if (k === '--max') opts.maxSize = Number(argv[++i]);
    else if (k === '--no-trim') opts.trim = false;
    else if (k === '--anchor') {
      const [x, y] = String(argv[++i]).split(',').map(Number);
      opts.anchor = { x: x ?? 0.5, y: y ?? 1 };
    } else if (k === '--all') all = true;
    else targets.push(k);
  }
  return { opts, targets, all };
}

const isMain = process.argv[1] && /atlas-pack\.ts$/.test(process.argv[1].replaceAll('\\', '/'));
if (isMain) {
  const { opts, targets, all } = parseCli(process.argv.slice(2));
  const root = join(PROJECT_ROOT, 'assets', 'sprites');
  const ids = all ? readdirSync(root).filter((d) => statSync(join(root, d)).isDirectory() && existsSync(join(root, d, 'frames'))) : targets;
  if (ids.length === 0) {
    console.error('Kullanım: npm run atlas-pack -- <konsept> | --all   (kareler: assets/sprites/<konsept>/frames/*.png)');
    process.exit(1);
  }
  let failed = false;
  for (const id of ids) {
    try {
      const r = packDir(join(root, id), opts);
      console.log(`${id}: ${r.count} kare → atlas.png ${r.size.w}×${r.size.h}, atlas.json (${Object.keys(r.sheet.animations).length} animasyon)`);
    } catch (err) {
      failed = true;
      console.error(`${id}: ${(err as Error).message}`);
    }
  }
  process.exitCode = failed ? 1 : 0;
}
