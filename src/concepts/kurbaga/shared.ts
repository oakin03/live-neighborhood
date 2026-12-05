/**
 * Kurbağa Korosu — sunucu (KurbagaConcept) ve tarayıcı (render/) ortak tipler + saf yardımcılar.
 * Node/DOM API'si kullanmaz.
 */

export function hashKey(k: string): number {
  let h = 2166136261;
  for (let i = 0; i < k.length; i++) h = Math.imul(h ^ k.charCodeAt(i), 16777619);
  h ^= h >>> 13;
  h = Math.imul(h, 0x5bd1e995);
  h ^= h >>> 15;
  return h >>> 0;
}

/** Kurbağa gövde renkleri (sıra sabit: kalıcı veride indeks tutulur — sona ekleyin). */
export const FROG_COLORS = [0x7fc77a, 0x5fb99a, 0xa7d36b, 0x6fb3d9, 0x9bc98a, 0xe0c869] as const;
export const FROG_COLOR_NAMES = ['Yaprak', 'Nane', 'Fıstık', 'Gölet', 'Çimen', 'Sarı Kurbağa'] as const;

/** Şapkalar (sıra sabit). 0 = şapkasız. */
export const HATS = ['yok', 'kasket', 'silindir', 'cicek', 'fiyonk', 'yaprak', 'bere'] as const;
export const HAT_NAMES = ['Şapkasız', 'Kasket', 'Silindir', 'Çiçek', 'Fiyonk', 'Yaprak', 'Bere'] as const;

/**
 * Pentatonik ölçek (Do majör pentatonik): 5 derece x 2 oktav → perde indeksi 0..9.
 * 0 Do4, 1 Re4, 2 Mi4, 3 Sol4, 4 La4, 5 Do5, 6 Re5, 7 Mi5, 8 Sol5, 9 La5
 */
export const PENTA = [0, 2, 4, 7, 9] as const;
export const PITCH_COUNT = 10;
const BASE_HZ = 261.63;

/** Perde indeksi → yarım ses (Do4'e göre). */
export function pitchSemis(p: number): number {
  const i = Math.max(0, Math.min(PITCH_COUNT - 1, Math.round(p)));
  return (PENTA[i % 5] as number) + 12 * Math.floor(i / 5);
}
export function pitchHz(p: number): number {
  return BASE_HZ * 2 ** (pitchSemis(p) / 12);
}

/** Şarkı deseni: 16 adım (vuruş), -1 = es. Değerler perde indeksi. */
export interface Song {
  id: string;
  name: string;
  steps: number[];
}

/** Şarkı sırası sabit; kalıcı sayaç (goals) → sıradaki şarkı. */
export function songForGoal(goals: number, n: number): number {
  const m = Math.max(1, n);
  return ((goals % m) + m) % m;
}

/** Perde indeksi için üçlü akor (aynı oktavda 3. ve 5. derece, taşarsa oktav aşağı). */
export function chordPitches(root: number): [number, number, number] {
  const r = Math.max(0, Math.min(PITCH_COUNT - 1, Math.round(root)));
  const a = r + 2 > PITCH_COUNT - 1 ? r - 3 : r + 2;
  const b = r + 3 > PITCH_COUNT - 1 ? r - 2 : r + 3;
  return [r, a, b];
}

/** Sahneye giden kurbağa: [anahtar, renk, şapka, perde, bayraklar] */
export type FrogRow = [k: string, color: number, hat: number, pitch: number, flags: number];
/** K1 solo: ışık altında */
export const F_SOLO = 1;
/** K3 altın nota kolyesi (kalıcı) */
export const F_NECKLACE = 2;
/** takip: altın yıldız rozeti (kalıcı) */
export const F_BADGE = 4;
/** paylaşım parıltısı */
export const F_GLOW = 8;
/** ilk kez gelen */
export const F_FRESH = 16;

export type ChoirMode = 'rest' | 'sing' | 'concert';

export interface KurbagaSceneState {
  v: 1;
  mode: ChoirMode;
  /** dakikadaki vuruş (beğeni hızından) */
  bpm: number;
  /** şarkı adı ve adım */
  song: string;
  step: number;
  /** K4 büyük konser */
  concert: { n: string; until: number } | null;
  /** K1 solo: anahtar, nick, bitiş */
  solo: { k: string; n: string; until: number }[];
  frogs: FrogRow[];
  /** paylaşım misafir kurbağaları */
  guests: { id: number; until: number }[];
  /** açılmış koro öğeleri (kalıcı, açılış sırasıyla) */
  upgrades: string[];
  /** sıradaki öğe adı (hepsi açıldıysa null) */
  next: string | null;
  /** sıradaki şarkı adı */
  nextSong: string;
  mn: string;
}

/** `kurbagaNota` efekti: notalar [anahtar ('' = havuzun yerleşik kurbağası), perde] */
export interface NoteEffectData {
  notes: [k: string, pitch: number][];
  kind: 'step' | 'solo' | 'wave' | 'gift' | 'concert';
  chord?: 1;
}

/** Oyuncu başına kalıcı kayıt (<300 B). */
export interface KurbagaPlayerData {
  v: 1;
  c: number;
  h: number;
  /** kişisel perde indeksi */
  p: number;
  /** takip rozeti */
  gr?: 1;
  /** K3 altın nota kolyesi */
  fx?: 1;
  /** vırak sayısı (kişisel) */
  vk?: number;
  /** kaç yayında katıldı + son açılış */
  j: number;
  bt?: string;
  n: string;
}

export function colorFor(key: string): number {
  return hashKey(`${key}#renk`) % FROG_COLORS.length;
}
export function hatFor(key: string): number {
  return hashKey(`${key}#sapka`) % HATS.length;
}
export function pitchFor(key: string): number {
  return hashKey(`${key}#perde`) % PITCH_COUNT;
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

/** "vırak" / "virak" / "vıraak" / "vırrak" → true (kendi kurbağası tek nota söyler; bekleme süreli). */
export function isViraCommand(text: string): boolean {
  return /^vi+r+a+k+$/.test(fold(text.trim()));
}
