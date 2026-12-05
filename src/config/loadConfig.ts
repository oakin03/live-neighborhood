import { readFileSync, existsSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { AllConfig } from './types.js';
import { arr, bool, custom, int, num, oneOf, record, run, str, tuple, any, all, type Shape, type Check } from './schema.js';

export const PROJECT_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');

export class ConfigError extends Error {
  constructor(public readonly errors: string[]) {
    super(`Yapılandırma hatası (${errors.length}):\n  - ${errors.join('\n  - ')}`);
  }
}

const ascending = (field?: string): Check =>
  custom((v) => {
    if (!Array.isArray(v)) return null;
    const nums = v.map((x) => (field ? (x as Record<string, number>)[field] : x) as number);
    for (let i = 1; i < nums.length; i++) if (!((nums[i] as number) > (nums[i - 1] as number))) return `artan sırada olmalı`;
    return null;
  });

const reconnect: Shape = { initialDelayMs: int(100), maxDelayMs: int(100), factor: num(1, 10) };

const appSchema: Shape = {
  platforms: arr(oneOf('tiktok', 'youtube'), 0, 2),
  tiktokUsername: str(),
  host: str(false),
  port: int(1, 65535),
  logLevel: oneOf('debug', 'info', 'warn', 'error'),
  mock: {
    enabled: bool,
    autoGenerate: bool,
    maxMockUsers: int(1),
    rates: {
      joinPerSec: num(0),
      chatPerSec: num(0),
      likePerSec: num(0),
      likeBurstMax: int(1),
      giftPerSec: num(0),
      followPerSec: num(0),
      sharePerSec: num(0),
      viewersEverySec: num(0.1),
    },
    giftTierWeights: arr(num(0), 5, 5),
    giftStreakChance: num(0, 1),
  },
  server: {
    tickHz: int(1, 120),
    broadcastHz: int(1, 60),
    panelBroadcastHz: num(0.1, 30),
    eventDrainPerTick: int(1),
    maxQueue: int(100),
    stageRecomputeSeconds: num(0.1),
  },
  render: {
    width: int(320, 4096),
    height: int(320, 4096),
    fps: int(10, 60),
    maxVisibleCharacters: int(1, 500),
    particleBudget: int(0, 5000),
    quality: oneOf('low', 'medium', 'high'),
    orientation: oneOf('vertical', 'horizontal'),
    fontFamily: str(false),
    nickFontSize: int(8, 64),
    showAvatars: bool,
    avatarMinTier: int(1, 5),
    announceSeconds: num(1, 60),
  },
  audio: { musicVolume: num(0, 1), sfxVolume: num(0, 1), muted: bool },
  tiktok: {
    signApiKey: str(),
    enableExtendedGiftInfo: bool,
    processInitialData: bool,
    giftDedupeWindowMs: int(0),
    reconnect: { ...reconnect, offlineRetryMs: int(1000) },
  },
  youtube: {
    clientId: str(),
    clientSecret: str(),
    redirectPath: str(false),
    tokenFile: str(false),
    chatMode: oneOf('stream', 'poll'),
    streamListUrl: str(false),
    likePollSeconds: num(5),
    broadcastRetrySeconds: num(5),
    minPollIntervalMs: int(500),
    reconnect,
  },
  persistence: { driver: oneOf('auto', 'better-sqlite3', 'node:sqlite'), dbFile: str(false), flushSeconds: num(1) },
  panel: { allowMockWhenLive: bool, recentParticipants: int(1, 500) },
};

const economySchema: Shape = {
  likeBatchSize: int(1),
  pointsPerLikeBatch: num(0),
  joinPoints: num(0),
  followPoints: num(0),
  sharePoints: num(0),
  memberPoints: num(0),
  giftTiers: all(arr({ tier: int(1, 5), minUnits: num(0), pointsPerUnit: num(0) }, 5, 5), ascending('minUnits'), ascending('tier')),
  youtubeSuperChatTRYToUnits: num(0),
  currencyToTRY: record(num(0)),
  communityLikeGoals: all(arr(int(1), 1), ascending()),
  goalAfterLastMultiplier: num(1.01),
  likeRateWindowSeconds: int(1, 120),
  likeRainThresholdPerSec: num(0),
  likeRainReleasePerSec: num(0),
  leadRoleWindowMinutes: num(0.1),
  leadRoleMinPoints: num(0),
  leadRoleCheckSeconds: num(0.5),
  legendHighlightSeconds: num(1),
  rankBasis: oneOf('session', 'total'),
  ranks: all(
    arr({ id: str(false), name: str(false), min: num(0) }, 1),
    ascending('min'),
    custom((v) => ((v as { min: number }[])[0]?.min === 0 ? null : 'ilk rütbenin min değeri 0 olmalı')),
  ),
  autoJoinOn: arr(oneOf('like', 'gift', 'follow', 'share', 'member')),
  energy: { perLike: num(0, 1), idleSecondsBeforeDecay: num(0), decayPerSec: num(0), specialMoveSeconds: num(0) },
  stage: { recentActivitySeconds: num(1), maxSwapsPerRecompute: int(0) },
  share: { glowSeconds: num(0) },
  duel: {
    enabled: bool,
    intervalMinutes: num(0.1),
    durationSeconds: num(5),
    teamNames: tuple(str(false), str(false)),
    teamColors: tuple(str(false), str(false)),
    teamCommands: tuple(str(false), str(false)),
    winnerBadge: str(false),
  },
  heartMaster: { topN: int(0, 20), honorTourSeconds: num(0) },
  ctaRotateSeconds: num(1),
};

const voteSchema: Shape = {
  intervalMinutes: num(0.1),
  voteDurationSeconds: num(5),
  candidates: int(1, 9),
  selection: oneOf('weighted-random', 'random', 'round-robin'),
  allowLikeBoost: bool,
  likeVoteWeight: num(0),
  giftVoteWeightPerTier: arr(num(0), 6, 6),
  minVotesToSwitch: num(0),
  cooldownSameConcept: int(0),
  retryMinutesOnInsufficient: num(0.1),
  countdownSeconds: num(0),
  resultSeconds: num(0),
  minEnabledConcepts: int(2),
};

const moderationSchema: Shape = {
  nick: { maxLength: int(3, 64), ellipsis: str(), fallbackPrefix: str(false), fallbackDigits: int(1, 8), minVisibleChars: int(1) },
  bannedSubstrings: arr(str(false)),
  bannedWords: arr(str(false)),
  leetMap: record(str(false)),
  spam: {
    commandCooldownMs: int(0),
    duplicateWindowMs: int(0),
    maxChatPerUserPerMinute: int(1),
    globalMaxChatPerSecond: int(1),
  },
};

const conceptsSchema: Shape = {
  enabled: arr(str(false), 1),
  weights: record(num(0)),
  startWith: str(false),
  seasonal: record({ from: str(false), to: str(false) }),
  transition: { closeMs: int(0), holdMs: int(0), openMs: int(0) },
  options: record(any),
};

const hexColor = custom((v) => (typeof v === 'string' && /^#[0-9a-fA-F]{6}$/.test(v) ? null : '#rrggbb biçiminde renk olmalı'));

const cornerCheck: Check = (v, p, e) => {
  run({ x: num(0, 1), y: num(0, 1), color: hexColor }, v, p, e);
  const name = (v as Record<string, unknown> | null)?.name;
  if (v && typeof v === 'object' && name !== undefined) str()(name, `${p}.name`, e);
};

const mahalleSchema: Shape = {
  enabled: bool,
  name: str(false),
  levels: all(
    arr({ name: str(false), likes: int(0) }, 1, 50),
    ascending('likes'),
    custom((v) => ((v as { likes: number }[])[0]?.likes === 0 ? null : 'ilk seviyenin likes değeri 0 olmalı')),
  ),
  levelUpText: str(),
  corners: record(cornerCheck),
};

const TEXT_KEYS = [
  'waiting',
  'pause',
  'queue',
  'leadAnnounce',
  'legend',
  'duelStart',
  'duelWin',
  'duelDraw',
  'honor',
  'voteTitle',
  'voteGiftNotice',
  'transitionNext',
  'likeBar',
  'leadLabel',
  'giftLegendTitle',
];
const textsSchema: Shape = Object.fromEntries(TEXT_KEYS.map((k) => [k, str()]));

/** "env:NAME" biçimindeki değerleri ortam değişkeninden çözer (yoksa boş metin). */
export function resolveEnvRefs<T>(value: T, env: NodeJS.ProcessEnv = process.env): T {
  if (typeof value === 'string' && value.startsWith('env:')) return (env[value.slice(4)] ?? '') as T;
  if (Array.isArray(value)) return value.map((v) => resolveEnvRefs(v, env)) as T;
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) out[k] = resolveEnvRefs(v, env);
    return out as T;
  }
  return value;
}

function readJson(dir: string, name: string, errors: string[]): unknown {
  const file = join(dir, name);
  if (!existsSync(file)) {
    errors.push(`${name}: dosya bulunamadı (${file})`);
    return {};
  }
  try {
    return JSON.parse(readFileSync(file, 'utf8'));
  } catch (err) {
    errors.push(`${name}: JSON okunamadı — ${(err as Error).message}`);
    return {};
  }
}

export interface LoadOptions {
  dir?: string;
  env?: NodeJS.ProcessEnv;
  /** Komut satırından gelen ezmeler (ör. --mock) */
  overrides?: { mock?: boolean };
}

/** Tüm config/*.json dosyalarını okur, env referanslarını çözer ve doğrular. */
export function loadConfig(opts: LoadOptions = {}): AllConfig {
  const dir = opts.dir ?? join(PROJECT_ROOT, 'config');
  const errors: string[] = [];
  const raw = {
    app: readJson(dir, 'app.json', errors),
    economy: readJson(dir, 'economy.json', errors),
    vote: readJson(dir, 'vote.json', errors),
    moderation: readJson(dir, 'moderation.json', errors),
    concepts: readJson(dir, 'concepts.json', errors),
    texts: readJson(dir, 'texts.json', errors),
    mahalle: readJson(dir, 'mahalle.json', errors),
  };
  return validateConfig(resolveEnvRefs(raw, opts.env), errors, opts.overrides);
}

export function validateConfig(raw: Record<string, unknown>, errors: string[] = [], overrides?: LoadOptions['overrides']): AllConfig {
  run(appSchema, raw.app, 'app', errors);
  run(economySchema, raw.economy, 'economy', errors);
  run(voteSchema, raw.vote, 'vote', errors);
  run(moderationSchema, raw.moderation, 'moderation', errors);
  run(conceptsSchema, raw.concepts, 'concepts', errors);
  run(textsSchema, raw.texts, 'texts', errors);
  run(mahalleSchema, raw.mahalle, 'mahalle', errors);
  if (errors.length) throw new ConfigError(errors);

  const cfg = raw as unknown as AllConfig;
  if (overrides?.mock !== undefined) cfg.app.mock.enabled = overrides.mock;

  const revenue = (raw.economy as Record<string, unknown>).revenue;
  if (revenue !== undefined)
    run({ diamondPerCoin: num(0, 1), usdPerDiamond: num(0, 1), tryPerUsd: num(0), youtubeCreatorShare: num(0, 1) }, revenue, 'economy.revenue', errors);

  const allow = (raw.moderation as Record<string, unknown>).allowSubstrings;
  if (allow !== undefined) arr(str(false))(allow, 'moderation.allowSubstrings', errors);

  // Dosyalar arası tutarlılık
  if (!cfg.concepts.enabled.includes(cfg.concepts.startWith)) errors.push(`concepts.startWith: "${cfg.concepts.startWith}" enabled listesinde yok`);
  if (new Set(cfg.concepts.enabled).size !== cfg.concepts.enabled.length) errors.push('concepts.enabled: tekrar eden konsept var');
  if (new Set(cfg.economy.ranks.map((r) => r.id)).size !== cfg.economy.ranks.length) errors.push('economy.ranks: id değerleri benzersiz olmalı');
  if (cfg.economy.likeRainReleasePerSec > cfg.economy.likeRainThresholdPerSec)
    errors.push('economy.likeRainReleasePerSec, likeRainThresholdPerSec değerinden büyük olamaz');
  if (cfg.economy.duel.teamCommands[0].toLowerCase() === cfg.economy.duel.teamCommands[1].toLowerCase())
    errors.push('economy.duel.teamCommands: iki komut farklı olmalı');
  if (!cfg.app.mock.enabled && cfg.app.platforms.length === 0) errors.push('app.platforms: mock kapalıyken en az bir platform seçilmeli (tiktok / youtube)');
  if (errors.length) throw new ConfigError(errors);
  return cfg;
}

/** Canlı platform için eksik gizli bilgileri uyarı olarak döndürür (hata değil). */
export function configWarnings(cfg: AllConfig): string[] {
  const w: string[] = [];
  if (cfg.app.mock.enabled) return w;
  if (cfg.app.platforms.includes('tiktok') && !cfg.app.tiktokUsername) w.push('TIKTOK_USERNAME tanımlı değil (.env). TikTok adaptörü başlatılamayacak.');
  if (cfg.app.platforms.includes('youtube') && (!cfg.app.youtube.clientId || !cfg.app.youtube.clientSecret))
    w.push('YT_CLIENT_ID / YT_CLIENT_SECRET tanımlı değil (.env). YouTube adaptörü yetkilendirilemeyecek.');
  return w;
}
