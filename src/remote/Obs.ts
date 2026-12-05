import type { Logger } from '../util/log.js';
import type { ObsConfig } from './config.js';

/**
 * OBS Studio denetimi (obs-websocket v5, OBS 28+ içinde yerleşik). OBS kapalıysa / kurulu değilse sessizce
 * bekler ve `reconnectSeconds` aralıkla yeniden dener; oyun sunucusunu asla durdurmaz.
 * Kütüphane yalnızca `obs.enabled` iken yüklenir.
 */

export interface ObsStatus {
  enabled: boolean;
  connected: boolean;
  streaming: boolean | null;
  scene: string | null;
  scenes: string[];
  error: string | null;
}

/** obs-websocket-js'in kullandığımız alt kümesi (testte sahtesi verilebilir) */
export interface ObsClientLike {
  connect(url: string, password?: string): Promise<unknown>;
  disconnect(): Promise<void>;
  call(req: string, data?: Record<string, unknown>): Promise<Record<string, unknown>>;
  on(ev: string, fn: (data: Record<string, unknown>) => void): unknown;
}

export class ObsController {
  readonly status: ObsStatus;
  private client: ObsClientLike | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private stopped = false;
  /** Dışarıdan abone olunan OBS olayları (ör. klipler: ReplayBufferSaved); her yeni bağlantıya eklenir */
  private readonly extraListeners: [string, (data: Record<string, unknown>) => void][] = [];

  constructor(
    private cfg: ObsConfig,
    private log: Logger,
    private factory: () => Promise<ObsClientLike> = defaultFactory,
  ) {
    this.status = { enabled: cfg.enabled, connected: false, streaming: null, scene: null, scenes: [], error: null };
  }

  start(): void {
    if (!this.cfg.enabled) return;
    void this.connect();
  }

  private schedule(): void {
    if (this.stopped || this.timer) return;
    this.timer = setTimeout(() => {
      this.timer = null;
      void this.connect();
    }, this.cfg.reconnectSeconds * 1000);
    this.timer.unref?.();
  }

  private async connect(): Promise<void> {
    if (this.stopped) return;
    try {
      const c = await this.factory();
      c.on('ConnectionClosed', () => {
        if (this.client !== c) return;
        this.client = null;
        Object.assign(this.status, { connected: false, streaming: null });
        this.schedule();
      });
      c.on('StreamStateChanged', (d) => {
        if (typeof d.outputActive === 'boolean') this.status.streaming = d.outputActive;
      });
      c.on('CurrentProgramSceneChanged', (d) => {
        if (typeof d.sceneName === 'string') this.status.scene = d.sceneName;
      });
      c.on('SceneListChanged', () => void this.refreshScenes());
      for (const [ev, fn] of this.extraListeners) c.on(ev, fn);
      await c.connect(this.cfg.url, this.cfg.password || undefined);
      this.client = c;
      this.status.connected = true;
      this.status.error = null;
      const s = await c.call('GetStreamStatus');
      this.status.streaming = Boolean(s.outputActive);
      await this.refreshScenes();
      this.log.info(`OBS bağlandı (${this.cfg.url}) — yayın ${this.status.streaming ? 'AÇIK' : 'kapalı'}`);
    } catch (err) {
      const msg = (err as Error).message || String(err);
      if (this.status.error !== msg) this.log.warn(`OBS'e bağlanılamadı (${this.cfg.url}): ${msg} — ${this.cfg.reconnectSeconds} sn sonra tekrar`);
      Object.assign(this.status, { connected: false, streaming: null, error: msg });
      this.client = null;
      this.schedule();
    }
  }

  private async refreshScenes(): Promise<void> {
    if (!this.client) return;
    const r = await this.client.call('GetSceneList');
    const scenes = Array.isArray(r.scenes) ? (r.scenes as { sceneName?: unknown }[]).map((s) => String(s.sceneName ?? '')).filter(Boolean) : [];
    // OBS listeyi alttan üste verir; panelde OBS'teki sırayla göster
    this.status.scenes = scenes.reverse();
    this.status.scene = typeof r.currentProgramSceneName === 'string' ? r.currentProgramSceneName : this.status.scene;
  }

  private async callSafe(req: string, data?: Record<string, unknown>): Promise<{ ok: boolean; error?: string }> {
    if (!this.client) return { ok: false, error: 'OBS bağlı değil' };
    try {
      await this.client.call(req, data);
      return { ok: true };
    } catch (err) {
      return { ok: false, error: (err as Error).message };
    }
  }

  /** OBS olayına abone ol (bağlantı yenilense de kalır). */
  onEvent(ev: string, fn: (data: Record<string, unknown>) => void): void {
    this.extraListeners.push([ev, fn]);
    this.client?.on(ev, fn);
  }

  /** Ham obs-websocket isteği (yanıt verisi). Bağlı değilse hata fırlatır. */
  async request(req: string, data?: Record<string, unknown>): Promise<Record<string, unknown>> {
    if (!this.client) throw new Error('OBS bağlı değil');
    return (await this.client.call(req, data)) ?? {};
  }

  startStream() {
    return this.callSafe('StartStream');
  }
  stopStream() {
    return this.callSafe('StopStream');
  }
  setScene(name: string) {
    if (!this.status.scenes.includes(name)) return Promise.resolve({ ok: false, error: 'sahne bulunamadı' });
    return this.callSafe('SetCurrentProgramScene', { sceneName: name });
  }

  async stop(): Promise<void> {
    this.stopped = true;
    if (this.timer) clearTimeout(this.timer);
    const c = this.client;
    this.client = null;
    await c?.disconnect().catch(() => {});
  }
}

async function defaultFactory(): Promise<ObsClientLike> {
  const mod = await import('obs-websocket-js');
  const Ctor = (mod.default ?? (mod as unknown as { OBSWebSocket: unknown }).OBSWebSocket) as new () => unknown;
  return new Ctor() as ObsClientLike;
}
