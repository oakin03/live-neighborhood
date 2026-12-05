/**
 * Üçüncü taraf kaynakları `tools/audio/.cache/` içine indirir (yoksa). İndirmeden önce lisansı doğrular:
 *   - Freesound: ses sayfasındaki lisans bağlantısı `publicdomain/zero/1.0` (CC0) olmalı, aksi hâlde HATA.
 *   - Kenney: paket sayfası "CC0" demeli ve zip içindeki License.txt "Creative Commons Zero" içermeli.
 * İndirilen hiçbir dosya çalıştırılmaz; yalnızca ffmpeg ile ses olarak çözülür. Zip, kendi küçük okuyucumuzla açılır.
 */
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, normalize } from 'node:path';
import { inflateRawSync } from 'node:zlib';
import { FREESOUND, KENNEY, fsPage, fsPreview, kenneyPage, type FsSource, type KenneySource } from './sources.js';

export const CACHE = join(import.meta.dirname, '.cache');
const UA = { 'User-Agent': 'Mozilla/5.0 (asset-fetch)' };

export const fsFile = (s: FsSource): string => join(CACHE, 'freesound', `${s.id}.mp3`);
export const kenneyDir = (k: KenneySource | string): string => join(CACHE, 'kenney', typeof k === 'string' ? k : k.pack);

async function getText(url: string): Promise<string> {
  const r = await fetch(url, { headers: UA });
  if (!r.ok) throw new Error(`${url} → HTTP ${r.status}`);
  return r.text();
}
async function getBin(url: string, headers: Record<string, string> = {}): Promise<Buffer> {
  const r = await fetch(url, { headers: { ...UA, ...headers } });
  if (!r.ok) throw new Error(`${url} → HTTP ${r.status}`);
  return Buffer.from(await r.arrayBuffer());
}

/** Minimal zip okuyucu (yalnızca stored/deflate). Yol kaçışlarını (..) reddeder. */
function unzip(zip: Buffer, outDir: string): number {
  let eocd = -1;
  for (let i = zip.length - 22; i >= Math.max(0, zip.length - 65557); i--) {
    if (zip.readUInt32LE(i) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new Error('zip: EOCD yok');
  const count = zip.readUInt16LE(eocd + 10);
  let p = zip.readUInt32LE(eocd + 16);
  let n = 0;
  for (let e = 0; e < count; e++) {
    if (zip.readUInt32LE(p) !== 0x02014b50) throw new Error('zip: merkez dizin bozuk');
    const method = zip.readUInt16LE(p + 10);
    const csize = zip.readUInt32LE(p + 20);
    const nlen = zip.readUInt16LE(p + 28);
    const xlen = zip.readUInt16LE(p + 30);
    const clen = zip.readUInt16LE(p + 32);
    const lho = zip.readUInt32LE(p + 42);
    const name = zip.toString('utf8', p + 46, p + 46 + nlen);
    p += 46 + nlen + xlen + clen;
    if (name.endsWith('/')) continue;
    if (!/\.(ogg|txt)$/i.test(name)) continue; // sadece ses + lisans metni
    const dest = normalize(join(outDir, name));
    if (!dest.startsWith(normalize(outDir))) throw new Error(`zip: güvensiz yol ${name}`);
    const lnl = zip.readUInt16LE(lho + 26);
    const lxl = zip.readUInt16LE(lho + 28);
    const data = zip.subarray(lho + 30 + lnl + lxl, lho + 30 + lnl + lxl + csize);
    const out = method === 0 ? data : method === 8 ? inflateRawSync(data) : null;
    if (!out) continue;
    mkdirSync(dirname(dest), { recursive: true });
    writeFileSync(dest, out);
    n++;
  }
  return n;
}

async function fetchFreesound(s: FsSource): Promise<void> {
  const f = fsFile(s);
  if (existsSync(f) && statSync(f).size > 1000) return;
  const html = await getText(fsPage(s));
  const lic = /title="Go to the full license text" href="([^"]+)"/.exec(html)?.[1] ?? '';
  if (!lic.includes('publicdomain/zero/1.0')) throw new Error(`LİSANS RED: ${fsPage(s)} → ${lic || 'bulunamadı'} (yalnızca CC0 kabul)`);
  const bin = await getBin(fsPreview(s));
  mkdirSync(dirname(f), { recursive: true });
  writeFileSync(f, bin);
  console.log(`  ↓ freesound ${s.id} (${s.user}) CC0 ✓ ${(bin.length / 1024).toFixed(0)} KB`);
}

async function fetchKenney(k: KenneySource): Promise<void> {
  const dir = kenneyDir(k);
  if (existsSync(join(dir, 'License.txt'))) return;
  const page = await fetch(kenneyPage(k), { headers: UA });
  const html = await page.text();
  if (!html.includes('CC0')) throw new Error(`LİSANS RED: ${kenneyPage(k)} CC0 yazmıyor`);
  const cookie = (page.headers.getSetCookie?.() ?? []).map((c) => c.split(';')[0]).join('; ');
  const id = Buffer.from(`assets/${k.pack}`).toString('hex');
  const r = await fetch(`https://kenney.nl/download-link/${id}`, { headers: { ...UA, Referer: kenneyPage(k), Cookie: cookie } });
  const j = (await r.json()) as { url?: string };
  if (!j.url) throw new Error(`kenney ${k.pack}: indirme bağlantısı alınamadı`);
  const zip = await getBin(j.url, { Cookie: cookie });
  mkdirSync(dir, { recursive: true });
  const n = unzip(zip, dir);
  const licFile = join(dir, 'License.txt');
  const lic = existsSync(licFile) ? readFileSync(licFile, 'utf8') : '';
  if (!/Creative Commons Zero|CC0/i.test(lic)) throw new Error(`LİSANS RED: kenney ${k.pack} License.txt CC0 değil`);
  console.log(`  ↓ kenney ${k.pack} CC0 ✓ ${n} dosya`);
}

export async function fetchAll(): Promise<void> {
  mkdirSync(CACHE, { recursive: true });
  for (const s of FREESOUND) await fetchFreesound(s);
  for (const k of KENNEY) await fetchKenney(k);
}

if (process.argv[1] && import.meta.filename === normalize(process.argv[1])) {
  await fetchAll();
  console.log('kaynaklar hazır:', CACHE);
}
