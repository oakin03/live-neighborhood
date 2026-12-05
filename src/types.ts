/**
 * Normalize olay şeması (şartname §5.1).
 * Oyun motoru platformu bilmez; sadece bu olayları alır.
 */

export type Platform = 'tiktok' | 'youtube' | 'mock';
export type Tier = 1 | 2 | 3 | 4 | 5;

/** Adaptörden gelen ham kullanıcı (henüz temizlenmemiş). */
export interface RawUser {
  id: string;
  nick: string;
  avatarUrl?: string;
  isMod?: boolean;
}

/** EventBus'tan çıkan, temizlenmiş kullanıcı. */
export interface User {
  /** `${platform}:${userId}` — platformlar arası çakışmayı önler */
  key: string;
  nick: string;
  avatarUrl?: string;
  isMod?: boolean;
}

interface Base<P> {
  platform: Platform;
  ts: number;
  user: P;
}

type Ev<K extends string, U, X = object> = { kind: K } & Base<U> & X;

/** Tüm olay tipleri, kullanıcı tipine göre parametrik (ham / temiz). */
export type EventOf<U> =
  | Ev<'chat', U, { text: string }>
  | { kind: 'like'; platform: Platform; ts: number; user?: U; count: number; total?: number }
  | Ev<'follow', U>
  | Ev<'share', U>
  | Ev<'join', U>
  | Ev<'gift', U, { tier: Tier; rawName: string; units: number; repeat: number }>
  /** Seri devam ederken gelen ara hediye olayı: SADECE görsel combo, puan yok. */
  | Ev<'giftCombo', U, { tier: Tier; rawName: string; repeat: number }>
  | Ev<'member', U>
  | { kind: 'viewers'; platform: Platform; ts: number; count: number };

export type RawEvent = EventOf<RawUser>;
export type GameEvent = EventOf<User>;
export type EventKind = GameEvent['kind'];

export type ConnectionState = 'idle' | 'connecting' | 'connected' | 'reconnecting' | 'offline' | 'error' | 'needs-auth';

export interface AdapterStatus {
  platform: Platform;
  state: ConnectionState;
  detail?: string;
  since: number;
}
