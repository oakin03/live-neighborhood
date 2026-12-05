import { Howl, Howler } from 'howler';
import type { AudioSettings } from '../../../src/shared/protocol.js';
import {
  Budget,
  type Duck,
  duckGain,
  type GlobalRules,
  type GroupRule,
  jitterSemis,
  MinuteStats,
  msToNextBar,
  alignedStartMs,
  pruneDucks,
  type SoundDef,
  semisToRate,
  TempoGovernor,
  type TempoVariant,
  VariantRotator,
  type Voice,
} from './soundRules.js';

/**
 * Ses Yönetmeni (docs/ses-tasarimi.md §5). Ortak (`assets/audio/common`) + etkin köşenin manifestini yükler ve:
 *  - varyant dönüşü (aynı dosya art arda asla), küçük perde oynaması (tonal seslerde ≤ 0,3 yarım ses),
 *  - anahtar / grup / genel tavanlar, öncelik (büyük sesler tavanı aşar, dolu havuzda en düşüğü keser),
 *  - müzik kısma (atak/bırakma rampalı), müzik + ambiyans katmanları, köşe değişiminde çapraz geçiş,
 *  - Meydan tempo bantları: dosya değiştirir (ölçü başında çapraz geçiş, histerezis) — `rate` ile perde KAYDIRMAZ.
 * Dosya yüklenemezse `play` 'missing' döner → çağıran sentez yedeğine düşer (AudioManager).
 *
 * Yeni köşe: assets/audio/<id>/manifest.json → `sounds` (+ isteğe bağlı `layers`, `groups`, `tempoVariants`).
 * Köşenin anahtarı ortak anahtarı ezer. Rehber: docs/yeni-konsept-ekleme.md → "Ses".
 */

export type PlayResult = 'played' | 'dropped' | 'missing' | 'muted' | 'locked';

export interface PlayOpts {
  /** ek perde (yarım ses; kedi başına sabit perde, kombo adımı) */
  semis?: number;
  /** ek kazanç çarpanı */
  gain?: number;
  /** manifest önceliğini ez (ör. büyük olay) */
  priority?: number;
}

interface Manifest {
  sounds?: Record<string, SoundDef>;
  groups?: Record<string, GroupRule>;
  globalRules?: Partial<GlobalRules>;
  layers?: { always?: string[]; optional?: string[]; gains?: Record<string, number> };
  tempoVariants?: { variants?: TempoVariant[]; hysteresis?: number; minDwellMs?: number; crossfadeMs?: number; start?: string };
  meowBudget?: { minGapMs?: number; maxGapMsAtLowActivity?: number; maxPerMinute?: number; gapJitter?: number; group?: string };
  music?: { loop?: string };
  sfx?: Record<string, string>;
}

interface Entry {
  def: SoundDef;
  urls: string[];
  common: boolean;
}

interface Layer {
  key: string;
  url: string;
  howl: Howl;
  id: number;
  kind: 'music' | 'ambience';
  gain: number;
  fade: number;
  target: number;
  /** fade birimi / ms */
  speed: number;
  vol: number;
  tempo?: TempoVariant;
}

const AUDIO_ROOT = '/assets/audio/';
const CORNER_FADE_OUT_MS = 1200;
const CORNER_FADE_IN_MS = 1500;
/** müzik kapalıyken ambiyans (Kedi Sokağı) en çok bu seviyede çalmaya devam eder (§5.9) */
const AMBIENCE_FLOOR = 0.3;

function resolve(base: string, file: string): string {
  try {
    return new URL(file, `${location.origin}${base}`).pathname;
  } catch {
    return base + file;
  }
}

async function fetchManifest(id: string): Promise<Manifest | null> {
  try {
    const res = await fetch(`${AUDIO_ROOT}${id}/manifest.json`, { cache: 'no-cache' });
    if (!res.ok) return null;
    return (await res.json()) as Manifest;
  } catch {
    return null;
  }
}

/** Eski düz manifest (music.loop + sfx) → sounds */
function legacySounds(m: Manifest): Record<string, SoundDef> {
  const out: Record<string, SoundDef> = {};
  if (m.music?.loop) out.music = { category: 'music', variants: [m.music.loop], loop: true };
  for (const [k, f] of Object.entries(m.sfx ?? {})) out[k] = { variants: [f], priority: 50 };
  return out;
}

export class SoundDirector {
  private settings: AudioSettings = { musicVolume: 0.6, sfxVolume: 0.8, muted: false };
  private master = 1;
  private readonly defs = new Map<string, Entry>();
  private readonly howls = new Map<string, Howl>();
  private readonly failed = new Set<string>();
  private budget = new Budget();
  private readonly rot = new VariantRotator();
  private readonly voices: Voice[] = [];
  private readonly ducks: Duck[] = [];
  private layers: Layer[] = [];
  private commonReady: Promise<void> | null = null;
  private commonGroups: Record<string, GroupRule> = {};
  private commonGlobal: Partial<GlobalRules> = {};
  private commonSounds: Record<string, SoundDef> = {};
  private token = 0;
  private tempo: TempoGovernor | null = null;
  private tempoVariants: TempoVariant[] = [];
  private tempoXfadeMs = 1500;
  private pendingTempo: { key: string; at: number } | null = null;
  private lastNow = 0;
  readonly byGroup = new MinuteStats();
  readonly byKey = new MinuteStats();
  corner = '';
  /** köşenin müzik katmanı var mı (yoksa HalayScene sentez davulu çalar) */
  hasMusic = false;

  // ---------------- yükleme ----------------

  private loadCommon(): Promise<void> {
    this.commonReady ??= (async () => {
      const m = await fetchManifest('common');
      if (!m) return;
      this.commonGroups = m.groups ?? {};
      this.commonGlobal = m.globalRules ?? {};
      this.commonSounds = m.sounds ?? {};
      for (const [k, def] of Object.entries(this.commonSounds)) this.register(k, def, `${AUDIO_ROOT}common/`, true);
    })();
    return this.commonReady;
  }

  private register(key: string, def: SoundDef, base: string, common: boolean): void {
    if (!Array.isArray(def.variants) || !def.variants.length) return;
    const urls = def.variants.map((f) => resolve(base, f));
    this.defs.set(key, { def, urls, common });
    if (!def.loop) for (const u of urls) this.howl(u, false);
  }

  private howl(url: string, loop: boolean): Howl {
    let h = this.howls.get(url);
    if (!h) {
      h = new Howl({
        src: [url],
        loop,
        preload: true,
        volume: 0,
        onloaderror: () => {
          this.failed.add(url);
        },
      });
      this.howls.set(url, h);
    }
    return h;
  }

  /** Köşe değişimi: eski katmanlar söner, yeni köşenin yatakları belirir (çapraz geçiş). */
  async setCorner(id: string): Promise<void> {
    const my = ++this.token;
    this.corner = id;
    await this.loadCommon();
    const m = id ? await fetchManifest(id) : null;
    if (my !== this.token) return;
    // eski köşeye ait anahtarları çıkar, ortakları geri yükle (köşe ortak anahtarı ezmiş olabilir)
    for (const [k, e] of [...this.defs]) if (!e.common) this.defs.delete(k);
    for (const [k, def] of Object.entries(this.commonSounds)) if (!this.defs.get(k)?.common) this.register(k, def, `${AUDIO_ROOT}common/`, true);
    // bütçe: genel + grup kuralları (köşe ezebilir), kedi miyav bütçesi grubu
    this.budget = new Budget({ ...this.commonGlobal, ...(m?.globalRules ?? {}) });
    for (const [g, r] of Object.entries({ ...this.commonGroups, ...(m?.groups ?? {}) })) this.budget.setGroup(g, r);
    if (m?.meowBudget) {
      const b = m.meowBudget;
      this.budget.setGroup(b.group ?? `${id}-vokal`, { minGapMs: b.minGapMs, maxGapMs: b.maxGapMsAtLowActivity, maxPerMinute: b.maxPerMinute, gapJitter: b.gapJitter ?? 0.15 });
    }
    const base = `${AUDIO_ROOT}${id}/`;
    const sounds = m ? (m.sounds ?? legacySounds(m)) : {};
    for (const [k, def] of Object.entries(sounds)) this.register(k, def, base, false);
    // önceki köşenin artık kullanılmayan dosyaları (sönen katmanlar hariç)
    for (const url of [...this.howls.keys()]) this.maybeUnload(url);

    // katmanlar: eskiler söner
    for (const l of this.layers) {
      l.target = 0;
      l.speed = 1 / CORNER_FADE_OUT_MS;
    }
    this.tempo = null;
    this.pendingTempo = null;
    this.tempoVariants = [];
    const tv = m?.tempoVariants?.variants?.filter((v) => sounds[v.key]) ?? [];
    if (tv.length) {
      this.tempoVariants = tv;
      // tüm tempo döngüleri önceden çözülür: geçiş anında bekleme olmasın
      for (const v of tv) {
        const u = this.defs.get(v.key)?.urls[0];
        if (u) this.howl(u, true);
      }
      this.tempoXfadeMs = m?.tempoVariants?.crossfadeMs ?? 1500;
      this.tempo = new TempoGovernor(tv, m?.tempoVariants?.hysteresis ?? 0.1, m?.tempoVariants?.minDwellMs ?? 8000);
      // köşe açılışı ağır halayla başlar (manifest `start`), sonra beğeni temposuna göre değişir
      const start = m?.tempoVariants?.start && tv.some((v) => v.key === m.tempoVariants?.start) ? (m.tempoVariants.start as string) : (tv[0] as TempoVariant).key;
      this.tempo.force(start, performance.now());
      this.startLayer(start, 'music', 1, 0, CORNER_FADE_IN_MS, tv.find((v) => v.key === start));
    } else if (m?.layers) {
      const gains = m.layers.gains ?? {};
      for (const k of [...(m.layers.always ?? []), ...(m.layers.optional ?? [])]) {
        const def = sounds[k];
        if (!def) continue;
        this.startLayer(k, def.category === 'ambience' ? 'ambience' : 'music', gains[k] ?? 1, 0, CORNER_FADE_IN_MS);
      }
    } else if (sounds.music) this.startLayer('music', 'music', 1, 0, CORNER_FADE_IN_MS);
    this.hasMusic = this.layers.some((l) => l.target > 0 && l.kind === 'music');
  }

  private startLayer(key: string, kind: 'music' | 'ambience', gain: number, offsetMs: number, fadeMs: number, tempo?: TempoVariant): Layer | null {
    const e = this.defs.get(key);
    const url = e?.urls[0];
    if (!e || !url || this.failed.has(url)) return null;
    const howl = this.howl(url, true);
    howl.loop(true);
    const id = howl.play();
    howl.volume(0, id);
    if (offsetMs > 0) howl.seek(offsetMs / 1000, id);
    const l: Layer = { key, url, howl, id, kind, gain: gain * (e.def.gain ?? 1), fade: 0, target: 1, speed: 1 / Math.max(1, fadeMs), vol: -1, tempo };
    this.layers.push(l);
    return l;
  }

  // ---------------- ayarlar ----------------

  apply(s: AudioSettings & { masterVolume?: number }): void {
    this.settings = { musicVolume: s.musicVolume, sfxVolume: s.sfxVolume, muted: s.muted };
    this.master = typeof s.masterVolume === 'number' ? Math.max(0, Math.min(1, s.masterVolume)) : 1;
    try {
      Howler.mute(s.muted);
    } catch {
      /* yoksay */
    }
  }

  sfxVol(): number {
    return this.settings.muted ? 0 : this.settings.sfxVolume * this.master;
  }
  musicVol(): number {
    return this.settings.muted ? 0 : this.settings.musicVolume * this.master;
  }
  private ambienceVol(): number {
    if (this.settings.muted) return 0;
    const m = this.settings.musicVolume;
    return (m > 0.001 ? m : Math.min(AMBIENCE_FLOOR, this.settings.sfxVolume)) * this.master;
  }

  /** 0..1 — grup boşluklarını ölçekler (kedi miyav bütçesi: sakin ~6 sn, kalabalık ~3 sn) */
  setActivity(a: number): void {
    this.budget.activity = Math.max(0, Math.min(1, a));
  }

  locked(): boolean {
    const ctx = Howler.ctx as AudioContext | undefined;
    return !!ctx && ctx.state !== 'running';
  }

  has(key: string): boolean {
    const e = this.defs.get(key);
    return !!e && e.urls.some((u) => !this.failed.has(u));
  }

  // ---------------- çalma ----------------

  play(key: string, o: PlayOpts = {}): PlayResult {
    const now = performance.now();
    const e = this.defs.get(key);
    if (!e || e.def.loop) return 'missing';
    const usable = e.urls.filter((u) => !this.failed.has(u));
    if (!usable.length) return 'missing';
    if (this.sfxVol() <= 0.001) return 'muted';
    if (this.locked()) return 'locked';
    const def = o.priority !== undefined ? { ...e.def, priority: o.priority } : e.def;
    const gname = def.group ?? key;
    const d = this.budget.check(key, def, now, this.voices);
    if (!d.ok) {
      this.byGroup.add(gname, false, now, d.reason);
      this.byKey.add(key, false, now, d.reason);
      return 'dropped';
    }
    if (d.preempt) this.stopVoice(d.preempt);
    this.budget.commit(key, def, now);
    const vi = this.rot.next(key, usable.length);
    const url = usable[vi] as string;
    const howl = this.howl(url, false);
    const rate = semisToRate((o.semis ?? 0) + jitterSemis(def, Math.random()));
    try {
      const id = howl.play();
      howl.volume(Math.min(1, this.sfxVol() * (def.gain ?? 1) * (o.gain ?? 1)), id);
      if (Math.abs(rate - 1) > 0.002) howl.rate(rate, id);
      const di = e.urls.indexOf(url);
      const dur = (def.durationMs?.[di] ?? def.durationMs?.[0] ?? 800) / rate;
      this.voices.push({ key, priority: def.priority ?? 50, endAt: now + dur, ref: { howl, id } });
      if ((def.duckMusic ?? 0) > 0) this.ducks.push({ start: now, end: now + dur, db: def.duckMusic as number });
    } catch {
      return 'missing';
    }
    this.byGroup.add(gname, true, now);
    this.byKey.add(key, true, now);
    return 'played';
  }

  private stopVoice(v: Voice): void {
    const r = v.ref as { howl: Howl; id: number } | undefined;
    try {
      r?.howl.stop(r.id);
    } catch {
      /* yoksay */
    }
    v.endAt = 0;
  }

  /** Meydan: tempo değeri (sunucu `scene.tempo`) → bant seçimi, ölçü başında dosya değişimi */
  setTempo(value: number): void {
    if (!this.tempo || this.pendingTempo) return;
    const now = performance.now();
    const next = this.tempo.update(value, now);
    if (!next) return;
    const cur = this.layers.find((l) => l.tempo && l.target > 0);
    if (!cur?.tempo) {
      this.pendingTempo = { key: next, at: now };
      return;
    }
    let pos = 0;
    try {
      pos = Number(cur.howl.seek(cur.id)) * 1000 || 0;
    } catch {
      pos = 0;
    }
    this.pendingTempo = { key: next, at: now + msToNextBar(pos, cur.tempo.bpm, cur.tempo.beatsPerBar ?? 4) };
  }

  private fireTempo(key: string): void {
    const v = this.tempoVariants.find((x) => x.key === key);
    if (!v) return;
    const cur = this.layers.find((l) => l.tempo && l.target > 0);
    let offset = 0;
    if (cur?.tempo) {
      try {
        const pos = Number(cur.howl.seek(cur.id)) * 1000 || 0;
        const oldDur = (cur.howl.duration() || 0) * 1000;
        const ne = this.defs.get(key);
        const newDur = ((ne && this.howls.get(ne.urls[0] as string)?.duration()) || 0) * 1000;
        offset = alignedStartMs(pos, oldDur, newDur, v.bpm, v.beatsPerBar ?? 4);
      } catch {
        offset = 0;
      }
      cur.target = 0;
      cur.speed = 1 / this.tempoXfadeMs;
    }
    this.startLayer(key, 'music', 1, offset, this.tempoXfadeMs, v);
  }

  get tempoBand(): string | null {
    return this.tempo?.current ?? null;
  }

  /** Her karede (main.ts ticker): kısma zarfı, katman geçişleri, biten sesler */
  update(): void {
    const now = performance.now();
    const dt = this.lastNow ? Math.min(250, now - this.lastNow) : 16;
    this.lastNow = now;
    if (this.pendingTempo && now >= this.pendingTempo.at) {
      const k = this.pendingTempo.key;
      this.pendingTempo = null;
      this.fireTempo(k);
    }
    const g = this.budget.global;
    pruneDucks(this.ducks, now, g.duckReleaseMs);
    const duck = duckGain(this.ducks, now, g.duckAttackMs, g.duckReleaseMs);
    const mv = this.musicVol();
    const av = this.ambienceVol();
    for (let i = this.layers.length - 1; i >= 0; i--) {
      const l = this.layers[i] as Layer;
      if (l.fade !== l.target) {
        const step = l.speed * dt;
        l.fade = l.fade < l.target ? Math.min(l.target, l.fade + step) : Math.max(l.target, l.fade - step);
      }
      if (l.target === 0 && l.fade <= 0) {
        try {
          l.howl.stop(l.id);
        } catch {
          /* yoksay */
        }
        this.layers.splice(i, 1);
        this.maybeUnload(l.url);
        continue;
      }
      // eşit-güce yakın geçiş (sin eğrisi) — doğrusal fade ortada çukur yapmasın
      const f = Math.sin((l.fade * Math.PI) / 2);
      const v = Math.min(1, f * l.gain * duck * (l.kind === 'ambience' ? av : mv));
      if (Math.abs(v - l.vol) > 0.003) {
        l.vol = v;
        try {
          l.howl.volume(v, l.id);
        } catch {
          /* yoksay */
        }
      }
    }
    for (let i = this.voices.length - 1; i >= 0; i--) if ((this.voices[i] as Voice).endAt <= now) this.voices.splice(i, 1);
    this.hasMusic = this.layers.some((l) => l.target > 0 && l.kind === 'music');
  }

  /** Köşeye ait (ortak olmayan) ve artık kullanılmayan dosyayı bellekten at */
  private maybeUnload(url: string): void {
    if (this.layers.some((l) => l.url === url)) return;
    for (const e of this.defs.values()) if (e.urls.includes(url)) return;
    const h = this.howls.get(url);
    if (!h) return;
    this.howls.delete(url);
    try {
      h.unload();
    } catch {
      /* yoksay */
    }
  }

  // ---------------- ölçüm (?debug=1) ----------------

  debug(): Record<string, unknown> {
    const now = performance.now();
    return {
      corner: this.corner,
      locked: this.locked(),
      tempo: this.tempoBand,
      layers: this.layers.map((l) => ({ key: l.key, kind: l.kind, fade: Math.round(l.fade * 100) / 100, vol: Math.round(l.vol * 1000) / 1000 })),
      voices: this.voices.filter((v) => v.endAt > now).map((v) => v.key),
      activity: this.budget.activity,
      perMinuteByGroup: this.byGroup.perMinute(now),
      perMinuteByKey: this.byKey.perMinute(now),
      totalsByGroup: Object.fromEntries(this.byGroup.total),
      totalsByKey: Object.fromEntries(this.byKey.total),
      failed: [...this.failed],
    };
  }

  private rec: { r: MediaRecorder; chunks: Blob[]; node: MediaStreamAudioDestinationNode } | null = null;

  /** Ana çıkışı (howler + sentez) MediaRecorder ile kaydetmeye başlar */
  startCapture(): boolean {
    const ctx = Howler.ctx as AudioContext | undefined;
    const master = (Howler as unknown as { masterGain?: GainNode }).masterGain;
    if (!ctx || !master || this.rec) return false;
    const node = ctx.createMediaStreamDestination();
    master.connect(node);
    const r = new MediaRecorder(node.stream, { mimeType: 'audio/webm;codecs=opus' });
    const chunks: Blob[] = [];
    r.ondataavailable = (ev) => {
      if (ev.data.size) chunks.push(ev.data);
    };
    r.start(1000);
    this.rec = { r, chunks, node };
    return true;
  }

  /** kaydı bitirir → base64 (audio/webm) */
  async stopCapture(): Promise<string> {
    const rec = this.rec;
    if (!rec) return '';
    this.rec = null;
    await new Promise<void>((res) => {
      rec.r.onstop = () => res();
      rec.r.stop();
    });
    try {
      (Howler as unknown as { masterGain: GainNode }).masterGain.disconnect(rec.node);
    } catch {
      /* yoksay */
    }
    const buf = new Uint8Array(await new Blob(rec.chunks, { type: 'audio/webm' }).arrayBuffer());
    let s = '';
    for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode(...buf.subarray(i, i + 0x8000));
    return btoa(s);
  }
}
