import type { Application, Container, Texture } from 'pixi.js';
import type { Effect, Quality, Snapshot } from '../../../src/shared/protocol.js';
import type { Layout } from './layout.js';
import type { Particles } from './particles.js';
import type { AudioManager } from './audio.js';

/**
 * Konsept sahnesi arayüzü (tarayıcı tarafı).
 * Her konsept `src/concepts/<id>/render/index.ts` içinde `export default` bir SceneFactory verir.
 * tools/build-web.ts bu dosyaları otomatik bulur ve overlay paketine ekler.
 */
export interface SceneContext {
  app: Application;
  layout: Layout;
  quality(): Quality;
  particles: Particles;
  audio: AudioManager;
  fonts: { nick: string; ui: string; small: string };
  nickFontSize: number;
  maxVisible: number;
  texts: Record<string, string>;
  /** Ortak dokular (kalp, konfeti, yıldız...) */
  common: CommonTextures;
}

export interface CommonTextures {
  heart: Texture;
  /** beyaz kalp (tint ile renklendirilir) */
  heartWhite: Texture;
  confetti: Texture;
  star: Texture;
  dot: Texture;
  /** yumuşak küçük parıltı (additive) */
  spark: Texture;
  /** büyük yumuşak radyal ışık */
  soft: Texture;
  /** zemin halkası (elips) */
  ring: Texture;
  /** müzik notası */
  note: Texture;
  /** gül yaprağı */
  petal: Texture;
  /** 32x32 yuvarlak köşeli beyaz (NineSliceSprite için) */
  pill: Texture;
  /** yatay parlak şerit */
  streak: Texture;
  /** platform rozeti (marka logosu değil: renkli nokta + harf) */
  platform: { t: Texture; y: Texture; m: Texture };
}

export interface ConceptScene {
  readonly id: string;
  readonly container: Container;
  init(ctx: SceneContext): Promise<void>;
  /** Her karede çağrılır. `s` son gelen sunucu durumu. */
  update(s: Snapshot, dtMs: number, nowMs: number): void;
  effect(e: Effect, s: Snapshot | null): void;
  destroy(): void;
}

export type SceneFactory = () => ConceptScene;
