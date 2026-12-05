import type { AudioSettings } from '../../../shared/protocol.js';
import type { AudioManager } from '../../../../web/overlay/src/audio.js';
import type { SynthOut } from '../../../../web/overlay/src/audioSynth.js';

/**
 * Kedi sesleri → Ses Yönetmeni (assets/audio/kedi/manifest.json, docs/ses-tasarimi.md §5.4).
 *   miyav  : yetişkin `miyav` (arada selam `trill`), yavru (perde ≥ 1,3) `miyav_yavru`; kedi başına sabit perde −2…+2 yarım ses
 *   purr / hiss / crunch / bell / pop : aynı adlı manifest anahtarı; swat ("pıt!") → `pop`
 * Tüm vokaller (`kedi-vokal` grubu) ORTAK miyav bütçesine tabidir: iki vokal arası lerp(6, 3 sn, aktiflik), ≤ 16/dk;
 * bütçeye takılan ses düşer (kuyruk yok). Dosya yüklenemezse eski WebAudio sentezi çalar (aynı bağlam).
 */
export type KediSfx = 'miyav' | 'purr' | 'crunch' | 'bell' | 'pop' | 'hiss' | 'swat';

/** kedinin sahnedeki perde çarpanı (yetişkin 0,85–1,18, yavru 1,35–1,68) → yarım ses (±2) */
export function catSemis(pitch: number): { kitten: boolean; semis: number } {
  const kitten = pitch >= 1.3;
  const s = 12 * Math.log2(pitch / (kitten ? 1.5 : 1));
  return { kitten, semis: Math.max(-2, Math.min(2, s)) };
}

export class KediSounds {
  constructor(private readonly am: AudioManager) {}

  /** ayarlar Ses Yönetmeninde (main.ts) uygulanır; uyumluluk için duruyor */
  apply(_s: AudioSettings): void {}

  /**
   * @param pitch kedi başına sabit perde çarpanı (yavrular yüksek)
   * @param _gap eski yerel seyreltme (artık bütçe yönetmende)
   */
  play(name: KediSfx, pitch = 1, _gap = 0): void {
    let key: string = name;
    let semis = 0;
    let gain = 1;
    if (name === 'miyav') {
      const c = catSemis(pitch);
      semis = c.semis;
      key = c.kitten ? 'miyav_yavru' : Math.random() < 0.25 ? 'trill' : 'miyav';
    } else if (name === 'hiss') semis = catSemis(pitch).semis * 0.5;
    else if (name === 'swat') {
      key = 'pop';
      gain = 0.7;
    }
    const r = this.am.play(key, { semis, gain });
    if (r === 'missing') this.synth(name, pitch);
  }

  // ---------------- sentez yedeği ----------------

  private synth(name: KediSfx, pitch: number): void {
    const o = this.am.synth();
    if (!o) return;
    const v = this.am.sfxVolume();
    if (v <= 0.01) return;
    const t = o.ctx.currentTime + 0.01;
    try {
      switch (name) {
        case 'miyav':
          this.meow(o, t, v * 0.5, pitch);
          break;
        case 'purr':
          this.purr(o, t, v * 0.5);
          break;
        case 'crunch':
          for (let i = 0; i < 3; i++) this.hiss(o, t + i * 0.055 + Math.random() * 0.02, 0.04, v * 0.25, 2400 + Math.random() * 1600, 2.5);
          break;
        case 'bell':
          for (let i = 0; i < 3; i++) {
            const tt = t + i * 0.09;
            for (const f of [2637, 3520, 4699]) this.tone(o, tt, f * (1 + i * 0.01), 0.35, v * 0.05);
          }
          break;
        case 'pop':
          this.tone(o, t, 520, 0.12, v * 0.2, 'sine', 980);
          break;
        case 'hiss':
          this.hiss(o, t, 0.34, v * 0.16, 5200 * pitch, 0.9);
          break;
        case 'swat':
          this.tone(o, t, 880, 0.07, v * 0.14, 'triangle', 560);
          break;
      }
    } catch {
      /* ses hatası oyunu durdurmaz */
    }
  }

  private tone(o: SynthOut, t: number, f: number, dur: number, vol: number, type: OscillatorType = 'sine', f1?: number): void {
    const c = o.ctx;
    const osc = c.createOscillator();
    const g = c.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(f, t);
    if (f1) osc.frequency.exponentialRampToValueAtTime(f1, t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, vol), t + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(g).connect(o.out);
    osc.start(t);
    osc.stop(t + dur + 0.02);
  }

  private hiss(o: SynthOut, t: number, dur: number, vol: number, freq: number, q: number): void {
    const c = o.ctx;
    const s = c.createBufferSource();
    s.buffer = o.noise;
    const f = c.createBiquadFilter();
    f.type = 'bandpass';
    f.frequency.value = freq;
    f.Q.value = q;
    const g = c.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f).connect(g).connect(o.out);
    s.start(t, Math.random() * 0.4);
    s.stop(t + dur + 0.02);
  }

  /** "mi-yaav": perde yükselip iner, ikinci formant açılır (i → a), sonda kapanır (v) */
  private meow(o: SynthOut, t: number, vol: number, pitch: number): void {
    const c = o.ctx;
    const dur = 0.5 + Math.random() * 0.18;
    const p = pitch * (0.94 + Math.random() * 0.12);
    const osc = c.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(520 * p, t);
    osc.frequency.linearRampToValueAtTime(820 * p, t + dur * 0.35);
    osc.frequency.exponentialRampToValueAtTime(470 * p, t + dur);
    const vib = c.createOscillator();
    vib.frequency.value = 6;
    const vg = c.createGain();
    vg.gain.value = 9 * p;
    vib.connect(vg).connect(osc.frequency);
    const f1 = c.createBiquadFilter();
    f1.type = 'bandpass';
    f1.Q.value = 5;
    f1.frequency.setValueAtTime(900 * p, t);
    f1.frequency.linearRampToValueAtTime(1300 * p, t + dur * 0.4);
    f1.frequency.linearRampToValueAtTime(700 * p, t + dur);
    const f2 = c.createBiquadFilter();
    f2.type = 'bandpass';
    f2.Q.value = 7;
    f2.frequency.setValueAtTime(2600 * p, t);
    f2.frequency.linearRampToValueAtTime(1900 * p, t + dur * 0.5);
    f2.frequency.linearRampToValueAtTime(1300 * p, t + dur);
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.06);
    g.gain.setValueAtTime(vol * 0.9, t + dur * 0.6);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    const g2 = c.createGain();
    g2.gain.value = 0.6;
    osc.connect(f1).connect(g);
    osc.connect(f2).connect(g2).connect(g);
    g.connect(o.out);
    osc.start(t);
    vib.start(t);
    osc.stop(t + dur + 0.05);
    vib.stop(t + dur + 0.05);
  }

  private purr(o: SynthOut, t: number, vol: number): void {
    const c = o.ctx;
    const dur = 1.4;
    const s = c.createBufferSource();
    s.buffer = o.noise;
    s.loop = true;
    const f = c.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = 260;
    const am = c.createGain();
    am.gain.value = 0;
    const lfo = c.createOscillator();
    lfo.frequency.value = 26;
    const lg = c.createGain();
    lg.gain.value = 0.5;
    lfo.connect(lg).connect(am.gain);
    const env = c.createGain();
    env.gain.setValueAtTime(0.0001, t);
    env.gain.exponentialRampToValueAtTime(vol, t + 0.25);
    env.gain.setValueAtTime(vol, t + dur - 0.4);
    env.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f).connect(am).connect(env).connect(o.out);
    s.start(t);
    lfo.start(t);
    s.stop(t + dur + 0.05);
    lfo.stop(t + dur + 0.05);
  }

  destroy(): void {
    /* paylaşılan bağlam: kapatılmaz */
  }
}
