import { createHash, timingSafeEqual } from 'node:crypto';
import { isLoopbackHost } from './config.js';

/**
 * Uzaktan (telefon) erişim için token denetimi. Saf ve test edilebilir; Fastify/ws'ye bağımlı değil.
 *
 * Kurallar (guard etkinken):
 *  - /health her zaman açık (izleme/watchdog).
 *  - Yerel istek (127.0.0.1/::1) + Host başlığı localhost ise ve trustLocalhost açıksa token istenmez.
 *    Host denetimi DNS-rebinding saldırısını engeller.
 *  - Diğer her istek: `?token=` sorgusu, `X-Halay-Token` başlığı veya `halay_remote` çerezi geçerli olmalı.
 *  - Çok sayıda hatalı deneme yapan IP 10 dk kilitlenir.
 * Guard etkin değilken (uzaktan erişim kapalı, sunucu sadece 127.0.0.1'de) her şey eski davranıştaki gibi açıktır;
 * yine de WebSocket ve POST istekleri için Origin denetimi uygulanır (başka sitelerden panel komutu gönderilemesin).
 */

export const COOKIE_NAME = 'halay_remote';

export interface AuthRequest {
  /** soket uzak adresi */
  ip: string | undefined;
  /** istek yolu + sorgu (ör. /panel/m?token=…) */
  url: string;
  host?: string | undefined;
  origin?: string | undefined;
  cookie?: string | undefined;
  headerToken?: string | undefined;
  method?: string | undefined;
}

export type AuthDecision =
  | { ok: true; via: 'open' | 'local' | 'token' | 'cookie' | 'public'; setCookie?: boolean; stripQuery?: boolean }
  | { ok: false; status: 401 | 403 | 429; reason: string };

export function normalizeIp(ip: string | undefined): string {
  if (!ip) return '';
  return ip.startsWith('::ffff:') ? ip.slice(7) : ip;
}

export function isLoopbackIp(ip: string | undefined): boolean {
  const n = normalizeIp(ip);
  return n === '::1' || n.startsWith('127.');
}

/** "host:port" → host (IPv6 köşeli parantezli olabilir) */
export function hostOnly(hostHeader: string | undefined): string {
  if (!hostHeader) return '';
  const h = hostHeader.trim().toLowerCase();
  if (h.startsWith('[')) return h.slice(0, h.indexOf(']') + 1);
  const i = h.lastIndexOf(':');
  return i > 0 ? h.slice(0, i) : h;
}

export function parseCookies(header: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!header) return out;
  for (const part of header.split(';')) {
    const i = part.indexOf('=');
    if (i <= 0) continue;
    const k = part.slice(0, i).trim();
    const v = part.slice(i + 1).trim();
    try {
      out[k] = decodeURIComponent(v);
    } catch {
      out[k] = v;
    }
  }
  return out;
}

const digest = (s: string) => createHash('sha256').update(s, 'utf8').digest();
/** Sabit süreli karşılaştırma (uzunluk sızdırmaz) */
export function tokenEquals(a: string, b: string): boolean {
  if (!a || !b) return false;
  return timingSafeEqual(digest(a), digest(b));
}

/** Origin başlığı varsa Host ile aynı makineyi göstermeli. Yoksa (Node istemcisi, OBS) izin verilir. */
export function originMatches(origin: string | undefined, host: string | undefined): boolean {
  if (!origin || origin === 'null') return !origin;
  try {
    const o = new URL(origin);
    return !!host && o.host.toLowerCase() === host.trim().toLowerCase();
  } catch {
    return false;
  }
}

export interface GuardOptions {
  /** true: token denetimi uygulanır (uzaktan erişim açık veya sunucu LAN'da dinliyor) */
  enforce: boolean;
  token: string;
  trustLocalhost: boolean;
  /** token istemeyen yollar */
  publicPaths?: string[];
  maxFailures?: number;
  lockMs?: number;
  clock?: () => number;
}

export class RemoteGuard {
  private failures = new Map<string, { n: number; first: number; lockedUntil: number }>();
  private readonly publicPaths: Set<string>;
  private readonly maxFailures: number;
  private readonly lockMs: number;
  private readonly clock: () => number;

  constructor(private readonly opts: GuardOptions) {
    this.publicPaths = new Set(opts.publicPaths ?? ['/health']);
    this.maxFailures = opts.maxFailures ?? 20;
    this.lockMs = opts.lockMs ?? 10 * 60_000;
    this.clock = opts.clock ?? Date.now;
  }

  get enforced(): boolean {
    return this.opts.enforce;
  }

  check(req: AuthRequest): AuthDecision {
    const url = new URL(req.url || '/', 'http://x');
    const method = (req.method ?? 'GET').toUpperCase();
    const unsafe = method !== 'GET' && method !== 'HEAD' && method !== 'OPTIONS';
    // Tarayıcıdan gelen yazma isteği / WebSocket başka bir siteden geliyorsa reddet (CSRF / CSWSH)
    if ((unsafe || req.method === 'UPGRADE') && !originMatches(req.origin, req.host)) return { ok: false, status: 403, reason: 'origin' };
    if (this.publicPaths.has(url.pathname)) return { ok: true, via: 'public' };
    if (!this.opts.enforce) return { ok: true, via: 'open' };

    const ip = normalizeIp(req.ip);
    const now = this.clock();
    const f = this.failures.get(ip);
    if (f && f.lockedUntil > now) return { ok: false, status: 429, reason: 'locked' };

    if (this.opts.trustLocalhost && isLoopbackIp(ip) && isLoopbackHost(hostOnly(req.host))) return { ok: true, via: 'local' };

    const q = url.searchParams.get('token');
    if (q !== null) {
      if (tokenEquals(q, this.opts.token)) {
        this.failures.delete(ip);
        return { ok: true, via: 'token', setCookie: true, stripQuery: method === 'GET' };
      }
      return this.fail(ip, now);
    }
    if (req.headerToken !== undefined) {
      if (tokenEquals(req.headerToken, this.opts.token)) return { ok: true, via: 'token' };
      return this.fail(ip, now);
    }
    const c = parseCookies(req.cookie)[COOKIE_NAME];
    if (c !== undefined) {
      if (tokenEquals(c, this.opts.token)) return { ok: true, via: 'cookie' };
      return this.fail(ip, now);
    }
    return { ok: false, status: 401, reason: 'token gerekli' };
  }

  private fail(ip: string, now: number): AuthDecision {
    const f = this.failures.get(ip);
    if (!f || now - f.first > this.lockMs) this.failures.set(ip, { n: 1, first: now, lockedUntil: 0 });
    else {
      f.n++;
      if (f.n >= this.maxFailures) f.lockedUntil = now + this.lockMs;
    }
    return { ok: false, status: 401, reason: 'geçersiz token' };
  }

  cookieHeader(days: number): string {
    return `${COOKIE_NAME}=${encodeURIComponent(this.opts.token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${Math.round(days * 86400)}`;
  }
}

/** ?token=… parametresini URL'den çıkarır (adres çubuğunda / geçmişte kalmasın). */
export function stripTokenParam(url: string): string {
  const u = new URL(url, 'http://x');
  u.searchParams.delete('token');
  const qs = u.searchParams.toString();
  return u.pathname + (qs ? `?${qs}` : '');
}
