/**
 * Klip başlığı PNG'si (Türkçe harfler + renkli emoji). ffmpeg drawtext yerine tarayıcıyla çizilir:
 * playwright-core + sistemde kurulu Chrome ya da Edge (Windows 11'de Edge her zaman var).
 * Tarayıcı yoksa null döner ve klip başlıksız üretilir.
 */

export const escapeHtml = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string);

export function titleHtml(text: string, width: number): string {
  const size = Math.round(width * 0.078);
  return `<!doctype html><meta charset="utf-8"><style>
html,body{margin:0;background:transparent}
#t{display:inline-block;max-width:${Math.round(width * 0.88)}px;padding:${Math.round(size * 0.35)}px ${Math.round(size * 0.7)}px;
border-radius:${Math.round(size * 0.9)}px;background:rgba(12,10,24,.78);color:#fff;
font:800 ${size}px/1.15 "Segoe UI","Segoe UI Emoji","Noto Color Emoji","Apple Color Emoji",Arial,sans-serif;
text-align:center;box-shadow:0 6px 24px rgba(0,0,0,.45);border:3px solid rgba(255,214,102,.9)}
</style><div id="t">${escapeHtml(text)}</div>`;
}

interface PwBrowser {
  newPage(o?: Record<string, unknown>): Promise<{
    setContent(h: string): Promise<void>;
    locator(s: string): { screenshot(o: Record<string, unknown>): Promise<Buffer> };
  }>;
  close(): Promise<void>;
}

export async function renderTitlePng(text: string, width: number, out: string): Promise<string | null> {
  let browser: PwBrowser | null = null;
  try {
    const { chromium } = (await import('playwright-core')) as unknown as { chromium: { launch(o: Record<string, unknown>): Promise<PwBrowser> } };
    for (const channel of ['chrome', 'msedge']) {
      try {
        browser = await chromium.launch({ channel, headless: true });
        break;
      } catch {
        /* sonraki */
      }
    }
    if (!browser) return null;
    const page = await browser.newPage({ viewport: { width, height: Math.round(width * 0.5) }, deviceScaleFactor: 1 });
    await page.setContent(titleHtml(text, width));
    await page.locator('#t').screenshot({ path: out, omitBackground: true });
    return out;
  } catch {
    return null;
  } finally {
    await browser?.close().catch(() => {});
  }
}
