import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, isAbsolute, join } from 'node:path';
import { arr, bool, int, num, run, str, type Shape } from '../config/schema.js';
import { resolveEnvRefs } from '../config/loadConfig.js';

/**
 * Uzaktan (telefon) panel + OBS + yayın planı ayarları.
 * `config/app.json → remote / obs` blokları opsiyoneldir; yoksa güvenli varsayılanlar kullanılır
 * (uzaktan erişim KAPALI, OBS KAPALI, otomatik yayın başlatma KAPALI).
 */

export interface RemoteConfig {
  /** Telefon/LAN erişimi açık mı */
  enabled: boolean;
  /** true: sunucu 0.0.0.0'da dinler (aynı Wi-Fi'daki cihazlar erişebilir) */
  bindLan: boolean;
  /** Erişim anahtarı. Boş → data/remote-token.txt içinde rastgele üretilir ve saklanır. "env:HALAY_REMOTE_TOKEN" önerilir. */
  token: string;
  /** Bu bilgisayardan (127.0.0.1) gelen isteklerde token istenmez (OBS tarayıcı kaynağı, yerel panel). */
  trustLocalhost: boolean;
  /** Çerez ömrü (gün) */
  cookieDays: number;
}

export interface ObsConfig {
  enabled: boolean;
  /** obs-websocket adresi (OBS 28+ içinde yerleşik: Araçlar → WebSocket Sunucu Ayarları) */
  url: string;
  /** "env:OBS_PASSWORD" önerilir */
  password: string;
  /**
   * Planlanan oturum saatinde OBS yayınını kendiliğinden başlatır. VARSAYILAN KAPALI.
   * Yalnızca o saatte bilgisayar başında / telefonda olacaksanız açın (bkz. docs/tiktok-uyum.md).
   */
  autoStart: boolean;
  /** autoStart ile açılan yayında bu kadar dakika içinde yayıncı panelden bir işlem yapmazsa yayın durdurulur (0 = kapalı). */
  autoStartRequireHostMinutes: number;
  /** Planlanan oturum bitince OBS yayınını durdur */
  autoStopAtEnd: boolean;
  /** Yayıncı bu kadar dakika hiçbir panel işlemi yapmazsa OBS yayınını durdur (0 = kapalı). Gözetimsiz yayına karşı emniyet. */
  unattendedStopMinutes: number;
  reconnectSeconds: number;
}

export const REMOTE_DEFAULTS: RemoteConfig = { enabled: false, bindLan: true, token: '', trustLocalhost: true, cookieDays: 30 };
export const OBS_DEFAULTS: ObsConfig = {
  enabled: false,
  url: 'ws://127.0.0.1:4455',
  password: '',
  autoStart: false,
  autoStartRequireHostMinutes: 10,
  autoStopAtEnd: false,
  unattendedStopMinutes: 0,
  reconnectSeconds: 30,
};

const remoteSchema: Shape = { enabled: bool, bindLan: bool, token: str(), trustLocalhost: bool, cookieDays: int(1, 365) };
const obsSchema: Shape = {
  enabled: bool,
  url: str(false),
  password: str(),
  autoStart: bool,
  autoStartRequireHostMinutes: num(0, 240),
  autoStopAtEnd: bool,
  unattendedStopMinutes: num(0, 600),
  reconnectSeconds: num(2, 3600),
};

export class RemoteConfigError extends Error {
  constructor(public readonly errors: string[]) {
    super(`Uzaktan erişim/OBS/plan ayar hatası:\n  - ${errors.join('\n  - ')}`);
  }
}

function merge<T extends object>(defaults: T, raw: unknown, schema: Shape, path: string, errors: string[]): T {
  if (raw === undefined) return { ...defaults };
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    errors.push(`${path}: nesne olmalı`);
    return { ...defaults };
  }
  const out = { ...defaults, ...resolveEnvRefs(raw as Partial<T>) };
  run(schema, out, path, errors);
  return out;
}

/** app.json içinden remote + obs bloklarını okur (yoksa varsayılan). */
export function parseRemoteBlocks(app: unknown): { remote: RemoteConfig; obs: ObsConfig } {
  const a = (app ?? {}) as Record<string, unknown>;
  const errors: string[] = [];
  const remote = merge(REMOTE_DEFAULTS, a.remote, remoteSchema, 'app.remote', errors);
  const obs = merge(OBS_DEFAULTS, a.obs, obsSchema, 'app.obs', errors);
  if (remote.token && remote.token.length < 16) errors.push('app.remote.token: en az 16 karakter olmalı (boş bırakılırsa güçlü bir anahtar otomatik üretilir)');
  if (obs.enabled && !/^wss?:\/\//.test(obs.url)) errors.push('app.obs.url: ws:// veya wss:// ile başlamalı');
  if (errors.length) throw new RemoteConfigError(errors);
  return { remote, obs };
}

export const isLoopbackHost = (h: string) => h === '127.0.0.1' || h === 'localhost' || h === '::1' || h === '[::1]';

/** Token boşsa dosyadan okur, o da yoksa üretip kaydeder (yeniden başlatmada QR değişmesin). */
export function ensureToken(configured: string, file: string): { token: string; generated: boolean } {
  if (configured) return { token: configured, generated: false };
  if (existsSync(file)) {
    const t = readFileSync(file, 'utf8').trim();
    if (t.length >= 16) return { token: t, generated: false };
  }
  const t = randomBytes(18).toString('base64url');
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, `${t}\n`, { mode: 0o600 });
  return { token: t, generated: true };
}

export function resolvePath(root: string, p: string): string {
  return isAbsolute(p) ? p : join(root, p);
}

// ---------- uzun liste şeması (schedule.json) ----------

export const scheduleShape: Shape = {
  timezone: str(false),
  sessions: arr({ id: str(false), days: arr(str(false), 1), start: str(false), end: str(false) }),
  host: {
    reminderEveryMinutes: num(0, 240),
    reminders: arr(str(false)),
    idleWarnMinutes: num(0, 600),
    breakEveryMinutes: num(0, 600),
    maxSessionMinutes: num(0, 1440),
    preSessionNoticeMinutes: num(0, 240),
    quickMessages: arr(str(false)),
  },
};
