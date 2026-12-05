import type { AudioManager } from '../../../../web/overlay/src/audio.js';
import { noise, tone, type SynthOut } from '../../../../web/overlay/src/audioSynth.js';

/**
 * Bostan sesleri — yalnız WebAudio sentezi (dosya yok, telifsiz), sakin ve kısık, HIZ SINIRLI:
 *   drop    : su damlası "plink" (sula / can suyu)
 *   grow    : iki notalı yumuşak marimba (evre atladı)
 *   harvest : kısa Sol majör arpej + sepet hışırtısı (hasat)
 *   chime   : üç kısmi ton çan (yeni süs, özel çiçek, ağa)
 *   sparkle : çıkan pentatonik pırıltı (kelebek şenliği)
 *   pop     : "pıt" (rozet)
 * Ortak olaylar (hediye, takip, paylaşım, hedef) çekirdekteki soundCues'tan zaten çalar; burada yalnız köşeye özgü olaylar var.
 * Her ses adının en kısa tekrar aralığı + genel dakikalık tavan vardır; kilitli/sessiz bağlamda hiçbir şey yapmaz.
 */
export type BostanSfx = 'drop' | 'grow' | 'harvest' | 'chime' | 'sparkle' | 'pop';

const GAP: Record<BostanSfx, number> = { drop: 1100, grow: 800, harvest: 6000, chime: 1500, sparkle: 8000, pop: 1500 };
const MAX_PER_MIN = 36;

export class BostanSounds {
  private readonly last = new Map<BostanSfx, number>();
  private readonly stamps: number[] = [];

  constructor(private readonly am: AudioManager) {}

  play(name: BostanSfx): void {
    const now = performance.now();
    if (now - (this.last.get(name) ?? -1e9) < GAP[name]) return;
    while (this.stamps.length && now - (this.stamps[0] as number) > 60_000) this.stamps.shift();
    if (this.stamps.length >= MAX_PER_MIN) return;
    const o = this.am.synth();
    if (!o) return;
    const v = this.am.sfxVolume();
    if (v <= 0.01) return;
    this.last.set(name, now);
    this.stamps.push(now);
    const t = o.ctx.currentTime + 0.01;
    try {
      this.render(o, name, t, v);
    } catch {
      /* ses hatası oyunu durdurmaz */
    }
  }

  private render(o: SynthOut, name: BostanSfx, t: number, v: number): void {
    switch (name) {
      case 'drop':
        tone(o, t, 1150, 1650, 0.09, v * 0.05);
        tone(o, t + 0.07, 1750, 1900, 0.06, v * 0.025);
        break;
      case 'grow':
        tone(o, t, 784, 784, 0.22, v * 0.07, 'triangle');
        tone(o, t + 0.1, 988, 988, 0.3, v * 0.07, 'triangle');
        break;
      case 'harvest':
        for (const [i, f] of [392, 494, 587, 784].entries()) {
          tone(o, t + i * 0.09, f, f, 0.32, v * 0.08, 'triangle');
          tone(o, t + i * 0.09, f * 2, f * 2, 0.2, v * 0.02);
        }
        for (let i = 0; i < 3; i++) noise(o, t + 0.36 + i * 0.05, 0.05, v * 0.05, 4200, 1.5);
        break;
      case 'chime':
        for (const [i, f] of [1046.5, 1318.5, 1568].entries()) tone(o, t + i * 0.08, f, f, 0.8, v * 0.06);
        break;
      case 'sparkle':
        for (const [i, f] of [784, 988, 1174, 1568, 1976].entries()) tone(o, t + i * 0.1, f, f * 1.01, 0.4, v * 0.04);
        break;
      case 'pop':
        tone(o, t, 540, 980, 0.1, v * 0.1);
        break;
    }
  }
}
