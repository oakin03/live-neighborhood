import type { AudioManager } from '../../../../web/overlay/src/audio.js';
import type { SynthOut } from '../../../../web/overlay/src/audioSynth.js';
import { pitchHz } from '../shared.js';

/**
 * Kurbağa Korosu sesleri — dosyasız, telifsiz WebAudio sentezi (Ses Yönetmeni ile aynı paylaşılan bağlam/çıkış: `am.synth()`).
 *   vırak : yumuşak "vı-rak" — sinüs + hafif üçgen üst ton, perde kısa süre aşağıdan oturur, ilk 120 ms'de 26–38 Hz genlik
 *           titreşimi ("rrr"), alçak geçiren süzgeç (1,3–2,3 kHz). Pentatonik (Do majör) perdelerde → üst üste binince de uyumlu.
 *   chime : koro öğesi açılışı — 3 kısmi yumuşak çan
 * Sınırlar (kakofoni olmasın): aynı anda en çok 4 ses, dakikada en çok 120 nota, iki nota arası ≥ 45 ms (akor hariç 22 ms aralıklı).
 * Tarayıcı sesi engellerse (autoplay kilidi) her çağrı sessizce hiçbir şey yapmaz.
 */
const MAX_VOICES = 4;
const MAX_PER_MIN = 120;

export class KurbagaSounds {
  private readonly ends: number[] = [];
  private readonly log: number[] = [];

  constructor(private readonly am: AudioManager) {}

  /** @returns çalındıysa true */
  virak(pitch: number, voice: number, delaySec = 0, gain = 1): boolean {
    const o = this.am.synth();
    if (!o) return false;
    const v = this.am.sfxVolume();
    if (v <= 0.01) return false;
    const nowMs = performance.now();
    while (this.ends.length && (this.ends[0] as number) <= nowMs) this.ends.shift();
    while (this.log.length && (this.log[0] as number) <= nowMs - 60_000) this.log.shift();
    if (this.ends.length >= MAX_VOICES || this.log.length >= MAX_PER_MIN) return false;
    this.ends.push(nowMs + 350 + delaySec * 1000);
    this.log.push(nowMs);
    try {
      this.voice(o, o.ctx.currentTime + 0.01 + delaySec, pitchHz(pitch), voice, v * 0.2 * gain);
      return true;
    } catch {
      return false;
    }
  }

  private voice(o: SynthOut, t: number, f: number, voice: number, vol: number): void {
    const c = o.ctx;
    const dur = 0.3;
    const lp = c.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 1300 + (voice % 5) * 250;
    lp.Q.value = 0.7;
    const env = c.createGain();
    env.gain.setValueAtTime(0.0001, t);
    env.gain.exponentialRampToValueAtTime(Math.max(0.0002, vol), t + 0.014);
    env.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    lp.connect(env).connect(o.out);
    // "rrr": kısa süreli genlik titreşimi
    const am = c.createGain();
    am.gain.value = 1;
    const lfo = c.createOscillator();
    lfo.frequency.value = 26 + (voice % 5) * 3;
    const lg = c.createGain();
    lg.gain.setValueAtTime(0.32, t);
    lg.gain.linearRampToValueAtTime(0, t + 0.14);
    lfo.connect(lg).connect(am.gain);
    am.connect(lp);
    const main = c.createOscillator();
    main.type = 'sine';
    main.frequency.setValueAtTime(f * 1.07, t);
    main.frequency.exponentialRampToValueAtTime(f, t + 0.06);
    main.connect(am);
    const top = c.createOscillator();
    top.type = 'triangle';
    top.frequency.setValueAtTime(f * 2.02, t);
    const tg = c.createGain();
    tg.gain.setValueAtTime(0.16, t);
    tg.gain.exponentialRampToValueAtTime(0.001, t + 0.16);
    top.connect(tg).connect(am);
    for (const n of [main, top, lfo]) {
      n.start(t);
      n.stop(t + dur + 0.03);
    }
  }

  chime(): void {
    const o = this.am.synth();
    if (!o) return;
    const v = this.am.sfxVolume();
    if (v <= 0.01) return;
    const t = o.ctx.currentTime + 0.01;
    try {
      [523.25, 659.25, 783.99].forEach((f, i) => {
        const c = o.ctx;
        const osc = c.createOscillator();
        const g = c.createGain();
        osc.frequency.value = f;
        g.gain.setValueAtTime(0.0001, t + i * 0.09);
        g.gain.exponentialRampToValueAtTime(v * 0.07, t + i * 0.09 + 0.02);
        g.gain.exponentialRampToValueAtTime(0.0001, t + i * 0.09 + 0.9);
        osc.connect(g).connect(o.out);
        osc.start(t + i * 0.09);
        osc.stop(t + i * 0.09 + 0.95);
      });
    } catch {
      /* ses hatası oyunu durdurmaz */
    }
  }
}
