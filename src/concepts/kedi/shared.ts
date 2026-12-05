/**
 * Kedi Sokağı — sunucu (KediConcept) ve tarayıcı (render/) ortak tipler + saf yardımcılar.
 * Node/DOM API'si kullanmaz.
 */

/** Cins sırası sabittir (indeks kalıcı veride saklanır — sırayı değiştirmeyin, sona ekleyin). */
export const BREEDS = ['tekir', 'sarman', 'siyah', 'beyaz', 'smokin', 'ucrenkli', 'van', 'ankara', 'gri'] as const;
export type BreedId = (typeof BREEDS)[number];
export const BREED_NAMES: Record<BreedId, string> = {
  tekir: 'Tekir',
  sarman: 'Sarman',
  siyah: 'Siyah',
  beyaz: 'Beyaz',
  smokin: 'Smokin',
  ucrenkli: 'Üç Renkli',
  van: 'Van Kedisi',
  ankara: 'Ankara Kedisi',
  gri: 'Gri',
};

/** Tasma renkleri ("Sevimli Mahalle" paleti, docs/mahalle-stil.md) */
export const COLLARS = [0xe8504a, 0x3f8fd9, 0x3fae6a, 0xf2b630, 0xa368d8, 0xff8fb1] as const;

/** Sahneye giden kedi: [anahtar, cins, tokluk 1..5, tasma, bayraklar] */
export type KediCat = [k: string, breed: number, level: number, collar: number, flags: number];
export const F_BELL = 1;
export const F_RIBBON = 2;
export const F_YUMAK = 4;
export const F_ASK_BREED = 8;
export const F_GLOW = 16;
export const F_FRESH = 32;

export interface KediSceneState {
  v: 1;
  /** beğeni hızına bağlı iştah 0..1 (yemek yiyen / oynayan kedi oranı) */
  appetite: number;
  /** kalp yağmuru → mama yağmuru */
  rain: boolean;
  /** K4 kedi parkı (sunucu zamanı) */
  park: { n: string; until: number } | null;
  cats: KediCat[];
  /** paylaşım: misafir yavrular */
  guests: { id: number; until: number }[];
  /** açılmış süslemeler (kalıcı, açılış sırasıyla) */
  upgrades: string[];
  /** kalıcı kedi evleri (K2), en yeni sonda; f=1 bu yayında kondu */
  evler: { n: string; f: 0 | 1 }[];
  /** sıradaki süsleme adı (hepsi açıldıysa null) */
  next: string | null;
}

/** Oyuncu başına kalıcı kayıt (ConceptStore.setPlayer) — küçük tutulur (<300 B). */
export interface KediPlayerData {
  v: 1;
  /** cins indeksi */
  b: number;
  /** cins K3 ile seçildi mi */
  cb?: 1;
  /** tasma rengi indeksi */
  c: number;
  /** K3 altın çan */
  bell?: 1;
  /** takip kurdelesi */
  rib?: 1;
  /** yayınlar arası toplam kişisel beğeni */
  lk: number;
  /** YouTube: sohbet katılım sayısı (kişi bazlı beğeni yok) */
  ch: number;
  /** son görülen sunucu açılışı + o açılıştaki sessionLikes (çift sayma olmasın) */
  bt?: string;
  sl?: number;
  /** son katılım sayımı (ms) — YouTube */
  la?: number;
  /** kaç yayında katıldı */
  j: number;
  /** son nick */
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

/** Oyuncu anahtarından deterministik cins (rastgele ödül değil: aynı kişi hep aynı kedi). */
export function breedFor(key: string, weights: Partial<Record<BreedId, number>> = {}): number {
  const w = BREEDS.map((b) => Math.max(0, weights[b] ?? 1));
  const sum = w.reduce((a, b) => a + b, 0) || 1;
  let x = hashKey(key) % (sum * 1000);
  x /= 1000;
  for (let i = 0; i < w.length; i++) {
    x -= w[i] as number;
    if (x < 0) return i;
  }
  return 0;
}

export function collarFor(key: string): number {
  return hashKey(`${key}#tasma`) % COLLARS.length;
}

/** Tokluk seviyesi 1..5: puan ≥ eşik sayısı */
export function toklukLevel(points: number, thresholds: readonly number[]): number {
  let l = 0;
  for (const t of thresholds) if (points >= t) l++;
  return Math.max(1, Math.min(5, l));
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

const ALIASES: Record<string, BreedId> = {
  tekir: 'tekir',
  sarman: 'sarman',
  sari: 'sarman',
  turuncu: 'sarman',
  siyah: 'siyah',
  kara: 'siyah',
  beyaz: 'beyaz',
  ak: 'beyaz',
  smokin: 'smokin',
  smokinli: 'smokin',
  frak: 'smokin',
  ucrenkli: 'ucrenkli',
  calico: 'ucrenkli',
  alaca: 'ucrenkli',
  van: 'van',
  vankedisi: 'van',
  ankara: 'ankara',
  ankarakedisi: 'ankara',
  angora: 'ankara',
  gri: 'gri',
  duman: 'gri',
};

/** "cins sarman", "cins üç renkli", "cins van kedisi" → cins indeksi; komut değilse null. */
export function parseBreedCommand(text: string): number | null {
  const t = text.trim().toLocaleLowerCase('tr');
  const m = /^cins\s+(.{2,24})$/u.exec(t);
  if (!m) return null;
  const id = ALIASES[fold(m[1] as string)];
  return id ? BREEDS.indexOf(id) : null;
}
