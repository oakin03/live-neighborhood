/**
 * Küçük, bağımlılıksız şema doğrulayıcı. Hatalı/eksik ayarları tek seferde,
 * yol bilgisiyle (ör. `economy.giftTiers[2].minUnits`) raporlar.
 */

export type Check = (v: unknown, path: string, errors: string[]) => void;
export type Shape = { [key: string]: Check | Shape };

const typeName = (v: unknown): string => (Array.isArray(v) ? 'array' : v === null ? 'null' : typeof v);

export const num =
  (min = -Infinity, max = Infinity): Check =>
  (v, p, e) => {
    if (typeof v !== 'number' || !Number.isFinite(v)) e.push(`${p}: sayı olmalı (gelen: ${typeName(v)})`);
    else if (v < min || v > max) e.push(`${p}: ${min} ile ${max} arasında olmalı (gelen: ${v})`);
  };

export const int =
  (min = -Infinity, max = Infinity): Check =>
  (v, p, e) => {
    num(min, max)(v, p, e);
    if (typeof v === 'number' && !Number.isInteger(v)) e.push(`${p}: tam sayı olmalı`);
  };

export const str =
  (allowEmpty = true): Check =>
  (v, p, e) => {
    if (typeof v !== 'string') e.push(`${p}: metin olmalı (gelen: ${typeName(v)})`);
    else if (!allowEmpty && v.trim() === '') e.push(`${p}: boş olamaz`);
  };

export const bool: Check = (v, p, e) => {
  if (typeof v !== 'boolean') e.push(`${p}: true/false olmalı (gelen: ${typeName(v)})`);
};

export const oneOf =
  (...opts: string[]): Check =>
  (v, p, e) => {
    if (typeof v !== 'string' || !opts.includes(v)) e.push(`${p}: şunlardan biri olmalı: ${opts.join(', ')} (gelen: ${String(v)})`);
  };

export const arr =
  (item: Check | Shape, minLen = 0, maxLen = Infinity): Check =>
  (v, p, e) => {
    if (!Array.isArray(v)) {
      e.push(`${p}: liste olmalı (gelen: ${typeName(v)})`);
      return;
    }
    if (v.length < minLen) e.push(`${p}: en az ${minLen} eleman olmalı`);
    if (v.length > maxLen) e.push(`${p}: en fazla ${maxLen} eleman olmalı`);
    v.forEach((x, i) => {
      run(item, x, `${p}[${i}]`, e);
    });
  };

export const tuple =
  (...items: Check[]): Check =>
  (v, p, e) => {
    if (!Array.isArray(v) || v.length !== items.length) {
      e.push(`${p}: ${items.length} elemanlı liste olmalı`);
      return;
    }
    items.forEach((c, i) => {
      c(v[i], `${p}[${i}]`, e);
    });
  };

export const record =
  (value: Check | Shape): Check =>
  (v, p, e) => {
    if (typeof v !== 'object' || v === null || Array.isArray(v)) {
      e.push(`${p}: nesne olmalı (gelen: ${typeName(v)})`);
      return;
    }
    for (const [k, x] of Object.entries(v)) run(value, x, `${p}.${k}`, e);
  };

export const any: Check = () => {};

/** Alan yazılmayabilir; yazıldıysa `c` ile denetlenir. */
export const optional = (c: Check): Check => Object.assign((v: unknown, p: string, e: string[]) => (v === undefined ? undefined : c(v, p, e)), { optional: true });
const isOptional = (c: Check | Shape): boolean => typeof c === 'function' && (c as { optional?: boolean }).optional === true;

export const custom =
  (fn: (v: unknown) => string | null): Check =>
  (v, p, e) => {
    const msg = fn(v);
    if (msg) e.push(`${p}: ${msg}`);
  };

export const all =
  (...checks: Check[]): Check =>
  (v, p, e) => {
    const before = e.length;
    for (const c of checks) {
      c(v, p, e);
      if (e.length > before) return;
    }
  };

export function run(schema: Check | Shape, v: unknown, path: string, errors: string[]): void {
  if (typeof schema === 'function') {
    schema(v, path, errors);
    return;
  }
  if (typeof v !== 'object' || v === null || Array.isArray(v)) {
    errors.push(`${path}: nesne olmalı (gelen: ${typeName(v)})`);
    return;
  }
  const obj = v as Record<string, unknown>;
  for (const [key, sub] of Object.entries(schema)) {
    if (!(key in obj)) {
      if (isOptional(sub)) continue;
      errors.push(`${path}.${key}: eksik`);
      continue;
    }
    run(sub, obj[key], `${path}.${key}`, errors);
  }
}
