import type { AdapterStatus, Platform, RawEvent } from '../types.js';

/**
 * Ortak adaptör arayüzü. Adaptörler platforma özgü ham veriyi `RawEvent`'e çevirir ve
 * `sink`'e verir; oyun motoru hangi platformdan geldiğini bilmez (şartname §1, §5).
 * Alternatif köprüler (TikFinity, Python TikTokLive vb.) aynı arayüzle eklenebilir.
 */
export interface AdapterSink {
  event(e: RawEvent): void;
  status(s: AdapterStatus): void;
}

export interface Adapter {
  readonly platform: Platform;
  start(): Promise<void>;
  stop(): Promise<void>;
  status(): AdapterStatus;
}

/** Üstel bekleme: 5s, 10s, 20s, 40s, 60s (tavan) ... Başarılı bağlantıda reset. */
export class Backoff {
  private attempt = 0;
  constructor(
    private readonly initialMs: number,
    private readonly maxMs: number,
    private readonly factor = 2,
  ) {}

  next(): number {
    const d = Math.min(this.maxMs, Math.round(this.initialMs * this.factor ** this.attempt));
    this.attempt++;
    return d;
  }

  reset(): void {
    this.attempt = 0;
  }

  get attempts(): number {
    return this.attempt;
  }
}

/** Basit durum tutucu yardımcı. */
export class StatusHolder {
  private s: AdapterStatus;
  constructor(
    platform: Platform,
    private readonly sink: AdapterSink,
  ) {
    this.s = { platform, state: 'idle', since: Date.now() };
  }
  get(): AdapterStatus {
    return this.s;
  }
  set(state: AdapterStatus['state'], detail?: string): void {
    if (this.s.state === state && this.s.detail === detail) return;
    this.s = { platform: this.s.platform, state, since: Date.now(), ...(detail ? { detail } : {}) };
    this.sink.status(this.s);
  }
}
