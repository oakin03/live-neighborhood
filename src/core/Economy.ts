import type { EconomyConfig, GiftTierDef, RankDef } from '../config/types.js';
import type { Tier } from '../types.js';

/**
 * Etkileşim ekonomisi (şartname §6, §15). Saf fonksiyonlar — test edilebilir.
 *
 * Hediye puanı = birim (jeton / TL karşılığı) × o kademenin `pointsPerUnit` değeri.
 * Varsayılan tabloda: 1 jetonluk hediye = 5 puan, 10 jeton = 40, 100 = 300, 1000 = 2500, 10000 = 20000.
 */

/** Birim değerine (tek hediyenin jeton değeri veya Super Chat tutarı) göre kademe. */
export function tierForUnits(units: number, tiers: readonly GiftTierDef[]): Tier {
  let found: GiftTierDef | undefined;
  for (const t of tiers) if (units >= t.minUnits) found = t;
  return (found?.tier ?? tiers[0]?.tier ?? 1) as Tier;
}

export function tierDef(tier: number, tiers: readonly GiftTierDef[]): GiftTierDef {
  const d = tiers.find((t) => t.tier === tier);
  if (!d) throw new Error(`Tanımsız hediye kademesi: ${tier}`);
  return d;
}

/** Hediye puanı. `units` = toplam birim (tek hediye değeri × adet). */
export function giftPoints(tier: Tier, units: number, eco: Pick<EconomyConfig, 'giftTiers'>): number {
  if (units <= 0) return 0;
  return Math.round(units * tierDef(tier, eco.giftTiers).pointsPerUnit);
}

/**
 * Beğeni puanı: her `likeBatchSize` beğeni = `pointsPerLikeBatch` puan.
 * Artık (kalan) beğeniler bir sonraki pakete devreder — hiçbir beğeni kaybolmaz.
 */
export function likePoints(
  remainder: number,
  count: number,
  eco: Pick<EconomyConfig, 'likeBatchSize' | 'pointsPerLikeBatch'>,
): { points: number; remainder: number } {
  const total = remainder + Math.max(0, Math.floor(count));
  const batches = Math.floor(total / eco.likeBatchSize);
  return { points: batches * eco.pointsPerLikeBatch, remainder: total - batches * eco.likeBatchSize };
}

export interface RankInfo {
  index: number;
  id: string;
  name: string;
  min: number;
  /** bir sonraki rütbe (yoksa null) */
  next: { id: string; name: string; min: number; missing: number } | null;
}

/** Puan → rütbe. `names` aktif konseptin rütbe adlarıdır (id → görünen ad). */
export function rankFor(points: number, ranks: readonly RankDef[], names: Readonly<Record<string, string>> = {}): RankInfo {
  let idx = 0;
  for (let i = 0; i < ranks.length; i++) if (points >= (ranks[i] as RankDef).min) idx = i;
  const r = ranks[idx] as RankDef;
  const n = ranks[idx + 1];
  return {
    index: idx,
    id: r.id,
    name: names[r.id] ?? r.name,
    min: r.min,
    next: n ? { id: n.id, name: names[n.id] ?? n.name, min: n.min, missing: Math.max(0, n.min - points) } : null,
  };
}

/** YouTube Super Chat tutarı (micros + para birimi) → birim. Bilinmeyen para birimi 0 döner. */
export function superChatUnits(amountMicros: number, currency: string, eco: Pick<EconomyConfig, 'currencyToTRY' | 'youtubeSuperChatTRYToUnits'>): number {
  const rate = eco.currencyToTRY[currency.toUpperCase()];
  if (rate === undefined) return 0;
  const tryAmount = (amountMicros / 1_000_000) * rate;
  return Math.max(0, Math.round(tryAmount * eco.youtubeSuperChatTRYToUnits));
}

/** i. topluluk beğeni hedefi (liste bitince son hedef × çarpan ile devam eder). */
export function likeGoalAt(index: number, eco: Pick<EconomyConfig, 'communityLikeGoals' | 'goalAfterLastMultiplier'>): number {
  const goals = eco.communityLikeGoals;
  if (index < 0) return 0;
  if (index < goals.length) return goals[index] as number;
  const last = goals[goals.length - 1] as number;
  return Math.round(last * eco.goalAfterLastMultiplier ** (index - goals.length + 1));
}
