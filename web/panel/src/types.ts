/**
 * Panel yükü (GameCore.panelState() + server.ts ekleri). Sunucu tarafındaki şekli yansıtır;
 * eksik alanlara karşı bileşenler savunmacı davranır.
 */
import type { AudioSettings, DuelView, LikeView, MahalleView, Quality, TransitionView, VoteView } from '../../../src/shared/protocol.js';

export type Platform = 'tiktok' | 'youtube' | 'mock';
export type ConnectionState = 'idle' | 'connecting' | 'connected' | 'reconnecting' | 'offline' | 'error' | 'needs-auth';

export interface AdapterStatus {
  platform: Platform;
  state: ConnectionState;
  detail?: string;
  since: number;
}

export interface RecentPlayer {
  k: string;
  n: string;
  p: Platform;
  pts: number;
  likes: number;
  onStage: boolean;
  joined: boolean;
  rank?: string;
  gifts?: number;
  follower?: boolean;
}

export interface LeaderRow {
  k: string;
  n: string;
  p: Platform;
  pts: number;
  likes: number;
}

export interface LogEntry {
  at: number;
  kind: string;
  n?: string;
  tier?: number;
  text?: string;
}

export interface BusStats {
  received: number;
  accepted: number;
  dropped: Record<string, number>;
  queue: number;
  eventsPerSec: number;
}

export interface PanelState {
  now: number;
  uptimeSec: number;
  adapters: AdapterStatus[];
  viewers: number;
  peakViewers: number;
  likes: LikeView;
  bus: BusStats;
  overlay: { fps: number; mem: number; at: number };
  server: { rssMb: number; heapMb: number };
  concept: {
    active: string | null;
    name: string;
    enabled: { id: string; name: string; corner?: string }[];
    /** kurulumu hata veren (bu oturumda devre dışı) konseptler */
    broken?: string[];
    transitioning: boolean;
    transition?: TransitionView | null;
  };
  /** Mahalle (kalıcı dünya); kapalıysa null */
  mahalle?: MahalleView | null;
  /** intervalMinutes: köşe başına süre (dk, kalıcı); autoRotate=false → otomatik oylama kapalı (tek köşede kal) */
  vote: VoteView & { nextVoteAt: number; intervalMinutes?: number; autoRotate?: boolean };
  duel: DuelView | null;
  players: { total: number; joined: number; stage: number; queue: number };
  lead: string | null;
  recent: RecentPlayer[];
  banned: { key: string; nick: string }[];
  heartMasters: { key: string; nick: string; value: number }[];
  paused: boolean;
  pauseText?: string;
  leaderboard?: LeaderRow[];
  log?: LogEntry[];
  quality: Quality;
  audio: AudioSettings;
  persistence: string;
  mockAllowed: boolean;
  mockAuto?: boolean;
}

export interface ConceptReportRow {
  concept_id: string;
  runs: number;
  likes: number;
  gift_units: number;
  joins: number;
  avg_viewers: number;
}
