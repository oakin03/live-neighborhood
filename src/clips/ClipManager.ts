import { existsSync, mkdirSync, rmSync, statSync } from 'node:fs';
import { isAbsolute, join } from 'node:path';
import type { ClipsConfig } from '../config/clips.js';
import type { Effect } from '../shared/protocol.js';
import type { Logger } from '../util/log.js';
import { buildClipArgs, buildSampleArgs, buildThumbArgs, ffmpegPath, probe, runFfmpeg } from './ffmpeg.js';
import { type ClipAudioReport, type ObsCall, checkClipAudio } from './obsAudio.js';
import { type ClipMeta, clipId, fillCaption, publishToInbox, removeFromInbox } from './output.js';
import { type ClipRow, ClipStore, type SqlLike } from './store.js';
import { renderTitlePng } from './title.js';
import { type ClipPlan, ClipTriggerEngine } from './triggers.js';

/**
 * Otomatik klip yöneticisi: tetik motoru + yakalama (OBS Replay Buffer / deneme videosu) + ffmpeg işleme +
 * tiktok-growth-studio gelen kutusuna atomik teslim + `clips` tablosu. Oyun döngüsünü asla bloklamaz;
 * işleme sırayla (tek kuyruk) ve arka planda yapılır.
 */

/** Kullandığımız OBS alt kümesi (testte sahtesi) */
export interface ObsLike {
  readonly status: { connected: boolean };
  request: ObsCall;
  onEvent(ev: string, fn: (data: Record<string, unknown>) => void): void;
}

export interface ClipManagerDeps {
  cfg: ClipsConfig;
  root: string;
  log: Logger;
  db: SqlLike | null;
  obs: ObsLike | null;
  /** aktif köşe adı (ör. "Meydan") */
  corner: () => string;
  /** LikeEngine kayan beğeni hızı (likes/sn) */
  likeRate: () => number;
  clock?: () => number;
  /** varsayılan: renderTitlePng (testte sahte) */
  renderTitle?: (text: string, width: number, out: string) => Promise<string | null>;
}

export interface ClipsStatus {
  enabled: boolean;
  source: ClipsConfig['capture']['source'];
  ffmpeg: boolean;
  inbox: string;
  obs: {
    connected: boolean;
    replayBuffer: 'on' | 'off' | 'unavailable' | null;
    audio: ClipAudioReport | null;
    micWarning: boolean;
    lastError: string | null;
  };
  triggers: ReturnType<ClipTriggerEngine['state']>;
  processing: string | null;
  queue: number;
}

const resolveDir = (root: string, p: string) => (isAbsolute(p) ? p : join(root, p));

export class ClipManager {
  readonly engine: ClipTriggerEngine;
  readonly store: ClipStore;
  readonly inbox: string;
  readonly workDir: string;
  private readonly clock: () => number;
  private timer: ReturnType<typeof setInterval> | null = null;
  private lastObsCheck = 0;
  private replayBuffer: ClipsStatus['obs']['replayBuffer'] = null;
  private audio: ClipAudioReport | null = null;
  private obsError: string | null = null;
  private chain: Promise<void> = Promise.resolve();
  private queued = 0;
  private processing: string | null = null;
  private savedWaiters: ((path: string) => void)[] = [];
  private readonly ffmpeg = ffmpegPath();

  constructor(private readonly d: ClipManagerDeps) {
    this.clock = d.clock ?? Date.now;
    this.engine = new ClipTriggerEngine(d.cfg);
    this.store = new ClipStore(d.db);
    this.inbox = resolveDir(d.root, process.env.HALAY_CLIP_INBOX || d.cfg.output.inboxDir);
    this.workDir = resolveDir(d.root, d.cfg.output.workDir);
    const now = this.clock();
    const midnight = new Date(now);
    midnight.setHours(0, 0, 0, 0);
    this.engine.seedToday(this.store.countSince(midnight.getTime(), d.cfg.rules.countFailedInDailyMax), now);
    d.obs?.onEvent('ReplayBufferSaved', (ev) => {
      const p = typeof ev.savedReplayPath === 'string' ? ev.savedReplayPath : '';
      const ws = this.savedWaiters.splice(0);
      for (const w of ws) w(p);
    });
    d.obs?.onEvent('ReplayBufferStateChanged', (ev) => {
      if (typeof ev.outputActive === 'boolean') this.replayBuffer = ev.outputActive ? 'on' : 'off';
    });
  }

  start(): void {
    if (!this.d.cfg.enabled || this.timer) return;
    this.timer = setInterval(() => this.tick(), 1000);
    this.timer.unref?.();
  }

  stop(): Promise<void> {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    return this.chain;
  }

  /** GameCore.onEffect */
  onEffect(e: Effect): void {
    if (!this.d.cfg.enabled) return;
    this.engine.onEffect(e, this.clock());
  }

  /** Panel komutları (`clip.manual`). İşlendiyse true. */
  command(cmd: string): boolean {
    if (cmd !== 'clip.manual') return false;
    if (!this.d.cfg.enabled) return false;
    this.engine.manual(this.clock());
    this.d.log.info('El ile klip istendi');
    return true;
  }

  tick(now = this.clock()): void {
    this.engine.sampleLikeRate(this.d.likeRate(), now);
    const plan = this.engine.poll(now);
    if (plan) this.enqueue(plan, now);
    if (now - this.lastObsCheck >= this.d.cfg.obs.checkEverySec * 1000) {
      this.lastObsCheck = now;
      void this.checkObs();
    }
  }

  // ---------- OBS ----------

  private get obsReady(): boolean {
    return !!this.d.obs?.status.connected;
  }

  async checkObs(): Promise<void> {
    const obs = this.d.obs;
    if (!obs?.status.connected || this.d.cfg.capture.source !== 'obs') {
      this.replayBuffer = null;
      return;
    }
    try {
      const st = await obs.request('GetReplayBufferStatus');
      let active = st.outputActive === true;
      if (!active && this.d.cfg.capture.ensureReplayBuffer) {
        await obs.request('StartReplayBuffer');
        active = true;
        this.d.log.info('OBS Replay Buffer başlatıldı (klipler için)');
      }
      this.replayBuffer = active ? 'on' : 'off';
      this.obsError = null;
    } catch (err) {
      this.replayBuffer = 'unavailable';
      this.obsError = `Replay Buffer: ${(err as Error).message} — OBS Ayarlar → Çıkış → "Tekrar Oynatma Arabelleğini Etkinleştir"`;
    }
    try {
      const cap = this.d.cfg.capture;
      const before = this.audio?.ok;
      this.audio = await checkClipAudio((r, x) => obs.request(r, x), { autoFix: this.d.cfg.obs.autoFixClipAudio, neededBufferSec: cap.maxDurationSec + 5 });
      for (const f of this.audio.fixed) this.d.log.warn(`OBS ses ayarı düzeltildi: ${f}`);
      if (before !== this.audio.ok && !this.audio.ok) for (const w of this.audio.warnings) this.d.log.warn(`Klip sesi: ${w}`);
    } catch (err) {
      this.obsError = `Ses denetimi: ${(err as Error).message}`;
    }
  }

  private waitSaved(timeoutMs: number): Promise<string> {
    return new Promise((resolve) => {
      const t = setTimeout(() => {
        this.savedWaiters = this.savedWaiters.filter((w) => w !== done);
        resolve('');
      }, timeoutMs);
      const done = (p: string) => {
        clearTimeout(t);
        resolve(p);
      };
      this.savedWaiters.push(done);
    });
  }

  /** SaveReplayBuffer → kaydedilen dosya yolu. */
  private async saveReplay(): Promise<string> {
    const obs = this.d.obs as ObsLike;
    const wait = this.waitSaved(15_000);
    await obs.request('SaveReplayBuffer');
    let path = await wait;
    if (!path) {
      const r = await obs.request('GetLastReplayBufferReplay');
      path = typeof r.savedReplayPath === 'string' ? r.savedReplayPath : '';
    }
    if (!path) throw new Error('OBS kaydedilen replay yolunu bildirmedi');
    // dosya boyutu sabitlenene kadar bekle (en çok ~10 sn)
    let last = -1;
    for (let i = 0; i < 20; i++) {
      const size = existsSync(path) ? statSync(path).size : -1;
      if (size > 0 && size === last) break;
      last = size;
      await new Promise((r) => setTimeout(r, 500));
    }
    if (!existsSync(path)) throw new Error(`replay dosyası bulunamadı: ${path}`);
    return path;
  }

  // ---------- kuyruk ----------

  private enqueue(plan: ClipPlan, now: number): void {
    const id = clipId(now, plan.type);
    const row: ClipRow = {
      id,
      ts: now,
      type: plan.type,
      corner: this.d.corner(),
      title: plan.title,
      trigger: JSON.stringify({
        highlights: plan.highlights,
        hits: plan.hits.map((h) => ({ type: h.type, at: h.at, data: h.data })),
        durationSec: plan.durationSec,
        manual: plan.manual,
        nicks: this.d.cfg.caption.includeNicks ? plan.nicks : undefined,
      }),
      status: 'saving',
      path: null,
      source_path: null,
      thumb: null,
      duration_sec: plan.durationSec,
      error: null,
      updated_at: now,
    };
    this.store.insert(row);
    this.d.log.info(`Klip tetiklendi: ${plan.title} (${plan.type}, ${plan.durationSec} sn, ${plan.hits.length} tetik)`);
    const src = this.d.cfg.capture.source;
    if (src === 'none' || (src === 'obs' && !this.obsReady)) {
      this.store.update(id, { status: 'no_obs', error: src === 'none' ? 'Yakalama kapalı (capture.source = none)' : 'OBS bağlı değil' });
      if (!this.d.cfg.rules.countFailedInDailyMax) this.engine.refund(now);
      return;
    }
    // Replay'i HEMEN kaydet (pencere şu an biter); işleme kuyrukta
    const captured: Promise<string> = src === 'obs' ? this.saveReplay() : this.makeSample(id, plan.durationSec + 2);
    captured.catch(() => {});
    this.queued++;
    this.chain = this.chain.then(async () => {
      this.queued--;
      this.processing = id;
      try {
        const source = await captured;
        this.store.update(id, { source_path: source, status: 'processing' });
        await this.process(id, source, plan.durationSec, plan, src === 'sample');
      } catch (err) {
        const msg = (err as Error).message;
        this.d.log.warn(`Klip başarısız (${id}): ${msg}`);
        this.store.update(id, { status: 'failed', error: msg.slice(0, 500) });
        if (!this.d.cfg.rules.countFailedInDailyMax) this.engine.refund(this.clock());
      } finally {
        this.processing = null;
      }
    });
  }

  private async makeSample(id: string, sec: number): Promise<string> {
    const dir = join(this.workDir, 'src');
    mkdirSync(dir, { recursive: true });
    const out = join(dir, `${id}-sample.mp4`);
    const c = this.d.cfg.capture;
    const r = await runFfmpeg(buildSampleArgs(out, Math.ceil(sec), c.sampleWidth, c.sampleHeight), this.ffmpeg);
    if (r.code !== 0) throw new Error(`deneme videosu üretilemedi: ${r.stderr.slice(0, 300)}`);
    return out;
  }

  /** Kaynak (replay) → 9:16 mp4 + küçük resim → gelen kutusu. */
  private async process(
    id: string,
    source: string,
    wantSec: number,
    plan: Pick<ClipPlan, 'type' | 'title' | 'highlights' | 'nicks'>,
    simulated: boolean,
  ): Promise<void> {
    const o = this.d.cfg.output;
    const info = await probe(source, this.ffmpeg);
    const durationSec = Math.max(1, Math.min(wantSec, info.durationSec ?? wantSec));
    mkdirSync(join(this.workDir, 'thumbs'), { recursive: true });
    const outMp4 = join(this.workDir, `${id}.mp4`);
    const titlePng = join(this.workDir, `${id}-title.png`);
    const title = o.titleSec > 0 ? await (this.d.renderTitle ?? renderTitlePng)(plan.title, o.width, titlePng) : null;
    if (o.titleSec > 0 && !title) this.d.log.warn('Klip başlığı çizilemedi (Chrome/Edge bulunamadı) — başlıksız üretiliyor');
    const hasAudio = info.audioStreams > this.d.cfg.capture.audioTrack;
    const args = buildClipArgs({
      input: source,
      output: outMp4,
      durationSec,
      title,
      titleSec: o.titleSec,
      width: o.width,
      height: o.height,
      fps: o.fps,
      crf: o.crf,
      preset: o.preset,
      loudnessLufs: o.loudnessLufs,
      horizontalMode: o.horizontalMode,
      srcWidth: info.width ?? undefined,
      srcHeight: info.height ?? undefined,
      hasAudio,
      audioTrack: hasAudio ? this.d.cfg.capture.audioTrack : 0,
    });
    const r = await runFfmpeg(args, this.ffmpeg);
    if (r.code !== 0) throw new Error(`ffmpeg: ${r.stderr.trim().split('\n').slice(-3).join(' | ') || `çıkış kodu ${r.code}`}`);
    const thumb = join(this.workDir, 'thumbs', `${id}.jpg`);
    await runFfmpeg(buildThumbArgs(outMp4, thumb, Math.min(durationSec / 2, this.d.cfg.capture.preRollSec)), this.ffmpeg);
    const outInfo = await probe(outMp4, this.ffmpeg);
    const row = this.store.get(id);
    const corner = row?.corner ?? '';
    const cap = this.d.cfg.caption;
    const meta: ClipMeta = {
      id,
      createdAt: new Date(row?.ts ?? this.clock()).toISOString(),
      type: plan.type,
      corner,
      title: plan.title,
      highlights: plan.highlights,
      suggestedCaption: fillCaption(cap.template, {
        title: plan.title,
        corner: corner ? `📍 ${corner}` : '',
        nicks: cap.includeNicks && plan.nicks.length ? plan.nicks.map((n) => `@${n}`).join(' ') : '',
      }),
      hasGameAudio: hasAudio,
      durationSec: Math.round((outInfo.durationSec ?? durationSec) * 10) / 10,
      audioLicensed: hasAudio && cap.audioLicensed,
      ...(simulated ? { simulated: true } : {}),
    };
    if (cap.includeNicks && plan.nicks.length && !meta.suggestedCaption.includes('@')) meta.suggestedCaption += ` ${plan.nicks.map((n) => `@${n}`).join(' ')}`;
    const final = publishToInbox(this.inbox, outMp4, meta);
    this.store.update(id, { status: 'ready', path: final, thumb: existsSync(thumb) ? thumb : null, duration_sec: meta.durationSec, error: null });
    if (!o.keepWorkFiles) {
      rmSync(outMp4, { force: true });
      rmSync(titlePng, { force: true });
    }
    this.d.log.info(`Klip hazır: ${final} (${meta.durationSec} sn${hasAudio ? ', oyun sesi var' : ', SES YOK'})`);
  }

  // ---------- panel işlemleri ----------

  /** Aynı kaynaktan yeniden işle (OBS replay dosyası duruyorsa). */
  reprocess(id: string): { ok: boolean; error?: string } {
    const row = this.store.get(id);
    if (!row) return { ok: false, error: 'klip yok' };
    if (!row.source_path || !existsSync(row.source_path)) return { ok: false, error: 'kaynak (replay) dosyası yok' };
    if (this.processing === id) return { ok: false, error: 'zaten işleniyor' };
    let t: { highlights?: string[]; nicks?: string[]; durationSec?: number } = {};
    try {
      t = JSON.parse(row.trigger) as typeof t;
    } catch {
      /* boş */
    }
    const source = row.source_path;
    this.store.update(id, { status: 'processing', error: null });
    this.queued++;
    this.chain = this.chain.then(async () => {
      this.queued--;
      this.processing = id;
      try {
        await this.process(
          id,
          source,
          t.durationSec ?? row.duration_sec ?? this.d.cfg.capture.minDurationSec,
          { type: row.type, title: row.title, highlights: t.highlights ?? [], nicks: t.nicks ?? [] },
          source.startsWith(join(this.workDir, 'src')),
        );
      } catch (err) {
        this.store.update(id, { status: 'failed', error: (err as Error).message.slice(0, 500) });
      } finally {
        this.processing = null;
      }
    });
    return { ok: true };
  }

  /** Klibi sil: gelen kutusundaki çift + küçük resim + deneme kaynağı (OBS'in kendi replay dosyasına dokunulmaz). */
  remove(id: string): { ok: boolean; error?: string } {
    const row = this.store.get(id);
    if (!row) return { ok: false, error: 'klip yok' };
    if (this.processing === id) return { ok: false, error: 'işleniyor, sonra deneyin' };
    removeFromInbox(this.inbox, id);
    if (row.thumb) rmSync(row.thumb, { force: true });
    if (row.source_path?.startsWith(join(this.workDir, 'src'))) rmSync(row.source_path, { force: true });
    this.store.update(id, { status: 'deleted', path: null, thumb: null });
    return { ok: true };
  }

  status(now = this.clock()): ClipsStatus {
    return {
      enabled: this.d.cfg.enabled,
      source: this.d.cfg.capture.source,
      ffmpeg: !!this.ffmpeg,
      inbox: this.inbox,
      obs: {
        connected: this.obsReady,
        replayBuffer: this.replayBuffer,
        audio: this.audio,
        micWarning: !!this.audio && !this.audio.ok,
        lastError: this.obsError,
      },
      triggers: this.engine.state(now),
      processing: this.processing,
      queue: this.queued,
    };
  }

  /** Eşik özeti (Komuta Merkezi) */
  thresholds() {
    const c = this.d.cfg;
    return {
      cooldownSec: c.rules.cooldownSec,
      dailyMax: c.rules.dailyMax,
      preRollSec: c.capture.preRollSec,
      postRollSec: c.capture.postRollSec,
      durationSec: [c.capture.minDurationSec, c.capture.maxDurationSec],
      likeSpike: c.likeSpike.enabled
        ? { multiplier: c.likeSpike.multiplier, minPerSec: c.likeSpike.minPerSec, baselineMinutes: c.likeSpike.baselineMinutes }
        : null,
      bigGift: c.bigGift.enabled ? { minTier: c.bigGift.minTier, minCoins: c.bigGift.minCoins } : null,
      giftBurst: c.giftBurst.enabled ? { minGifts: c.giftBurst.minGifts, minCoins: c.giftBurst.minCoins, windowSec: c.giftBurst.windowSec } : null,
      duelEnd: c.duelEnd.enabled ? { maxScoreGapRatio: c.duelEnd.maxScoreGapRatio, minTotal: c.duelEnd.minTotal } : null,
      likeGoal: c.likeGoal.enabled ? { minGoalIndex: c.likeGoal.minGoalIndex } : null,
      events: c.events.map((e) => `${e.effect}→${e.type}`),
      includeNicks: c.caption.includeNicks,
    };
  }
}
