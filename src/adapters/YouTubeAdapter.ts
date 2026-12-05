import { existsSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, isAbsolute, join } from 'node:path';
import type { AppConfig, EconomyConfig } from '../config/types.js';
import type { AdapterStatus } from '../types.js';
import type { Logger } from '../util/log.js';
import { PROJECT_ROOT } from '../config/loadConfig.js';
import { type Adapter, type AdapterSink, Backoff, StatusHolder } from './Adapter.js';
import { JsonObjectStream, LikeDeltaTracker, mapYouTubeMessage } from './youtubeMapping.js';

/**
 * YouTubeAdapter (şartname §5.3).
 *
 * 1. OAuth 2.0: panelden "YouTube'a bağlan" → /oauth/youtube/start → Google onayı → /oauth/youtube/callback.
 *    Token `data/youtube-token.json` dosyasına yazılır (git'e girmez).
 * 2. Aktif yayın: liveBroadcasts.list(broadcastStatus=active) → snippet.liveChatId + video id.
 *    (API'de `mine` ile `broadcastStatus` aynı anda verilemez; broadcastStatus zaten yetkili kanalın yayınlarını döndürür.)
 * 3. Sohbet: `liveChatMessages.streamList` (sunucu akışı). `@googleapis/youtube` 40.x paketinde bu metot
 *    YOK; bu yüzden REST akış uç noktası doğrudan `fetch` ile çağrılır (adres config: youtube.streamListUrl).
 *    Akış başarısız olursa (uç nokta / yetki yok) otomatik olarak `liveChatMessages.list` + pageToken +
 *    pollingIntervalMillis yöntemine düşülür (kota: çağrı başı 5 birim).
 * 4. Beğeni: videos.list(part=statistics,liveStreamingDetails) her `likePollSeconds` sn'de (1 birim);
 *    artış farkı anonim `like` olayı olur. İzleyici sayısı da aynı çağrıdan.
 */

type Any = Record<string, any>;
const SCOPES = ['https://www.googleapis.com/auth/youtube.readonly'];

export class YouTubeAdapter implements Adapter {
  readonly platform = 'youtube' as const;
  private readonly st: StatusHolder;
  private oauth: Any | null = null;
  private yt: Any | null = null;
  private stopped = true;
  private timers = new Set<NodeJS.Timeout>();
  private abort: AbortController | null = null;
  private liveChatId: string | null = null;
  private videoId: string | null = null;
  private pageToken: string | undefined;
  private mode: 'stream' | 'poll';
  private connectedAt = 0;
  private readonly likes = new LikeDeltaTracker();
  private readonly backoff: Backoff;
  private readonly seen = new Set<string>();

  constructor(
    private readonly cfg: AppConfig['youtube'],
    private readonly baseUrl: string,
    private readonly eco: Pick<EconomyConfig, 'giftTiers' | 'currencyToTRY' | 'youtubeSuperChatTRYToUnits'>,
    private readonly sink: AdapterSink,
    private readonly log: Logger,
  ) {
    this.st = new StatusHolder('youtube', sink);
    this.mode = cfg.chatMode;
    this.backoff = new Backoff(cfg.reconnect.initialDelayMs, cfg.reconnect.maxDelayMs, cfg.reconnect.factor);
  }

  status(): AdapterStatus {
    return this.st.get();
  }

  get redirectUri(): string {
    return `${this.baseUrl}${this.cfg.redirectPath}`;
  }

  private get tokenPath(): string {
    return isAbsolute(this.cfg.tokenFile) ? this.cfg.tokenFile : join(PROJECT_ROOT, this.cfg.tokenFile);
  }

  private async client(): Promise<Any> {
    if (this.oauth) return this.oauth;
    const { auth, youtube } = await import('@googleapis/youtube');
    const oauth = new auth.OAuth2(this.cfg.clientId, this.cfg.clientSecret, this.redirectUri) as unknown as Any;
    oauth.on('tokens', (tokens: Any) => this.saveTokens(tokens));
    if (existsSync(this.tokenPath)) {
      try {
        oauth.setCredentials(JSON.parse(readFileSync(this.tokenPath, 'utf8')));
      } catch (err) {
        this.log.warn(`YouTube token okunamadı: ${(err as Error).message}`);
      }
    }
    this.oauth = oauth;
    this.yt = youtube({ version: 'v3', auth: oauth as never }) as unknown as Any;
    return oauth;
  }

  private saveTokens(tokens: Any): void {
    let prev: Any = {};
    try {
      if (existsSync(this.tokenPath)) prev = JSON.parse(readFileSync(this.tokenPath, 'utf8'));
    } catch {
      /* yoksay */
    }
    mkdirSync(dirname(this.tokenPath), { recursive: true });
    writeFileSync(this.tokenPath, JSON.stringify({ ...prev, ...tokens }, null, 2));
  }

  async authUrl(): Promise<string> {
    const c = await this.client();
    return c.generateAuthUrl({ access_type: 'offline', prompt: 'consent', scope: SCOPES }) as string;
  }

  async handleCallback(code: string): Promise<void> {
    const c = await this.client();
    const { tokens } = (await c.getToken(code)) as { tokens: Any };
    c.setCredentials(tokens);
    this.saveTokens(tokens);
    this.log.info('YouTube yetkilendirmesi tamam');
    if (!this.stopped) this.later(0, () => void this.findBroadcast());
  }

  async start(): Promise<void> {
    this.stopped = false;
    if (!this.cfg.clientId || !this.cfg.clientSecret) {
      this.st.set('error', 'YT_CLIENT_ID / YT_CLIENT_SECRET yok');
      this.log.error('YouTube istemci bilgileri yok (.env). Adaptör beklemede.');
      return;
    }
    const c = await this.client();
    if (!c.credentials?.refresh_token && !c.credentials?.access_token) {
      this.st.set('needs-auth', 'panelden YouTube yetkilendirmesi gerekli');
      this.log.info(`YouTube yetkilendirmesi gerekli: ${this.baseUrl}/oauth/youtube/start`);
      return;
    }
    void this.findBroadcast();
  }

  async stop(): Promise<void> {
    this.stopped = true;
    this.abort?.abort();
    for (const t of this.timers) clearTimeout(t);
    this.timers.clear();
    this.st.set('idle');
  }

  private later(ms: number, fn: () => void): void {
    if (this.stopped) return;
    const t = setTimeout(() => {
      this.timers.delete(t);
      fn();
    }, ms);
    this.timers.add(t);
  }

  private async findBroadcast(): Promise<void> {
    if (this.stopped) return;
    try {
      await this.client();
      this.st.set('connecting', 'aktif yayın aranıyor');
      const res = await this.yt!.liveBroadcasts.list({ part: ['snippet', 'status'], broadcastStatus: 'active', broadcastType: 'all', maxResults: 5 });
      const b = (res.data.items ?? [])[0] as Any | undefined;
      if (!b?.snippet?.liveChatId) {
        this.st.set('offline', 'aktif yayın yok');
        this.later(this.cfg.broadcastRetrySeconds * 1000, () => void this.findBroadcast());
        return;
      }
      this.liveChatId = String(b.snippet.liveChatId);
      this.videoId = String(b.id);
      this.pageToken = undefined;
      this.connectedAt = Date.now();
      this.backoff.reset();
      this.st.set('connected', b.snippet.title ? String(b.snippet.title).slice(0, 60) : 'canlı');
      this.log.info(`YouTube yayını bulundu (${this.videoId}), sohbet modu: ${this.mode}`);
      void this.pollLikes();
      void this.readChat();
    } catch (err) {
      this.fail('Yayın aranamadı', err, () => void this.findBroadcast());
    }
  }

  private fail(what: string, err: unknown, retry: () => void): void {
    if (this.stopped) return;
    const msg = (err as Error)?.message ?? String(err);
    const delay = this.backoff.next();
    this.log.warn(`YouTube: ${what}: ${msg} — ${Math.round(delay / 1000)} sn sonra tekrar`);
    if (/invalid_grant|unauthorized|401/i.test(msg)) this.st.set('needs-auth', 'yetki süresi doldu, yeniden bağlan');
    else this.st.set('reconnecting', msg.slice(0, 120));
    this.later(delay, retry);
  }

  /** Bir liveChatMessageListResponse nesnesini işler (akış ve polling ortak). Test edilebilir. */
  handleChatResponse(obj: Any): { nextPageToken?: string; pollingIntervalMillis?: number; ended: boolean } {
    if (obj?.error) {
      return { ended: isChatEndedReason(errorReason(obj)) };
    }
    let ended = false;
    for (const item of (obj?.items ?? []) as Any[]) {
      if (item?.snippet?.type === 'chatEndedEvent') ended = true;
      const id = String(item?.id ?? '');
      if (id) {
        if (this.seen.has(id)) continue;
        this.seen.add(id);
        if (this.seen.size > 20_000) this.seen.clear();
      }
      // Bağlanmadan önceki geçmiş mesajlar puan vermez
      const ts = Date.parse(item?.snippet?.publishedAt ?? '');
      if (Number.isFinite(ts) && ts < this.connectedAt - 2000) continue;
      const ev = mapYouTubeMessage(item, this.eco);
      if (ev) this.sink.event(ev);
    }
    if (obj?.nextPageToken) this.pageToken = String(obj.nextPageToken);
    return { nextPageToken: obj?.nextPageToken, pollingIntervalMillis: obj?.pollingIntervalMillis, ended: ended || Boolean(obj?.offlineAt) };
  }

  private async readChat(): Promise<void> {
    if (this.stopped || !this.liveChatId) return;
    if (this.mode === 'stream') {
      try {
        await this.readStream();
        // akış normal kapandı: kaldığı yerden devam
        this.later(500, () => void this.readChat());
      } catch (err) {
        const e = err as Error & { status?: number };
        if (this.stopped) return;
        if (e.status && [400, 404, 405, 501].includes(e.status)) {
          this.log.warn(`streamList kullanılamadı (HTTP ${e.status}); liveChatMessages.list polling yöntemine geçiliyor`);
          this.mode = 'poll';
          void this.readChat();
        } else if (e.message === 'liveChatEnded') {
          this.onChatEnded();
        } else this.fail('Sohbet akışı koptu', err, () => void this.readChat());
      }
      return;
    }
    try {
      const res = await this.yt!.liveChatMessages.list({
        liveChatId: this.liveChatId,
        part: ['snippet', 'authorDetails'],
        pageToken: this.pageToken,
        maxResults: 200,
      });
      const r = this.handleChatResponse(res.data);
      if (r.ended) return this.onChatEnded();
      this.backoff.reset();
      this.later(Math.max(this.cfg.minPollIntervalMs, Number(r.pollingIntervalMillis ?? 5000)), () => void this.readChat());
    } catch (err) {
      if (isChatEndedReason(errorReason(err))) return this.onChatEnded();
      this.fail('Sohbet okunamadı', err, () => void this.readChat());
    }
  }

  private async readStream(): Promise<void> {
    const c = await this.client();
    const token = (await c.getAccessToken())?.token as string | undefined;
    if (!token) throw Object.assign(new Error('access token yok'), { status: 401 });
    const url = new URL(this.cfg.streamListUrl);
    url.searchParams.set('liveChatId', this.liveChatId!);
    url.searchParams.append('part', 'snippet');
    url.searchParams.append('part', 'authorDetails');
    if (this.pageToken) url.searchParams.set('pageToken', this.pageToken);
    this.abort = new AbortController();
    const res = await fetch(url, { headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' }, signal: this.abort.signal });
    if (!res.ok || !res.body) {
      let reason = '';
      try {
        reason = errorReason(await res.json());
      } catch {
        /* gövde JSON değil */
      }
      if (isChatEndedReason(reason)) throw new Error('liveChatEnded');
      throw Object.assign(new Error(`HTTP ${res.status}${reason ? ` ${reason}` : ''}`), { status: res.status });
    }
    const parser = new JsonObjectStream();
    const decoder = new TextDecoder();
    const reader = res.body.getReader();
    this.backoff.reset();
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      for (const obj of parser.push(decoder.decode(value, { stream: true }))) {
        const r = this.handleChatResponse(obj);
        if (r.ended) throw new Error('liveChatEnded');
      }
    }
  }

  private onChatEnded(): void {
    this.log.info('YouTube sohbeti sona erdi; yeni yayın aranacak');
    this.liveChatId = null;
    this.videoId = null;
    this.st.set('offline', 'yayın bitti');
    this.later(this.cfg.broadcastRetrySeconds * 1000, () => void this.findBroadcast());
  }

  private async pollLikes(): Promise<void> {
    if (this.stopped || !this.videoId) return;
    const vid = this.videoId;
    try {
      const res = await this.yt!.videos.list({ part: ['statistics', 'liveStreamingDetails'], id: [vid] });
      const v = (res.data.items ?? [])[0] as Any | undefined;
      const likeCount = Number(v?.statistics?.likeCount ?? NaN);
      const ev = this.likes.update(likeCount);
      if (ev) this.sink.event(ev);
      const viewers = Number(v?.liveStreamingDetails?.concurrentViewers ?? NaN);
      if (Number.isFinite(viewers)) this.sink.event({ kind: 'viewers', platform: 'youtube', ts: Date.now(), count: viewers });
    } catch (err) {
      this.log.debug(`YouTube beğeni okunamadı: ${(err as Error).message}`);
    }
    if (this.videoId === vid) this.later(this.cfg.likePollSeconds * 1000, () => void this.pollLikes());
  }
}

/** Google API hata gövdesinden / GaxiosError'dan `reason` (ör. liveChatEnded) çıkarır. */
export function errorReason(err: unknown): string {
  const e = err as Any | undefined;
  const body = e?.response?.data?.error ?? e?.error ?? e;
  const r = body?.errors?.[0]?.reason ?? e?.errors?.[0]?.reason ?? body?.status ?? '';
  return String(r || e?.message || '');
}

/** Sohbet bitti / bulunamadı / kapalı: yeni yayın aranmalı (tekrar denemek anlamsız). */
export function isChatEndedReason(reason: string): boolean {
  return /liveChatEnded|liveChatNotFound|liveChatDisabled|no longer live/i.test(reason);
}
