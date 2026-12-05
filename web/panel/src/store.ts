import { signal, type Signal } from '@preact/signals';
import type { ServerMsg } from '../../../src/shared/protocol.js';
import type { PanelState } from './types.js';

/**
 * Durum deposu. Gelen panel yükü bölümlere ayrılır; her bölüm ayrı bir sinyaldir ve sadece
 * içeriği değiştiğinde güncellenir (JSON karşılaştırması, 2 Hz'de ucuz). Böylece her mesajda
 * tüm ağaç değil, yalnızca değişen kart yeniden çizilir.
 */

export type ConnState = 'connecting' | 'open' | 'lost';

export const conn = signal<ConnState>('connecting');
/** Son başarılı panel mesajından beri sunucu verisi var mı */
export const ready = signal(false);
/** sunucu saati - yerel saat (ms) */
export let clockSkew = 0;

type Sections = {
  status: Pick<PanelState, 'uptimeSec' | 'adapters' | 'viewers' | 'peakViewers' | 'bus' | 'overlay' | 'server' | 'players' | 'persistence' | 'lead' | 'paused'> & { now: number; rate: number };
  likes: PanelState['likes'];
  concept: PanelState['concept'];
  mahalle: NonNullable<PanelState['mahalle']>;
  vote: PanelState['vote'];
  duel: PanelState['duel'];
  recent: PanelState['recent'];
  banned: PanelState['banned'];
  leaderboard: NonNullable<PanelState['leaderboard']>;
  heartMasters: PanelState['heartMasters'];
  log: NonNullable<PanelState['log']>;
  controls: { paused: boolean; pauseText: string; quality: PanelState['quality']; audio: PanelState['audio']; mockAllowed: boolean; mockAuto: boolean };
};

const prevJson: Partial<Record<keyof Sections, string>> = {};
export const S = {} as { [K in keyof Sections]: Signal<Sections[K] | null> };
for (const k of ['status', 'likes', 'concept', 'mahalle', 'vote', 'duel', 'recent', 'banned', 'leaderboard', 'heartMasters', 'log', 'controls'] as const) {
  (S as Record<string, Signal<unknown>>)[k] = signal(null);
}

function put<K extends keyof Sections>(k: K, v: Sections[K]): void {
  const j = JSON.stringify(v);
  if (prevJson[k] === j) return;
  prevJson[k] = j;
  S[k].value = v;
}

// ---------- canlı grafik geçmişi (10 dk, 1 sn çözünürlük) ----------

export const HISTORY_SEC = 600;
export const history = {
  t: [] as number[],
  likeRate: [] as number[],
  viewers: [] as (number | null)[],
  fps: [] as (number | null)[],
  eps: [] as number[],
};
/** her yeni örnekte artar; grafikler buna abone olur */
export const historyTick = signal(0);
let lastSample = 0;

function sample(p: PanelState): void {
  const t = Math.floor(p.now / 1000);
  if (t === lastSample) return;
  lastSample = t;
  const overlayAlive = p.overlay.at > 0 && p.now - p.overlay.at < 6000;
  history.t.push(t);
  history.likeRate.push(p.likes.rate);
  history.viewers.push(p.viewers);
  history.fps.push(overlayAlive ? p.overlay.fps : null);
  history.eps.push(p.bus.eventsPerSec);
  const extra = history.t.length - HISTORY_SEC;
  if (extra > 0) for (const a of Object.values(history)) a.splice(0, extra);
  historyTick.value++;
}

function ingest(p: PanelState): void {
  clockSkew = p.now - Date.now();
  put('status', {
    now: p.now,
    uptimeSec: p.uptimeSec,
    adapters: p.adapters,
    viewers: p.viewers,
    peakViewers: p.peakViewers,
    bus: p.bus,
    overlay: p.overlay,
    server: p.server,
    players: p.players,
    persistence: p.persistence,
    lead: p.lead,
    paused: p.paused,
    rate: p.likes.rate,
  });
  put('likes', p.likes);
  put('concept', p.concept);
  if (p.mahalle) put('mahalle', p.mahalle);
  put('vote', p.vote);
  put('duel', p.duel);
  put('recent', p.recent);
  put('banned', p.banned);
  put('leaderboard', p.leaderboard ?? []);
  put('heartMasters', p.heartMasters);
  put('log', p.log ?? []);
  put('controls', {
    paused: p.paused,
    pauseText: p.pauseText ?? '',
    quality: p.quality,
    audio: p.audio,
    mockAllowed: p.mockAllowed,
    mockAuto: p.mockAuto ?? false,
  });
  sample(p);
  if (!ready.value) ready.value = true;
}

/** sunucu saatine göre "şimdi" */
export const serverNow = () => Date.now() + clockSkew;

// ---------- bildirimler ----------

export interface Toast {
  id: number;
  text: string;
  tone: 'ok' | 'warn' | 'err';
}
export const toasts = signal<Toast[]>([]);
let toastId = 0;
export function toast(text: string, tone: Toast['tone'] = 'ok'): void {
  const id = ++toastId;
  toasts.value = [...toasts.value.slice(-3), { id, text, tone }];
  setTimeout(() => {
    toasts.value = toasts.value.filter((t) => t.id !== id);
  }, 2600);
}

// ---------- WebSocket ----------

let ws: WebSocket | null = null;
let retry = 0;
let everOpened = false;
let timer: ReturnType<typeof setTimeout> | null = null;

function connect(): void {
  if (timer) clearTimeout(timer);
  timer = null;
  conn.value = everOpened ? 'lost' : 'connecting';
  const proto = location.protocol === 'https:' ? 'wss' : 'ws';
  const sock = new WebSocket(`${proto}://${location.host}/ws?role=panel`);
  ws = sock;
  sock.onopen = () => {
    retry = 0;
    everOpened = true;
    conn.value = 'open';
  };
  sock.onmessage = (ev) => {
    let msg: ServerMsg;
    try {
      msg = JSON.parse(String(ev.data)) as ServerMsg;
    } catch {
      return;
    }
    if (msg.t === 'panel') ingest(msg.p as PanelState);
  };
  sock.onclose = () => {
    if (ws !== sock) return;
    ws = null;
    conn.value = everOpened ? 'lost' : 'connecting';
    const delay = Math.min(5000, 500 * 2 ** retry++);
    timer = setTimeout(connect, delay);
  };
  sock.onerror = () => sock.close();
}

export function startConnection(): void {
  connect();
  // sekme uykudan dönünce hemen dene
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && !ws) {
      retry = 0;
      connect();
    }
  });
}

/** Sunucuya panel komutu gönderir. Bağlantı yoksa false. */
export function send(cmd: string, args?: Record<string, unknown>, note?: string): boolean {
  if (!ws || ws.readyState !== WebSocket.OPEN) {
    toast('Komut gönderilemedi: sunucu bağlantısı yok', 'err');
    return false;
  }
  ws.send(JSON.stringify({ t: 'cmd', cmd, args }));
  if (note) toast(note);
  return true;
}
