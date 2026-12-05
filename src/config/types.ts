import type { Platform, Tier } from '../types.js';
import type { Quality, Orientation } from '../shared/protocol.js';

export interface ReconnectConfig {
  initialDelayMs: number;
  maxDelayMs: number;
  factor: number;
}

export interface AppConfig {
  platforms: Exclude<Platform, 'mock'>[];
  tiktokUsername: string;
  host: string;
  port: number;
  logLevel: 'debug' | 'info' | 'warn' | 'error';
  mock: {
    enabled: boolean;
    autoGenerate: boolean;
    maxMockUsers: number;
    rates: {
      joinPerSec: number;
      chatPerSec: number;
      likePerSec: number;
      likeBurstMax: number;
      giftPerSec: number;
      followPerSec: number;
      sharePerSec: number;
      viewersEverySec: number;
    };
    giftTierWeights: number[];
    giftStreakChance: number;
  };
  server: {
    tickHz: number;
    broadcastHz: number;
    panelBroadcastHz: number;
    eventDrainPerTick: number;
    maxQueue: number;
    stageRecomputeSeconds: number;
  };
  render: {
    width: number;
    height: number;
    fps: number;
    maxVisibleCharacters: number;
    particleBudget: number;
    quality: Quality;
    orientation: Orientation;
    fontFamily: string;
    nickFontSize: number;
    showAvatars: boolean;
    avatarMinTier: number;
    announceSeconds: number;
  };
  audio: { musicVolume: number; sfxVolume: number; muted: boolean };
  tiktok: {
    signApiKey: string;
    enableExtendedGiftInfo: boolean;
    processInitialData: boolean;
    giftDedupeWindowMs: number;
    reconnect: ReconnectConfig & { offlineRetryMs: number };
  };
  youtube: {
    clientId: string;
    clientSecret: string;
    redirectPath: string;
    tokenFile: string;
    chatMode: 'stream' | 'poll';
    streamListUrl: string;
    likePollSeconds: number;
    broadcastRetrySeconds: number;
    minPollIntervalMs: number;
    reconnect: ReconnectConfig;
  };
  persistence: { driver: 'auto' | 'better-sqlite3' | 'node:sqlite'; dbFile: string; flushSeconds: number };
  panel: { allowMockWhenLive: boolean; recentParticipants: number };
}

export interface GiftTierDef {
  tier: Tier;
  minUnits: number;
  pointsPerUnit: number;
}

export interface RankDef {
  id: string;
  name: string;
  min: number;
}

export interface EconomyConfig {
  likeBatchSize: number;
  pointsPerLikeBatch: number;
  joinPoints: number;
  followPoints: number;
  sharePoints: number;
  memberPoints: number;
  giftTiers: GiftTierDef[];
  youtubeSuperChatTRYToUnits: number;
  currencyToTRY: Record<string, number>;
  communityLikeGoals: number[];
  goalAfterLastMultiplier: number;
  likeRateWindowSeconds: number;
  likeRainThresholdPerSec: number;
  likeRainReleasePerSec: number;
  leadRoleWindowMinutes: number;
  leadRoleMinPoints: number;
  leadRoleCheckSeconds: number;
  legendHighlightSeconds: number;
  rankBasis: 'session' | 'total';
  ranks: RankDef[];
  autoJoinOn: ('like' | 'gift' | 'follow' | 'share' | 'member')[];
  energy: { perLike: number; idleSecondsBeforeDecay: number; decayPerSec: number; specialMoveSeconds: number };
  stage: { recentActivitySeconds: number; maxSwapsPerRecompute: number };
  share: { glowSeconds: number };
  duel: {
    enabled: boolean;
    intervalMinutes: number;
    durationSeconds: number;
    teamNames: [string, string];
    teamColors: [string, string];
    teamCommands: [string, string];
    winnerBadge: string;
  };
  heartMaster: { topN: number; honorTourSeconds: number };
  ctaRotateSeconds: number;
  /** Komuta Merkezi kazanç TAHMİNİ oranları (opsiyonel; yoksa kazanç gösterilmez). */
  revenue?: RevenueConfig;
}

/**
 * Tahmini kazanç oranları. Gerçek ödeme platformun kesintilerine/kurlara göre değişir; arayüzde hep "tahmini" yazılır.
 *  TikTok/mock: birim = jeton → elmas = jeton × diamondPerCoin → $ = elmas × usdPerDiamond → ₺ = $ × tryPerUsd
 *  YouTube: birim ÷ economy.youtubeSuperChatTRYToUnits = brüt ₺ → × youtubeCreatorShare = net ₺
 */
export interface RevenueConfig {
  diamondPerCoin: number;
  usdPerDiamond: number;
  tryPerUsd: number;
  youtubeCreatorShare: number;
}

export interface VoteConfig {
  intervalMinutes: number;
  voteDurationSeconds: number;
  candidates: number;
  selection: 'weighted-random' | 'random' | 'round-robin';
  allowLikeBoost: boolean;
  likeVoteWeight: number;
  giftVoteWeightPerTier: number[];
  minVotesToSwitch: number;
  cooldownSameConcept: number;
  retryMinutesOnInsufficient: number;
  countdownSeconds: number;
  resultSeconds: number;
  minEnabledConcepts: number;
}

export interface ModerationConfig {
  nick: { maxLength: number; ellipsis: string; fallbackPrefix: string; fallbackDigits: number; minVisibleChars: number };
  bannedSubstrings: string[];
  bannedWords: string[];
  /**
   * Yasaklı alt dizgi içeren ama masum yaygın sözcükler (ör. "ışıkım" → "isikim" ⊃ "sikim").
   * Normalize metinden önce bunlar çıkarılır, sonra yasaklı kontrolü yapılır. Opsiyonel.
   */
  allowSubstrings?: string[];
  leetMap: Record<string, string>;
  spam: {
    commandCooldownMs: number;
    duplicateWindowMs: number;
    maxChatPerUserPerMinute: number;
    globalMaxChatPerSecond: number;
  };
}

export interface ConceptsConfig {
  enabled: string[];
  weights: Record<string, number>;
  startWith: string;
  /** { id: { from: 'MM-DD' | 'YYYY-MM-DD', to: ... } } */
  seasonal: Record<string, { from: string; to: string }>;
  transition: { closeMs: number; holdMs: number; openMs: number };
  options: Record<string, Record<string, unknown>>;
}

export type TextsConfig = Record<string, string>;

/** Mahalle: tüm konseptleri saran kalıcı dünya (config/mahalle.json). */
export interface MahalleConfig {
  enabled: boolean;
  name: string;
  /** Seviyeler: tüm yayınlar boyunca toplam topluluk beğenisi eşiği (artan, ilki 0) */
  levels: { name: string; likes: number }[];
  /** Seviye atlama duyurusu ({ad} = seviye adı, {seviye} = numara, {mahalle} = mahalle adı) */
  levelUpText: string;
  /** Konsept id → köşe (harita konumu 0..1). Ad boşsa konseptin cornerName / displayName'i kullanılır. */
  corners: Record<string, { name?: string; x: number; y: number; color: string }>;
}

export interface AllConfig {
  app: AppConfig;
  texts: TextsConfig;
  economy: EconomyConfig;
  vote: VoteConfig;
  moderation: ModerationConfig;
  concepts: ConceptsConfig;
  mahalle: MahalleConfig;
}
