/**
 * Güvercinlik — sunucu (GuvercinConcept) ve tarayıcı (render/) ortak tipler + saf yardımcılar.
 * Node/DOM API'si kullanmaz.
 */

/** Cins sırası sabittir (indeks kalıcı veride saklanır — sırayı değiştirmeyin, sona ekleyin). */
export const BREEDS = ['gri', 'beyaz', 'alaca', 'kelebek', 'taklaci', 'cakmakli', 'kara'] as const;
export type BreedId = (typeof BREEDS)[number];
export const BREED_NAMES: Record<BreedId, string> = {
  gri: 'Gri Yerli',
  beyaz: 'Ak Güvercin',
  alaca: 'Alaca',
  kelebek: 'Kelebek',
  taklaci: 'Kızıl Taklacı',
  cakmakli: 'Çakmaklı',
  kara: 'Karakuş',
};

/** Ayak halkası renkleri ("Sevimli Mahalle" vurgu paleti). Takip → altın halka (ayrı bayrak). */
export const RINGS = [0xe8504a, 0x3f8fd9, 0x3fae6a, 0xa368d8, 0xff8fb1, 0x2bb3b3] as const;
export const GOLD_RING = 0xf2b630;

/** Gökte uçuş düzenleri — beğeni hedefleriyle sırayla döner (kalp K4 sürü gösterisine ayrılmış). */
export const FORMATIONS = ['daire', 'v', 'sekiz', 'yildiz', 'dalga', 'kalp'] as const;
export type FormationId = (typeof FORMATIONS)[number];
export const FORMATION_NAMES: Record<FormationId, string> = {
  daire: 'Daire',
  v: 'V Kolu',
  sekiz: 'Sekiz',
  yildiz: 'Yıldız',
  dalga: 'Dalga',
  kalp: 'Kalp',
};
/** hedef döngüsündeki düzen sayısı (kalp hariç) */
export const CYCLE_FORMATIONS = 5;

/** Sahneye giden güvercin: [anahtar, cins, halka rengi indeksi, bayraklar] */
export type GuvercinBird = [k: string, breed: number, ring: number, flags: number];
/** K1 yem: gagalıyor + parıltı */
export const F_YEM = 1;
/** K3 Hünkari kuyruk + nazar kolye (kalıcı) */
export const F_FANCY = 2;
/** takip: altın halka (kalıcı) */
export const F_GOLD = 4;
/** paylaşım parıltısı */
export const F_GLOW = 8;
/** K2 taklacı gösterisi (veya "takla" komutu) sürüyor */
export const F_SOLO = 16;
/** ilk kez gelen */
export const F_FRESH = 32;

export type FlockMode = 'perch' | 'fly' | 'swirl';

export interface GuvercinSceneState {
  v: 1;
  /** sürü: tünekte / gökte düzen / büyük uçuş (beğeni yağmuru) */
  mode: FlockMode;
  /** gökteki düzen indeksi (FORMATIONS) */
  form: number;
  /** beğeni hızına bağlı yem iştahı 0..1 (gagalayan oranı) */
  appetite: number;
  /** K4 sürü gösterisi (sunucu zamanı) */
  show: { n: string; until: number } | null;
  /** K2 taklacı gösterisi / "takla" komutu: anahtar, nick, bitiş, b=1 → büyük gösteri (isim bandı) */
  solo: { k: string; n: string; until: number; b: 0 | 1 }[];
  birds: GuvercinBird[];
  /** paylaşım: uzaktan gelen misafir güvercinler */
  guests: { id: number; until: number }[];
  /** açılmış güvercinlik süsleri (kalıcı, açılış sırasıyla) */
  upgrades: string[];
  /** sıradaki süs adı (hepsi açıldıysa null) */
  next: string | null;
  /** bayraktaki mahalle adı */
  mn: string;
}

/** Oyuncu başına kalıcı kayıt (ConceptStore.setPlayer) — küçük tutulur (<300 B). */
export interface GuvercinPlayerData {
  v: 1;
  /** cins indeksi */
  b: number;
  /** halka rengi indeksi */
  r: number;
  /** takip → altın halka */
  gr?: 1;
  /** K3 Hünkari kuyruk + nazar kolye */
  fx?: 1;
  /** yayınlar arası toplam kişisel beğeni (yem) */
  lk: number;
  /** son görülen sunucu açılışı + o açılıştaki sessionLikes (çift sayma olmasın) */
  bt?: string;
  sl?: number;
  /** kaç yayında katıldı */
  j: number;
  /** taklacı gösterisi sayısı */
  tk?: number;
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

/** Oyuncu anahtarından deterministik cins (rastgele ödül değil: aynı kişi hep aynı güvercin). */
export function breedFor(key: string, weights: Partial<Record<BreedId, number>> = {}): number {
  const w = BREEDS.map((b) => Math.max(0, weights[b] ?? 1));
  const sum = w.reduce((a, b) => a + b, 0) || 1;
  let x = hashKey(`${key}#cins`) % (sum * 1000);
  x /= 1000;
  for (let i = 0; i < w.length; i++) {
    x -= w[i] as number;
    if (x < 0) return i;
  }
  return 0;
}

export function ringFor(key: string): number {
  return hashKey(`${key}#halka`) % RINGS.length;
}

/** Gökteki düzen: hedef sayısı → döngüdeki düzen (kalp hariç). */
export function formationForGoal(goalsDone: number): number {
  return ((goalsDone % CYCLE_FORMATIONS) + CYCLE_FORMATIONS) % CYCLE_FORMATIONS;
}

/**
 * Düzen noktası: i. kuş (0 = en önde/lider), n kuş, t saniye → birim koordinat (yaklaşık -1..1).
 * Saf fonksiyon (test edilebilir; sahne bunu gök merkezine ve yarıçapına ölçekler).
 */
export function formationPoint(form: number, i: number, n: number, t: number): { x: number; y: number } {
  const N = Math.max(1, n);
  const u = i / N;
  switch (FORMATIONS[form] ?? 'daire') {
    case 'daire': {
      const a = u * Math.PI * 2 + t * 0.45;
      return { x: Math.cos(a), y: Math.sin(a) };
    }
    case 'v': {
      // lider en önde (sağda), kollar geride iki yana açılır; sürü hafifçe süzülür
      const k = Math.ceil(i / 2);
      const side = i === 0 ? 0 : i % 2 ? -1 : 1;
      const arms = Math.max(1, Math.ceil((N - 1) / 2));
      const step = Math.min(0.32, 1.6 / arms);
      return { x: 0.75 - k * step, y: side * k * step * 0.62 + Math.sin(t * 1.3 - k * 0.4) * 0.05 };
    }
    case 'sekiz': {
      const a = u * Math.PI * 2 + t * 0.55;
      return { x: Math.sin(a), y: Math.sin(a) * Math.cos(a) * 1.3 };
    }
    case 'yildiz': {
      // 5 köşeli yıldızın çevresi (10 kenar), yavaş döner
      const p = u * 10;
      const e = Math.floor(p);
      const f = p - e;
      const rot = t * 0.18 - Math.PI / 2;
      const R = (j: number) => (j % 2 ? 0.45 : 1);
      const ang = (j: number) => rot + (j * Math.PI) / 5;
      const x0 = Math.cos(ang(e)) * R(e);
      const y0 = Math.sin(ang(e)) * R(e);
      const x1 = Math.cos(ang(e + 1)) * R(e + 1);
      const y1 = Math.sin(ang(e + 1)) * R(e + 1);
      return { x: x0 + (x1 - x0) * f, y: y0 + (y1 - y0) * f };
    }
    case 'dalga': {
      const x = N === 1 ? 0 : -1 + (2 * i) / (N - 1);
      return { x, y: Math.sin(x * 3.2 + t * 2.2) * 0.42 };
    }
    case 'kalp': {
      const a = u * Math.PI * 2 + t * 0.12;
      const s = Math.sin(a);
      const x = (16 * s * s * s) / 17;
      const y = -(13 * Math.cos(a) - 5 * Math.cos(2 * a) - 2 * Math.cos(3 * a) - Math.cos(4 * a)) / 17;
      return { x, y: y + 0.15 };
    }
  }
  return { x: 0, y: 0 };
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

/** "takla" / "takla at" / "taklaa" → true (oyuncunun kendi güvercini kısa bir takla atar; puansız, bekleme süreli). */
export function isTaklaCommand(text: string): boolean {
  const f = fold(text.trim());
  return /^takla+(at)?$/.test(f);
}
