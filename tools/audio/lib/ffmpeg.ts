/**
 * ffmpeg-static sarmalayıcı: çözme (→ Float32), WAV yazma, Ogg Vorbis kodlama, rubberband perde kaydırma, ebur128 ölçümü.
 * npm'in install-script engeli yüzünden ikili dosya yoksa: `node node_modules/ffmpeg-static/install.js`.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import ffmpegStatic from 'ffmpeg-static';

export const SR = 48000;

export function ffmpegBin(): string {
  const p = (ffmpegStatic as unknown as string | null) ?? '';
  if (!p || !existsSync(p)) {
    throw new Error('ffmpeg ikilisi bulunamadı. Çalıştırın: node node_modules/ffmpeg-static/install.js');
  }
  return p;
}

export function ffmpeg(args: string[], input?: Buffer): Buffer {
  const r = spawnSync(ffmpegBin(), ['-hide_banner', '-nostdin', '-loglevel', 'error', ...args], {
    input,
    maxBuffer: 1024 * 1024 * 1024,
  });
  if (r.status !== 0) throw new Error(`ffmpeg hata (${args.join(' ')}): ${r.stderr?.toString().slice(0, 800)}`);
  return r.stdout;
}

/** stderr çıktısı gereken komutlar (ebur128/astats ölçümleri) */
export function ffmpegStderr(args: string[]): string {
  const r = spawnSync(ffmpegBin(), ['-hide_banner', '-nostdin', ...args], { maxBuffer: 256 * 1024 * 1024 });
  return r.stderr?.toString() ?? '';
}

export type Stereo = [Float32Array, Float32Array];

function deinterleave(buf: Buffer, channels: number): Float32Array[] {
  const all = new Float32Array(buf.buffer, buf.byteOffset, Math.floor(buf.byteLength / 4));
  const n = Math.floor(all.length / channels);
  const out: Float32Array[] = [];
  for (let c = 0; c < channels; c++) {
    const ch = new Float32Array(n);
    for (let i = 0; i < n; i++) ch[i] = all[i * channels + c] as number;
    out.push(ch);
  }
  return out;
}

/** Dosyayı 48 kHz float olarak çözer; isteğe bağlı ffmpeg süzgeç zinciri (-af). */
export function decode(file: string, channels: 1 | 2, af?: string): Float32Array[] {
  const args = ['-i', file];
  if (af) args.push('-af', af);
  args.push('-ac', String(channels), '-ar', String(SR), '-f', 'f32le', '-');
  const buf = Buffer.from(ffmpeg(args));
  return deinterleave(buf, channels);
}

/** Float kanalları ffmpeg süzgecinden geçirir (ör. rubberband perde kaydırma). */
export function filter(chs: Float32Array[], af: string): Float32Array[] {
  const n = chs[0]?.length ?? 0;
  const c = chs.length;
  const inter = new Float32Array(n * c);
  for (let i = 0; i < n; i++) for (let k = 0; k < c; k++) inter[i * c + k] = (chs[k] as Float32Array)[i] as number;
  const out = ffmpeg(
    ['-f', 'f32le', '-ar', String(SR), '-ac', String(c), '-i', '-', '-af', af, '-ar', String(SR), '-ac', String(c), '-f', 'f32le', '-'],
    Buffer.from(inter.buffer),
  );
  return deinterleave(Buffer.from(out), c);
}

export function wavBuffer(chs: Float32Array[]): Buffer {
  const c = chs.length;
  const n = chs[0]?.length ?? 0;
  const data = Buffer.alloc(n * c * 4);
  for (let i = 0; i < n; i++) for (let k = 0; k < c; k++) data.writeFloatLE((chs[k] as Float32Array)[i] as number, (i * c + k) * 4);
  const h = Buffer.alloc(44);
  h.write('RIFF', 0);
  h.writeUInt32LE(36 + data.length, 4);
  h.write('WAVE', 8);
  h.write('fmt ', 12);
  h.writeUInt32LE(16, 16);
  h.writeUInt16LE(3, 20); // IEEE float
  h.writeUInt16LE(c, 22);
  h.writeUInt32LE(SR, 24);
  h.writeUInt32LE(SR * c * 4, 28);
  h.writeUInt16LE(c * 4, 32);
  h.writeUInt16LE(32, 34);
  h.write('data', 36);
  h.writeUInt32LE(data.length, 40);
  return Buffer.concat([h, data]);
}

/** Ogg Vorbis (q: 0..10). Vorbis granül konumları sayesinde döngü uzunluğu örnek-kesin korunur. */
export function encodeOgg(chs: Float32Array[], out: string, q = 3): void {
  mkdirSync(dirname(out), { recursive: true });
  ffmpeg(['-y', '-f', 'wav', '-i', '-', '-map_metadata', '-1', '-c:a', 'libvorbis', '-q:a', String(q), out], wavBuffer(chs));
}

export function writeWav(chs: Float32Array[], out: string): void {
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, wavBuffer(chs));
}

/** ffmpeg ebur128 ile entegre ses yüksekliği (LUFS) ve gerçek tepe (dBTP). Kısa (<0.4 sn) dosyada I güvenilmez. */
export function measure(file: string): { lufs: number; tp: number } {
  const s = ffmpegStderr(['-i', file, '-af', 'ebur128=peak=true', '-f', 'null', '-']);
  const sum = s.slice(s.lastIndexOf('Summary:'));
  const lufs = Number(/I:\s+(-?[\d.]+|-inf)\s+LUFS/.exec(sum)?.[1] ?? Number.NaN);
  const tp = Number(/Peak:\s+(-?[\d.]+|-inf)\s+dBFS/.exec(sum)?.[1] ?? Number.NaN);
  return { lufs, tp };
}
