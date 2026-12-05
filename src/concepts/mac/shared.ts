/**
 * Sokak Maçı — sunucu (MacConcept) ve tarayıcı (render/) ortak tipler + saf (deterministik) formüller.
 * Node/DOM API'si kullanmaz.
 *
 * Saha ekseni: u ∈ [-1, 1] boyuna (−1 = Takım 0'ın kalesi / sol, +1 = Takım 1'in kalesi / sağ),
 * v ∈ [0, 1] enine (0 = uzak kenar / üst, 1 = yakın kenar / alt). Takım 0 SAĞA, Takım 1 SOLA hücum eder.
 */

export type TeamIx = 0 | 1;

export type MacPhase =
  /** sonraki maç geri sayımı (lig tablosu) */
  | 'pre'
  /** başlama düdüğü */
  | 'ko'
  | 'play'
  /** pozisyon: top ceza sahasında, ~2 sn iki takımın beğenisi sayılır → şut */
  | 'chance'
  /** şut uçuşta (sonuç belli, ~1 sn) */
  | 'shot'
  /** K2 korner hazırlığı */
  | 'corner'
  /** K3 penaltı koşusu (beğeniler sayılıyor) */
  | 'pen'
  /** gol kutlaması */
  | 'goal'
  /** K5 final şovu (son golün ağır çekim tekrarı) */
  | 'show'
  /** devre arası */
  | 'ht'
  /** altın gol duyurusu */
  | 'gg'
  /** maç sonu (sonuç, maçın yıldızı, rozet) */
  | 'end';

export interface MacTeamView {
  /** ad */
  n: string;
  /** kısa ad (BÜYÜK) */
  s: string;
  /** forma rengi #rrggbb */
  c: string;
  /** forma şeridi #rrggbb */
  c2: string;
}

/** Sahnedeki oyuncu: [anahtar, takım, bayraklar, galibiyet rozeti sayısı] — sıra = takım içi diziliş sırası */
export type MacPl = [k: string, team: TeamIx, flags: number, wins: number];
export const F_CAP = 1;
/** son saniyelerde en çok beğeni atan (top ona gider) */
export const F_HOT = 2;
/** Maçın Adamı (lider) */
export const F_LEAD = 4;
/** bu maçta takıma yeni katıldı */
export const F_FRESH = 8;
/** paylaşım parıltısı */
export const F_GLOW = 16;

export type ShotKind = 'acik' | 'korner' | 'penalti';

export interface MacShot {
  /** şutu atan takım */
  t: TeamIx;
  goal: boolean;
  k: string | null;
  n: string;
  kind: ShotKind;
  /** hücum / savunma gücü (ekranda gösterilir) */
  a: number;
  d: number;
}

/** Pozisyon / korner: pencere boyunca atılan beğeniler (ekranda canlı). Gol ⇔ hücum ≥ gerekli. */
export interface MacChance {
  t: TeamIx;
  kind: ShotKind;
  n: string;
  /** hücum (çarpan dahil) / savunma beğenisi */
  a: number;
  d: number;
  /** gol için gereken hücum = savunma × kurtarış çarpanı + taban */
  need: number;
}

export interface MacPen {
  t: TeamIx;
  k: string;
  n: string;
  /** koşu süresince atılan beğeniler (hücum / savunma) */
  pa: number;
  pd: number;
  /** şut gücü = pa × çarpan + taban; kaleci = pd. Gol: şut ≥ kaleci */
  sut: number;
  kaleci: number;
}

export interface MacGoalRec {
  t: TeamIx;
  n: string;
  k: string | null;
  kind: ShotKind;
  /** futbol dakikası (1..90, altın golde 90+) */
  min: number;
  /** golden önceki top yolu (u, v çiftleri — tekrar için, ≤ 12 nokta) */
  path: number[];
}

export interface MacEnd {
  /** galip takım (null = berabere) */
  w: TeamIx | null;
  sc: [number, number];
  mvp: { n: string; t: TeamIx } | null;
  /** rozet alan taraftar sayısı */
  badges: number;
}

export interface MacLeague {
  v: 1;
  /** galibiyetler */
  w: [number, number];
  /** beraberlik */
  d: number;
  /** atılan goller */
  g: [number, number];
  /** oynanan maç */
  m: number;
  /** son 5 maç skoru (en yeni sonda) */
  rec: [number, number][];
}

export interface MacSceneState {
  v: 1;
  tm: [MacTeamView, MacTeamView];
  ph: MacPhase;
  /** aşamanın bitiş zamanı (sunucu ms; 0 = süresiz) */
  pe: number;
  /** sunucu zamanı (aşama geri sayımı için) */
  now: number;
  /** maç saati (sn, sadece oyunda ilerler) / normal süre */
  clk: number;
  dur: number;
  /** 1, 2 veya 3 (altın gol) */
  half: number;
  /** futbol dakikası */
  min: number;
  sc: [number, number];
  /** top [u, v] */
  b: [number, number];
  /** baskı −1..1 (+ = Takım 0 hücumda) */
  P: number;
  /** etkili beğeni hızları (beğeni/sn, takviyeler dahil) */
  R: [number, number];
  /** geri dönüş desteği çarpanları */
  mul: [number, number];
  /** son dakika */
  lm: boolean;
  /** takviye (K1/K4/paylaşım) bitiş zamanı */
  bo: [number, number];
  /** kaptanlar (anahtar) */
  cap: [string | null, string | null];
  /** tribündeki taraftar (paylaşım) */
  fans: [number, number];
  pl: MacPl[];
  shot: MacShot | null;
  pen: MacPen | null;
  /** pozisyon / korner beğeni yarışı */
  ch: MacChance | null;
  /** son gol (K5 tekrarı için) */
  last: MacGoalRec | null;
  /** K5 şovunu yapan */
  show: { t: TeamIx; n: string } | null;
  /** korner: atan takım + oyuncu */
  corner: { t: TeamIx; n: string } | null;
  end: MacEnd | null;
  lg: MacLeague;
  /** bekleyen duran toplar */
  q: number;
  /** maç sayacı (bu yayın) */
  mn: number;
  /** takım oyuncu sayıları (tüm katılımcılar) */
  cnt: [number, number];
}

/** Oyuncu başına kalıcı kayıt (ConceptStore.setPlayer) — küçük. */
export interface MacPlayerData {
  v: 1;
  /** son takımı */
  t: TeamIx;
  /** takımı kendisi seçti mi (sonraki yayında aynı takıma döner) */
  ch?: 1;
  /** galibiyet rozeti */
  w: number;
  /** beraberlik */
  d: number;
  /** oynadığı maç */
  m: number;
  /** attığı gol */
  g: number;
  /** maçın yıldızı sayısı */
  mvp: number;
  n: string;
}

// ------------------------------------------------------------------ formüller (saf)

/** Baskı: (R0 − R1) / (R0 + R1 + yumuşatma). Az beğenide küçük, tek taraflı yoğun beğenide ±1'e yakın. */
export function pressure(r0: number, r1: number, soft: number): number {
  const d = r0 + r1 + Math.max(0, soft);
  if (d <= 0) return 0;
  return Math.max(-1, Math.min(1, (r0 - r1) / d));
}

/** Açık oyun / korner şutu: gol ⇔ hücum ≥ savunma × kurtarış çarpanı + taban. Rastgelelik yok. */
export function shotIsGoal(att: number, def: number, k: { saveFactor: number; saveBias: number }): boolean {
  return att >= def * k.saveFactor + k.saveBias;
}

/** Penaltı şut gücü / kaleci gücü ve sonuç (gol ⇔ şut ≥ kaleci). */
export function penaltyScore(pa: number, pd: number, k: { attackFactor: number; attackBias: number }): { sut: number; kaleci: number; goal: boolean } {
  const sut = Math.round(pa * k.attackFactor + k.attackBias);
  const kaleci = Math.round(pd);
  return { sut, kaleci, goal: sut >= kaleci };
}

/** Maç saati → futbol dakikası (1..90). Altın golde 90'ı geçer. */
export function footballMinute(clk: number, dur: number): number {
  if (dur <= 0) return 1;
  return Math.max(1, Math.floor((clk / dur) * 90) + 1);
}

/** Üstel yaklaşım katsayısı (zaman sabiti tau sn). */
export function ema(dt: number, tau: number): number {
  return tau <= 0 ? 1 : 1 - Math.exp(-dt / tau);
}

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
    .replace(/[^a-z ]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Sohbet satırı bir takım seçimi mi? (tam metin veya ilk kelime, aksan duyarsız) */
export function teamForText(text: string, keywords: readonly (readonly string[])[]): TeamIx | null {
  const t = fold(text);
  if (!t) return null;
  const first = t.split(' ')[0] ?? '';
  for (let i = 0; i < 2; i++) {
    const kws = (keywords[i] ?? []).map(fold);
    if (kws.includes(t) || kws.includes(first)) return i as TeamIx;
  }
  return null;
}

/** Kısa takıma katıl; eşitse bu maçta daha az beğeni atan takıma, o da eşitse Takım 0. */
export function shorterTeam(counts: readonly [number, number], likes: readonly [number, number] = [0, 0]): TeamIx {
  if (counts[0] !== counts[1]) return counts[0] < counts[1] ? 0 : 1;
  if (likes[0] !== likes[1]) return likes[0] < likes[1] ? 0 : 1;
  return 0;
}

export function hashKey(k: string): number {
  let h = 2166136261;
  for (let i = 0; i < k.length; i++) h = Math.imul(h ^ k.charCodeAt(i), 16777619);
  h ^= h >>> 13;
  h = Math.imul(h, 0x5bd1e995);
  h ^= h >>> 15;
  return h >>> 0;
}

/** Çocuğun görünüşü (ten, saç) anahtardan deterministik. */
export function kidLookFor(key: string, skins: number, hairs: number): { skin: number; hair: number } {
  const h = hashKey(`${key}#cocuk`);
  return { skin: h % skins, hair: Math.floor(h / skins) % hairs };
}

export function emptyLeague(): MacLeague {
  return { v: 1, w: [0, 0], d: 0, g: [0, 0], m: 0, rec: [] };
}
