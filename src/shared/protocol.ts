/**
 * Sunucu <-> tarayıcı (overlay / panel) WebSocket protokolü.
 * Bu dosya hem Node hem tarayıcı tarafından içe aktarılır: Node/DOM API'si kullanmaz.
 */

export type Quality = 'low' | 'medium' | 'high';
export type Orientation = 'vertical' | 'horizontal';

export interface StageChar {
  /** oyuncu anahtarı */
  k: string;
  /** görünen nick */
  n: string;
  /** platform: t=tiktok y=youtube m=mock */
  p: 't' | 'y' | 'm';
  /** rütbe görünen adı */
  r: string;
  /** rütbe sırası (0 = en düşük) */
  ri: number;
  /** kişisel enerji 0..1 */
  e: number;
  /** takipçi kurdelesi */
  f: boolean;
  /** özel figür (enerji dolu) */
  s: boolean;
  /** düello takımı */
  t: 0 | 1 | null;
  /** rozet sayısı */
  b: number;
  /** avatar URL (sadece izin verilen durumlarda) */
  a?: string;
}

export interface LikeView {
  total: number;
  goal: number;
  prevGoal: number;
  goalIndex: number;
  remaining: number;
  rate: number;
  rain: boolean;
}

export interface VoteCandidateView {
  id: string;
  name: string;
  chat: number;
  like: number;
  gift: number;
  total: number;
}

export type VotePhase = 'disabled' | 'idle' | 'voting' | 'result';

export interface VoteView {
  phase: VotePhase;
  candidates: VoteCandidateView[];
  endsAt: number;
  countdown: boolean;
  winner: string | null;
  message: string | null;
  giftNotice: boolean;
}

export interface DuelView {
  phase: 'running' | 'result';
  names: [string, string];
  colors: [string, string];
  scores: [number, number];
  members: [number, number];
  endsAt: number;
  commands: [string, string];
  winner: 0 | 1 | null;
}

export interface TransitionView {
  phase: 'closing' | 'hold' | 'opening';
  nextId: string;
  nextName: string;
  /** 0..1 aşama ilerlemesi */
  progress: number;
}

/** Mahalle: tüm konseptleri saran kalıcı dünya. Her konsept bir "köşe". */
export interface MahalleCornerView {
  /** konsept id */
  id: string;
  /** köşe adı (ör. "Meydan", "Kedi Sokağı") */
  name: string;
  /** şu an bu köşede miyiz */
  active: boolean;
  /** harita üzerindeki konumu 0..1 (config/mahalle.json) */
  x: number;
  y: number;
  /** tema rengi (#rrggbb) */
  color: string;
}

export interface MahalleView {
  name: string;
  /** 1'den başlar */
  level: number;
  levelName: string;
  /** tüm yayınlar boyunca toplam beğeni (kalıcı) */
  totalLikes: number;
  levelFrom: number;
  /** son seviyedeyse null */
  levelTo: number | null;
  corners: MahalleCornerView[];
}

export interface Snapshot {
  /** Mahalle durumu (kalıcı dünya); kapalıysa yok */
  mahalle?: MahalleView;
  now: number;
  conceptId: string;
  conceptName: string;
  leadRoleName: string;
  /** platform bağlantısı yok -> "bağlantı bekleniyor" */
  waiting: boolean;
  waitingText: string;
  paused: boolean;
  pauseText: string;
  quality: Quality;
  likes: LikeView;
  cta: string;
  stage: StageChar[];
  queue: number;
  queueText: string;
  lead: { k: string; n: string } | null;
  legend: { n: string; until: number } | null;
  leaderboard: { n: string; pts: number }[];
  scene: unknown;
  vote: VoteView | null;
  duel: DuelView | null;
  transition: TransitionView | null;
  honor: string[];
  giftLegend: string[];
  audio: AudioSettings;
}

export interface AudioSettings {
  musicVolume: number;
  sfxVolume: number;
  muted: boolean;
}

export interface Effect {
  /** efekt adı (ör. 'confetti', 'goal', 'announce', 'combo', 'fireworks', 'legend') */
  name: string;
  /** hedef oyuncu */
  k?: string;
  n?: string;
  tier?: number;
  text?: string;
  data?: Record<string, unknown>;
}

export interface HelloMsg {
  t: 'hello';
  render: {
    width: number;
    height: number;
    fps: number;
    maxVisibleCharacters: number;
    particleBudget: number;
    fontFamily: string;
    nickFontSize: number;
    announceSeconds: number;
  };
  concepts: { id: string; name: string }[];
  texts: Record<string, string>;
  quality: Quality;
}

export type ServerMsg =
  | HelloMsg
  | { t: 'state'; s: Snapshot }
  | { t: 'effect'; e: Effect }
  | { t: 'panel'; p: unknown };

export type ClientMsg =
  | { t: 'fps'; fps: number; mem?: number; quality?: Quality }
  | { t: 'cmd'; cmd: string; args?: Record<string, unknown> };
