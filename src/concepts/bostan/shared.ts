/**
 * Mahalle Bostanı — sunucu (BostanConcept) ve tarayıcı (render/) ortak tipler + saf yardımcılar.
 * Node/DOM API'si kullanmaz.
 */

/** Bitki sırası sabittir (indeks kalıcı veride saklanır — sırayı değiştirmeyin, sona ekleyin). */
export const CROPS = ['domates', 'havuc', 'patlican', 'kabak', 'misir', 'salatalik', 'cilek', 'aycicegi'] as const;
export type CropId = (typeof CROPS)[number];
export const CROP_NAMES: Record<CropId, string> = {
  domates: 'Domates',
  havuc: 'Havuç',
  patlican: 'Patlıcan',
  kabak: 'Kabak',
  misir: 'Mısır',
  salatalik: 'Salatalık',
  cilek: 'Çilek',
  aycicegi: 'Ayçiçeği',
};

/** K3 kalıcı özel çiçekler (oyuncu anahtarından deterministik). */
export const SPECIALS = ['gul', 'lale', 'menekse', 'nergis'] as const;

/** Büyüme evreleri: 0 tohum · 1 filiz · 2 çiçek · 3 ürün */
export const STAGE_NAMES = ['Tohum', 'Filiz', 'Çiçek', 'Ürün'] as const;

/** Sahneye giden tarh: [anahtar, bitki, evre, bayraklar, evre içi ilerleme 0..100] */
export type BostanPlant = [k: string, crop: number, stage: number, flags: number, pct: number];
/** K1 can suyu: ıslak toprak + damlalar */
export const F_WET = 1;
/** K3 kalıcı özel çiçek */
export const F_SPECIAL = 2;
/** takip: kalıcı küçük rozet (fidan etiketi) */
export const F_BADGE = 4;
/** paylaşım parıltısı */
export const F_GLOW = 8;
/** K2 gübre: 60 sn hızlı büyüme */
export const F_FERT = 16;
/** ilk kez gelen */
export const F_FRESH = 32;

export interface BostanSceneState {
  v: 1;
  plants: BostanPlant[];
  /** açılmış bahçe süsleri (kalıcı, açılış sırasıyla) */
  upgrades: string[];
  /** sıradaki süs adı (hepsi açıldıysa null) */
  next: string | null;
  /** mahalle hasat sayacı (kalıcı, toplam sepet) */
  total: number;
  /** sonraki hasada kalan sn */
  harvestIn: number;
  harvestEvery: number;
  /** beğeni sulaması 0..1 (yağmur bulutu şiddeti) */
  water: number;
  /** K4 bahçe şenliği */
  fest: { n: string; until: number } | null;
  /** paylaşım: misafir kelebekler */
  guests: { id: number; until: number }[];
  /** bayraktaki mahalle adı */
  mn: string;
}

/** Oyuncu başına kalıcı kayıt (ConceptStore.setPlayer) — küçük tutulur. */
export interface BostanPlayerData {
  v: 1;
  /** bitki indeksi */
  c: number;
  /** büyüme puanı (hasatta çiçek evresine döner) */
  g: number;
  /** hasat edilen sepet sayısı */
  h: number;
  /** takip rozeti */
  fl?: 1;
  /** K3 özel çiçek */
  sp?: 1;
  /** son görülen sunucu açılışı + o açılıştaki sessionLikes */
  bt?: string;
  sl?: number;
  /** kaç yayında katıldı */
  j: number;
  n: string;
}

export function hashKey(k: string): number {
  let h = 2166136261;
  for (let i = 0; i < k.length; i++) h = Math.imul(h ^ k.charCodeAt(i), 16777619);
  h ^= h >>> 13;
  h = Math.imul(h, 0x5bd1e995);
  h ^= h >>> 15;
  return h >>> 0;
}

/** Oyuncu anahtarından deterministik bitki (rastgele ödül değil: aynı kişi hep aynı fide). */
export function cropFor(key: string): number {
  return hashKey(`${key}#bitki`) % CROPS.length;
}

export function specialFor(key: string): number {
  return hashKey(`${key}#ozel`) % SPECIALS.length;
}

/** Büyüme puanı → evre (eşikler artan; ilki 0). */
export function stageFor(g: number, stages: readonly number[]): number {
  let s = 0;
  for (let i = 1; i < stages.length; i++) if (g >= (stages[i] as number)) s = i;
  return s;
}

/** Evre içi ilerleme 0..100 (ürün evresinde 100). */
export function stagePct(g: number, stages: readonly number[]): number {
  const s = stageFor(g, stages);
  const a = stages[s] as number;
  const b = stages[s + 1];
  if (b === undefined) return 100;
  return Math.max(0, Math.min(100, Math.round(((g - a) / Math.max(1, b - a)) * 100)));
}

const fold = (s: string) =>
  s
    .toLocaleLowerCase('tr')
    .replaceAll('ç', 'c')
    .replaceAll('ğ', 'g')
    .replaceAll('ı', 'i')
    .replaceAll('i̇', 'i')
    .replaceAll('ö', 'o')
    .replaceAll('ş', 's')
    .replaceAll('ü', 'u')
    .replace(/[^a-z]/g, '');

/** "sula" / "sula!" / "sulaa" / "sula bakalim" değil — yalnız "sula" (+ "sulaa", "suladim"). Puansız, bekleme süreli. */
export function isSulaCommand(text: string): boolean {
  const f = fold(text.trim());
  return /^sula+(dim)?$/.test(f);
}
