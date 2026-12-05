/**
 * Simitçi Fırını — sunucu (SimitciConcept) ve tarayıcı (render/) ortak tipler + saf yardımcılar.
 * Node/DOM API'si kullanmaz.
 */

/** Önlük renkleri (sıra kalıcı veride saklanır: sona ekleyin). "Sevimli Mahalle" vurgu paleti. */
export const APRONS = [0xe8504a, 0x3f8fd9, 0x3fae6a, 0xa368d8, 0xff8fb1, 0x2bb3b3, 0xf2b630, 0xe08a3a] as const;
/** Şapka türleri: 0 yok, 1 kasket, 2 bere, 3 fırıncı şapkası */
export const HAT_COUNT = 4;
export const GOLD_APRON = 0xf2b630;

/** Pişen ürünler (sıra sabit). Çay pişmez; menüde ayrı satırdır. */
export const PRODUCTS = ['simit', 'pogaca', 'acma', 'pide'] as const;
export type ProductId = (typeof PRODUCTS)[number];

/** Sahneye giden çırak: [anahtar, önlük indeksi, şapka, bayraklar] */
export type SimitciPerson = [k: string, apron: number, hat: number, flags: number];
/** K1 susam serpildi (8 sn) */
export const F_SUSAM = 1;
/** K3 kalıcı altın önlük + özel simit */
export const F_SPECIAL = 2;
/** takip: kalıcı küçük rozet */
export const F_BADGE = 4;
/** paylaşım parıltısı */
export const F_GLOW = 8;
/** "çay" bardağı elinde */
export const F_TEA = 16;
/** ilk kez gelen */
export const F_FRESH = 32;

/** Evre: 0 şekil verme, 1 fırın sırası, 2 fırında, 3 pişti (tezgâha çıkıyor) */
export type BatchStage = 0 | 1 | 2 | 3;
/** Sahneye giden tepsi: [id, evre, evre ilerlemesi 0..100, ürün indeksi, susamlı 0/1] */
export type SimitciBatch = [id: number, stage: BatchStage, pct: number, product: number, susam: 0 | 1];

export interface SimitciSceneState {
  v: 1;
  /** hamur yoğurma ilerlemesi 0..100 (sıradaki tepsiye) */
  dough: number;
  /** yoğurma şiddeti 0..1 (beğeni hızı) */
  knead: number;
  batches: SimitciBatch[];
  /** kalıcı: mahalleye dağıtılan toplam ürün */
  dist: number;
  /** açık ürünler (id) */
  menu: string[];
  /** açılmış süsler/yükseltmeler (kalıcı, açılış sırasıyla) */
  upgrades: string[];
  /** sıradaki yükseltme adı (hepsi açıldıysa null) */
  next: string | null;
  /** fırın gözü sayısı */
  ovens: number;
  ppl: SimitciPerson[];
  guests: { id: number; until: number }[];
  /** K4 fırın şenliği */
  fest: { n: string; until: number } | null;
  /** sunucu saati (ms): şenlik sayacı için */
  now: number;
  /** bayraktaki mahalle adı */
  mn: string;
}

/** Oyuncu başına kalıcı kayıt (<250 B). */
export interface SimitciPlayerData {
  v: 1;
  /** önlük rengi indeksi */
  a: number;
  /** şapka */
  h: number;
  /** takip rozeti */
  gr?: 1;
  /** K3 altın önlük */
  sp?: 1;
  /** yayınlar arası toplam kişisel beğeni (hamur) */
  lk: number;
  bt?: string;
  sl?: number;
  /** kaç yayında katıldı */
  j: number;
  /** servis edilen çay sayısı */
  ct?: number;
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

/** Oyuncu anahtarından deterministik önlük rengi (aynı kişi hep aynı çırak). */
export function apronFor(key: string): number {
  return hashKey(`${key}#onluk`) % APRONS.length;
}
export function hatFor(key: string): number {
  return hashKey(`${key}#sapka`) % HAT_COUNT;
}

/** Hamur → tepsi: tepsi sırası → ürün indeksi (açık ürünler arasında sırayla döner; deterministik). */
export function productForBatch(made: number, unlocked: number): number {
  return ((made % Math.max(1, unlocked)) + Math.max(1, unlocked)) % Math.max(1, unlocked);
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

/** "çay" / "cay" / "çaaay" → true (kendi karakterine çay bardağı; puansız, bekleme süreli). */
export function isCayCommand(text: string): boolean {
  return /^ca+y$/.test(fold(text.trim()));
}
