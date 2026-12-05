import type { Revenue } from '../../shared/stats.js';
import type { EconomyConfig } from '../../config/types.js';
export type { Revenue } from '../../shared/stats.js';

/**
 * Tahmini kazanç hesabı (saf). Oranlar `config/economy.json → revenue` içindedir; kodda oran yoktur.
 * Platform birimleri:
 *  - tiktok / mock : birim = jeton (coin). Yayıncı payı elmas olarak: elmas = jeton × diamondPerCoin
 *  - youtube       : birim = Super Chat ₺ × youtubeSuperChatTRYToUnits → brüt ₺ = birim ÷ çarpan, net = brüt × youtubeCreatorShare
 */

export const ZERO_REVENUE: Revenue = { coins: 0, diamonds: 0, youtubeGrossTry: 0, usd: 0, try: 0 };

export interface RevenueRates {
  diamondPerCoin: number;
  usdPerDiamond: number;
  tryPerUsd: number;
  youtubeCreatorShare: number;
  youtubeUnitsPerTry: number;
}

/** Oranlar; `economy.revenue` yoksa null (kazanç "ayarlanmadı"). */
export function revenueRates(eco: Pick<EconomyConfig, 'revenue' | 'youtubeSuperChatTRYToUnits'>): RevenueRates | null {
  const r = eco.revenue;
  if (!r) return null;
  return { ...r, youtubeUnitsPerTry: eco.youtubeSuperChatTRYToUnits };
}

/** Tek platformun birim toplamı için tahmin. */
export function estimate(platform: string, units: number, rates: RevenueRates | null): Revenue {
  if (!(units > 0)) return { ...ZERO_REVENUE };
  if (platform === 'youtube') {
    const gross = rates && rates.youtubeUnitsPerTry > 0 ? units / rates.youtubeUnitsPerTry : 0;
    const net = rates ? gross * rates.youtubeCreatorShare : 0;
    return { coins: 0, diamonds: 0, youtubeGrossTry: gross, try: net, usd: rates && rates.tryPerUsd > 0 ? net / rates.tryPerUsd : 0 };
  }
  const diamonds = rates ? units * rates.diamondPerCoin : 0;
  const usd = rates ? diamonds * rates.usdPerDiamond : 0;
  return { coins: units, diamonds, youtubeGrossTry: 0, usd, try: rates ? usd * rates.tryPerUsd : 0 };
}

export function addRevenue(a: Revenue, b: Revenue): Revenue {
  return {
    coins: a.coins + b.coins,
    diamonds: a.diamonds + b.diamonds,
    youtubeGrossTry: a.youtubeGrossTry + b.youtubeGrossTry,
    usd: a.usd + b.usd,
    try: a.try + b.try,
  };
}

/** Platform bazlı satırları tek tahmine indirger. */
export function estimateRows(rows: { platform: string; units: number }[], rates: RevenueRates | null): Revenue {
  let out = { ...ZERO_REVENUE };
  for (const r of rows) out = addRevenue(out, estimate(r.platform, Number(r.units) || 0, rates));
  return out;
}

/** Arayüz/CSV için yuvarlanmış kopya (₺/$ 2 hane, jeton/elmas tam). */
export function roundRevenue(r: Revenue): Revenue {
  const r2 = (n: number) => Math.round(n * 100) / 100;
  return { coins: Math.round(r.coins), diamonds: Math.round(r.diamonds), youtubeGrossTry: r2(r.youtubeGrossTry), usd: r2(r.usd), try: r2(r.try) };
}
