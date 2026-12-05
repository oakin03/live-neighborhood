/** Basit tohumlanabilir rastgele sayı üreteci (mulberry32). Sadece mock/test ve aday seçimi için. */
export type Rng = () => number;

export function seededRng(seed: number): Rng {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const defaultRng: Rng = Math.random;

export function pick<T>(list: readonly T[], rng: Rng = defaultRng): T {
  if (list.length === 0) throw new Error('pick: boş liste');
  return list[Math.floor(rng() * list.length)] as T;
}

/** Ağırlıklara göre indeks seçer. Tüm ağırlıklar 0 ise eşit olasılık. */
export function weightedIndex(weights: readonly number[], rng: Rng = defaultRng): number {
  const sum = weights.reduce((a, b) => a + Math.max(0, b), 0);
  if (sum <= 0) return Math.floor(rng() * weights.length);
  let r = rng() * sum;
  for (let i = 0; i < weights.length; i++) {
    r -= Math.max(0, weights[i] as number);
    if (r < 0) return i;
  }
  return weights.length - 1;
}

/** Poisson süreci: dt saniyede ortalama rate*dt olay. */
export function poisson(rate: number, dtSec: number, rng: Rng = defaultRng): number {
  const lambda = rate * dtSec;
  if (lambda <= 0) return 0;
  if (lambda > 30) return Math.max(0, Math.round(lambda + Math.sqrt(lambda) * (rng() * 2 - 1)));
  const L = Math.exp(-lambda);
  let k = 0;
  let p = 1;
  do {
    k++;
    p *= rng();
  } while (p > L);
  return k - 1;
}
