/**
 * Canavar Yuvası — sunucu (CanavarConcept) ve tarayıcı (render/) ortak tipler + saf yardımcılar.
 * Node/DOM API'si kullanmaz.
 */

/** Ruh hâli (sunucu belirler; sahne yüz ifadesini buna göre seçer). Hastalık/acı YOK: en kötü hâl "surat asma". */
export type Mood = 'happy' | 'eat' | 'feast' | 'pout' | 'sleepy';

/** Oylanan özellikler (kalıcı). Sıra = aşama sırası. */
export type TraitId = 'isim' | 'renk' | 'boynuz' | 'element' | 'kanat';

export interface PollView {
  trait: TraitId;
  title: string;
  /** seçenekler: id, görünen ad, yazılacak kelime (ilki), oy sayısı */
  opts: { id: string; name: string; w: string; c: number }[];
  /** bitiş (sunucu zamanı) */
  ends: number;
  /** toplam süre (ms) — sayaç çubuğu */
  dur: number;
}

/** Sahneye giden çocuk: [anahtar, bayraklar] (görünüş anahtardan deterministik) */
export type CanavarKid = [k: string, flags: number];
export const K_SCARF = 1;
export const K_GLOW = 2;
export const K_FRESH = 4;
export const K_FEEDING = 8;

export interface CanavarSceneState {
  v: 1;
  /** aşama 0..6 */
  st: number;
  /** toplam mama (tüm yayınlar) */
  food: number;
  /** bu aşamanın / sonrakinin eşiği (sonraki yoksa null) */
  from: number;
  to: number | null;
  /** aşama adları (sahne plaketi) */
  stName: string;
  nextName: string | null;
  /** canavarın adı (oylanmadıysa varsayılan) */
  name: string;
  /** kalıcı özellik seçimleri (id) */
  tr: Partial<Record<TraitId, string>>;
  mood: Mood;
  /** tokluk 0..1 (göbek yuvarlaklığı) */
  full: number;
  rain: boolean;
  feast: { n: string; until: number } | null;
  hug: { k: string; n: string; until: number } | null;
  poll: PollView | null;
  /** tüm zamanlar bakıcıları [nick, mama] */
  top: [string, number][];
  /** bu yayın [nick, mama] */
  now: [string, number][];
  /** kalıcı oyuncaklar [tür, veren nick] (en yeni sonda) */
  toys: [string, string][];
  /** paylaşım misafiri ateşböcekleri */
  ff: { id: number; until: number }[];
  kids: CanavarKid[];
  /** doğum günü (ilk kurulum, ms) */
  born: number;
}

/** Kalıcı yuva durumu (ctx.store 'yuva') — küçük tutulur (< 4 KB). */
export interface YuvaData {
  v: 1;
  food: number;
  st: number;
  tr: Partial<Record<TraitId, string>>;
  born: number;
  last: number;
  /** tüm zamanların bakıcıları [anahtar, nick, mama] (azalan) */
  top: [string, string, number][];
  toys: [string, string][];
  /** K3 sayacı: oyuncak türü döngüsü (rastgele değil) */
  toyN: number;
  /** yarıda kalan oylama (sonraki açılışta sürer) */
  poll?: TraitId;
  feasts: number;
}

/** Oyuncu başına kalıcı kayıt — küçük (< 120 B). */
export interface BakiciData {
  v: 1;
  /** toplam mama (tüm yayınlar) */
  f: number;
  n: string;
  /** takip atkısı */
  sc?: 1;
  /** kaç yayında geldi */
  j: number;
  bt?: string;
}

export function hashKey(k: string): number {
  let h = 2166136261;
  for (let i = 0; i < k.length; i++) h = Math.imul(h ^ k.charCodeAt(i), 16777619);
  h ^= h >>> 13;
  h = Math.imul(h, 0x5bd1e995);
  h ^= h >>> 15;
  return h >>> 0;
}

/** Aşama: eşiği geçilen son aşama (0..n-1). */
export function stageFor(food: number, thresholds: readonly number[]): number {
  let s = 0;
  for (let i = 0; i < thresholds.length; i++) if (food >= (thresholds[i] as number)) s = i;
  return s;
}

/** Türkçe aksan katlama: "Fıstık" → "fistik" */
export function fold(s: string): string {
  return s
    .toLocaleLowerCase('tr')
    .replaceAll('ç', 'c')
    .replaceAll('ğ', 'g')
    .replaceAll('ı', 'i')
    .replaceAll('i̇', 'i')
    .replaceAll('ö', 'o')
    .replaceAll('ş', 's')
    .replaceAll('ü', 'u')
    .replace(/[^a-z]/g, '');
}

/**
 * Mini oylama (deterministik çoğunluk). Her izleyicinin SON oyu sayılır (fikrini değiştirebilir).
 * Kazanan: en çok oy. Eşitlikte: o oy sayısına İLK ulaşan seçenek (olay sırası; saat/rastgele yok).
 * Hiç oy yoksa: listedeki ilk seçenek.
 */
export class TraitPoll {
  private readonly byVoter = new Map<string, number>();
  readonly counts: number[];
  /** reach[i][c] = i. seçeneğin c oya ilk ulaştığı sıra numarası */
  private readonly reach: Map<number, number>[];
  private seq = 0;
  private readonly lookup = new Map<string, number>();

  constructor(readonly options: readonly { id: string; words: readonly string[] }[]) {
    this.counts = options.map(() => 0);
    this.reach = options.map(() => new Map());
    options.forEach((o, i) => {
      this.lookup.set(fold(o.id), i);
      for (const w of o.words) this.lookup.set(fold(w), i);
    });
  }

  /** Metin bir seçenek kelimesiyse oy sayılır → seçenek indeksi; değilse null. "oy lila" / "#lila" de kabul. */
  parse(text: string): number | null {
    const t = text.trim().replace(/^(oy|#)\s*/iu, '');
    if (t.length > 24 || /\s.*\s/.test(t)) return null;
    const i = this.lookup.get(fold(t));
    return i === undefined ? null : i;
  }

  vote(voter: string, text: string): number | null {
    const i = this.parse(text);
    if (i === null) return null;
    const prev = this.byVoter.get(voter);
    if (prev === i) return i;
    if (prev !== undefined) this.counts[prev] = (this.counts[prev] as number) - 1;
    this.byVoter.set(voter, i);
    const c = (this.counts[i] as number) + 1;
    this.counts[i] = c;
    this.seq++;
    const r = this.reach[i] as Map<number, number>;
    if (!r.has(c)) r.set(c, this.seq);
    return i;
  }

  winner(): number {
    let best = 0;
    for (let i = 1; i < this.counts.length; i++) {
      const c = this.counts[i] as number;
      const b = this.counts[best] as number;
      if (c > b) best = i;
      else if (c === b && c > 0) {
        const ri = (this.reach[i] as Map<number, number>).get(c) ?? Infinity;
        const rb = (this.reach[best] as Map<number, number>).get(c) ?? Infinity;
        if (ri < rb) best = i;
      }
    }
    return best;
  }

  get voters(): number {
    return this.byVoter.size;
  }
}

/** Görünüş paletleri (renk özelliği). "bal" = oylamadan önceki doğuş rengi. */
export const PALETTES: Record<string, { body: number; belly: number; dark: number; spot: number }> = {
  bal: { body: 0xf3c77a, belly: 0xfbe9c6, dark: 0xd89a4e, spot: 0xe8a95e },
  lila: { body: 0xb9a0e0, belly: 0xebe0f7, dark: 0x8f72c4, spot: 0xa58ad6 },
  nane: { body: 0x8fd3b6, belly: 0xe0f4ea, dark: 0x5fae8f, spot: 0x74c2a2 },
  seftali: { body: 0xf6a98f, belly: 0xffe3d6, dark: 0xd9776a, spot: 0xec9180 },
  mavi: { body: 0x8cc2ea, belly: 0xe2f0fb, dark: 0x5d95c6, spot: 0x76b0de },
};
export const PALETTE_IDS = Object.keys(PALETTES);

/** Element parıltı renkleri */
export const ELEMENT_COLORS: Record<string, number> = { ates: 0xffa24a, su: 0x6fd6ff, orman: 0x9be36a };

/** Çocuk görünüşü (anahtardan deterministik) */
export const KID_SHIRTS = [0xe8504a, 0x3f8fd9, 0x3fae6a, 0xf2b630, 0xa368d8, 0xff8fb1, 0x4fb8b0, 0xf08a3c] as const;
export function kidLook(key: string): { skin: number; hair: number; shirt: number; food: number } {
  const h = hashKey(key);
  return { skin: h % 4, hair: (h >>> 3) % 4, shirt: (h >>> 6) % KID_SHIRTS.length, food: (h >>> 10) % 4 };
}

export function formatAge(ms: number): string {
  const min = Math.max(1, Math.round(ms / 60_000));
  if (min < 60) return `${min} dakika`;
  const h = Math.round(min / 60);
  if (h < 48) return `${h} saat`;
  return `${Math.round(h / 24)} gün`;
}
