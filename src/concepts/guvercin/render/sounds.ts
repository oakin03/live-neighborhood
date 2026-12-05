import type { AudioSettings } from '../../../shared/protocol.js';
import type { AudioManager } from '../../../../web/overlay/src/audio.js';

/**
 * Güvercin sesleri — dosyasız, telifsiz WebAudio sentezi (sakin, kısık, hız sınırlı):
 *   coo     : "hu-hu-rrr" — iki yumuşak üçgen ton (380→300 Hz), hafif titreşim + alçak geçiren süzgeç
 *   flutter : kanat çırpışı — 18 Hz genlik modülasyonlu, bantlı gürültü (havalanış)
 *   clap    : kanat şaklaması — iki kısa gürültü patlaması (taklacı)
 *   whoosh  : büyük uçuş — süzgeci kayan gürültü
 *   peck    : minik "tık" (yem gagalama)
 *   chime   : süs açılışı — yumuşak çan (3 kısmi ton)
 *   pop     : hediye / halka "pıt"
 * İsteğe bağlı ezme: assets/audio/guvercin/manifest.json → { "sfx": { "coo": "x.ogg", ... } } — dosya varsa
 * AudioManager (howler) çalar. Tarayıcı sesi engellerse her çağrı sessizce hiçbir şey yapmaz.
 */
export type GuvercinSfx = 'coo' | 'flutter' | 'clap' | 'whoosh' | 'peck' | 'chime' | 'pop';

export class GuvercinSounds {
  private ctx: AudioContext | null = null;
  private failed = false;
  private master: GainNode | null = null;
  private noise: AudioBuffer | null = null;
  private vol = 0.8;
  private muted = false;
  private readonly last = new Map<string, number>();
  private manifest = new Set<string>();
  /** saniyedeki toplam ses sınırı (kalabalıkta kakofoni olmasın) */
  private budgetT = 0;
  private budget = 0;

  constructor(private readonly am: AudioManager) {
    void fetch('/assets/audio/guvercin/manifest.json', { cache: 'no-cache' })
      .then((r) => (r.ok ? (r.json() as Promise<{ sfx?: Record<string, string> }>) : null))
      .then((m) => {
        if (m?.sfx) this.manifest = new Set(Object.keys(m.sfx));
      })
      .catch(() => undefined);
  }

  apply(s: AudioSettings): void {
    this.vol = s.sfxVolume;
    this.muted = s.muted;
  }

  private ac(): AudioContext | null {
    if (this.failed) return null;
    if (!this.ctx) {
      try {
        const AC = (window as unknown as { AudioContext?: typeof AudioContext }).AudioContext;
        if (!AC) {
          this.failed = true;
          return null;
        }
        this.ctx = new AC();
        this.master = this.ctx.createGain();
        this.master.gain.value = 0.6;
        const lp = this.ctx.createBiquadFilter();
        lp.type = 'lowpass';
        lp.frequency.value = 7000;
        this.master.connect(lp).connect(this.ctx.createDynamicsCompressor()).connect(this.ctx.destination);
        const len = Math.floor(this.ctx.sampleRate * 0.8);
        this.noise = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
        const d = this.noise.getChannelData(0);
        for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
      } catch {
        this.failed = true;
        return null;
      }
    }
    if (this.ctx.state === 'suspended') void this.ctx.resume().catch(() => undefined);
    return this.ctx.state === 'running' ? this.ctx : null;
  }

  /** @param pitch 0.85..1.2 (güvercin başına sabit) @param gap aynı sesin en kısa tekrar aralığı (ms) */
  play(name: GuvercinSfx, pitch = 1, gap = 300): void {
    if (this.muted || this.vol <= 0.01) return;
    const nowMs = performance.now();
    if (nowMs - (this.last.get(name) ?? 0) < gap) return;
    if (nowMs - this.budgetT > 1000) {
      this.budgetT = nowMs;
      this.budget = 0;
    }
    if (++this.budget > 6) return;
    this.last.set(name, nowMs);
    if (this.manifest.has(name)) {
      this.am.play(name);
      return;
    }
    const c = this.ac();
    if (!c || !this.master || !this.noise) return;
    const t = c.currentTime + 0.01;
    const v = this.vol;
    try {
      switch (name) {
        case 'coo':
          this.coo(c, t, v * 0.32, pitch);
          break;
        case 'flutter':
          this.flutter(c, t, v * 0.22, 0.55);
          break;
        case 'clap':
          this.noiseHit(c, t, 0.05, v * 0.3, 1600, 1.2);
          this.noiseHit(c, t + 0.11, 0.05, v * 0.25, 1800, 1.2);
          break;
        case 'whoosh':
          this.whoosh(c, t, v * 0.22);
          break;
        case 'peck':
          this.tone(c, t, 1900 * pitch, 0.035, v * 0.06, 'triangle', 1500);
          break;
        case 'chime':
          for (const [i, f] of [1046.5, 1318.5, 1568].entries()) this.tone(c, t + i * 0.08, f, 0.9, v * 0.07, 'sine');
          break;
        case 'pop':
          this.tone(c, t, 540, 0.12, v * 0.16, 'sine', 980);
          break;
      }
    } catch {
      /* ses hatası oyunu durdurmaz */
    }
  }

  private tone(c: AudioContext, t: number, f: number, dur: number, vol: number, type: OscillatorType = 'sine', f1?: number): void {
    const o = c.createOscillator();
    const g = c.createGain();
    o.type = type;
    o.frequency.setValueAtTime(f, t);
    if (f1) o.frequency.exponentialRampToValueAtTime(f1, t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, vol), t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(this.master as GainNode);
    o.start(t);
    o.stop(t + dur + 0.02);
  }

  private noiseHit(c: AudioContext, t: number, dur: number, vol: number, freq: number, q: number): void {
    const s = c.createBufferSource();
    s.buffer = this.noise;
    const f = c.createBiquadFilter();
    f.type = 'bandpass';
    f.frequency.value = freq;
    f.Q.value = q;
    const g = c.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f)
      .connect(g)
      .connect(this.master as GainNode);
    s.start(t, Math.random() * 0.5);
    s.stop(t + dur + 0.02);
  }

  /** "hu-huu-rrr": iki hece + titreşimli kuyruk */
  private coo(c: AudioContext, t: number, vol: number, pitch: number): void {
    const p = pitch * (0.96 + Math.random() * 0.08);
    const lp = c.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 900;
    lp.connect(this.master as GainNode);
    const syll = (t0: number, dur: number, f0: number, f1: number, v: number, trem: number) => {
      const o = c.createOscillator();
      o.type = 'triangle';
      o.frequency.setValueAtTime(f0 * p, t0);
      o.frequency.linearRampToValueAtTime(f1 * p, t0 + dur);
      const g = c.createGain();
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.exponentialRampToValueAtTime(v, t0 + 0.06);
      g.gain.setValueAtTime(v * 0.85, t0 + dur * 0.6);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      // "rrr": hızlı genlik titreşimi
      const lfo = c.createOscillator();
      lfo.frequency.value = trem;
      const lg = c.createGain();
      lg.gain.value = v * 0.45;
      lfo.connect(lg).connect(g.gain);
      o.connect(g).connect(lp);
      o.start(t0);
      lfo.start(t0);
      o.stop(t0 + dur + 0.05);
      lfo.stop(t0 + dur + 0.05);
    };
    syll(t, 0.16, 360, 400, vol * 0.7, 6);
    syll(t + 0.22, 0.42, 410, 300, vol, 22);
  }

  private flutter(c: AudioContext, t: number, vol: number, dur: number): void {
    const s = c.createBufferSource();
    s.buffer = this.noise;
    s.loop = true;
    const f = c.createBiquadFilter();
    f.type = 'bandpass';
    f.frequency.value = 900;
    f.Q.value = 0.8;
    const am = c.createGain();
    am.gain.value = 0.4;
    const lfo = c.createOscillator();
    lfo.type = 'square';
    lfo.frequency.value = 17;
    const lg = c.createGain();
    lg.gain.value = 0.4;
    lfo.connect(lg).connect(am.gain);
    const env = c.createGain();
    env.gain.setValueAtTime(0.0001, t);
    env.gain.exponentialRampToValueAtTime(vol, t + 0.05);
    env.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f)
      .connect(am)
      .connect(env)
      .connect(this.master as GainNode);
    s.start(t, Math.random() * 0.3);
    lfo.start(t);
    s.stop(t + dur + 0.05);
    lfo.stop(t + dur + 0.05);
  }

  private whoosh(c: AudioContext, t: number, vol: number): void {
    const dur = 1.4;
    const s = c.createBufferSource();
    s.buffer = this.noise;
    s.loop = true;
    const f = c.createBiquadFilter();
    f.type = 'bandpass';
    f.Q.value = 1.2;
    f.frequency.setValueAtTime(300, t);
    f.frequency.exponentialRampToValueAtTime(1800, t + dur * 0.5);
    f.frequency.exponentialRampToValueAtTime(500, t + dur);
    const env = c.createGain();
    env.gain.setValueAtTime(0.0001, t);
    env.gain.exponentialRampToValueAtTime(vol, t + 0.4);
    env.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f)
      .connect(env)
      .connect(this.master as GainNode);
    s.start(t);
    s.stop(t + dur + 0.05);
    this.flutter(c, t + 0.1, vol * 0.8, 0.9);
  }

  destroy(): void {
    void this.ctx?.close().catch(() => undefined);
    this.ctx = null;
  }
}
