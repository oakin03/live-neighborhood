import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { PNG } from 'pngjs';
import type { Browser } from 'playwright-core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PROJECT_ROOT } from '../../src/config/loadConfig.js';
import { startServer, stopServer } from './serverHarness.js';

/**
 * Headless tarayıcıda /overlay: canvas çiziliyor mu, konsolda hata var mı?
 * Sistem Chrome'u (playwright-core, channel: 'chrome') yoksa test atlanır.
 */

const hasBundle = existsSync(join(PROJECT_ROOT, 'web', 'overlay', 'dist', 'overlay.js'));

async function launch(): Promise<Browser | null> {
  try {
    const { chromium } = await import('playwright-core');
    return await chromium.launch({
      channel: 'chrome',
      headless: true,
      args: ['--autoplay-policy=no-user-gesture-required', '--use-gl=angle', '--use-angle=swiftshader'],
    });
  } catch {
    return null;
  }
}

describe('overlay (headless Chrome)', async () => {
  const browser = hasBundle ? await launch() : null;
  let srv: Awaited<ReturnType<typeof startServer>> | undefined;

  beforeAll(async () => {
    if (browser) srv = await startServer();
  }, 40_000);
  afterAll(async () => {
    await browser?.close();
    await stopServer(srv?.proc);
  });

  it.skipIf(!browser)(
    'canvas çizilir, konsolda hata yok',
    async () => {
      if (!browser || !srv) return;
      const page = await browser.newPage({ viewport: { width: 720, height: 1280 } });
      const errors: string[] = [];
      page.on('console', (m) => {
        if (m.type() === 'error') errors.push(m.text());
      });
      page.on('pageerror', (e) => errors.push(String(e)));
      const missing: string[] = [];
      page.on('response', (r) => {
        if (r.status() >= 400) missing.push(new URL(r.url()).pathname);
      });
      const res = await page.goto(`${srv.base}/overlay?layout=vertical`);
      expect(res?.status()).toBe(200);
      await page.waitForSelector('canvas', { timeout: 15_000 });
      await page.waitForTimeout(4000); // mock olaylar + birkaç kare
      const size = await page.$eval('canvas', (c) => ({ w: (c as unknown as { width: number }).width, h: (c as unknown as { height: number }).height }));
      expect(size && size.w > 0 && size.h > 0).toBe(true);
      // ekran görüntüsü tek renk değil → gerçekten çizim var
      const png = PNG.sync.read(await page.screenshot());
      const colors = new Set<number>();
      for (let i = 0; i < png.data.length; i += 4 * 97) colors.add((png.data[i]! << 16) | (png.data[i + 1]! << 8) | png.data[i + 2]!);
      expect(colors.size).toBeGreaterThan(10);
      // Opsiyonel asset yoklamaları (atlas.json, background.png, ses manifest'i) yoksa 404 normal: yedek çizim kullanılır.
      // Bunun dışında hiçbir istek başarısız olmamalı.
      expect(missing.filter((u) => !u.startsWith('/assets/') && u !== '/favicon.ico')).toEqual([]);
      const real = errors.filter((e) => !/Failed to load resource|AudioContext|autoplay|play\(\)/i.test(e));
      expect(real).toEqual([]);
      await page.close();
    },
    60_000,
  );
});
