import type { AudioSettings } from '../../../src/shared/protocol.js';
import { synthCommon, synthOut, type SynthOut } from './audioSynth.js';
import { type PlayOpts, type PlayResult, SoundDirector } from './soundDirector.js';

/**
 * Ses cephesi (sahnelerin gördüğü `ctx.audio`). Asıl iş `SoundDirector`'dadır (soundDirector.ts):
 * manifest meta verisi, bütçeler, öncelik, kısma, katmanlar, Meydan tempo dosyaları.
 * Bu sınıf eski API'yi korur (`load`, `apply`, `play`, `beat`, `tempo`) ve dosya yoksa sentez yedeğine düşer.
 * Tarayıcı sesi engellerse (autoplay) her çağrı sessizce hiçbir şey yapmaz; kilit açma düğmesi: audioUnlock.ts.
 */

/** eski ad → manifest anahtarı */
const ALIAS: Record<string, string> = { countdown: 'vote_tick' };

export class AudioManager {
  readonly director = new SoundDirector();
  conceptId = '';
  loaded = false;

  async load(conceptId: string): Promise<void> {
    if (conceptId === this.conceptId && this.loaded) return;
    this.conceptId = conceptId;
    await this.director.setCorner(conceptId);
    this.loaded = true;
  }

  unload(): void {
    /* katmanlar köşe değişiminde yönetmen tarafından söndürülür */
  }

  apply(s: AudioSettings): void {
    this.director.apply(s);
  }

  /** Her kare (main.ts) */
  update(): void {
    this.director.update();
  }

  /** Efekt: manifest anahtarı (common veya etkin köşe). Dosya yoksa ortak sentez karşılığı. */
  play(name: string, opts?: PlayOpts): PlayResult {
    const key = ALIAS[name] ?? name;
    const r = this.director.play(key, opts);
    if (r === 'missing') synthCommon(key, this.director.sfxVol(), opts?.semis ?? 0);
    return r;
  }

  /** Müzik dosyası yoksa sahnenin adımlarına bağlı davul ritmi (düm = kalın, tek = ince). */
  beat(kind: 'dum' | 'tek', accent = 1): void {
    if (this.director.hasMusic) return;
    synthCommon(kind, this.director.musicVol() * 0.55 * accent);
  }

  /** Meydan temposu (sunucu `scene.tempo`): bant değişirse ölçü başında başka döngüye geçer (perde kaydırma yok). */
  tempo(rate: number, _now?: number): void {
    this.director.setTempo(rate);
  }

  /** 0..1 aktiflik (grup bütçelerini ölçekler) */
  activity(a: number): void {
    this.director.setActivity(a);
  }

  /** Konsept sentez yedekleri için paylaşılan çıkış (aynı bağlam → sessize alma ve kayıt kapsar). Kilitliyse null. */
  synth(): SynthOut | null {
    return synthOut();
  }

  sfxVolume(): number {
    return this.director.sfxVol();
  }
}
