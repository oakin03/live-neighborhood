import { signal } from '@preact/signals';
import type { Dashboard, SessionDetail } from '../../../../src/shared/stats.js';

/** Dönem seçimi. Gün sınırları tarayıcının yerel saatine göre hesaplanır. */
export type PeriodKey = 'today' | 'yesterday' | '7d' | '30d' | 'all' | 'session';
export interface Period {
  key: PeriodKey;
  session?: number;
}

export const PERIODS: { value: Exclude<PeriodKey, 'session'>; label: string }[] = [
  { value: 'today', label: 'Bugün' },
  { value: 'yesterday', label: 'Dün' },
  { value: '7d', label: 'Son 7 gün' },
  { value: '30d', label: 'Son 30 gün' },
  { value: 'all', label: 'Tümü' },
];

const STORE_KEY = 'merkez.period';
function initialPeriod(): Period {
  try {
    const h = new URLSearchParams(location.hash.slice(1));
    const s = Number(h.get('yayin'));
    if (Number.isInteger(s) && s > 0) return { key: 'session', session: s };
    const raw = localStorage.getItem(STORE_KEY);
    if (raw && PERIODS.some((p) => p.value === raw)) return { key: raw as PeriodKey };
  } catch {
    /* depolama kapalı */
  }
  return { key: '7d' };
}

export const period = signal<Period>(initialPeriod());
export const dash = signal<Dashboard | null>(null);
export const loading = signal(false);
export const error = signal<string | null>(null);

export function setPeriod(p: Period): void {
  period.value = p;
  try {
    if (p.key !== 'session') localStorage.setItem(STORE_KEY, p.key);
    history.replaceState(null, '', p.key === 'session' ? `#yayin=${p.session}` : location.pathname + location.search);
  } catch {
    /* yoksay */
  }
  void load();
}

const DAY = 86_400_000;
function midnight(offsetDays = 0): number {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() + offsetDays);
  return d.getTime();
}

export function rangeQuery(p: Period = period.value): URLSearchParams {
  const q = new URLSearchParams();
  switch (p.key) {
    case 'today':
      q.set('from', String(midnight()));
      break;
    case 'yesterday':
      q.set('from', String(midnight(-1)));
      q.set('to', String(midnight()));
      break;
    case '7d':
      q.set('from', String(midnight(-6)));
      break;
    case '30d':
      q.set('from', String(midnight(-29)));
      break;
    case 'session':
      q.set('session', String(p.session ?? 0));
      break;
    default:
      break;
  }
  return q;
}

/** Seçili dönem şu anı içeriyor mu (canlı yenileme için). */
export const isLive = (p: Period = period.value) => p.key === 'today' || p.key === '7d' || p.key === '30d' || p.key === 'all' || p.key === 'session';

let seq = 0;
export async function load(): Promise<void> {
  const my = ++seq;
  loading.value = true;
  try {
    const r = await fetch(`/api/stats/dashboard?${rangeQuery()}`, { headers: { accept: 'application/json' } });
    if (!r.ok) throw new Error(r.status === 503 ? 'Kalıcılık (SQLite) kapalı: istatistik tutulmuyor.' : `Sunucu hatası (${r.status})`);
    const j = (await r.json()) as Dashboard;
    if (my !== seq) return;
    dash.value = j;
    error.value = null;
  } catch (e) {
    if (my !== seq) return;
    error.value = (e as Error).message || 'Veri alınamadı';
  } finally {
    if (my === seq) loading.value = false;
  }
}

export async function loadSession(id: number): Promise<SessionDetail | null> {
  const r = await fetch(`/api/stats/sessions/${id}`);
  if (!r.ok) return null;
  return (await r.json()) as SessionDetail;
}

export const csvUrl = (kind: string) => `/api/stats/export.csv?kind=${kind}&${rangeQuery()}`;

export const dayMs = DAY;
