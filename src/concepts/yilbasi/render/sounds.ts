import type { AudioManager } from '../../../../web/overlay/src/audio.js';
import { noise, type SynthOut, tone } from '../../../../web/overlay/src/audioSynth.js';

/**
 * Yılbaşı sesleri → Ses Yönetmeni (assets/audio/yilbasi/manifest.json; ortak dosyalar ../common üzerinden):
 *   boom       : havai fişek patlaması (common/firework-01..03, köşe grubu "yilbasi-fisek": ≥ 280 ms arayla, ≤ 45/dk)
 *   tick       : geri sayım tıkı (common vote_tick; son 3 sn vote_tick_final)
 *   midnight   : gece yarısı kutlaması (common levelup — kütüphanenin en büyük kutlaması, müziği kısar)
 * Dosyası olmayanlar (yalnızca sentez, telifsiz WebAudio): launch (ıslık), cheer (kalabalık "yeey" + alkış), chime (çan).
 * Bıktırmama: sentez seslerinin de yerel aralığı ve saniye tavanı var; boştaki gökyüzü sessizdir (müzik yok, sadece olay sesi).
 */
export type YilbasiSfx = 'boom' | 'launch' | 'tick' | 'tickFinal' | 'midnight' | 'cheer' | 'chime' | 'sparkle';

const KEY: Record<YilbasiSfx, string> = {
  boom: 'boom',
  launch: 'launch',
  tick: 'vote_tick',
  tickFinal: 'vote_tick_final',
  midnight: 'levelup',
  cheer: 'cheer',
  chime: 'chime',
  sparkle: 'sparkle',
};

const GAP: Record<YilbasiSfx, number> = { boom: 0, launch: 180, tick: 0, tickFinal: 0, midnight: 0, cheer: 6000, chime: 1500, sparkle: 1200 };

export class YilbasiSounds {
  private readonly last = new Map<string, number>();
  private secStart = 0;
  private secCount = 0;

  constructor(private readonly am: AudioManager) {}

  play(name: YilbasiSfx, gain = 1): void {
    const now = performance.now();
    if (now - (this.last.get(name) ?? -1e9) < GAP[name]) return;
    this.last.set(name, now);
    const r = this.am.play(KEY[name], { gain });
    if (r === 'missing') this.synth(name, gain, now);
  }

  private synth(name: YilbasiSfx, gain: number, now: number): void {
    // sentez tavanı: saniyede en çok 4 ses
    if (now - this.secStart > 1000) {
      this.secStart = now;
      this.secCount = 0;
    }
    if (++this.secCount > 4) return;
    const o = this.am.synth();
    if (!o) return;
    const v = this.am.sfxVolume() * gain;
    if (v <= 0.01) return;
    const t = o.ctx.currentTime + 0.01;
    try {
      switch (name) {
        case 'boom':
          noise(o, t, 0.7, v * 0.35, 500, 0.5);
          tone(o, t, 80, 32, 0.5, v * 0.55);
          for (let i = 0; i < 5; i++) noise(o, t + 0.25 + i * 0.07 + Math.random() * 0.05, 0.04, v * 0.12, 3500, 2);
          break;
        case 'launch':
          this.whistle(o, t, v);
          break;
        case 'tick':
        case 'tickFinal':
          tone(o, t, name === 'tick' ? 1000 : 1400, 980, 0.08, v * 0.2, 'square');
          break;
        case 'midnight':
          tone(o, t, 110, 45, 0.4, v * 0.8);
          [392, 523, 587, 784, 1047].forEach((f, i) => {
            tone(o, t + 0.09 * i, f, f * 0.995, 0.35, v * 0.2, 'square');
          });
          break;
        case 'cheer':
          this.cheer(o, t, v);
          break;
        case 'chime':
          [1568, 1976, 2349].forEach((f, i) => {
            tone(o, t + i * 0.12, f, f, 0.6, v * 0.06, 'sine');
          });
          break;
        case 'sparkle':
          for (let i = 0; i < 6; i++) noise(o, t + i * 0.05 + Math.random() * 0.03, 0.03, v * 0.08, 6000, 3);
          break;
      }
    } catch {
      /* ses hatası oyunu durdurmaz */
    }
  }

  /** yükselen ıslık (havai fişek kalkışı) — kısık */
  private whistle(o: SynthOut, t: number, v: number): void {
    const c = o.ctx;
    const osc = c.createOscillator();
    const g = c.createGain();
    osc.type = 'sine';
    const f0 = 900 + Math.random() * 300;
    osc.frequency.setValueAtTime(f0, t);
    osc.frequency.exponentialRampToValueAtTime(f0 * 2.4, t + 0.9);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(v * 0.05, t + 0.1);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 1);
    osc.connect(g).connect(o.out);
    osc.start(t);
    osc.stop(t + 1.05);
    noise(o, t, 0.9, v * 0.05, 4000, 1.2);
  }

  /** kalabalık "yeey" + alkış: yükselip sönen süzgeçli gürültü + seyrek el çırpma */
  private cheer(o: SynthOut, t: number, v: number): void {
    const c = o.ctx;
    const s = c.createBufferSource();
    s.buffer = o.noise;
    s.loop = true;
    const f = c.createBiquadFilter();
    f.type = 'bandpass';
    f.frequency.setValueAtTime(900, t);
    f.frequency.linearRampToValueAtTime(1400, t + 0.6);
    f.Q.value = 0.8;
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(v * 0.22, t + 0.35);
    g.gain.exponentialRampToValueAtTime(v * 0.12, t + 1.4);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 2.6);
    s.connect(f).connect(g).connect(o.out);
    s.start(t);
    s.stop(t + 2.7);
    for (let i = 0; i < 14; i++) noise(o, t + 0.2 + i * 0.13 + Math.random() * 0.08, 0.03, v * 0.1, 2200 + Math.random() * 800, 1.5);
    // birkaç "yeey" tınısı (perdesi yükselen yumuşak üçgen dalga — kelime yok)
    for (let i = 0; i < 3; i++) tone(o, t + 0.1 + i * 0.12, 420 + i * 70, 620 + i * 90, 0.6, v * 0.03, 'triangle');
  }
}
