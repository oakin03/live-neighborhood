import type { AudioSettings } from '../../../shared/protocol.js';
import type { AudioManager } from '../../../../web/overlay/src/audio.js';

export type MacSound = 'whistle' | 'whistleLong' | 'whistleEnd' | 'kick' | 'cheer' | 'roar' | 'horn' | 'ooh' | 'pop' | 'clap';

/**
 * Sokak Maçı sesleri — dosyasız, telifsiz WebAudio sentezi:
 *   whistle     : kısa hakem düdüğü (titreşimli yüksek ton) · whistleLong: devre/başlama · whistleEnd: üç düdük (maç sonu)
 *   kick        : topa vuruş "püt" (alçak sinüs düşüşü + kısa tık)
 *   cheer       : kısa tezahürat kabarması (bant süzgeçli gürültü) · roar: gol coşkusu (uzun, kalabalık)
 *   horn        : gol borusu (üç sesli testere akoru) · ooh: kalabalığın "ooo"su (kurtarış)
 *   pop / clap  : küçük bildirim / alkış
 * Hepsi hız sınırlıdır (aynı ses en erken `gap` ms sonra tekrar). İsteğe bağlı ezme:
 * assets/audio/mac/manifest.json → { "sfx": { "whistle": "x.ogg", ... } } — dosya varsa AudioManager (howler) çalar.
 * Tarayıcı sesi engellerse her çağrı sessizce hiçbir şey yapmaz.
 */
export class MacSounds {
  private ctx: AudioContext | null = null;
  private failed = false;
  private master: GainNode | null = null;
  private noise: AudioBuffer | null = null;
  private vol = 0.8;
  private muted = false;
  private readonly last = new Map<string, number>();
  private manifest = new Set<string>();

  constructor(private readonly am: AudioManager) {
    void fetch('/assets/audio/mac/manifest.json', { cache: 'no-cache' })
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
        this.master.connect(this.ctx.createDynamicsCompressor()).connect(this.ctx.destination);
        const len = Math.floor(this.ctx.sampleRate * 1.2);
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

  play(name: MacSound, gap = 160): void {
    if (this.muted || this.vol <= 0.01) return;
    const nowMs = performance.now();
    if (nowMs - (this.last.get(name) ?? -1e9) < gap) return;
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
        case 'whistle':
          this.whistle(c, t, 0.22, v * 0.16);
          break;
        case 'whistleLong':
          this.whistle(c, t, 0.18, v * 0.16);
          this.whistle(c, t + 0.26, 0.6, v * 0.16);
          break;
        case 'whistleEnd':
          this.whistle(c, t, 0.3, v * 0.16);
          this.whistle(c, t + 0.42, 0.3, v * 0.16);
          this.whistle(c, t + 0.84, 0.9, v * 0.16);
          break;
        case 'kick':
          this.tone(c, t, 150, 0.16, v * 0.42, 'sine', 55);
          this.band(c, t, 0.03, v * 0.2, 2600, 1.5, 0, 0);
          break;
        case 'cheer':
          this.band(c, t, 1.4, v * 0.1, 1300, 0.7, 0.35, 0.6);
          break;
        case 'roar':
          this.band(c, t, 3.2, v * 0.16, 1100, 0.5, 0.25, 1.4);
          this.band(c, t + 0.1, 2.8, v * 0.08, 2600, 0.8, 0.3, 1.2);
          break;
        case 'horn':
          for (const f of [233, 294, 349]) this.tone(c, t, f, 1.1, v * 0.05, 'sawtooth', f * 0.99, 900);
          break;
        case 'ooh': {
          // kalabalık "ooo": alçak formantlı, iniş
          this.band(c, t, 1.3, v * 0.12, 520, 2.2, 0.15, 0.7, 380);
          break;
        }
        case 'pop':
          this.tone(c, t, 520, 0.12, v * 0.18, 'sine', 980);
          break;
        case 'clap':
          for (let i = 0; i < 6; i++) this.band(c, t + i * 0.09 + Math.random() * 0.03, 0.05, v * 0.12, 1800, 1.2, 0, 0);
          break;
      }
    } catch {
      /* ses hatası oyunu durdurmaz */
    }
  }

  private whistle(c: AudioContext, t: number, dur: number, vol: number): void {
    const o = c.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime(2900, t);
    const lfo = c.createOscillator();
    lfo.frequency.value = 38;
    const lg = c.createGain();
    lg.gain.value = 130;
    lfo.connect(lg).connect(o.frequency);
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.02);
    g.gain.setValueAtTime(vol, t + dur - 0.04);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(this.master as GainNode);
    o.start(t);
    lfo.start(t);
    o.stop(t + dur + 0.02);
    lfo.stop(t + dur + 0.02);
  }

  private tone(c: AudioContext, t: number, f: number, dur: number, vol: number, type: OscillatorType = 'sine', f1?: number, lp?: number): void {
    const o = c.createOscillator();
    const g = c.createGain();
    o.type = type;
    o.frequency.setValueAtTime(f, t);
    if (f1) o.frequency.exponentialRampToValueAtTime(f1, t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, vol), t + 0.012);
    g.gain.setValueAtTime(Math.max(0.0002, vol), t + dur * 0.7);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    if (lp) {
      const f2 = c.createBiquadFilter();
      f2.type = 'lowpass';
      f2.frequency.value = lp;
      o.connect(f2).connect(g);
    } else o.connect(g);
    g.connect(this.master as GainNode);
    o.start(t);
    o.stop(t + dur + 0.02);
  }

  /** Bant süzgeçli gürültü; atak/bırakma (sn) ile kalabalık kabarması. */
  private band(c: AudioContext, t: number, dur: number, vol: number, freq: number, q: number, attack: number, release: number, freqEnd?: number): void {
    const s = c.createBufferSource();
    s.buffer = this.noise;
    const f = c.createBiquadFilter();
    f.type = 'bandpass';
    f.frequency.setValueAtTime(freq, t);
    if (freqEnd) f.frequency.exponentialRampToValueAtTime(freqEnd, t + dur);
    f.Q.value = q;
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, vol), t + Math.max(0.005, attack));
    g.gain.setValueAtTime(Math.max(0.0002, vol), t + Math.max(attack, dur - release));
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f)
      .connect(g)
      .connect(this.master as GainNode);
    s.start(t, Math.random() * 0.2);
    s.stop(t + dur + 0.02);
  }

  destroy(): void {
    void this.ctx?.close().catch(() => undefined);
    this.ctx = null;
  }
}
