import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { arr, bool, int, num, oneOf, optional, record, run, str, type Shape } from './schema.js';

/**
 * Otomatik klip ayarları (`config/clips.json`, opsiyonel dosya — yoksa klipler KAPALI).
 * Belgeler: README → "Otomatik klipler", docs/mimari.md → Klipler.
 */

export type ClipType = 'bigGift' | 'giftBurst' | 'likeSpike' | 'levelUp' | 'monsterEvolve' | 'duelEnd' | 'promo';
export const CLIP_TYPES: readonly ClipType[] = ['bigGift', 'giftBurst', 'likeSpike', 'levelUp', 'monsterEvolve', 'duelEnd', 'promo'];

export interface ClipsConfig {
  enabled: boolean;
  capture: {
    /** obs: OBS Replay Buffer (obs-websocket) · sample: üretilmiş test videosu (geliştirme/deneme) · none: kayıt yok */
    source: 'obs' | 'sample' | 'none';
    /** OBS bağlıyken Replay Buffer kapalıysa açar */
    ensureReplayBuffer: boolean;
    /** Tetikten önceki saniye (kliple birlikte alınır) */
    preRollSec: number;
    /** Tetikten sonra beklenen saniye (sonra SaveReplayBuffer) */
    postRollSec: number;
    minDurationSec: number;
    maxDurationSec: number;
    /** Replay dosyasındaki ses parçası (0 = ilk parça; OBS'te Parça 1) */
    audioTrack: number;
    sampleWidth: number;
    sampleHeight: number;
  };
  output: {
    /** tiktok-growth-studio gelen kutusu (proje köküne göre göreli veya mutlak) */
    inboxDir: string;
    /** iş klasörü (küçük resimler, ara dosyalar) */
    workDir: string;
    width: number;
    height: number;
    fps: number;
    crf: number;
    preset: string;
    loudnessLufs: number;
    /** yatay kaynak: blur = bulanık arka plan + ortada görüntü, crop = ortadan kırp */
    horizontalMode: 'blur' | 'crop';
    titleSec: number;
    keepWorkFiles: boolean;
  };
  rules: { cooldownSec: number; dailyMax: number; countFailedInDailyMax: boolean };
  likeSpike: { enabled: boolean; multiplier: number; minPerSec: number; baselineMinutes: number; warmupSec: number; priority: number; title: string };
  bigGift: {
    enabled: boolean;
    minTier: number;
    /** jeton (TikTok coin) eşiği; tier'dan bağımsız olarak bu değer de tetikler (0 = kapalı) */
    minCoins: number;
    priority: number;
    /** {emoji} {gift} yer tutucuları */
    title: string;
    defaultEmoji: string;
    /** TikTok hediye adı → "🦁 Aslan" (emoji + Türkçe ad) */
    giftLabels: Record<string, string>;
  };
  giftBurst: { enabled: boolean; windowSec: number; minGifts: number; minCoins: number; priority: number; title: string };
  /** Genel efekt tetikleri (konsept kodu içe aktarılmaz; efekt adıyla eşleşir) */
  /** cooldownSec (ops.): aynı efekt için ayrıca beklenecek süre (ör. her turda gelen final kotayı doldurmasın) */
  events: { effect: string; type: ClipType; priority: number; title: string; cooldownSec?: number }[];
  duelEnd: { enabled: boolean; maxScoreGapRatio: number; minTotal: number; priority: number; title: string };
  likeGoal: { enabled: boolean; minGoalIndex: number; priority: number; title: string };
  manual: { priority: number; title: string };
  caption: { includeNicks: boolean; template: string; audioLicensed: boolean };
  obs: { autoFixClipAudio: boolean; checkEverySec: number };
}

const shape: Shape = {
  enabled: bool,
  capture: {
    source: oneOf('obs', 'sample', 'none'),
    ensureReplayBuffer: bool,
    preRollSec: num(0, 120),
    postRollSec: num(0, 60),
    minDurationSec: num(3, 60),
    maxDurationSec: num(5, 120),
    audioTrack: int(0, 5),
    sampleWidth: int(64, 4096),
    sampleHeight: int(64, 4096),
  },
  output: {
    inboxDir: str(false),
    workDir: str(false),
    width: int(144, 4096),
    height: int(144, 4096),
    fps: int(10, 60),
    crf: int(0, 51),
    preset: oneOf('ultrafast', 'superfast', 'veryfast', 'faster', 'fast', 'medium', 'slow'),
    loudnessLufs: num(-40, -5),
    horizontalMode: oneOf('blur', 'crop'),
    titleSec: num(0, 10),
    keepWorkFiles: bool,
  },
  rules: { cooldownSec: num(0, 3600), dailyMax: int(0, 500), countFailedInDailyMax: bool },
  likeSpike: {
    enabled: bool,
    multiplier: num(1, 100),
    minPerSec: num(0),
    baselineMinutes: num(1, 120),
    warmupSec: num(0, 3600),
    priority: int(0, 1000),
    title: str(false),
  },
  bigGift: {
    enabled: bool,
    minTier: int(1, 5),
    minCoins: num(0),
    priority: int(0, 1000),
    title: str(false),
    defaultEmoji: str(),
    giftLabels: record(str(false)),
  },
  giftBurst: { enabled: bool, windowSec: num(1, 600), minGifts: int(1), minCoins: num(0), priority: int(0, 1000), title: str(false) },
  events: arr({
    effect: str(false),
    type: oneOf(...CLIP_TYPES),
    priority: int(0, 1000),
    title: str(false),
    cooldownSec: optional(num(0, 86400)),
  }),
  duelEnd: { enabled: bool, maxScoreGapRatio: num(0, 1), minTotal: num(0), priority: int(0, 1000), title: str(false) },
  likeGoal: { enabled: bool, minGoalIndex: int(0), priority: int(0, 1000), title: str(false) },
  manual: { priority: int(0, 1000), title: str(false) },
  caption: { includeNicks: bool, template: str(false), audioLicensed: bool },
  obs: { autoFixClipAudio: bool, checkEverySec: num(5, 3600) },
};

export class ClipsConfigError extends Error {
  constructor(public readonly errors: string[]) {
    super(`config/clips.json hatası:\n  - ${errors.join('\n  - ')}`);
  }
}

/** Ham JSON → doğrulanmış ayar. Hatalar tek seferde, yol bilgisiyle. */
export function parseClipsConfig(raw: unknown): ClipsConfig {
  const errors: string[] = [];
  run(shape, raw, 'clips', errors);
  const c = raw as ClipsConfig;
  if (!errors.length) {
    if (c.capture.minDurationSec > c.capture.maxDurationSec) errors.push('clips.capture.minDurationSec: maxDurationSec değerinden büyük olamaz');
    if (c.output.width % 2 || c.output.height % 2) errors.push('clips.output.width/height: çift sayı olmalı (H.264)');
    if (c.giftBurst.minGifts <= 1 && c.giftBurst.minCoins <= 0) errors.push('clips.giftBurst: minGifts > 1 veya minCoins > 0 olmalı');
  }
  if (errors.length) throw new ClipsConfigError(errors);
  return c;
}

/** `config/clips.json` yoksa null (özellik kapalı). */
export function loadClipsConfig(root: string): ClipsConfig | null {
  const file = join(root, 'config', 'clips.json');
  if (!existsSync(file)) return null;
  let raw: unknown;
  try {
    raw = JSON.parse(readFileSync(file, 'utf8'));
  } catch (err) {
    throw new ClipsConfigError([`JSON okunamadı: ${(err as Error).message}`]);
  }
  return parseClipsConfig(raw);
}
