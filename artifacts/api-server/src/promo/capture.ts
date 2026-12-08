import * as path from 'node:path';
import type { Browser, BrowserContext, Page } from 'playwright';
import { parseColor, toHex } from './palette.js';
import type { Box, BoxKind, Brand, Opened, PageCapture, Shot, SiteCapture } from './types.js';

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
  /** Pages known from the site's own code (for example "/pricing"): visited before the links found on the page. */
  extraPaths?: string[];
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

export async function guardRoutes(context: BrowserContext, guard: CaptureOptions['guard']) {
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

/** The site's logo as it stands at the top of the page: the element a visitor would call "the logo". */
function findLogo(page: Page) {
  return page.evaluateHandle(() => {
    const candidates = Array.from(document.querySelectorAll('header [class*="logo" i], header [id*="logo" i], [class*="logo" i], [class*="brand" i], a[href="/"], a[href="./"], header img, header svg, nav img, aside img'));
    let best: Element | null = null;
    let bestScore = 0;
    for (const el of candidates) {
      const rect = el.getBoundingClientRect();
      if (rect.top + scrollY > 240 || rect.width < 24 || rect.width > 460 || rect.height < 14 || rect.height > 170) continue;
      const style = getComputedStyle(el);
      if (style.display === 'none' || style.visibility === 'hidden' || Number(style.opacity) < 0.2) continue;
      // A logo is a picture or a short name, never a row of menu entries.
      const picture = el.matches('img, svg') || Boolean(el.querySelector('img, svg'));
      const words = ((el as HTMLElement).innerText ?? '').trim();
      if (!picture && (words.length < 2 || words.length > 28)) continue;
      if (words.length > 40) continue;
      const named = /logo|brand/i.test(`${el.getAttribute('class') ?? ''} ${el.id}`) ? 3 : 1;
      const score = named * (picture ? 2 : 1) * Math.min(rect.width * rect.height, 40000);
      if (score > bestScore) { best = el; bestScore = score; }
    }
    return best;
  });
}

async function captureLogo(page: Page, file: string, scale: number): Promise<{ shot: Shot; background: string; cssWidth: number } | null> {
  const handle = await findLogo(page);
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
      cssWidth: box.width,
    };
  } catch { return null; } finally { await handle.dispose(); }
}

/** How many picture points wide the logo is taken: enough to fill the opening of a 1080p film without stretching. */
const LOGO_PIXELS = 1200;

/** How dense a screen the logo is taken on: enough for LOGO_PIXELS across, within what a browser draws well. */
export function logoDensity(cssWidth: number): number {
  return Math.max(2, Math.min(8, Math.ceil(LOGO_PIXELS / Math.max(24, cssWidth))));
}

/**
 * The same logo, taken again razor sharp, at no cost: the page is opened once more in a browser whose screen is
 * several times denser, so the browser itself redraws the logo (letters, vector shapes, and the largest picture
 * the site offers for dense screens) at that size. A 120-point logo comes back 1,200 points wide instead of 180,
 * so it is never stretched in the film. If anything goes wrong the first, smaller capture is kept.
 */
async function sharpLogo(browser: Browser, url: string, file: string, cssWidth: number, options: CaptureOptions, timeout: number): Promise<Shot | null> {
  const density = logoDensity(cssWidth);
  const context = await browser.newContext({ viewport: { width: DESKTOP.width, height: DESKTOP.height }, deviceScaleFactor: density, reducedMotion: 'reduce' });
  try {
    await guardRoutes(context, options.guard);
    const page = await context.newPage();
    const response = await page.goto(url, { waitUntil: 'domcontentloaded', timeout }).catch(() => null);
    if (!response || response.status() >= 400) return null;
    await page.waitForLoadState('networkidle', { timeout: 5_000 }).catch(() => undefined);
    await page.evaluate(() => document.fonts.ready.then(() => undefined)).catch(() => undefined);
    await clearBanners(page);
    const handle = await findLogo(page);
    const element = handle.asElement();
    if (!element) { await handle.dispose(); return null; }
    try {
      const box = await element.boundingBox();
      if (!box || box.width < 24) return null;
      await element.screenshot({ path: file, type: 'png', animations: 'disabled' });
      return { file: path.basename(file), width: Math.round(box.width * density), height: Math.round(box.height * density), scale: density };
    } finally { await handle.dispose(); }
  } catch { return null; } finally { await context.close().catch(() => undefined); }
}

/**
 * When the page shows no logo at its top, the site's own icon stands in: the vector icon first, then the largest
 * one it offers for phone home screens. It is drawn by the browser at 1,024 points, so a vector stays sharp.
 */
async function brandIcon(browser: Browser, page: Page, file: string, options: CaptureOptions): Promise<Shot | null> {
  const href = await page.evaluate(() => {
    const links = Array.from(document.querySelectorAll<HTMLLinkElement>('link[rel~="icon"], link[rel="apple-touch-icon"], link[rel="apple-touch-icon-precomposed"], link[rel="mask-icon"]'));
    const scored = links.map((link) => {
      const size = Math.max(0, ...(link.getAttribute('sizes') ?? '').split(/\s+/).map((part) => parseInt(part, 10) || 0));
      const vector = /svg/i.test(link.type) || /\.svg(\?|$)/i.test(link.href);
      const apple = /apple-touch-icon/i.test(link.rel);
      return { href: link.href, score: vector && !/mask-icon/i.test(link.rel) ? 5000 : apple ? Math.max(size, 180) : size };
    }).filter((item) => /^https?:/i.test(item.href) && item.score >= 96);
    return scored.sort((a, b) => b.score - a.score)[0]?.href ?? '';
  }).catch(() => '');
  if (!href) return null;
  const context = await browser.newContext({ viewport: { width: 400, height: 400 }, deviceScaleFactor: 4 });
  try {
    await guardRoutes(context, options.guard);
    const sheet = await context.newPage();
    await sheet.setContent('<body style="margin:0;background:transparent"><img id="icon" style="display:block;width:256px;height:256px;object-fit:contain"></body>');
    const loaded = await sheet.evaluate((src) => new Promise<boolean>((resolve) => {
      const img = document.getElementById('icon') as HTMLImageElement;
      img.onload = () => resolve(img.naturalWidth >= 96 || /\.svg(\?|$)/i.test(src));
      img.onerror = () => resolve(false);
      img.src = src;
      setTimeout(() => resolve(false), 8000);
    }), href).catch(() => false);
    if (!loaded) return null;
    await sheet.locator('#icon').screenshot({ path: file, type: 'png', omitBackground: true });
    return { file: path.basename(file), width: 1024, height: 1024, scale: 4 };
  } catch { return null; } finally { await context.close().catch(() => undefined); }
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

async function capturePage(page: Page, url: string, outDir: string, name: string, timeout: number): Promise<{ capture: PageCapture; facts: PageFacts } | null> {
  const response = await page.goto(url, { waitUntil: 'domcontentloaded', timeout }).catch(() => null);
  if (!response || response.status() >= 400) return null;
  await settle(page, DESKTOP.height, MAX_TALL_CSS);
  await clearBanners(page);
  return captureHere(page, outDir, name);
}

/** Photograph the screen the browser is on now, as it is: nothing is reloaded, so an open tab or dialog stays open. */
async function captureHere(page: Page, outDir: string, name: string): Promise<{ capture: PageCapture; facts: PageFacts } | null> {
  const facts = await readFacts(page);
  if (facts.textLength < 40 && facts.boxes.length < 3) return null; // blank shell or error screen
  // A bot check is not the site: a video of it would be worthless, so the job stops and the person is not charged.
  if (/^(just a moment|attention required|access denied|verify(ing)? you are human|are you a robot|security check|captcha)/i.test(facts.title)) return null;
  const tallHeight = Math.max(DESKTOP.height, Math.min(MAX_TALL_CSS, facts.docHeight));
  const desktop = await shoot(page, path.join(outDir, `${name}_top.jpg`), DESKTOP.scale);
  const desktopTall = await shoot(page, path.join(outDir, `${name}_tall.jpg`), DESKTOP.scale, tallHeight);
  const location = new URL(page.url());
  return {
    facts,
    capture: {
      url: page.url(), path: location.pathname + location.search, title: facts.title, description: facts.description, lang: facts.lang,
      desktop, desktopTall, boxes: withIds(facts.boxes, tallHeight), headings: facts.headings,
    },
  };
}

/** The most stops one film tours, the start page included. */
export const MAX_STOPS = 9;
const MAX_PRESSES = 16;
/** How long the explorer may spend looking for screens before the film is planned with what it has. */
const EXPLORE_MS = 80_000;
/** A press that brings up fewer new things than this is not a scene. */
const MIN_NEW = 3;

const keyOf = (text: string) => text.toLowerCase().replace(/\s+/g, ' ').trim().slice(0, 40);

/** Mark what a screen has that the page it was opened from does not: the film points the camera there. */
export function markFresh(boxes: Box[], base: Set<string>): Box[] {
  return boxes.map((box) => {
    const key = keyOf(box.text);
    return key.length > 2 && !base.has(key) && box.kind !== 'section' && box.kind !== 'nav' && box.kind !== 'header' && box.kind !== 'footer' ? { ...box, fresh: true } : box;
  });
}

/**
 * Choose the stops of the tour. Each round takes the screen that shows the most that no chosen screen has shown,
 * and stops when the best one left adds too little. The answer is in the order the screens were found, so the
 * film goes through the first page's own tabs before it leaves for other pages.
 */
export function pickStops(first: Set<string>, candidates: Array<Set<string>>, slots: number, least = 4): number[] {
  const seen = new Set(first);
  const chosen: number[] = [];
  while (chosen.length < slots) {
    let best = -1;
    let bestNew = least - 1;
    candidates.forEach((texts, index) => {
      if (chosen.includes(index)) return;
      let fresh = 0;
      for (const text of texts) if (!seen.has(text)) fresh += 1;
      if (fresh > bestNew) { best = index; bestNew = fresh; }
    });
    if (best < 0) break;
    chosen.push(best);
    for (const text of candidates[best]) seen.add(text);
  }
  return chosen.sort((a, b) => a - b);
}

interface Control { label: string }

/**
 * Words on a control that the explorer never presses. It only looks: it does not sign in, buy, add to a cart, send,
 * delete, download, book or start anything, it does not switch the language or the theme, and it stays out of
 * forms. (The browser it uses is a fresh one with no account, so nothing it does is anyone's.)
 */
export const NEVER_PRESS = /\b(delete|remove|clear|pay|buy|purchase|checkout|order|subscribe|upgrade|send|submit|sign ?(?:in|up|out)|signup|log ?(?:in|out)|register|join|download|export|upload|attach|share|install|connect|accept|agree|allow|cancel|close|dismiss|save|publish|post|start|create|generate|new chat|search|call|whatsapp|print|copy|add|cart|basket|bag|wishlist|follow|like|vote|book|reserve|apply|donate|report|chat|play|mute|cookies?|preferences|settings|dark|light|theme|english|français|deutsch|español|türkçe|usd|eur|gbp|ils|sar|aed)\b|العربية|عربي|עברית|السلة|أضف|اضف|احجز|حذف|شراء|اشتر|ادفع|دفع|تسجيل|دخول|خروج|ارسال|إرسال|تحميل|تنزيل|مشاركة|اشترك|ابدأ|انشاء|إنشاء/i;

/** The controls worth pressing, most promising first: tabs, then menu entries, then what opens something, then cards. */
function findControls(page: Page): Promise<Control[]> {
  return page.evaluate(({ never, banners }) => {
    const pattern = new RegExp(never.source, never.flags);
    const found: Array<{ label: string; rank: number; order: number }> = [];
    const labels = new Set<string>();
    const nodes = Array.from(document.querySelectorAll<HTMLElement>('[role="tab"], button, [role="button"], summary, [aria-haspopup], [aria-controls]'));
    nodes.forEach((el, order) => {
      // (A button outside a form is 'submit' by default and submits nothing, so the type is not a reason to skip it.)
      if (el.closest('form') || el.closest(banners) || (el as HTMLButtonElement).disabled || el.getAttribute('aria-disabled') === 'true') return;
      if (el instanceof HTMLInputElement || el instanceof HTMLAnchorElement) return;
      const style = getComputedStyle(el);
      const rect = el.getBoundingClientRect();
      if (style.display === 'none' || style.visibility === 'hidden' || rect.width < 24 || rect.height < 16) return;
      const whole = (el.innerText || el.getAttribute('aria-label') || '').replace(/[ \t]+/g, ' ').trim();
      const label = whole.split('\n')[0].trim();
      // (Two or three letters is a language or a currency switch: it changes every word on the page and shows nothing new.)
      if (label.length < 4 || label.length > 28 || whole.length > 110 || pattern.test(label) || labels.has(label.toLowerCase())) return;
      const tab = el.getAttribute('role') === 'tab' || Boolean(el.closest('[role="tablist"]'));
      const menu = Boolean(el.closest('nav, aside, header, [role="navigation"], [role="menubar"]'));
      const opens = el.tagName === 'SUMMARY' || el.hasAttribute('aria-haspopup') || el.hasAttribute('aria-controls');
      const rank = tab ? 0 : menu ? 1 : opens ? 2 : 3;
      if (rank === 3 && rect.top + scrollY > 1500) return;
      labels.add(label.toLowerCase());
      found.push({ label, rank, order });
    });
    return found.sort((a, b) => a.rank - b.rank || a.order - b.order).map(({ label }) => ({ label }));
  }, { never: { source: NEVER_PRESS.source, flags: NEVER_PRESS.flags }, banners: BANNER_BOXES });
}

/** Press the control with this label, the way a visitor would, and say where it was on the page. */
async function press(page: Page, label: string): Promise<{ x: number; y: number; w: number; h: number } | null> {
  const at = await page.evaluate((wanted) => {
    const nodes = Array.from(document.querySelectorAll<HTMLElement>('[role="tab"], button, [role="button"], summary, [aria-haspopup], [aria-controls]'));
    const el = nodes.find((node) => {
      const text = (node.innerText || node.getAttribute('aria-label') || '').replace(/[ \t]+/g, ' ').trim().split('\n')[0].trim();
      const rect = node.getBoundingClientRect();
      return text === wanted && rect.width >= 24 && rect.height >= 16 && getComputedStyle(node).visibility !== 'hidden';
    });
    if (!el) return null;
    const rect = el.getBoundingClientRect();
    const box = { x: Math.round(rect.left + scrollX), y: Math.round(rect.top + scrollY), w: Math.round(rect.width), h: Math.round(rect.height) };
    el.click();
    return box;
  }, label);
  if (!at) return null;
  await calm(page);
  return at;
}

/** Wait for a screen to finish changing after a press, without walking down the page (that would close a menu). */
async function calm(page: Page): Promise<void> {
  await page.waitForTimeout(550).catch(() => undefined);
  await page.waitForLoadState('networkidle', { timeout: 2500 }).catch(() => undefined);
  await page.evaluate(() => { window.scrollTo(0, 0); return document.fonts.ready.then(() => undefined); }).catch(() => undefined);
  await page.waitForTimeout(150).catch(() => undefined);
}

const TOUR_FIRST = /\/(features?|pricing|prices?|plans?|products?|shop|store|collections?|catalog|menu|services?|examples?|gallery|portfolio|work|about|how-it-works)(\/|$|\?)/i;

/** What a page shows, as the set of its short texts (buttons, cards, prices), for telling two screens apart. */
export function signatureOf(facts: { boxes: Array<{ text: string }> }): Set<string> {
  return new Set(facts.boxes.map((box) => keyOf(box.text)).filter((text) => text.length > 2));
}

export async function captureSite(browser: Browser, startUrl: string, outDir: string, options: CaptureOptions = {}): Promise<SiteCapture> {
  const maxPages = Math.min(MAX_STOPS, Math.max(1, options.maxPages ?? 3));
  const timeout = options.navigationTimeoutMs ?? 25_000;
  const warnings: string[] = [];
  const context = await browser.newContext({ viewport: { width: DESKTOP.width, height: DESKTOP.height }, deviceScaleFactor: DESKTOP.scale, reducedMotion: 'reduce' });
  try {
    await guardRoutes(context, options.guard);
    const page = await context.newPage();
    const first = await capturePage(page, startUrl, outDir, 'p0', timeout);
    if (!first) throw new Error('The page could not be opened or showed nothing to capture.');
    const host = new URL(first.capture.url).host;

    const votes = new Map<string, number>();
    for (const { value, weight } of first.facts.colors) {
      const rgb = parseColor(value);
      if (rgb) votes.set(toHex(rgb), (votes.get(toHex(rgb)) ?? 0) + weight);
    }
    const colors = Array.from(votes).sort((a, b) => b[1] - a[1]).map(([value]) => value).slice(0, 16);
    const logo = await captureLogo(page, path.join(outDir, 'logo.png'), DESKTOP.scale);
    const brand: Brand = { name: brandName(first.facts, host), host: host.replace(/^www\./, ''), colors, fonts: first.facts.fonts };
    if (logo) {
      // Taken once more on a much denser screen, so it is sharp at any size in the film (see sharpLogo).
      const sharp = await sharpLogo(browser, first.capture.url, path.join(outDir, 'logo_sharp.png'), logo.cssWidth, options, timeout);
      brand.logo = sharp ?? logo.shot;
      brand.logoBackground = logo.background;
    } else {
      const icon = await brandIcon(browser, page, path.join(outDir, 'logo_icon.png'), options);
      if (icon) { brand.logo = icon; brand.logoBackground = '#ffffff'; }
      else warnings.push('No logo or icon was found on the site: the brand name is shown as text.');
    }

    // A tour is only worth watching when each stop shows something new. The explorer gathers more screens than
    // there is room for (what a press on a tab, a menu entry or a dialog button brings up, then the linked pages),
    // and the film keeps the ones that add the most that no earlier scene has shown. So an app whose features sit
    // behind tabs is toured feature by feature, and the same screen under four addresses is filmed once.
    const pages: PageCapture[] = [first.capture];
    if (maxPages > 1) {
      const startUrlNow = first.capture.url;
      const startPath = new URL(startUrlNow).pathname;
      const baseTexts = signatureOf(first.facts);
      const seenPaths = new Set<string>([startPath]);
      const candidates: Array<{ capture: PageCapture; texts: Set<string> }> = [];
      const deadline = Date.now() + EXPLORE_MS;
      const wanted = (maxPages - 1) * 3;
      page.on('dialog', (dialog) => { void dialog.dismiss().catch(() => undefined); });
      context.on('page', (other) => { if (other !== page) void other.close().catch(() => undefined); });

      const controls = await findControls(page).catch(() => [] as Control[]);
      for (const control of controls.slice(0, Math.min(MAX_PRESSES, wanted))) {
        if (Date.now() > deadline) break;
        const at = await press(page, control.label).catch(() => null);
        if (!at) continue;
        let here: URL;
        try { here = new URL(page.url()); } catch { continue; }
        const opened: Opened = { label: control.label, from: 0, ...at };
        const name = `c${candidates.length}`;
        if (here.host !== host) { await page.goto(startUrlNow, { waitUntil: 'domcontentloaded', timeout }).catch(() => null); await calm(page); continue; }
        if (here.pathname !== startPath) {
          // The press went to another page of the same site (an app's own menu): film it as a page, reached by that press.
          if (!seenPaths.has(here.pathname) && !SKIP_LINK.test(here.pathname + here.search)) {
            seenPaths.add(here.pathname);
            await settle(page, DESKTOP.height, MAX_TALL_CSS);
            await clearBanners(page);
            const next = await captureHere(page, outDir, name).catch(() => null);
            if (next) candidates.push({ capture: { ...next.capture, opened, boxes: markFresh(next.capture.boxes, baseTexts) }, texts: signatureOf(next.facts) });
          }
          await page.goto(startUrlNow, { waitUntil: 'domcontentloaded', timeout }).catch(() => null);
          await calm(page);
          continue;
        }
        const next = await captureHere(page, outDir, name).catch(() => null);
        if (next) {
          const boxes = markFresh(next.capture.boxes, baseTexts);
          if (boxes.filter((box) => box.fresh).length >= MIN_NEW) {
            candidates.push({ capture: { ...next.capture, title: control.label, opened, boxes }, texts: signatureOf(next.facts) });
          }
        }
        // Leave the screen the way a visitor would: Escape closes a dialog or a menu; a tab simply stays selected.
        await page.keyboard.press('Escape').catch(() => undefined);
        await page.waitForTimeout(220).catch(() => undefined);
        const stuck = await page.evaluate(() => Array.from(document.querySelectorAll('dialog[open], [role="dialog"], [aria-modal="true"]')).some((el) => (el as HTMLElement).offsetParent !== null || getComputedStyle(el).position === 'fixed')).catch(() => false);
        if (stuck || page.url() !== startUrlNow) { await page.goto(startUrlNow, { waitUntil: 'domcontentloaded', timeout }).catch(() => null); await calm(page); }
      }

      const known = (options.extraPaths ?? []).slice(0, 12).flatMap((item) => {
        try { const target = new URL(item, startUrlNow); return target.host === host ? [target.href.split('#')[0]] : []; } catch { return []; }
      });
      const links = [...known, ...[...first.facts.links].sort((a, b) => Number(TOUR_FIRST.test(b)) - Number(TOUR_FIRST.test(a)))];
      let tried = 0;
      for (const link of links) {
        if (candidates.length >= wanted + known.length || tried >= maxPages * 2 + known.length || Date.now() > deadline) break;
        const target = new URL(link);
        if (seenPaths.has(target.pathname) || SKIP_LINK.test(target.pathname + target.search)) continue;
        seenPaths.add(target.pathname);
        tried += 1;
        const next = await capturePage(page, link, outDir, `c${candidates.length}`, timeout).catch(() => null);
        if (!next) { warnings.push(`Skipped ${target.pathname}: it did not load or was empty.`); continue; }
        candidates.push({ capture: next.capture, texts: signatureOf(next.facts) });
      }

      for (const index of pickStops(baseTexts, candidates.map((candidate) => candidate.texts), maxPages - 1)) pages.push(candidates[index].capture);
      if (pages.length === 1 && maxPages > 2) warnings.push('Every other screen of the site showed the same thing as the first: the film stays on it.');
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
