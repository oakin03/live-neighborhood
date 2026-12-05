import { copyFileSync, existsSync, mkdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { CLIP_TYPES, type ClipType } from '../config/clips.js';

/**
 * tiktok-growth-studio gelen kutusu sözleşmesi (../tiktok-growth-studio/docs/clip-sozlesmesi.md):
 *   inbox/<id>.mp4 + inbox/<id>.json
 * Sıra: mp4 önce geçici adla yazılır ve yeniden adlandırılır; json EN SON (yine geçici ad + rename) —
 * diğer uygulama json'u gördüğünde mp4 her zaman tamdır.
 */

export interface ClipMeta {
  id: string;
  createdAt: string;
  type: ClipType;
  corner: string;
  title: string;
  highlights: string[];
  suggestedCaption: string;
  hasGameAudio: boolean;
  durationSec: number;
  /** ek (opsiyonel): klip sesi kendi oyun sesimiz — tiktok-growth-studio bu alanla klip sesini kullanır */
  audioLicensed?: boolean;
  /** ek (opsiyonel): sahte/deneme kaydı */
  simulated?: boolean;
}

export function validateClipMeta(m: unknown): string[] {
  const e: string[] = [];
  const o = (m ?? {}) as Record<string, unknown>;
  if (typeof o.id !== 'string' || !/^[\w-]+$/.test(o.id)) e.push('id');
  if (typeof o.createdAt !== 'string' || Number.isNaN(Date.parse(o.createdAt))) e.push('createdAt');
  if (!CLIP_TYPES.includes(o.type as ClipType)) e.push('type');
  if (typeof o.corner !== 'string') e.push('corner');
  if (typeof o.title !== 'string' || !o.title) e.push('title');
  if (!Array.isArray(o.highlights) || !o.highlights.every((x) => typeof x === 'string')) e.push('highlights');
  if (typeof o.suggestedCaption !== 'string') e.push('suggestedCaption');
  if (typeof o.hasGameAudio !== 'boolean') e.push('hasGameAudio');
  if (typeof o.durationSec !== 'number' || !(o.durationSec > 0)) e.push('durationSec');
  return e;
}

/** Klip kimliği: yerel zaman + tür (dosya adına uygun, sıralanabilir). */
export function clipId(ts: number, type: ClipType): string {
  const d = new Date(ts);
  const p = (n: number, w = 2) => String(n).padStart(w, '0');
  return `mahalle-${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}-${type}`;
}

/** mp4 (tamamlanmış yerel dosya) + json'u gelen kutusuna atomik bırakır. Dönüş: hedef mp4 yolu. */
export function publishToInbox(inbox: string, mp4Src: string, meta: ClipMeta): string {
  const errs = validateClipMeta(meta);
  if (errs.length) throw new Error(`klip json şeması hatalı: ${errs.join(', ')}`);
  mkdirSync(inbox, { recursive: true });
  const mp4 = join(inbox, `${meta.id}.mp4`);
  const json = join(inbox, `${meta.id}.json`);
  const mp4Tmp = join(inbox, `.${meta.id}.mp4.part`);
  const jsonTmp = join(inbox, `.${meta.id}.json.part`);
  try {
    copyFileSync(mp4Src, mp4Tmp);
    renameSync(mp4Tmp, mp4);
    writeFileSync(jsonTmp, `${JSON.stringify(meta, null, 2)}\n`, 'utf8');
    renameSync(jsonTmp, json);
  } finally {
    for (const f of [mp4Tmp, jsonTmp]) if (existsSync(f)) rmSync(f, { force: true });
  }
  return mp4;
}

/** Gelen kutusundan kaldır (önce json — diğer uygulama yarım çift görmesin). */
export function removeFromInbox(inbox: string, id: string): void {
  rmSync(join(inbox, `${id}.json`), { force: true });
  rmSync(join(inbox, `${id}.mp4`), { force: true });
}

export function fillCaption(tpl: string, vars: Record<string, string>): string {
  return tpl
    .replace(/\{(\w+)\}/g, (_, k: string) => vars[k] ?? '')
    .replace(/[ \t]+/g, ' ')
    .trim();
}
