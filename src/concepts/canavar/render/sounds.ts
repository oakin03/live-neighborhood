import type { AudioSettings } from '../../../shared/protocol.js';
import type { AudioManager } from '../../../../web/overlay/src/audio.js';
import type { SynthOut } from '../../../../web/overlay/src/audioSynth.js';

/**
 * Canavar sesleri → Ses Yönetmeni (assets/audio/canavar/manifest.json, docs/ses-tasarimi.md §5.5).
 * Sahne adı → manifest anahtarı:
 *   grunt (uyandı) / coo (sevgi, sarılma) / pop (yeni oyuncak) → `giggle`
 *   munch → `munch` (alt bütçe: ≥ 2,5 sn, ≤ 10/dk — tek başına vokal bütçesini doldurmasın)
 *   burp → `burp`, roar → `roar`, sneeze → `sneeze`, snore (uykulu) → `yawn`
 *   pollStart → ortak `vote_start`, pollResult → ortak `vote_result`
 *   stageUp(1) → `hatch`, stageUp(2+) → `roar` + 1,1 sn sonra `grow`
 * Hepsi `canavar-vokal` grubunda (≥ 1,5 sn arayla, ≤ 20/dk). Aşamaya göre perde: yavru ince, efsane kalın (±3 yarım ses).
 * Dosya yüklenemezse eski WebAudio sentezi çalar (paylaşılan bağlam).
 */
export type CanavarSfx = 'grunt' | 'munch' | 'burp' | 'roar' | 'sneeze' | 'coo' | 'snore' | 'pop' | 'chime' | 'pollStart' | 'pollResult';

const KEY: Record<CanavarSfx, string> = {
  grunt: 'giggle',
  coo: 'giggle',
  pop: 'giggle',
  munch: 'munch',
  burp: 'burp',
  roar: 'roar',
  sneeze: 'sneeze',
  snore: 'yawn',
  chime: 'vote_result',
  pollStart: 'vote_start',
  pollResult: 'vote_result',
};

/** sahne perde çarpanı (yavru 1,5 … efsane 0,75) → yarım ses (yarı ölçekli, ±3) */
export const stageSemis = (pitch: number): number => Math.max(-3, Math.min(3, 6 * Math.log2(pitch)));

export class CanavarSounds {
  private timer: ReturnType<typeof setTimeout> | null = null;

  constructor(private readonly am: AudioManager) {}

  /** ayarlar Ses Yönetmeninde uygulanır; uyumluluk için duruyor */
  apply(_s: AudioSettings): void {}

  /** @param pitch 0.6 (efsane) .. 1.6 (yavru); @param _gap eski yerel seyreltme (bütçe artık yönetmende) */
  play(name: CanavarSfx, pitch = 1, _gap = 0): void {
    const vocal = name !== 'chime' && name !== 'pollStart' && name !== 'pollResult';
    const r = this.am.play(KEY[name], { semis: vocal ? stageSemis(pitch) : 0 });
    if (r === 'missing') this.synth(name, pitch);
  }

  /** aşama atlama: yumurta çatlaması ya da kükreme + büyüme (sahnedeki 1,1 sn'lik büyüme animasyonuyla eş) */
  stageUp(stage: number, pitch: number): void {
    if (stage <= 1) {
      if (this.am.play('hatch') === 'missing') this.synth('roar', pitch);
      return;
    }
    this.play('roar', pitch);
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      this.timer = null;
      this.am.play('grow', { priority: 90 });
    }, 1100);
  }

  // ---------------- sentez yedeği ----------------

  private synth(name: CanavarSfx, pitch: number): void {
    const o = this.am.synth();
    if (!o) return;
    const v = this.am.sfxVolume();
    if (v <= 0.01) return;
    const t = o.ctx.currentTime + 0.01;
    try {
      switch (name) {
        case 'grunt':
          this.voice(o, t, 0.32, v * 0.4, 150 * pitch, 190 * pitch, 120 * pitch, 600 * pitch);
          break;
        case 'munch':
          for (let i = 0; i < 3; i++) this.hiss(o, t + i * 0.09, 0.06, v * 0.3, 900 + i * 200, 1.5);
          this.tone(o, t, 120 * pitch, 0.08, v * 0.12, 'sine', 90 * pitch);
          break;
        case 'burp':
          this.voice(o, t, 0.36, v * 0.35, 110 * pitch, 95 * pitch, 70 * pitch, 380 * pitch, 'square');
          break;
        case 'roar':
          this.voice(o, t, 0.55, v * 0.45, 140 * pitch, 260 * pitch, 180 * pitch, 900 * pitch);
          for (let i = 0; i < 5; i++) this.voice(o, t + 0.6 + i * 0.11, 0.09, v * 0.28, 420 * pitch, 520 * pitch, 400 * pitch, 1500 * pitch);
          break;
        case 'sneeze':
          this.voice(o, t, 0.4, v * 0.2, 300 * pitch, 380 * pitch, 360 * pitch, 1200 * pitch);
          this.hiss(o, t + 0.45, 0.22, v * 0.5, 2600, 0.8);
          break;
        case 'coo':
          for (let i = 0; i < 3; i++) this.voice(o, t + i * 0.16, 0.14, v * 0.25, 280 * pitch, 340 * pitch, 260 * pitch, 900 * pitch);
          break;
        case 'snore':
          this.hiss(o, t, 0.7, v * 0.12, 300, 3);
          break;
        case 'pop':
          this.tone(o, t, 520, 0.12, v * 0.2, 'sine', 980);
          break;
        case 'chime':
        case 'pollStart':
        case 'pollResult':
          [784, 988, 1175, 1568].forEach((f, i) => {
            this.tone(o, t + i * 0.09, f, 0.5, v * 0.08);
          });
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
    s.start(t, Math.random() * 0.3);
    s.stop(t + dur + 0.02);
  }

  /** Ses tellisi: perde f0 → f1 (tepe) → f2, formant süzgeci */
  private voice(o: SynthOut, t: number, dur: number, vol: number, f0: number, f1: number, f2: number, formant: number, type: OscillatorType = 'sawtooth'): void {
    const c = o.ctx;
    const osc = c.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(f0, t);
    osc.frequency.linearRampToValueAtTime(f1, t + dur * 0.35);
    osc.frequency.exponentialRampToValueAtTime(Math.max(30, f2), t + dur);
    const f = c.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = formant;
    f.Q.value = 4;
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.04);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(f).connect(g).connect(o.out);
    osc.start(t);
    osc.stop(t + dur + 0.05);
  }

  destroy(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }
}
