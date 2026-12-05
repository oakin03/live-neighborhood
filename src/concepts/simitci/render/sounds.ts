import type { AudioManager } from '../../../../web/overlay/src/audio.js';
import { noise, tone, type SynthOut } from '../../../../web/overlay/src/audioSynth.js';

/**
 * Simitçi sesleri — yalnız WebAudio sentezi (ortak Ses Yönetmeni çıkışı üzerinden `am.synth()`), kısık ve hız sınırlı:
 *   ding  : tepsi piştiğinde tezgâh zili (iki yumuşak çan tonu)
 *   door  : fırın kapağı "tok" (kısa alçak gürültü + ton)
 *   clink : çay bardağı şıngırtısı
 *   pop   : dağıtım "pıt"
 *   chime : yeni yükseltme açıldı
 *   sizzle: susam serpme (kısa yüksek gürültü)
 * Her ses için en kısa aralık + saniyede en çok 4 ses; ses kilitliyse / sessizdeyse hiçbir şey çalmaz.
 */
export type SimitciSfx = 'ding' | 'door' | 'clink' | 'pop' | 'chime' | 'sizzle';

const GAP: Record<SimitciSfx, number> = { ding: 1500, door: 900, clink: 500, pop: 250, chime: 800, sizzle: 700 };

export class SimitciSounds {
  private readonly last = new Map<string, number>();
  private budgetT = 0;
  private budget = 0;

  constructor(private readonly am: AudioManager) {}

  play(name: SimitciSfx): void {
    const v = this.am.sfxVolume();
    if (v <= 0.01) return;
    const nowMs = performance.now();
    if (nowMs - (this.last.get(name) ?? 0) < GAP[name]) return;
    if (nowMs - this.budgetT > 1000) {
      this.budgetT = nowMs;
      this.budget = 0;
    }
    if (++this.budget > 4) return;
    const o = this.am.synth();
    if (!o) return;
    this.last.set(name, nowMs);
    const t = o.ctx.currentTime + 0.01;
    try {
      this.render(o, name, t, v);
    } catch {
      /* ses hatası oyunu durdurmaz */
    }
  }

  private render(o: SynthOut, name: SimitciSfx, t: number, v: number): void {
    switch (name) {
      case 'ding':
        tone(o, t, 1318, 1318, 0.5, v * 0.07, 'sine');
        tone(o, t + 0.09, 1760, 1760, 0.6, v * 0.05, 'sine');
        break;
      case 'door':
        tone(o, t, 150, 80, 0.14, v * 0.16, 'sine');
        noise(o, t, 0.08, v * 0.08, 600, 0.9);
        break;
      case 'clink':
        tone(o, t, 2637, 2637, 0.22, v * 0.05, 'sine');
        tone(o, t + 0.06, 3322, 3322, 0.3, v * 0.04, 'sine');
        break;
      case 'pop':
        tone(o, t, 520, 900, 0.1, v * 0.12, 'sine');
        break;
      case 'chime':
        for (const [i, f] of [784, 988, 1175].entries()) tone(o, t + i * 0.08, f, f, 0.7, v * 0.07, 'sine');
        break;
      case 'sizzle':
        noise(o, t, 0.4, v * 0.07, 5200, 0.8);
        break;
    }
  }

  destroy(): void {
    this.last.clear();
  }
}
