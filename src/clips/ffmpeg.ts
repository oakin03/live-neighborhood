import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';

/**
 * ffmpeg komut kurucuları (saf, test edilebilir) + çalıştırıcı. İkili dosya: `ffmpeg-static` (node_modules),
 * yoksa PATH'teki `ffmpeg`. ffprobe gerekmez: bilgi `ffmpeg -i` çıktısından okunur.
 */

export function ffmpegPath(): string | null {
  try {
    const p = createRequire(import.meta.url)('ffmpeg-static') as string | null;
    if (p && existsSync(p)) return p;
  } catch {
    /* paket yok */
  }
  return process.env.FFMPEG_PATH || 'ffmpeg';
}

export interface ProcessOptions {
  input: string;
  output: string;
  /** girişin SONUNDAN alınacak saniye (Replay Buffer dosyası kaydet anında biter) */
  durationSec: number;
  /** ya da baştan başlangıç (yeniden işleme) — verilirse sseof yerine kullanılır */
  startSec?: number;
  title?: string | null;
  titleSec: number;
  width: number;
  height: number;
  fps: number;
  crf: number;
  preset: string;
  loudnessLufs: number;
  horizontalMode: 'blur' | 'crop';
  /** kaynak boyutu (bilinmiyorsa dikey varsayılır) */
  srcWidth?: number;
  srcHeight?: number;
  hasAudio: boolean;
  audioTrack: number;
}

/** 9:16 çıkış için video filtresi. Dikey kaynak → ölçekle + kenar; yatay → bulanık arka plan veya orta kırpma. */
export function videoFilter(o: Pick<ProcessOptions, 'width' | 'height' | 'fps' | 'horizontalMode' | 'srcWidth' | 'srcHeight'>): string {
  const { width: W, height: H } = o;
  const ar = o.srcWidth && o.srcHeight ? o.srcWidth / o.srcHeight : W / H;
  const target = W / H;
  if (ar <= target * 1.15) {
    // dikey (veya yakın): sığdır, gerekirse siyah kenar
    return `[0:v]scale=${W}:${H}:force_original_aspect_ratio=decrease:flags=lanczos,pad=${W}:${H}:(ow-iw)/2:(oh-ih)/2:black,setsar=1,fps=${o.fps}[base]`;
  }
  if (o.horizontalMode === 'crop') {
    return `[0:v]scale=-2:${H}:flags=lanczos,crop=${W}:${H},setsar=1,fps=${o.fps}[base]`;
  }
  return (
    `[0:v]split=2[bgsrc][fgsrc];` +
    `[bgsrc]scale=${W}:${H}:force_original_aspect_ratio=increase,crop=${W}:${H},boxblur=24:2,eq=brightness=-0.08[bg];` +
    `[fgsrc]scale=${W}:-2:flags=lanczos[fg];` +
    `[bg][fg]overlay=(W-w)/2:(H-h)/2,setsar=1,fps=${o.fps}[base]`
  );
}

/** Klip işleme argümanları: kırp → 9:16 → başlık PNG (ilk titleSec) → loudnorm → H.264/AAC + faststart. */
export function buildClipArgs(o: ProcessOptions): string[] {
  const args = ['-hide_banner', '-y', '-loglevel', 'error'];
  if (o.startSec !== undefined) args.push('-ss', o.startSec.toFixed(2));
  else args.push('-sseof', `-${o.durationSec.toFixed(2)}`);
  args.push('-i', o.input);
  const withTitle = !!o.title && o.titleSec > 0;
  if (withTitle) args.push('-loop', '1', '-t', o.titleSec.toFixed(2), '-i', o.title as string);
  if (!o.hasAudio) args.push('-f', 'lavfi', '-t', o.durationSec.toFixed(2), '-i', 'anullsrc=channel_layout=stereo:sample_rate=48000');
  const parts = [videoFilter(o)];
  if (withTitle) {
    const fadeAt = Math.max(0, o.titleSec - 0.4);
    parts.push(`[1:v]format=rgba,fade=t=in:st=0:d=0.25:alpha=1,fade=t=out:st=${fadeAt.toFixed(2)}:d=0.4:alpha=1[ttl]`);
    parts.push(`[base][ttl]overlay=(W-w)/2:H*0.12:eof_action=pass:enable='lt(t,${o.titleSec.toFixed(2)})',format=yuv420p[v]`);
  } else {
    parts.push('[base]format=yuv420p[v]');
  }
  const aIn = o.hasAudio ? `[0:a:${o.audioTrack}]` : `[${withTitle ? 2 : 1}:a]`;
  parts.push(`${aIn}aresample=48000,loudnorm=I=${o.loudnessLufs}:TP=-1.5:LRA=11[a]`);
  args.push('-filter_complex', parts.join(';'), '-map', '[v]', '-map', '[a]');
  args.push(
    '-t',
    o.durationSec.toFixed(2),
    '-c:v',
    'libx264',
    '-preset',
    o.preset,
    '-crf',
    String(o.crf),
    '-profile:v',
    'high',
    '-pix_fmt',
    'yuv420p',
    '-r',
    String(o.fps),
    '-c:a',
    'aac',
    '-b:a',
    '160k',
    '-ar',
    '48000',
    '-ac',
    '2',
    '-movflags',
    '+faststart',
    '-f',
    'mp4',
    o.output,
  );
  return args;
}

/** Küçük resim (JPEG, 270 px genişlik). */
export function buildThumbArgs(input: string, output: string, atSec: number): string[] {
  return ['-hide_banner', '-y', '-loglevel', 'error', '-ss', atSec.toFixed(2), '-i', input, '-frames:v', '1', '-vf', 'scale=270:-2', '-q:v', '4', output];
}

/** Deneme "replay" videosu: test deseni + ton (oyun sesi yerine), dikey. */
export function buildSampleArgs(output: string, sec: number, w: number, h: number): string[] {
  return [
    '-hide_banner',
    '-y',
    '-loglevel',
    'error',
    '-f',
    'lavfi',
    '-i',
    `testsrc2=size=${w}x${h}:rate=30:duration=${sec}`,
    '-f',
    'lavfi',
    '-i',
    `sine=frequency=330:sample_rate=48000:duration=${sec},volume=0.3`,
    '-c:v',
    'libx264',
    '-preset',
    'ultrafast',
    '-pix_fmt',
    'yuv420p',
    '-c:a',
    'aac',
    '-shortest',
    output,
  ];
}

export interface RunResult {
  code: number;
  stderr: string;
}

export function runFfmpeg(args: string[], bin = ffmpegPath(), timeoutMs = 180_000): Promise<RunResult> {
  return new Promise((resolve) => {
    if (!bin) return resolve({ code: -1, stderr: 'ffmpeg bulunamadı' });
    const p = spawn(bin, args, { windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'] });
    let stderr = '';
    p.stderr.on('data', (d) => {
      if (stderr.length < 20_000) stderr += String(d);
    });
    const t = setTimeout(() => p.kill('SIGKILL'), timeoutMs);
    p.on('error', (err) => {
      clearTimeout(t);
      resolve({ code: -1, stderr: err.message });
    });
    p.on('close', (code) => {
      clearTimeout(t);
      resolve({ code: code ?? -1, stderr });
    });
  });
}

export interface ProbeInfo {
  durationSec: number | null;
  width: number | null;
  height: number | null;
  audioStreams: number;
  videoCodec: string | null;
  audioCodec: string | null;
}

/** `ffmpeg -i` stderr çıktısını çözümler (ffprobe gerekmez). */
export function parseProbe(stderr: string): ProbeInfo {
  const d = /Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/.exec(stderr);
  const v = /Stream #\d+:\d+[^:]*: Video: (\w+)[^\n]*?, (\d{2,5})x(\d{2,5})/.exec(stderr);
  const audios = [...stderr.matchAll(/Stream #\d+:\d+[^:]*: Audio: (\w+)/g)];
  return {
    durationSec: d ? Number(d[1]) * 3600 + Number(d[2]) * 60 + Number(d[3]) : null,
    width: v ? Number(v[2]) : null,
    height: v ? Number(v[3]) : null,
    audioStreams: audios.length,
    videoCodec: v ? (v[1] as string) : null,
    audioCodec: audios[0] ? (audios[0][1] as string) : null,
  };
}

export async function probe(file: string, bin = ffmpegPath()): Promise<ProbeInfo> {
  const r = await runFfmpeg(['-hide_banner', '-i', file], bin, 30_000);
  return parseProbe(r.stderr);
}
