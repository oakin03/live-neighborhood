import { readdirSync, existsSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import type { ConceptModule } from './Concept.js';
import type { Logger } from '../util/log.js';

/**
 * Konsept keşfi: `src/concepts/<id>/index.ts` (veya derlenmiş `index.js`) dosyalarını otomatik yükler.
 * Yeni konsept = yeni klasör. Hiçbir merkezi listeyi düzenlemek gerekmez.
 */
export async function discoverConcepts(dir: string, log?: Logger): Promise<Map<string, ConceptModule>> {
  const out = new Map<string, ConceptModule>();
  if (!existsSync(dir)) return out;
  for (const name of readdirSync(dir)) {
    const folder = join(dir, name);
    if (!statSync(folder).isDirectory() || name.startsWith('_') || name.startsWith('.')) continue;
    const entry = ['index.ts', 'index.js', 'index.mjs'].map((f) => join(folder, f)).find((f) => existsSync(f));
    if (!entry) continue;
    try {
      const mod = (await import(pathToFileURL(entry).href)) as { default?: ConceptModule };
      const cm = mod.default;
      if (!cm || typeof cm.create !== 'function' || typeof cm.id !== 'string') {
        log?.warn(`Konsept "${name}" geçersiz: default export { id, displayName, create } olmalı`);
        continue;
      }
      if (cm.id !== name) log?.warn(`Konsept klasör adı (${name}) ile id (${cm.id}) farklı; id kullanılıyor`);
      out.set(cm.id, cm);
    } catch (err) {
      log?.error(`Konsept "${name}" yüklenemedi: ${(err as Error).message}`);
    }
  }
  return out;
}
