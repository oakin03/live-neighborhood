import type { AppConfig, GiftTierDef } from '../config/types.js';
import type { AdapterStatus, RawEvent } from '../types.js';
import type { Logger } from '../util/log.js';
import { type Adapter, type AdapterSink, Backoff, StatusHolder } from './Adapter.js';
import { GiftStreakTracker, mapChat, mapFollow, mapLike, mapMember, mapRoomUser, mapShare, mapSubscribe } from './tiktokMapping.js';

/**
 * TikTokAdapter (şartname §5.2) — `tiktok-live-connector` v2.x (`TikTokLiveConnection`, `WebcastEvent`).
 * Resmi API değildir; kütüphane bozulursa aynı Adapter arayüzüyle başka köprü yazılabilir.
 *
 * - Yeniden bağlanma: üstel bekleme (5s, 10s, 20s, ... en fazla 60s). Yayın kapalıyken 30 sn'de bir dener.
 * - Hediye serisi ve kademe kuralları: tiktokMapping.ts → GiftStreakTracker.
 */

/** Test edilebilirlik için bağlantı soyutlaması (gerçek: TikTokLiveConnection). */
export interface TikTokConnectionLike {
  on(event: string, fn: (...args: any[]) => void): unknown;
  removeAllListeners(event?: string): unknown;
  connect(): Promise<unknown>;
  disconnect(): Promise<unknown> | unknown;
}

export type TikTokConnectionFactory = (username: string, opts: Record<string, unknown>) => Promise<TikTokConnectionLike>;

const defaultFactory: TikTokConnectionFactory = async (username, opts) => {
  const lib = await import('tiktok-live-connector');
  return new lib.TikTokLiveConnection(username, opts) as unknown as TikTokConnectionLike;
};

export function isOfflineError(err: unknown): boolean {
  const e = err as { name?: string; constructor?: { name?: string }; message?: string } | undefined;
  const name = e?.constructor?.name ?? e?.name ?? '';
  return name === 'UserOfflineError' || /offline|not.*live|isn't online|LIVE has ended/i.test(String(e?.message ?? ''));
}

export class TikTokAdapter implements Adapter {
  readonly platform = 'tiktok' as const;
  private readonly st: StatusHolder;
  private conn: TikTokConnectionLike | null = null;
  private timer: NodeJS.Timeout | null = null;
  private stopped = true;
  private readonly backoff: Backoff;
  readonly gifts: GiftStreakTracker;

  constructor(
    private readonly cfg: AppConfig['tiktok'],
    private readonly username: string,
    tiers: readonly GiftTierDef[],
    private readonly sink: AdapterSink,
    private readonly log: Logger,
    private readonly factory: TikTokConnectionFactory = defaultFactory,
  ) {
    this.st = new StatusHolder('tiktok', sink);
    this.backoff = new Backoff(cfg.reconnect.initialDelayMs, cfg.reconnect.maxDelayMs, cfg.reconnect.factor);
    this.gifts = new GiftStreakTracker(tiers, cfg.giftDedupeWindowMs, (name) => this.log.warn(`Hediye jeton değeri bilinmiyor ("${name}"), kademe 1 sayıldı`));
  }

  status(): AdapterStatus {
    return this.st.get();
  }

  async start(): Promise<void> {
    if (!this.username) {
      this.st.set('error', 'TIKTOK_USERNAME tanımlı değil');
      this.log.error('TikTok kullanıcı adı yok (.env → TIKTOK_USERNAME). Adaptör başlatılmadı.');
      return;
    }
    this.stopped = false;
    void this.connect();
  }

  async stop(): Promise<void> {
    this.stopped = true;
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    await this.dispose();
    this.st.set('idle');
  }

  private async dispose(): Promise<void> {
    const c = this.conn;
    this.conn = null;
    if (!c) return;
    c.removeAllListeners();
    try {
      await c.disconnect();
    } catch {
      /* yoksay */
    }
  }

  private emit(e: RawEvent | null): void {
    if (e) this.sink.event(e);
  }

  /** Olay dinleyicilerini bağlar. Testlerde sahte bağlantı ile çağrılır. */
  attach(c: TikTokConnectionLike): void {
    c.on('chat', (d: any) => this.emit(mapChat(d)));
    c.on('like', (d: any) => this.emit(mapLike(d)));
    c.on('gift', (d: any) => this.emit(this.gifts.handle(d)));
    c.on('follow', (d: any) => this.emit(mapFollow(d)));
    c.on('share', (d: any) => this.emit(mapShare(d)));
    c.on('member', (d: any) => this.emit(mapMember(d)));
    c.on('roomUser', (d: any) => this.emit(mapRoomUser(d)));
    c.on('subNotify', (d: any) => this.emit(mapSubscribe(d))); // TikTok abonelik → member
    c.on('streamEnd', () => {
      this.log.warn('Yayın sona erdi; 30 sn aralıkla tekrar denenecek');
      this.st.set('offline', 'yayın kapandı');
      this.schedule(this.cfg.reconnect.offlineRetryMs);
    });
    c.on('disconnected', (info: any) => {
      if (this.stopped || this.st.get().state === 'offline') return;
      this.log.warn(`TikTok bağlantısı koptu (${info?.code ?? ''} ${info?.reason ?? ''})`);
      this.st.set('reconnecting', 'bağlantı koptu');
      this.schedule(this.backoff.next());
    });
    c.on('error', (err: any) => {
      this.log.debug(`TikTok hata: ${err?.info ?? ''} ${err?.exception?.message ?? err?.message ?? ''}`);
    });
  }

  private schedule(ms: number): void {
    if (this.stopped) return;
    if (this.timer) clearTimeout(this.timer);
    this.log.info(`TikTok yeniden bağlanma ${Math.round(ms / 1000)} sn sonra`);
    this.timer = setTimeout(() => {
      this.timer = null;
      void this.connect();
    }, ms);
  }

  async connect(): Promise<void> {
    if (this.stopped) return;
    await this.dispose();
    this.st.set(this.backoff.attempts === 0 ? 'connecting' : 'reconnecting');
    try {
      const opts: Record<string, unknown> = {
        enableExtendedGiftInfo: this.cfg.enableExtendedGiftInfo,
        processInitialData: this.cfg.processInitialData,
      };
      if (this.cfg.signApiKey) opts.signApiKey = this.cfg.signApiKey;
      const c = await this.factory(this.username, opts);
      this.conn = c;
      this.attach(c);
      await c.connect();
      if (this.stopped) return void (await this.dispose());
      this.backoff.reset();
      this.st.set('connected', `@${this.username}`);
      this.log.info(`TikTok bağlandı: @${this.username}`);
    } catch (err) {
      if (this.stopped) return;
      if (isOfflineError(err)) {
        this.st.set('offline', 'yayın kapalı');
        this.log.info(`@${this.username} şu an canlı değil; ${this.cfg.reconnect.offlineRetryMs / 1000} sn sonra tekrar`);
        this.schedule(this.cfg.reconnect.offlineRetryMs);
      } else {
        const delay = this.backoff.next();
        this.st.set('reconnecting', (err as Error)?.message?.slice(0, 120));
        this.log.warn(`TikTok bağlanamadı: ${(err as Error)?.message ?? err}`);
        this.schedule(delay);
      }
    }
  }
}
