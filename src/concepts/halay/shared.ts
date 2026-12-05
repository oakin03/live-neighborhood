/** Halay sahne durumu — sunucu (HalayConcept.tick) ve tarayıcı (render/) ortak tipi. */
export interface HalaySceneState {
  figure: string;
  figureId: string;
  figureIndex: number;
  step: 'sway' | 'bounce' | 'shoulder' | 'clap';
  /** 1 = normal adım hızı */
  tempo: number;
  /** kalp yağmuru: omuz omuza coşma */
  cosku: boolean;
  drummer: { k: string; n: string } | null;
  zurna: { k: string; n: string } | null;
  wedding: { n: string; until: number } | null;
  guests: { id: number; until: number }[];
  /** K1: mendil sallayanlar */
  mendil: string[];
  /** K2: öne çıkıp figür yapanlar */
  featured: string[];
  /** paylaşım parıltısı */
  glow: string[];
}
