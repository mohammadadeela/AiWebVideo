import * as path from 'node:path';
import type { Browser, BrowserContext, Page } from 'playwright';
import { parseColor, toHex } from './palette.js';
import type { Box, BoxKind, Brand, PageCapture, Shot, SiteCapture } from './types.js';

/**
 * Capture a public site on the server, with no browser extension and nothing installed on the visitor's computer:
 * the first screen, the whole page top to bottom, a phone-sized version, the logo exactly as the header shows it,
 * the brand's colors, and the position of every interesting element. Those positions are what lets the video
 * point at the right thing later, so nobody measures coordinates by hand.
 */

const DESKTOP = { width: 1440, height: 900, scale: 1.5 };
const PHONE = { width: 390, height: 844, scale: 2 };
const PHONE_AGENT = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1';
const MAX_TALL_CSS = 6400;
const MAX_PHONE_TALL_CSS = PHONE.height * 5;
const SKIP_LINK = /(log-?in|sign-?in|sign-?up|register|account|cart|basket|checkout|privacy|terms|polic|logout|admin|wp-|mailto:|tel:|javascript:|\.(pdf|zip|jpg|png)$)/i;

export interface CaptureOptions {
  /** How many pages in total, the start page included. */
  maxPages?: number;
  mobile?: boolean;
  /** Throws for an address the server must not open (private networks). Called once per host. */
  guard?: (url: string) => Promise<unknown>;
  navigationTimeoutMs?: number;
}

interface RawBox { kind: string; text: string; x: number; y: number; w: number; h: number; level?: number }

interface PageFacts {
  title: string;
  description: string;
  lang: string;
  siteName: string;
  docHeight: number;
  boxes: RawBox[];
  headings: string[];
  colors: Array<{ value: string; weight: number }>;
  fonts: string[];
  links: string[];
  textLength: number;
}

async function guardRoutes(context: BrowserContext, guard: CaptureOptions['guard']) {
  if (!guard) return;
  const verdicts = new Map<string, Promise<boolean>>();
  await context.route('**/*', async (route) => {
    const url = route.request().url();
    if (url.startsWith('data:') || url.startsWith('blob:') || url.startsWith('about:')) { await route.continue(); return; }
    let host = '';
    try { host = new URL(url).host; } catch { await route.abort(); return; }
    let verdict = verdicts.get(host);
    if (!verdict) {
      verdict = Promise.resolve(guard(url)).then(() => true, () => false);
      verdicts.set(host, verdict);
    }
    if (await verdict) await route.continue(); else await route.abort('blockedbyclient');
  });
}

async function settle(page: Page, viewportHeight: number, maxHeight: number) {
  await page.waitForLoadState('networkidle', { timeout: 6000 }).catch(() => {});
  // Walk down the page once so lazy pictures and scroll-in sections load, then come back to the top.
  await page.evaluate(async ({ step, limit }) => {
    const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
    const height = Math.min(limit, document.documentElement.scrollHeight);
    for (let y = 0; y < height; y += step) { window.scrollTo(0, y); await wait(110); }
    window.scrollTo(0, 0);
    await wait(250);
    await Promise.all(Array.from(document.images).filter((img) => !img.complete).map((img) => new Promise((resolve) => {
      img.addEventListener('load', resolve, { once: true });
      img.addEventListener('error', resolve, { once: true });
      setTimeout(resolve, 2500);
    })));
  }, { step: Math.round(viewportHeight * 0.8), limit: maxHeight }).catch(() => {});
  await page.evaluate(() => document.fonts.ready.then(() => undefined)).catch(() => {});
}

function readFacts(page: Page): Promise<PageFacts> {
  return page.evaluate(() => {
    const clean = (value: string | null | undefined) => (value ?? '').replace(/\s+/g, ' ').trim();
    const visible = (el: Element) => {
      const style = getComputedStyle(el);
      return style.display !== 'none' && style.visibility !== 'hidden' && Number(style.opacity) > 0.05;
    };
    const boxes: Array<{ kind: string; text: string; x: number; y: number; w: number; h: number; level?: number }> = [];
    const seen = new Set<Element>();
    const add = (el: Element | null, kind: string, minW = 24, minH = 12, level?: number) => {
      if (!el || seen.has(el) || !visible(el)) return;
      const rect = el.getBoundingClientRect();
      if (rect.width < minW || rect.height < minH || rect.width > innerWidth * 1.05) return;
      seen.add(el);
      const html = el as HTMLElement;
      const label = clean(html.innerText) || clean(el.getAttribute('alt')) || clean(el.getAttribute('aria-label')) || clean(el.getAttribute('title'));
      const box: { kind: string; text: string; x: number; y: number; w: number; h: number; level?: number } = { kind, text: label.slice(0, 90), x: Math.round(rect.left + scrollX), y: Math.round(rect.top + scrollY), w: Math.round(rect.width), h: Math.round(rect.height) };
      if (level) box.level = level;
      boxes.push(box);
    };
    add(document.querySelector('header, [role="banner"]'), 'header');
    document.querySelectorAll('nav').forEach((el) => add(el, 'nav'));
    document.querySelectorAll('h1, h2, h3').forEach((el) => add(el, 'heading', 24, 12, Number(el.tagName.slice(1))));
    document.querySelectorAll('button, [role="button"], input[type="submit"], a[class*="btn" i], a[class*="button" i], a[class*="cta" i]').forEach((el) => {
      const text = clean((el as HTMLElement).innerText || (el as HTMLInputElement).value);
      if (text.length >= 2 && text.length <= 40) add(el, 'cta');
    });
    document.querySelectorAll('article, li, [class*="card" i], [class*="product" i], [class*="item" i]').forEach((el) => {
      const rect = el.getBoundingClientRect();
      if (rect.width >= 150 && rect.width <= 720 && rect.height >= 150 && rect.height <= 900 && el.querySelector('img, picture, svg, video')) add(el, 'card');
    });
    document.querySelectorAll('img, picture, video').forEach((el) => add(el, 'image', 160, 120));
    document.querySelectorAll('span, p, div, strong, b, ins, bdi').forEach((el) => {
      if (el.children.length > 2) return;
      const text = clean((el as HTMLElement).innerText);
      if (text.length <= 24 && /(?:[$€£¥₪₹]\s?\d|\d[\d.,]*\s?(?:USD|EUR|GBP|ILS|SAR|AED|EGP|JOD|TRY|₪|€|£))/.test(text)) add(el, 'price', 20, 10);
    });
    document.querySelectorAll('form').forEach((el) => add(el, 'form', 120, 40));
    document.querySelectorAll('section, main > div, main > article').forEach((el) => add(el, 'section', 300, 240));
    add(document.querySelector('footer, [role="contentinfo"]'), 'footer');

    const weights = new Map<string, number>();
    const vote = (value: string | null | undefined, weight: number) => {
      const color = clean(value);
      if (color && color !== 'transparent' && color !== 'rgba(0, 0, 0, 0)') weights.set(color, (weights.get(color) ?? 0) + weight);
    };
    const root = getComputedStyle(document.documentElement);
    for (let index = 0; index < root.length; index++) {
      const name = root[index];
      if (!name.startsWith('--')) continue;
      const value = clean(root.getPropertyValue(name));
      if (/^(#[0-9a-f]{3,8}|rgba?\([^)]+\))$/i.test(value)) vote(value, /primary|brand|accent|main/i.test(name) ? 7 : 2);
    }
    vote(document.querySelector('meta[name="theme-color"]')?.getAttribute('content'), 3);
    Array.from(document.querySelectorAll('button, [role="button"], a[class*="btn" i], a[class*="button" i], input[type="submit"]')).slice(0, 40).forEach((el) => {
      if (visible(el)) vote(getComputedStyle(el).backgroundColor, 5);
    });
    Array.from(document.querySelectorAll('a')).slice(0, 60).forEach((el) => vote(getComputedStyle(el).color, 1));
    Array.from(document.querySelectorAll('h1, h2, [class*="badge" i], [class*="tag" i], [class*="price" i]')).slice(0, 40).forEach((el) => {
      const style = getComputedStyle(el);
      vote(style.color, 1);
      vote(style.backgroundColor, 2);
    });
    const header = document.querySelector('header, [role="banner"]');
    if (header) vote(getComputedStyle(header).backgroundColor, 2);

    const origin = location.origin;
    const links: string[] = [];
    const pushLinks = (scope: string) => document.querySelectorAll(scope).forEach((el) => {
      const href = (el as HTMLAnchorElement).href;
      if (href && href.startsWith(origin) && !links.includes(href.split('#')[0])) links.push(href.split('#')[0]);
    });
    pushLinks('header a[href], nav a[href]');
    pushLinks('main a[href], section a[href]');
    pushLinks('a[href]');

    const fonts = [document.querySelector('h1, h2'), document.body].map((el) => (el ? clean(getComputedStyle(el).fontFamily.split(',')[0]).replace(/["']/g, '') : '')).filter(Boolean);
    const meta = (selector: string) => clean(document.querySelector(selector)?.getAttribute('content'));
    return {
      title: clean(document.title),
      description: meta('meta[name="description"]') || meta('meta[property="og:description"]'),
      lang: clean(document.documentElement.lang).slice(0, 5).toLowerCase(),
      siteName: meta('meta[property="og:site_name"]') || meta('meta[name="application-name"]'),
      docHeight: Math.max(document.documentElement.scrollHeight, document.body ? document.body.scrollHeight : 0),
      boxes,
      headings: Array.from(document.querySelectorAll('h1, h2')).filter(visible).map((el) => clean((el as HTMLElement).innerText)).filter((text) => text.length > 2).slice(0, 12),
      colors: Array.from(weights, ([value, weight]) => ({ value, weight })),
      fonts,
      links,
      textLength: clean(document.body ? document.body.innerText : '').length,
    };
  });
}

async function shoot(page: Page, file: string, scale: number, clipHeight?: number): Promise<Shot> {
  const viewport = page.viewportSize() ?? { width: DESKTOP.width, height: DESKTOP.height };
  const height = clipHeight ?? viewport.height;
  await page.screenshot({
    path: file, type: 'jpeg', quality: 88, fullPage: clipHeight !== undefined, animations: 'disabled',
    clip: clipHeight !== undefined ? { x: 0, y: 0, width: viewport.width, height } : undefined,
  });
  return { file: path.basename(file), width: Math.round(viewport.width * scale), height: Math.round(height * scale), scale };
}

function withIds(boxes: RawBox[], maxY: number): Box[] {
  const counts = new Map<string, number>();
  return boxes.filter((box) => box.y < maxY).slice(0, 220).map((box) => {
    const index = counts.get(box.kind) ?? 0;
    counts.set(box.kind, index + 1);
    return { ...box, kind: box.kind as BoxKind, id: `${box.kind}${index}`, h: Math.min(box.h, maxY - box.y) };
  });
}

function brandName(facts: PageFacts, host: string): string {
  if (facts.siteName) return facts.siteName.slice(0, 40);
  const parts = facts.title.split(/\s[|\-–—·:]\s/).map((part) => part.trim()).filter((part) => part.length >= 2);
  const label = host.replace(/^www\./, '').split('.')[0];
  const match = parts.find((part) => part.toLowerCase().replace(/[^a-z0-9]/g, '') === label.toLowerCase().replace(/[^a-z0-9]/g, ''));
  if (match) return match;
  if (parts.length > 1) return parts.sort((a, b) => a.length - b.length)[0].slice(0, 40);
  return label.charAt(0).toUpperCase() + label.slice(1);
}

async function captureLogo(page: Page, file: string, scale: number): Promise<{ shot: Shot; background: string } | null> {
  const handle = await page.evaluateHandle(() => {
    const candidates = Array.from(document.querySelectorAll('header [class*="logo" i], header [id*="logo" i], [class*="logo" i], header a[href="/"], header a[href="./"], header img, header svg, nav img'));
    let best: Element | null = null;
    let bestScore = 0;
    for (const el of candidates) {
      const rect = el.getBoundingClientRect();
      if (rect.top + scrollY > 240 || rect.width < 24 || rect.width > 460 || rect.height < 14 || rect.height > 170) continue;
      const style = getComputedStyle(el);
      if (style.display === 'none' || style.visibility === 'hidden') continue;
      const named = /logo|brand/i.test(`${el.getAttribute('class') ?? ''} ${el.id}`) ? 3 : 1;
      const score = named * Math.min(rect.width * rect.height, 40000);
      if (score > bestScore) { best = el; bestScore = score; }
    }
    return best;
  });
  const element = handle.asElement();
  if (!element) { await handle.dispose(); return null; }
  try {
    const box = await element.boundingBox();
    if (!box) return null;
    const background = await element.evaluate((el) => {
      let node: Element | null = el;
      while (node) {
        const color = getComputedStyle(node).backgroundColor;
        if (color && color !== 'transparent' && color !== 'rgba(0, 0, 0, 0)') return color;
        node = node.parentElement;
      }
      return 'rgb(255, 255, 255)';
    });
    await element.screenshot({ path: file, type: 'png', animations: 'disabled' });
    const rgb = parseColor(background);
    return {
      shot: { file: path.basename(file), width: Math.round(box.width * scale), height: Math.round(box.height * scale), scale },
      background: rgb ? toHex(rgb) : '#ffffff',
    };
  } catch { return null; } finally { await handle.dispose(); }
}

/**
 * A cookie or consent banner over the page would be in every frame of the film. Press its accept or close button
 * when there is one (the way a visitor would), then hide what is left of the known banner boxes. Nothing else on
 * the page is touched, and a failure here never stops the capture.
 */
export const BANNER_BOXES = '#onetrust-banner-sdk, #onetrust-consent-sdk, #CybotCookiebotDialog, #cookie-law-info-bar, #cookiescript_injected, .cc-window, .cky-consent-container, .cookie-banner, .cookie-consent, .cookie-notice, [id*="cookie-banner" i], [id*="cookie-consent" i], [id*="cookieconsent" i], [class*="cookie-banner" i], [class*="cookie-consent" i], [class*="cookieconsent" i], [aria-label*="cookie" i][role="dialog"], [class*="gdpr" i][class*="banner" i]';
const BANNER_ACCEPT = /^(accept( all( cookies)?)?|allow( all)?|agree|i agree|got it|ok(ay)?|continue|close|dismiss|موافق|أوافق|قبول|قبول الكل|حسنا|إغلاق)$/i;

async function clearBanners(page: Page): Promise<void> {
  await page.evaluate(({ boxes, accept }) => {
    const pattern = new RegExp(accept.source, accept.flags);
    for (const box of Array.from(document.querySelectorAll<HTMLElement>(boxes))) {
      const button = Array.from(box.querySelectorAll<HTMLElement>('button, a, [role="button"], input[type="button"], input[type="submit"]'))
        .find((item) => pattern.test((item.innerText || (item as HTMLInputElement).value || item.getAttribute('aria-label') || '').trim()));
      try { button?.click(); } catch { /* the banner is hidden below either way */ }
    }
  }, { boxes: BANNER_BOXES, accept: { source: BANNER_ACCEPT.source, flags: BANNER_ACCEPT.flags } }).catch(() => undefined);
  await page.waitForTimeout(350).catch(() => undefined);
  await page.addStyleTag({ content: `${BANNER_BOXES} { display: none !important; visibility: hidden !important; }` }).catch(() => undefined);
}

async function capturePage(page: Page, url: string, outDir: string, index: number, timeout: number): Promise<{ capture: PageCapture; facts: PageFacts } | null> {
  const response = await page.goto(url, { waitUntil: 'domcontentloaded', timeout }).catch(() => null);
  if (!response || response.status() >= 400) return null;
  await settle(page, DESKTOP.height, MAX_TALL_CSS);
  await clearBanners(page);
  const facts = await readFacts(page);
  if (facts.textLength < 40 && facts.boxes.length < 3) return null; // blank shell or error screen
  // A bot check is not the site: a video of it would be worthless, so the job stops and the person is not charged.
  if (/^(just a moment|attention required|access denied|verify(ing)? you are human|are you a robot|security check|captcha)/i.test(facts.title)) return null;
  const tallHeight = Math.max(DESKTOP.height, Math.min(MAX_TALL_CSS, facts.docHeight));
  const desktop = await shoot(page, path.join(outDir, `p${index}_top.jpg`), DESKTOP.scale);
  const desktopTall = await shoot(page, path.join(outDir, `p${index}_tall.jpg`), DESKTOP.scale, tallHeight);
  const location = new URL(page.url());
  return {
    facts,
    capture: {
      url: page.url(), path: location.pathname + location.search, title: facts.title, description: facts.description, lang: facts.lang,
      desktop, desktopTall, boxes: withIds(facts.boxes, tallHeight), headings: facts.headings,
    },
  };
}

const TOUR_FIRST = /\/(features?|pricing|prices?|plans?|products?|shop|store|collections?|catalog|menu|services?|examples?|gallery|portfolio|work|about|how-it-works)(\/|$|\?)/i;

/** What a page shows, as the set of its short texts (buttons, cards, prices), for telling two screens apart. */
export function signatureOf(facts: { boxes: Array<{ text: string }> }): Set<string> {
  return new Set(facts.boxes.map((box) => box.text.toLowerCase().replace(/\s+/g, ' ').trim().slice(0, 40)).filter((text) => text.length > 2));
}

/** True when two pages share most of what is on them: the same screen with another headline. */
export function sameScreen(a: Set<string>, b: Set<string>): boolean {
  if (a.size < 4 || b.size < 4) return false;
  let shared = 0;
  for (const text of a) if (b.has(text)) shared += 1;
  return shared / Math.min(a.size, b.size) >= 0.7;
}

export async function captureSite(browser: Browser, startUrl: string, outDir: string, options: CaptureOptions = {}): Promise<SiteCapture> {
  const maxPages = Math.min(6, Math.max(1, options.maxPages ?? 3));
  const timeout = options.navigationTimeoutMs ?? 25_000;
  const warnings: string[] = [];
  const context = await browser.newContext({ viewport: { width: DESKTOP.width, height: DESKTOP.height }, deviceScaleFactor: DESKTOP.scale, reducedMotion: 'reduce' });
  try {
    await guardRoutes(context, options.guard);
    const page = await context.newPage();
    const first = await capturePage(page, startUrl, outDir, 0, timeout);
    if (!first) throw new Error('The page could not be opened or showed nothing to capture.');
    const host = new URL(first.capture.url).host;

    const votes = new Map<string, number>();
    for (const { value, weight } of first.facts.colors) {
      const rgb = parseColor(value);
      if (rgb) votes.set(toHex(rgb), (votes.get(toHex(rgb)) ?? 0) + weight);
    }
    const colors = Array.from(votes).sort((a, b) => b[1] - a[1]).map(([value]) => value).slice(0, 16);
    const logo = await captureLogo(page, path.join(outDir, 'logo.png'), DESKTOP.scale);
    if (!logo) warnings.push('No logo found in the header: the brand name is shown as text.');
    const brand: Brand = { name: brandName(first.facts, host), host: host.replace(/^www\./, ''), colors, fonts: first.facts.fonts };
    if (logo) { brand.logo = logo.shot; brand.logoBackground = logo.background; }

    const pages: PageCapture[] = [first.capture];
    const startPath = new URL(first.capture.url).pathname;
    const seenPaths = new Set<string>([startPath]);
    // A tour is only worth watching when each stop looks different. Pages that say what the site offers come first,
    // and a page that is nearly the same screen as one already taken (an entry page of the same app, a second
    // category grid) is left out, so a short site gives fewer, distinct scenes instead of the same one four times.
    const kept = [signatureOf(first.facts)];
    const links = [...first.facts.links].sort((a, b) => Number(TOUR_FIRST.test(b)) - Number(TOUR_FIRST.test(a)));
    let tried = 0;
    for (const link of links) {
      if (pages.length >= maxPages || tried >= maxPages * 3) break;
      const target = new URL(link);
      if (seenPaths.has(target.pathname) || SKIP_LINK.test(target.pathname + target.search)) continue;
      seenPaths.add(target.pathname);
      tried += 1;
      const next = await capturePage(page, link, outDir, pages.length, timeout).catch(() => null);
      if (!next) { warnings.push(`Skipped ${target.pathname}: it did not load or was empty.`); continue; }
      const signature = signatureOf(next.facts);
      if (kept.some((other) => sameScreen(signature, other))) continue;
      kept.push(signature);
      pages.push(next.capture);
    }

    if (options.mobile !== false) {
      const phone = await browser.newContext({ viewport: { width: PHONE.width, height: PHONE.height }, deviceScaleFactor: PHONE.scale, isMobile: true, hasTouch: true, userAgent: PHONE_AGENT, reducedMotion: 'reduce' });
      try {
        await guardRoutes(phone, options.guard);
        const mobilePage = await phone.newPage();
        const response = await mobilePage.goto(first.capture.url, { waitUntil: 'domcontentloaded', timeout }).catch(() => null);
        if (response && response.status() < 400) {
          await settle(mobilePage, PHONE.height, MAX_PHONE_TALL_CSS);
          await clearBanners(mobilePage);
          const height = await mobilePage.evaluate(() => document.documentElement.scrollHeight);
          pages[0].mobileTall = await shoot(mobilePage, path.join(outDir, 'p0_phone.jpg'), PHONE.scale, Math.max(PHONE.height, Math.min(MAX_PHONE_TALL_CSS, height)));
        } else warnings.push('The phone version did not load: the phone scene is left out.');
      } finally { await phone.close(); }
    }
    return { brand, pages, warnings };
  } finally { await context.close(); }
}
