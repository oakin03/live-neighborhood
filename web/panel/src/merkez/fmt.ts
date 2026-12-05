const nf = new Intl.NumberFormat('tr-TR', { maximumFractionDigits: 0 });
const nf1 = new Intl.NumberFormat('tr-TR', { maximumFractionDigits: 1 });
const nf2 = new Intl.NumberFormat('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export const int = (n: number | null | undefined) => (n == null || !Number.isFinite(n) ? '—' : nf.format(Math.round(n)));
export const dec1 = (n: number | null | undefined) => (n == null || !Number.isFinite(n) ? '—' : nf1.format(n));
/** Kısa sayı: 12,4 B · 1,2 Mn */
export function short(n: number): string {
  if (!Number.isFinite(n)) return '—';
  const a = Math.abs(n);
  if (a >= 1e6) return `${nf1.format(n / 1e6)} Mn`;
  if (a >= 1e4) return `${nf1.format(n / 1e3)} B`;
  return nf.format(Math.round(n));
}
export const tl = (n: number) => `₺${a(n) >= 100 ? nf.format(Math.round(n)) : nf2.format(n)}`;
export const usd = (n: number) => `$${a(n) >= 100 ? nf.format(Math.round(n)) : nf2.format(n)}`;
export const pct = (x: number | null | undefined, digits = 0) =>
  x == null || !Number.isFinite(x) ? '—' : `%${new Intl.NumberFormat('tr-TR', { maximumFractionDigits: digits }).format(x * 100)}`;
const a = Math.abs;

export function hours(ms: number): string {
  const m = Math.round(ms / 60_000);
  if (m < 60) return `${m} dk`;
  const h = Math.floor(m / 60);
  const r = m % 60;
  return r ? `${h} sa ${r} dk` : `${h} sa`;
}

const pad = (x: number) => String(x).padStart(2, '0');
export const hh = (h: number) => `${pad(((h % 24) + 24) % 24)}:00`;
export function dateTime(ms: number): string {
  const d = new Date(ms);
  return `${pad(d.getDate())}.${pad(d.getMonth() + 1)} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
const DAYS = ['Paz', 'Pzt', 'Sal', 'Çar', 'Per', 'Cum', 'Cmt'];
export function dayLabel(ms: number): string {
  const d = new Date(ms);
  return `${DAYS[d.getDay()]} ${pad(d.getDate())}.${pad(d.getMonth() + 1)}`;
}
export const clock = (ms: number) => {
  const d = new Date(ms);
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

/** Önceki döneme göre değişim (yüzde); önceki 0 ise null. */
export function change(cur: number, prev: number | undefined | null): number | null {
  if (prev == null || !(prev > 0)) return null;
  return cur / prev - 1;
}
