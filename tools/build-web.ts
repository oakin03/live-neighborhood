/**
 * Web paketlerini üretir:
 *  1) src/concepts/<id>/render/index.ts dosyalarını bulur → web/overlay/.generated/scenes.ts
 *     (yeni konsept sahnesi eklemek için başka dosyaya dokunmak gerekmez)
 *  2) esbuild ile web/overlay/src/main.ts → web/overlay/dist/overlay.js
 *  3) esbuild ile web/panel/src/main.tsx → web/panel/dist/panel.js (Preact)
 *  4) Tailwind CLI ile web/panel/src/styles.css → web/panel/dist/panel.css
 * Kullanım: npm run build:web   (--watch ile izleme modu; CSS izlenmez, değişince yeniden çalıştırın)
 */
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, writeFileSync, statSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, relative } from 'node:path';
import { build, context, type BuildOptions } from 'esbuild';
import { PROJECT_ROOT } from '../src/config/loadConfig.js';

const conceptsDir = join(PROJECT_ROOT, 'src', 'concepts');
const genDir = join(PROJECT_ROOT, 'web', 'overlay', '.generated');
mkdirSync(genDir, { recursive: true });

const found: string[] = [];
for (const name of readdirSync(conceptsDir)) {
  const dir = join(conceptsDir, name);
  if (!statSync(dir).isDirectory() || name.startsWith('_')) continue;
  if (existsSync(join(dir, 'render', 'index.ts'))) found.push(name);
}

const lines = [
  '// OTOMATİK ÜRETİLDİ (tools/build-web.ts) — elle düzenlemeyin.',
  "import type { SceneFactory } from '../src/sceneApi.js';",
  ...found.map((id, i) => `import s${i} from '${relative(genDir, join(conceptsDir, id, 'render', 'index.js')).replaceAll('\\', '/')}';`),
  '',
  'export const scenes: Record<string, SceneFactory> = {',
  ...found.map((id, i) => `  ${JSON.stringify(id)}: s${i},`),
  '};',
  '',
];
writeFileSync(join(genDir, 'scenes.ts'), lines.join('\n'));
console.log(`Sahneler: ${found.join(', ') || '(yok — yedek sahne kullanılacak)'}`);

const opts: BuildOptions = {
  entryPoints: [join(PROJECT_ROOT, 'web', 'overlay', 'src', 'main.ts')],
  outfile: join(PROJECT_ROOT, 'web', 'overlay', 'dist', 'overlay.js'),
  bundle: true,
  format: 'esm' as const,
  target: ['chrome103'],
  minify: !process.argv.includes('--dev'),
  sourcemap: true,
  legalComments: 'none' as const,
  logLevel: 'info' as const,
};

const panelDir = join(PROJECT_ROOT, 'web', 'panel');
const panelOpts: BuildOptions = {
  entryPoints: [join(panelDir, 'src', 'main.tsx')],
  outfile: join(panelDir, 'dist', 'panel.js'),
  bundle: true,
  format: 'esm',
  target: ['chrome103'],
  jsx: 'automatic',
  jsxImportSource: 'preact',
  minify: !process.argv.includes('--dev'),
  sourcemap: true,
  legalComments: 'none',
  logLevel: 'info',
};

/** Tailwind v4 CLI'yi aynı Node ile çalıştırır (npx/kabuk gerekmez; Windows'ta da güvenli). */
function buildPanelCss(): void {
  const req = createRequire(import.meta.url);
  const cli = join(req.resolve('@tailwindcss/cli/package.json'), '..', 'dist', 'index.mjs');
  const out = join(panelDir, 'dist', 'panel.css');
  const t0 = Date.now();
  const r = spawnSync(process.execPath, [cli, '-i', join(panelDir, 'src', 'styles.css'), '-o', out, '--minify'], { cwd: PROJECT_ROOT, encoding: 'utf8' });
  if (r.status !== 0) {
    process.stderr.write(r.stderr || r.stdout || '');
    throw new Error(`Tailwind CSS derlenemedi (çıkış kodu ${r.status})`);
  }
  console.log(`  ${relative(PROJECT_ROOT, out).replaceAll('\\', '/')}  (${Date.now() - t0} ms)`);
}

mkdirSync(join(panelDir, 'dist'), { recursive: true });

/** Ek panel sayfaları (aynı Preact/Tailwind paketi): kaynak dosyası varsa derlenir. */
const extraPanelPages: { name: string; entry: string; out: string }[] = [
  // /panel/m — telefon için büyük butonlu yayıncı paneli
  { name: 'telefon paneli', entry: join(panelDir, 'src', 'mobile.tsx'), out: join(panelDir, 'dist', 'mobile.js') },
  // /merkez — Komuta Merkezi (istatistik / analiz)
  { name: 'komuta merkezi', entry: join(panelDir, 'src', 'merkez', 'main.tsx'), out: join(panelDir, 'dist', 'merkez.js') },
].filter((p) => existsSync(p.entry));
const extraOpts: BuildOptions[] = extraPanelPages.map((p) => ({ ...panelOpts, entryPoints: [p.entry], outfile: p.out }));

if (process.argv.includes('--watch')) {
  buildPanelCss();
  const ctx = await context(opts);
  const pctx = await context(panelOpts);
  const ectx = await Promise.all(extraOpts.map((o) => context(o)));
  await Promise.all([ctx.watch(), pctx.watch(), ...ectx.map((c) => c.watch())]);
  console.log('İzleniyor… (panel CSS izlenmez)');
} else {
  // Paketler birbirinden bağımsız: biri kırılırsa diğeri yine üretilir, sonunda hata kodu döner.
  const results = await Promise.allSettled([build(opts), build(panelOpts), Promise.resolve().then(buildPanelCss), ...extraOpts.map((o) => build(o))]);
  const names = ['overlay', 'panel', 'panel CSS', ...extraPanelPages.map((p) => p.name)];
  const failed = results.flatMap((r, i) => (r.status === 'rejected' ? [names[i]] : []));
  if (failed.length) {
    console.error(`Derleme başarısız: ${failed.join(', ')}`);
    process.exit(1);
  }
}
