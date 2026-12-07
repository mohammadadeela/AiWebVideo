import { randomBytes } from 'node:crypto';
import type { Request, Response } from 'express';
import { classifyTouch, recordTouch } from './acquisition.js';
import { query } from './pool.js';
import { logger } from './logger.js';

/**
 * Counts real people who open the site (the owner's "visitors"), not only those who chat or sign up.
 * One row per visitor per day; a visitor is a random first-party cookie. Bots, previews, health checks and scripts are
 * not counted. Never blocks the page: the write is fire-and-forget.
 */
const VISITOR_COOKIE = 'lk_v';
const BOT = /bot|crawl|spider|slurp|bingpreview|facebookexternalhit|embedly|quora link preview|whatsapp|telegram|discord|slack|skype|vkshare|pinterest|preview|headless|lighthouse|pagespeed|gtmetrix|pingdom|uptime|monitor|curl|wget|python|java\/|okhttp|axios|node-fetch|undici|go-http|libwww|httpclient|postman|insomnia|scrapy|phantom|selenium|puppeteer|playwright/i;

export function isHumanPageRequest(req: Pick<Request, 'method' | 'headers'>): boolean {
  if (req.method !== 'GET') return false;
  const ua = String(req.headers['user-agent'] ?? '');
  if (!ua || ua.length < 20 || BOT.test(ua)) return false;
  if (!/mozilla|opera/i.test(ua)) return false;
  const accept = String(req.headers.accept ?? '');
  if (!accept.includes('text/html')) return false;
  const mode = req.headers['sec-fetch-mode'];
  if (mode && mode !== 'navigate') return false;
  const purpose = String(req.headers.purpose ?? req.headers['sec-purpose'] ?? '');
  if (/prefetch|prerender/i.test(purpose)) return false;
  return true;
}

function readCookie(header: string | undefined, name: string): string | null {
  if (!header) return null;
  for (const part of header.split(';')) {
    const [key, ...rest] = part.trim().split('=');
    if (key === name) return decodeURIComponent(rest.join('='));
  }
  return null;
}

export function referrerHost(referer: string | undefined, ownHost: string | undefined): string | null {
  if (!referer) return null;
  try {
    const host = new URL(referer).hostname.replace(/^www\./, '').toLowerCase();
    const own = String(ownHost ?? '').split(':')[0].replace(/^www\./, '').toLowerCase();
    return host && host !== own ? host.slice(0, 120) : null;
  } catch { return null; }
}

export function recordVisit(req: Request, res: Response, path: string): void {
  if (!isHumanPageRequest(req)) return;
  let visitor = readCookie(req.headers.cookie, VISITOR_COOKIE);
  const isNew = !visitor || !/^[A-Za-z0-9_-]{16,40}$/.test(visitor);
  if (isNew) {
    visitor = randomBytes(16).toString('base64url');
    res.cookie(VISITOR_COOKIE, visitor, { httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production', maxAge: 400 * 24 * 3600 * 1000, path: '/' });
  }
  const ua = String(req.headers['user-agent'] ?? '');
  const device = /mobi|android|iphone|ipad/i.test(ua) ? 'mobile' : 'desktop';
  const url = new URL(req.originalUrl || req.url, 'http://x');
  const source = (url.searchParams.get('utm_source') || url.searchParams.get('ref') && 'invite' || '').slice(0, 60) || null;
  const country = String(req.headers['cf-ipcountry'] ?? req.headers['x-vercel-ip-country'] ?? '').slice(0, 2).toUpperCase() || null;
  void query(
    `INSERT INTO site_visits (day, visitor, first_path, referrer, source, device, country, is_new)
     VALUES (CURRENT_DATE, $1, $2, $3, $4, $5, $6, $7)
     ON CONFLICT (day, visitor) DO UPDATE SET pageviews = site_visits.pageviews + 1, last_seen = NOW()`,
    [visitor, path.slice(0, 200), referrerHost(req.headers.referer, req.headers.host), source, device, country, isNew],
  ).catch((error) => logger.debug({ error }, 'visit not recorded'));
  // Where this visitor came from. Only the first arrival sets the first touch; later ones move the last touch.
  const language = String(req.headers['accept-language'] ?? '').split(',')[0].trim().slice(0, 12).toLowerCase() || null;
  if (visitor) recordTouch(visitor, classifyTouch({ referrer: req.headers.referer, ownHost: req.headers.host, params: url.searchParams }), path, device, country, language);
}
