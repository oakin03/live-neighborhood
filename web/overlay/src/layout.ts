import type { Orientation } from '../../../src/shared/protocol.js';

/**
 * Dikey (TikTok 720x1280) ve yatay (YouTube 1280x720) yerleşim. Aynı sahne mantığı, farklı ölçüler.
 *
 * Dikeyde TikTok LIVE güvenli alanı uygulanır: önemli HUD öğeleri
 *  - alttaki ~%20'nin (yorum akışı, hediye butonları) dışında,
 *  - üstteki ~%7.5'lik (yayıncı kartı / izleyici sayısı) şeridin altında tutulur.
 * LIVE izleyici arayüzünde sağda buton sütunu yoktur (o For-You akışına özgü): sol ve sağ kenar boşlukları EŞİT ve küçüktür.
 * Her iki yerleşimde HUD, x = width/2 ekseni etrafında ayna simetriktir (sol kart ↔ sağ kart aynı genişlik/yükseklik).
 */
export interface Layout {
  orientation: Orientation;
  width: number;
  height: number;
  /** önemli HUD öğelerinin sığması gereken dikdörtgen */
  safe: { x0: number; y0: number; x1: number; y1: number; cx: number };
  /** sahne (halka) merkezi ve yarıçapları */
  stage: { cx: number; cy: number; rx: number; ry: number; scale: number };
  /** arka planda ufuk çizgisi */
  horizon: number;
  bar: { x: number; y: number; w: number; h: number };
  cta: { x: number; y: number };
  lead: { x: number; y: number };
  leaderboard: { x: number; y: number; w: number };
  giftLegend: { x: number; y: number; w: number };
  queue: { x: number; y: number };
  /** bildirimler: align=left → x sol kenar, right → x sağ kenar, center → x merkez */
  toasts: { x: number; y: number; align: 'left' | 'right' | 'center' };
  legend: { x: number; y: number; w: number };
  honor: { x: number; y: number; w: number };
  vote: { x: number; y: number; w: number; h: number };
  duel: { x: number; y: number; w: number };
  announce: { x: number; y: number; maxWidth: number };
  /** sahnenin ortasını (canavar, gökyüzü) örtmemesi gereken köşeler için alt konum (aşağı hizalı duyuru bandı) */
  announceLow: { y: number };
  /** Mahalle rozeti (yatay: liderlik kartının altı; dikey: liderlik ve hediye kartlarının arasında, ortada) */
  badge: { x: number; y: number; w: number; h: number };
  /** Mahalle seviye kutlaması merkezi */
  celebrate: { x: number; y: number };
}

/** Duyuru bandı sahnenin ortasında değil alt şeritte çıkan köşeler (canavarın kafası, gökte kalp/havai fişek bu bölgeye denk gelir). */
export const ANNOUNCE_LOW_CONCEPTS: ReadonlySet<string> = new Set(['canavar', 'guvercin', 'yilbasi', 'bostan', 'kurbaga', 'simitci']);

export function makeLayout(orientation: Orientation, width: number, height: number): Layout {
  const w = width;
  const h = height;
  if (orientation === 'horizontal') {
    const safe = { x0: 18, y0: 14, x1: w - 18, y1: h - 14, cx: w / 2 };
    return {
      orientation,
      width: w,
      height: h,
      safe,
      stage: { cx: w * 0.5, cy: h * 0.63, rx: w * 0.33, ry: h * 0.19, scale: 0.86 },
      horizon: h * 0.36,
      bar: { x: w * 0.27, y: 40, w: w * 0.46, h: 30 },
      cta: { x: w * 0.5, y: 112 },
      lead: { x: w * 0.5, y: 152 },
      leaderboard: { x: 18, y: 16, w: 250 },
      giftLegend: { x: w - 268, y: 16, w: 250 },
      queue: { x: w * 0.5, y: h - 26 },
      toasts: { x: w - 18, y: 186, align: 'right' },
      legend: { x: w * 0.5, y: 206, w: 460 },
      honor: { x: w * 0.5, y: 262, w: 520 },
      vote: { x: w - 408, y: 186, w: 390, h: 330 },
      duel: { x: w * 0.27, y: 186, w: w * 0.46 },
      announce: { x: w * 0.5, y: h * 0.55, maxWidth: w * 0.46 },
      announceLow: { y: h * 0.8 },
      badge: { x: 18, y: 176, w: 250, h: 58 },
      celebrate: { x: w * 0.5, y: h * 0.44 },
    };
  }
  // dikey (TikTok LIVE): sol = sağ kenar boşluğu
  const M = 18;
  const safe = { x0: M, y0: Math.round(h * 0.075), x1: w - M, y1: Math.round(h * 0.8), cx: w / 2 };
  const sw = safe.x1 - safe.x0;
  /** liderlik ve hediye kartları aynı genişlikte, kenarlara eşit uzaklıkta */
  const cardW = 206;
  const cardY = safe.y0 + 216;
  const badgeW = sw - 2 * cardW - 24;
  // beğeni paneli bar'ın 40 px dışına taşar (kalp solda, madalyon sağda) → panel safe genişliğini tam kaplar
  const barW = sw - 80;
  return {
    orientation,
    width: w,
    height: h,
    safe,
    stage: { cx: w * 0.5, cy: h * 0.565, rx: w * 0.38, ry: h * 0.125, scale: 1 },
    horizon: h * 0.35,
    bar: { x: safe.cx - barW / 2, y: safe.y0 + 40, w: barW, h: 32 },
    cta: { x: safe.cx, y: safe.y0 + 124 },
    lead: { x: safe.cx, y: safe.y0 + 176 },
    leaderboard: { x: safe.x0, y: cardY, w: cardW },
    giftLegend: { x: safe.x1 - cardW, y: cardY, w: cardW },
    queue: { x: safe.cx, y: safe.y1 - 22 },
    toasts: { x: safe.cx, y: safe.y0 + 446, align: 'center' },
    legend: { x: safe.cx, y: safe.y0 + 380, w: sw - 40 },
    honor: { x: safe.cx, y: safe.y0 + 436, w: sw - 60 },
    vote: { x: safe.x0 + 6, y: safe.y0 + 212, w: sw - 12, h: 360 },
    duel: { x: safe.x0 + 6, y: safe.y0 + 212, w: sw - 12 },
    announce: { x: safe.cx, y: h * 0.505, maxWidth: sw - 30 },
    announceLow: { y: safe.y1 - 96 },
    // iki kartın arasında, dikeyde ortalı: sol ve sağ kartla eşit aralık (ayna simetri)
    badge: { x: safe.cx - badgeW / 2, y: cardY + (150 - 58) / 2, w: badgeW, h: 58 },
    celebrate: { x: safe.cx, y: h * 0.43 },
  };
}
