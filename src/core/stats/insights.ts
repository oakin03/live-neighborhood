import type { CornerRow, GiftsResult, HoursResult, Insight, Summary, VotesResult } from '../../shared/stats.js';
export type { Insight } from '../../shared/stats.js';

/**
 * Kural tabanlı öneriler (saf). Her öneri saklanan sayılardan türetilir ve dayanağını `basis` alanında yazar.
 * Eşikler bilinçli olarak tutucu: az veriyle yanıltıcı öneri üretilmez.
 */

export interface InsightInput {
  summary: Summary;
  corners: CornerRow[];
  hours: HoursResult;
  votes: VotesResult;
  gifts: GiftsResult;
}

const nf = new Intl.NumberFormat('tr-TR', { maximumFractionDigits: 0 });
const nf1 = new Intl.NumberFormat('tr-TR', { maximumFractionDigits: 1 });
const pct = (x: number) => `%${nf.format(Math.round(x * 100))}`;
const tl = (x: number) => `₺${nf.format(Math.round(x))}`;
const hh = (h: number) => `${String(((h % 24) + 24) % 24).padStart(2, '0')}:00`;

/** En az bu kadar oynanmış köşe karşılaştırmaya girer. */
export const MIN_CORNER_MS = 20 * 60_000;
/** Saat dilimi önerisi için en az dakika. */
export const MIN_HOUR_MINUTES = 30;

/** 24 saatlik dairesel dizide en yüksek toplamlı `w` saatlik pencere. */
export function bestWindow(values: number[], w: number): { start: number; sum: number } {
  let best = { start: 0, sum: -Infinity };
  for (let s = 0; s < values.length; s++) {
    let sum = 0;
    for (let k = 0; k < w; k++) sum += values[(s + k) % values.length] ?? 0;
    if (sum > best.sum) best = { start: s, sum };
  }
  return best;
}

export function buildInsights(d: InsightInput): Insight[] {
  const out: Insight[] = [];
  const played = d.corners.filter((c) => c.playedMs >= MIN_CORNER_MS);

  // 1) Saat başına en çok kazandıran köşe — TikTok jetonu ana para birimi (YouTube ikincil, ₺ tahmininde dahil)
  const byEarn = [...played].sort((a, b) => b.coinsPerHour - a.coinsPerHour || b.tryPerHour - a.tryPerHour);
  const [e1, e2] = byEarn;
  if (e1 && e2 && e1.coinsPerHour > 0) {
    const diff = e2.coinsPerHour > 0 ? e1.coinsPerHour / e2.coinsPerHour - 1 : null;
    out.push({
      id: 'best-earning-corner',
      tone: 'good',
      title: `${e1.corner} saat başına en çok kazandıran köşe`,
      detail:
        `Saatte ${nf.format(e1.coinsPerHour)} jeton (tahmini ${tl(e1.tryPerHour)}/sa)` +
        (diff !== null
          ? ` — ${e2.corner} köşesinden ${pct(diff)} fazla (${nf.format(e2.coinsPerHour)} jeton/sa).`
          : `; ${e2.corner} bu dönemde hediye almadı.`),
      basis: `${played.length} köşe, her biri ≥ ${MIN_CORNER_MS / 60_000} dk oynandı`,
    });
  }

  // 2) Hediye zirvesi saatleri (3 saatlik pencere)
  const revByHour = d.hours.overall.map((c) => c.revenueTry);
  const totalRev = revByHour.reduce((a, b) => a + b, 0);
  if (totalRev > 0) {
    const w = bestWindow(revByHour, 3);
    const share = w.sum / totalRev;
    if (share >= 0.25)
      out.push({
        id: 'gift-peak-hours',
        tone: 'info',
        title: `${hh(w.start)}–${hh(w.start + 3)} arası hediye zirvesi`,
        detail: `Tahmini kazancın ${pct(share)} kadarı bu 3 saatte geldi. Yayını bu saatlere denk getir.`,
        basis: `Saat dilimine göre toplam tahmini kazanç (${tl(totalRev)})`,
      });
  }

  // 3) Oylamada baskın köşe
  // Yalnızca rakipli (≥ 2 adaylı) oylamalar: tek adaylı oylama tercih değil, "geçelim mi" sorusudur.
  const topVote = d.votes.byConcept.filter((v) => v.contested >= 3).sort((a, b) => b.contestedWinRate - a.contestedWinRate)[0];
  if (topVote && topVote.contestedWinRate > 0) {
    out.push({
      id: 'vote-favorite',
      tone: 'info',
      title: `${topVote.name} oylarda ${pct(topVote.contestedWinRate)} kazanıyor`,
      detail: `${topVote.contestedWins}/${topVote.contested} rakipli oylama; ortalama oy payı ${pct(topVote.avgShare)}. İzleyici bu köşeyi istiyor.`,
      basis: `${d.votes.total} oylama, ${d.votes.decided} tanesi kazananla bitti`,
    });
  }
  // Tek adaylı oylamalarda geçiş kabul oranı (2 köşeli mahallede tek veri budur)
  const single = d.votes.list.filter((v) => v.candidates.length === 1);
  if (single.length >= 5) {
    const yes = single.filter((v) => v.winner).length / single.length;
    if (yes < 0.6)
      out.push({
        id: 'vote-stay',
        tone: 'warn',
        title: `Geçiş oylamalarının ${pct(1 - yes)} kadarı yetersiz oyla bitiyor`,
        detail: 'İzleyici çoğu zaman köşede kalmak istiyor ya da oy vermiyor. Oylama aralığını uzatmayı düşün.',
        basis: `${single.length} tek adaylı oylama`,
      });
  }

  // 4) İzleyiciyi tutma (açılış → 5. dakika)
  const ret = d.corners.filter((c) => c.retention !== null && c.retentionRuns >= 2).sort((a, b) => (b.retention ?? 0) - (a.retention ?? 0));
  const rBest = ret[0];
  const rWorst = ret[ret.length - 1];
  if (rBest && (rBest.retention ?? 0) >= 1) {
    out.push({
      id: 'retention-best',
      tone: 'good',
      title: `${rBest.corner} izleyiciyi tutuyor`,
      detail: `Köşe açıldıktan 5 dk sonra izleyici ortalama ${signedPct((rBest.retention ?? 1) - 1)}.`,
      basis: `${rBest.retentionRuns} tur, açılış ve 5. dakika izleyici sayısı`,
    });
  }
  if (rWorst && ret.length >= 1 && (rWorst.retention ?? 1) < 0.9) {
    out.push({
      id: 'retention-worst',
      tone: 'warn',
      title: `${rWorst.corner} açılınca izleyici düşüyor`,
      detail: `5. dakikada izleyici ortalama ${signedPct((rWorst.retention ?? 1) - 1)}. Açılışı kısaltmayı veya daha az oynatmayı düşün.`,
      basis: `${rWorst.retentionRuns} tur, açılış ve 5. dakika izleyici sayısı`,
    });
  }

  // 5) Beğeni yoğunluğu
  const byLikes = [...played].sort((a, b) => b.likesPerMin - a.likesPerMin);
  const [l1, l2] = byLikes;
  if (l1 && l2 && l1.likesPerMin > 0 && l1.likesPerMin >= l2.likesPerMin * 1.1) {
    out.push({
      id: 'likes-corner',
      tone: 'info',
      title: `${l1.corner} en çok beğeni alan köşe`,
      detail: `Dakikada ${nf.format(l1.likesPerMin)} beğeni (${l2.corner}: ${nf.format(l2.likesPerMin)}). Beğeni hedefleri için ideal.`,
      basis: 'Oynanan dakika başına beğeni',
    });
  }

  // 6) En kalabalık saat
  const crowd = d.hours.overall.filter((c) => c.minutes >= MIN_HOUR_MINUTES).sort((a, b) => b.avgViewers - a.avgViewers)[0];
  if (crowd && crowd.avgViewers > 0) {
    out.push({
      id: 'crowd-hour',
      tone: 'info',
      title: `En kalabalık saat ${hh(crowd.hour)}`,
      detail: `Bu saatte ortalama ${nf1.format(crowd.avgViewers)} izleyici (genel ortalama ${nf1.format(d.summary.avgViewers)}).`,
      basis: `${nf.format(crowd.minutes)} dk yayın verisi`,
    });
  }

  // 7) Destekçi yoğunlaşması
  if (d.gifts.supporters.length >= 8 && d.gifts.top5Share >= 0.5) {
    out.push({
      id: 'supporter-concentration',
      tone: 'warn',
      title: `Kazancın ${pct(d.gifts.top5Share)} kadarı 5 destekçiden`,
      detail: 'Gelir birkaç kişiye bağlı. Onları adıyla anmak iyi; yeni destekçi kazanmak için düşük kademe hediyeleri öne çıkar.',
      basis: `${d.gifts.supporters.length}+ destekçi, tahmini kazanç payı`,
    });
  }

  // 8) Takip dönüşümü
  if (d.summary.newPlayers >= 50 && d.summary.follows > 0) {
    const conv = d.summary.follows / d.summary.newPlayers;
    out.push({
      id: 'follow-conversion',
      tone: conv >= 0.1 ? 'good' : 'info',
      title: `Yeni izleyicilerin ${pct(conv)} kadarı takip etti`,
      detail: `${nf.format(d.summary.newPlayers)} yeni izleyici, ${nf.format(d.summary.follows)} takip.`,
      basis: 'Yeni oyuncu ve takip sayıları',
    });
  }
  return out;
}

function signedPct(x: number): string {
  const v = Math.round(x * 100);
  return `${v >= 0 ? '+' : '−'}%${nf.format(Math.abs(v))}`;
}
