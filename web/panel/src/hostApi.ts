import { signal } from '@preact/signals';
import { toast } from './store.js';

/** /api/host + /api/remote istemcisi (telefon paneli ve masaüstü "Telefondan yönet" kartı). */

export type NoticeKind = 'reminder' | 'idle' | 'break' | 'maxSession' | 'preSession' | 'hostCheck';
export interface Notice {
  kind: NoticeKind;
  text: string;
  since: number;
}
export interface SessionWindow {
  id: string;
  start: number;
  end: number;
}
export interface HostState {
  session: {
    active: boolean;
    startedAt: number | null;
    by: 'host' | 'auto' | 'obs';
    plannedId: string | null;
    elapsedSec: number;
    lastHostAgoSec: number | null;
    hostActions: number;
    remindersAcked: number;
    nextReminderInSec: number | null;
    notices: Notice[];
    planned: { current: SessionWindow | null; next: SessionWindow | null };
  };
  obs: {
    enabled: boolean;
    connected: boolean;
    streaming: boolean | null;
    scene: string | null;
    scenes: string[];
    error: string | null;
    autoStart: boolean;
    autoStopAtEnd: boolean;
    unattendedStopMinutes: number;
  };
  quickMessages: string[];
  timezone: string;
  history: { startedAt: number; endedAt: number; by: string; endReason: string; hostActions: number; remindersAcked: number }[];
}
export interface RemoteInfo {
  enabled: boolean;
  enforced: boolean;
  lan: boolean;
  urls: { ip: string; mobile: string; panel: string }[];
  hint: string;
}

export const host = signal<HostState | null>(null);
export const hostError = signal<string | null>(null);

export async function refreshHost(): Promise<void> {
  try {
    const r = await fetch('/api/host', { credentials: 'same-origin', cache: 'no-store' });
    if (!r.ok) throw new Error(r.status === 401 ? 'Erişim anahtarı geçersiz — QR kodu yeniden okutun' : `HTTP ${r.status}`);
    host.value = (await r.json()) as HostState;
    hostError.value = null;
  } catch (err) {
    hostError.value = (err as Error).message;
  }
}

export async function hostAction(action: string, args: Record<string, unknown> = {}, note?: string): Promise<boolean> {
  try {
    const r = await fetch('/api/host', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ action, ...args }),
    });
    const j = (await r.json().catch(() => ({}))) as { ok?: boolean; error?: string; state?: HostState };
    if (j.state) host.value = j.state;
    if (!r.ok || !j.ok) {
      toast(`İşlem başarısız: ${j.error ?? r.status}`, 'err');
      return false;
    }
    if (note) toast(note);
    return true;
  } catch {
    toast('Sunucuya ulaşılamadı', 'err');
    return false;
  }
}

let pollTimer: ReturnType<typeof setInterval> | null = null;
export function startHostPolling(ms = 3000): void {
  if (pollTimer) return;
  void refreshHost();
  pollTimer = setInterval(() => void refreshHost(), ms);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') void refreshHost();
  });
}

export async function fetchRemoteInfo(): Promise<RemoteInfo | null> {
  try {
    const r = await fetch('/api/remote', { credentials: 'same-origin', cache: 'no-store' });
    return r.ok ? ((await r.json()) as RemoteInfo) : null;
  } catch {
    return null;
  }
}

export const clock = (sec: number) => {
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  return h ? `${h} sa ${m} dk` : `${m} dk`;
};
export const hm = (ts: number, tz: string) =>
  new Intl.DateTimeFormat('tr-TR', { timeZone: tz, weekday: 'short', hour: '2-digit', minute: '2-digit' }).format(ts);
