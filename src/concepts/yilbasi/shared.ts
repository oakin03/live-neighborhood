/**
 * Yılbaşı Gökyüzü — sunucu (YilbasiConcept) ve tarayıcı (render/) ortak tipler + saf yardımcılar.
 * Node/DOM API'si kullanmaz (Intl her iki ortamda da var).
 */

/** Patlama şekilleri. İlk 6'sı anahtardan deterministik "taban" şekil; `initial` yalnızca K3 ile (baş harf). */
export const SHAPES = ['peony', 'willow', 'ring', 'heart', 'star', 'palm', 'initial'] as const;
export type Shape = (typeof SHAPES)[number];
export const BASE_SHAPES = 6;
export const SHAPE_NAMES_TR: Record<Shape, string> = {
  peony: 'Şakayık',
  willow: 'Söğüt',
  ring: 'Halka',
  heart: 'Kalp',
  star: 'Yıldız',
  palm: 'Palmiye',
  initial: 'Baş harf',
};

/** Fişek renkleri: [ana, ikincil] (sıcak, olgun tonlar — neon değil; docs/mahalle-stil.md). */
export const ROCKET_COLORS: readonly (readonly [number, number])[] = [
  [0xffd27a, 0xfff1c9], // altın
  [0xff8fb1, 0xffd3dc], // gül
  [0x8bd3ff, 0xe6f6ff], // buz mavisi
  [0xa8e6c9, 0xf2fff6], // nane
  [0xc9a2f0, 0xf1e4ff], // lila
  [0xff7a5c, 0xffd27a], // nar
  [0xfff1c9, 0xffb347], // beyaz-altın
  [0x6fe3d0, 0xffd27a], // turkuaz + altın
];

/** Roket bayrakları */
export const F_RIBBON = 1; // takip: kalıcı kurdele / sim izi
export const F_SPARK = 2; // K1 maytap (süreli)
export const F_FLY = 4; // şu an gökyüzünde (raftaki yeri boş)
export const F_KOMSU = 8; // Yılın Komşusu (K5)

/** Sahneye giden roket: [anahtar, görünüş (şekil*8+renk), bayraklar] */
export type RocketView = [k: string, look: number, flags: number];

export type Phase = 'wait' | 'count' | 'fin';

export interface YilbasiSceneState {
  v: 1;
  ph: Phase;
  /** turun bitişi = gece yarısı (sunucu ms) */
  ends: number;
  /** turun toplam süresi (ilerleme çubuğu) */
  dur: number;
  /** finalin başlangıcı (yoksa 0) ve süresi */
  fin: number;
  finMs: number;
  /** geri sayım enerjisi 0..1 (dolunca mini şov) */
  en: number;
  /** gerçek gece yarısına senkron mu (31 Aralık 23:00–00:10, Europe/Istanbul) */
  sync: 0 | 1;
  /** senkrondaysa yeni yıl (ör. 2027), değilse 0 */
  yr: number;
  /** toplam tur sayısı (tüm yayınlar) */
  round: number;
  /** raftaki fişekler (sahne sırası) */
  r: RocketView[];
  /** paylaşım misafir fişekleri [id, paylaşanın nicki] (finalde atılır) */
  g: [number, string][];
  /** K4 gökyüzü şovu */
  show: { n: string; at: number; dur: number; c: number; look: number } | null;
  /** Yılın Komşusu (K5) */
  yk: { k: string; n: string; until: number } | null;
  rain: boolean;
  /** mahalle adı (MUTLU YILLAR bandı) */
  mah: string;
  /** final dalga ayarları (sahne zamanlaması) */
  wave: number;
  waves: number;
  nameAt: number;
}

/** Oyuncunun kalıcı fişek verisi (ctx.store player) — küçük. */
export interface FisekData {
  v: 1;
  /** taban şekil (0..5) ve renk (0..7) — ilk görüşte anahtardan, sonra kalıcı */
  s: number;
  c: number;
  /** K3 özel şekil (SHAPES indeksi) */
  sp?: number;
  /** K3 sayacı (özel şekil döngüsü: kalp → yıldız → baş harf) */
  k3?: number;
  /** takip kurdelesi */
  rb?: 1;
  n: string;
  /** toplam atış (bilgi) */
  at?: number;
}

/** Konseptin kalıcı genel durumu (ctx.store 'gok') */
export interface GokData {
  v: 1;
  rounds: number;
  finales: number;
  /** son senkron finalin hedefi (aynı gece yarısını iki kez kutlama) */
  syncDone?: number;
}

export function hashKey(k: string): number {
  let h = 2166136261;
  for (let i = 0; i < k.length; i++) h = Math.imul(h ^ k.charCodeAt(i), 16777619);
  h ^= h >>> 13;
  h = Math.imul(h, 0x5bd1e995);
  h ^= h >>> 15;
  return h >>> 0;
}

/** Anahtardan deterministik taban görünüş (rastgele değil). */
export function rocketLook(key: string): { s: number; c: number } {
  const h = hashKey(key);
  return { s: h % BASE_SHAPES, c: (h >>> 8) % ROCKET_COLORS.length };
}

export const encodeLook = (shape: number, color: number): number => shape * 8 + color;
export function decodeLook(look: number): { shape: Shape; si: number; color: number } {
  const si = Math.max(0, Math.min(SHAPES.length - 1, Math.floor(look / 8)));
  return { shape: SHAPES[si] as Shape, si, color: look % 8 };
}

/** K3 döngüsü: n. özel şekil (0 tabanlı) — mevcut şekille aynıysa bir sonrakine geçer. */
export function nextSpecial(order: readonly string[], k3: number, current: number): number {
  const ids = order.map((s) => SHAPES.indexOf(s as Shape)).filter((i) => i >= 0);
  if (!ids.length) return current;
  let i = ids[k3 % ids.length] as number;
  if (i === current && ids.length > 1) i = ids[(k3 + 1) % ids.length] as number;
  return i;
}

/** Nick'in baş harfi (Türkçe büyük harf) — harf/rakam yoksa yıldız. */
export function initialOf(nick: string): string {
  for (const ch of nick) {
    if (/[0-9A-Za-zÇĞİÖŞÜçğıöşü]/.test(ch)) return ch === 'i' ? 'İ' : ch === 'ı' ? 'I' : ch.toLocaleUpperCase('tr');
  }
  return '★';
}

export function fmtClock(ms: number): string {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

// ------------------------------------------------------------ gerçek tarih: gece yarısı senkronu

export interface ZonedParts {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
}

/** Bir anın verilen saat dilimindeki takvim parçaları (Intl; kütüphane yok). */
export function zonedParts(ms: number, timeZone: string): ZonedParts {
  const f = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    hour: 'numeric',
    minute: 'numeric',
    second: 'numeric',
    hourCycle: 'h23',
  });
  const o: Record<string, number> = {};
  for (const p of f.formatToParts(new Date(ms))) if (p.type !== 'literal') o[p.type] = Number(p.value);
  return { year: o.year ?? 1970, month: o.month ?? 1, day: o.day ?? 1, hour: (o.hour ?? 0) % 24, minute: o.minute ?? 0, second: o.second ?? 0 };
}

export interface SyncOpts {
  timeZone: string;
  /** 31 Aralık bu saatten itibaren senkron (23) */
  fromHour: number;
  /** 1 Ocak 00:00'dan sonra kaç dakika daha "yeni yıl penceresi" (10) */
  afterMidnightMinutes: number;
  /** test: saat dilimi parçalayıcı ezmesi */
  parts?: (ms: number, tz: string) => ZonedParts;
}

/**
 * Gerçek gece yarısı hedefi. 31 Aralık `fromHour`:00 – 1 Ocak 00:`afterMidnightMinutes` arasında
 * { target: o gece yarısının ms'si, year: yeni yıl } döner; aksi hâlde null (serbest turlar).
 * 00:00'dan sonra hedef geçmiştedir (yayın gece yarısından sonra açıldıysa final hemen yapılır).
 */
export function midnightTarget(now: number, o: SyncOpts): { target: number; year: number } | null {
  const p = (o.parts ?? zonedParts)(now, o.timeZone);
  const sinceMidnight = ((p.hour * 60 + p.minute) * 60 + p.second) * 1000 + (((now % 1000) + 1000) % 1000);
  if (p.month === 12 && p.day === 31 && p.hour >= o.fromHour) return { target: now - sinceMidnight + 86_400_000, year: p.year + 1 };
  if (p.month === 1 && p.day === 1 && sinceMidnight < o.afterMidnightMinutes * 60_000) return { target: now - sinceMidnight, year: p.year };
  return null;
}

/**
 * Yeni turun bitişi. Senkron yoksa now + roundMs. Senkron varsa:
 *  - hedef geçmişte → hemen geri sayım (now + countMs + 1 sn),
 *  - hedef ≤ roundMs × factor uzaklıkta → tur tam hedefte biter,
 *  - daha uzaksa → ara tur (bir sonraki tur hedefe denk gelsin diye kısaltılmış).
 */
export function planRoundEnd(now: number, roundMs: number, countMs: number, sync: { target: number } | null, factor = 1.6): { ends: number; synced: boolean } {
  if (!sync) return { ends: now + roundMs, synced: false };
  const rem = sync.target - now;
  if (rem <= countMs) return { ends: Math.max(sync.target, now + countMs + 1000), synced: true };
  if (rem <= roundMs * factor) return { ends: sync.target, synced: true };
  return { ends: now + Math.min(roundMs, rem - roundMs), synced: false };
}

/** Final dalgaları: n fişek, dalga aralığı, en çok dalga → fişek i'nin başlangıçtan gecikmesi (ms). */
export function finaleOffsets(n: number, waveMs: number, maxWaves: number): number[] {
  if (n <= 0) return [];
  const waves = Math.max(1, Math.min(maxWaves, Math.ceil(n / 4)));
  const per = Math.ceil(n / waves);
  const out: number[] = [];
  for (let i = 0; i < n; i++) out.push(Math.floor(i / per) * waveMs + Math.round(((i % per) * waveMs * 0.6) / per));
  return out;
}
