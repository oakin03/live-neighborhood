/**
 * CSV dışa aktarım (saf). Türkçe Excel ile çift tıklayınca doğru açılsın diye:
 * ayırıcı `;`, ondalık virgül, UTF-8 BOM. Tarihler yerel "YYYY-AA-GG SS:DD".
 */

export interface CsvColumn<T> {
  label: string;
  value: (row: T) => string | number | null | undefined;
}

const BOM = '﻿';

export function csvCell(v: string | number | null | undefined): string {
  if (v === null || v === undefined) return '';
  let s: string;
  if (typeof v === 'number') {
    if (!Number.isFinite(v)) return '';
    s = (Math.round(v * 100) / 100).toString().replace('.', ',');
  } else s = v;
  // Formül enjeksiyonuna karşı (=, +, -, @ ile başlayan metin)
  if (typeof v === 'string' && /^[=+\-@]/.test(s)) s = `'${s}`;
  return /[;"\r\n]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s;
}

export function toCsv<T>(columns: CsvColumn<T>[], rows: T[]): string {
  const lines = [columns.map((c) => csvCell(c.label)).join(';')];
  for (const r of rows) lines.push(columns.map((c) => csvCell(c.value(r))).join(';'));
  return `${BOM}${lines.join('\r\n')}\r\n`;
}

export function csvDate(ms: number | null | undefined): string {
  if (!ms) return '';
  const d = new Date(ms);
  const p = (x: number) => String(x).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}
