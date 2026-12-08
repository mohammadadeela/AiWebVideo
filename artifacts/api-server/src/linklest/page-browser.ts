import { chromium } from 'playwright';
import { validateUrl } from '../lib/ssrf.js';
import { guardRoutes } from '../promo/capture.js';

/**
 * Reading a page that needs a browser to show what it holds (pages built by scripts, or that a plain request could
 * not get). Used only after the plain read has failed. It does not disguise itself: a site that refuses automatic
 * readers stays unread. It costs no AI: the page is opened in the server's own headless
 * browser, left to run its scripts, and its finished HTML goes through the same parser as any other page.
 *
 * Every request the page makes passes the same address check as the plain reader (lib/ssrf.ts), pictures, video
 * and fonts are not downloaded, one page is read at a time, and the whole read has a hard time limit.
 */
export interface RenderedPage { html: string; url: string; images: string[] }

const READ_MS = 22_000;
const MAX_HTML = 3 * 1024 * 1024;
/** A page that is only a "checking your browser" or "access denied" screen says nothing about the product. */
export const WALL = /just a moment|checking your browser|attention required|access denied|verify you are (a )?human|are you a robot|pardon our interruption|request blocked|enable javascript and cookies/i;

let busy = false;
let waiting = 0;

export async function renderedPage(rawUrl: string): Promise<RenderedPage | null> {
  if (process.env.PAGE_BROWSER === 'off') return null;
  // One at a time, and never a long line: a read that cannot start soon is not worth waiting for in a chat.
  if (busy) {
    if (waiting >= 2) return null;
    waiting += 1;
    const until = Date.now() + 12_000;
    while (busy && Date.now() < until) await new Promise((resolve) => setTimeout(resolve, 250));
    waiting -= 1;
    if (busy) return null;
  }
  busy = true;
  let browser: Awaited<ReturnType<typeof chromium.launch>> | null = null;
  const timer = setTimeout(() => { void browser?.close().catch(() => undefined); }, READ_MS);
  try {
    await validateUrl(rawUrl);
    browser = await chromium.launch({ headless: true, timeout: 15_000, args: ['--no-sandbox', '--disable-dev-shm-usage', '--disable-gpu'] });
    const context = await browser.newContext({
      viewport: { width: 1366, height: 900 },
      locale: 'en-US',
      // The browser says what it is. A site that does not want automatic readers is not argued with: the person is
      // asked for the product's photos instead (linklest/tools.ts).
      serviceWorkers: 'block',
    });
    await guardRoutes(context, validateUrl);
    // The words and the addresses of the pictures are what is read: the pictures themselves are not downloaded here.
    await context.route(/\.(png|jpe?g|webp|avif|gif|mp4|webm|mov|woff2?|ttf|otf)(\?|$)/i, (route) => route.abort());
    const page = await context.newPage();
    page.on('dialog', (dialog) => { void dialog.dismiss().catch(() => undefined); });
    const response = await page.goto(rawUrl, { waitUntil: 'domcontentloaded', timeout: 14_000 }).catch(() => null);
    if (!response) return null;
    await page.waitForLoadState('networkidle', { timeout: 3_500 }).catch(() => undefined);
    // A "checking your browser" screen often lets a real browser through after a moment: give it one.
    for (let tries = 0; tries < 3 && WALL.test(await page.title().catch(() => '')); tries += 1) await page.waitForTimeout(1_800);
    const title = await page.title().catch(() => '');
    const words = await page.evaluate(() => (document.body?.innerText ?? '').replace(/\s+/g, ' ').trim().length).catch(() => 0);
    if (WALL.test(title) || (response.status() >= 400 && words < 400) || words < 40) return null;
    const images = await page.evaluate(() => {
      const seen = new Set<string>();
      const found: Array<{ src: string; area: number }> = [];
      for (const img of Array.from(document.querySelectorAll('img'))) {
        // Pictures were not downloaded, so their real size is unknown: the size they are laid out at says which matter.
        const rect = img.getBoundingClientRect();
        const src = img.currentSrc || img.src || img.getAttribute('data-src') || '';
        if (!/^https?:/i.test(src) || seen.has(src) || rect.width < 240 || rect.height < 240 || rect.top > 2400) continue;
        seen.add(src);
        found.push({ src, area: rect.width * rect.height });
      }
      return found.sort((a, b) => b.area - a.area).slice(0, 6).map((item) => item.src);
    }).catch(() => [] as string[]);
    const html = (await page.content()).slice(0, MAX_HTML);
    return { html, url: page.url(), images };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
    await browser?.close().catch(() => undefined);
    busy = false;
  }
}
