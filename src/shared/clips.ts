/** /api/clips yanıt tipleri (sunucu: src/clips/index.ts · tarayıcı: Komuta Merkezi + operatör paneli). */

export type ClipTypeView = 'bigGift' | 'giftBurst' | 'likeSpike' | 'levelUp' | 'monsterEvolve' | 'duelEnd' | 'promo';
export type ClipStatusView = 'pending' | 'saving' | 'processing' | 'ready' | 'failed' | 'no_obs' | 'deleted';

export interface ClipItem {
  id: string;
  ts: number;
  type: ClipTypeView;
  corner: string;
  title: string;
  status: ClipStatusView;
  durationSec: number | null;
  error: string | null;
  hasVideo: boolean;
  hasThumb: boolean;
  canReprocess: boolean;
  highlights: string[];
}

export interface ClipsStatusView {
  enabled: boolean;
  source: 'obs' | 'sample' | 'none';
  ffmpeg: boolean;
  inbox: string;
  obs: {
    connected: boolean;
    replayBuffer: 'on' | 'off' | 'unavailable' | null;
    audio: {
      ok: boolean;
      mode: string;
      recordTracks: number[];
      warnings: string[];
      replayBufferSec: number | null;
      mics: { name: string; captured: boolean }[];
    } | null;
    micWarning: boolean;
    lastError: string | null;
  };
  triggers: {
    pending: { type: ClipTypeView; title: string; saveInSec: number; hits: number } | null;
    cooldownLeftSec: number;
    today: number;
    dailyMax: number;
    likeBaseline: number;
    likeRate: number;
    skipped: number;
  };
  processing: string | null;
  queue: number;
}

export interface ClipsThresholds {
  cooldownSec: number;
  dailyMax: number;
  preRollSec: number;
  postRollSec: number;
  durationSec: number[];
  likeSpike: { multiplier: number; minPerSec: number; baselineMinutes: number } | null;
  bigGift: { minTier: number; minCoins: number } | null;
  giftBurst: { minGifts: number; minCoins: number; windowSec: number } | null;
  duelEnd: { maxScoreGapRatio: number; minTotal: number } | null;
  likeGoal: { minGoalIndex: number } | null;
  events: string[];
  includeNicks: boolean;
}

export interface ClipsResponse {
  status: ClipsStatusView;
  thresholds: ClipsThresholds;
  clips: ClipItem[];
}

export const CLIP_TYPE_LABEL: Record<ClipTypeView, string> = {
  bigGift: 'Büyük hediye',
  giftBurst: 'Hediye yağmuru',
  likeSpike: 'Beğeni',
  levelUp: 'Seviye',
  monsterEvolve: 'Canavar evrimi',
  duelEnd: 'Düello',
  promo: 'El ile',
};

export const CLIP_STATUS_LABEL: Record<ClipStatusView, string> = {
  pending: 'Bekliyor',
  saving: 'Kaydediliyor',
  processing: 'İşleniyor',
  ready: 'Hazır',
  failed: 'Hata',
  no_obs: 'OBS yok',
  deleted: 'Silindi',
};
