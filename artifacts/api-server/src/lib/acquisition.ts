import type { Request } from 'express';
import { logger } from './logger.js';
import { query } from './pool.js';

/**
 * How each visitor found the site, what they came for, and how far they got (owner request, Dec 2026).
 *
 * One row per visitor cookie in visitor_profiles. The first touch is written once and never changes; later visits
 * only update the last touch. When the visitor chats, signs up or pays, the same row learns it, so sign-ups and
 * revenue can be grouped by where people came from. First-party only: nothing is sent to anyone, no click id is
 * stored (only which kind was present), and the address that sent the visitor is kept without its query string.
 */

export type Channel = 'organic_search' | 'ai_engine' | 'social' | 'paid' | 'email' | 'referral' | 'invite' | 'share' | 'direct';

export interface Touch {
  channel: Channel;
  /** The search engine, AI assistant, network, site or campaign source. */
  source: string | null;
  /** Host and path of the page that sent the visitor. No query string. */
  referrer: string | null;
  searchQuery: string | null;
  /** Which click id the link carried (gclid, fbclid, ...). The id itself is never kept. */
  clickId: string | null;
  utm: { source: string | null; medium: string | null; campaign: string | null; term: string | null; content: string | null };
}

// The lists below are the whole classifier: add a line to teach it a new engine, assistant or network.
// AI assistants come before search engines, because gemini.google.com is also a google host.
const AI_ENGINES: Array<[RegExp, string]> = [
  [/(^|\.)chatgpt\.com$|(^|\.)openai\.com$/, 'chatgpt'], [/(^|\.)perplexity\.ai$/, 'perplexity'], [/^(gemini|bard)\.google\.com$/, 'gemini'],
  [/^copilot\.microsoft\.com$/, 'copilot'], [/(^|\.)claude\.ai$/, 'claude'], [/(^|\.)you\.com$/, 'you.com'], [/(^|\.)phind\.com$/, 'phind'],
  [/(^|\.)poe\.com$/, 'poe'], [/(^|\.)meta\.ai$/, 'meta ai'], [/(^|\.)grok\.com$|(^|\.)x\.ai$/, 'grok'], [/(^|\.)deepseek\.com$/, 'deepseek'], [/(^|\.)mistral\.ai$/, 'mistral'],
];
const SEARCH_ENGINES: Array<[RegExp, string]> = [
  [/(^|\.)google\.[a-z]{2,3}(\.[a-z]{2})?$/, 'google'], [/(^|\.)bing\.com$/, 'bing'], [/(^|\.)duckduckgo\.com$/, 'duckduckgo'], [/(^|\.)yahoo\.(com|co\.[a-z]{2})$/, 'yahoo'],
  [/(^|\.)yandex\.[a-z.]{2,6}$/, 'yandex'], [/(^|\.)baidu\.com$/, 'baidu'], [/(^|\.)ecosia\.org$/, 'ecosia'], [/^search\.brave\.com$/, 'brave'],
  [/(^|\.)startpage\.com$/, 'startpage'], [/(^|\.)qwant\.com$/, 'qwant'], [/(^|\.)naver\.com$/, 'naver'], [/(^|\.)kagi\.com$/, 'kagi'],
];
const SOCIAL: Array<[RegExp, string]> = [
  [/(^|\.)facebook\.com$|(^|\.)fb\.(com|me)$|(^|\.)messenger\.com$/, 'facebook'], [/(^|\.)instagram\.com$/, 'instagram'], [/(^|\.)tiktok\.com$/, 'tiktok'],
  [/^t\.co$|(^|\.)twitter\.com$|(^|\.)x\.com$/, 'x'], [/(^|\.)youtube\.com$|^youtu\.be$/, 'youtube'], [/(^|\.)linkedin\.com$|^lnkd\.in$/, 'linkedin'],
  [/(^|\.)reddit\.com$/, 'reddit'], [/(^|\.)pinterest\.[a-z.]{2,6}$/, 'pinterest'], [/(^|\.)snapchat\.com$/, 'snapchat'], [/(^|\.)whatsapp\.com$|^wa\.me$/, 'whatsapp'],
  [/^t\.me$|(^|\.)telegram\.org$/, 'telegram'], [/(^|\.)threads\.(net|com)$/, 'threads'], [/(^|\.)discord\.com$/, 'discord'],
];
/** Apps on Android send their package name instead of a web address. */
const ANDROID_APPS: Record<string, [Channel, string]> = {
  'com.google.android.googlequicksearchbox': ['organic_search', 'google'], 'com.google.android.gm': ['email', 'gmail'],
  'com.facebook.katana': ['social', 'facebook'], 'com.facebook.orca': ['social', 'facebook'], 'com.instagram.android': ['social', 'instagram'],
  'com.zhiliaoapp.musically': ['social', 'tiktok'], 'com.twitter.android': ['social', 'x'], 'com.linkedin.android': ['social', 'linkedin'],
  'com.whatsapp': ['social', 'whatsapp'], 'org.telegram.messenger': ['social', 'telegram'], 'com.reddit.frontpage': ['social', 'reddit'],
};
const SOCIAL_NAMES: Record<string, string> = {
  fb: 'facebook', facebook: 'facebook', meta: 'facebook', ig: 'instagram', instagram: 'instagram', tiktok: 'tiktok', twitter: 'x', x: 'x', youtube: 'youtube', yt: 'youtube',
  linkedin: 'linkedin', reddit: 'reddit', pinterest: 'pinterest', snapchat: 'snapchat', whatsapp: 'whatsapp', telegram: 'telegram', threads: 'threads', discord: 'discord',
};
const PAID_MEDIUM = /^(cpc|ppc|cpm|paid.*|display|ads?|banner|retargeting)$/;
/** Click ids that only advertising adds. fbclid is left out: Facebook adds it to every link, paid or not. */
const PAID_CLICK_IDS: Array<[string, string]> = [['gclid', 'google'], ['gbraid', 'google'], ['wbraid', 'google'], ['msclkid', 'bing'], ['ttclid', 'tiktok'], ['twclid', 'x'], ['li_fat_id', 'linkedin']];

const clip = (value: string | null | undefined, max: number): string | null => {
  const text = (value ?? '').replace(/\s+/g, ' ').trim();
  return text ? text.slice(0, max) : null;
};
const match = (host: string, list: Array<[RegExp, string]>): string | null => list.find(([pattern]) => pattern.test(host))?.[1] ?? null;

/** One channel for one arrival, from the address that sent the visitor and the tags on the link they opened. */
export function classifyTouch(input: { referrer?: string | null; ownHost?: string | null; params?: URLSearchParams | null }): Touch {
  const params = input.params ?? new URLSearchParams();
  const param = (name: string) => clip(params.get(name), 120);
  const utm = { source: param('utm_source'), medium: param('utm_medium'), campaign: param('utm_campaign'), term: param('utm_term'), content: param('utm_content') };
  const utmSource = (utm.source ?? '').toLowerCase();
  const medium = (utm.medium ?? '').toLowerCase();

  let host = '';
  let referrer: string | null = null;
  let searchQuery: string | null = null;
  let app: [Channel, string] | null = null;
  try {
    if (input.referrer) {
      const url = new URL(input.referrer);
      if (url.protocol === 'android-app:') app = ANDROID_APPS[url.hostname] ?? ['referral', url.hostname.slice(0, 80)];
      else {
        const own = String(input.ownHost ?? '').split(':')[0].replace(/^www\./, '').toLowerCase();
        const from = url.hostname.replace(/^www\./, '').toLowerCase();
        if (from && from !== own) {
          host = from;
          referrer = `${from}${url.pathname === '/' ? '' : url.pathname}`.slice(0, 200);
          searchQuery = clip(url.searchParams.get('q') ?? url.searchParams.get('query') ?? url.searchParams.get('p') ?? url.searchParams.get('text') ?? url.searchParams.get('wd'), 120);
        }
      }
    }
  } catch { /* an unreadable referrer is the same as none */ }

  const paidId = PAID_CLICK_IDS.find(([name]) => params.has(name));
  const clickId = paidId?.[0] ?? (params.has('fbclid') ? 'fbclid' : null);
  const ai = (host && match(host, AI_ENGINES)) || (/chatgpt|openai/.test(utmSource) ? 'chatgpt' : /perplexity/.test(utmSource) ? 'perplexity' : /gemini/.test(utmSource) ? 'gemini' : /copilot/.test(utmSource) ? 'copilot' : /claude/.test(utmSource) ? 'claude' : null);
  const search = !ai && host ? match(host, SEARCH_ENGINES) : null;
  const social = (host && match(host, SOCIAL)) || SOCIAL_NAMES[utmSource] || (clickId === 'fbclid' ? 'facebook' : null);
  const done = (channel: Channel, source: string | null, keepQuery = false): Touch => ({ channel, source: clip(source, 80), referrer, searchQuery: keepQuery ? searchQuery : null, clickId, utm });

  if (params.has('ref')) return done('invite', null);
  if (medium === 'share' || utmSource === 'share') return done('share', utm.campaign);
  if (PAID_MEDIUM.test(medium) || paidId) return done('paid', SOCIAL_NAMES[utmSource] ?? (utmSource || paidId?.[1] || social || search || host || null));
  if (medium === 'email' || /^(email|newsletter|mail)$/.test(utmSource)) return done('email', utmSource || 'email');
  if (app && app[0] !== 'referral') return done(app[0], app[1]);
  if (ai) return done('ai_engine', ai);
  if (search || (medium === 'organic' && /^(google|bing|duckduckgo|yahoo|yandex)$/.test(utmSource))) return done('organic_search', search ?? utmSource, true);
  if (social) return done('social', social);
  if (app) return done('referral', app[1]);
  if (host) return done('referral', host);
  if (utmSource) return done('referral', utmSource);
  return done('direct', null);
}

/** Feature ids are the ones the web app uses (artifacts/aiwebvideo/src/app/features.ts). */
export type Feature = 'video' | 'product' | 'interior' | 'architecture' | 'realestate' | 'voice' | 'sites';

const LANDING_FEATURE: Record<string, Feature> = {
  '/url-to-video': 'video', '/product-video-generator': 'product', '/tiktok-ad-from-link': 'product', '/real-estate-video': 'realestate', '/room-redesign-ai': 'interior',
  '/website-to-video': 'video', '/instagram-reel-from-link': 'video', '/restaurant-video-maker': 'video', '/shopify-product-video': 'product',
  '/floor-plan-to-3d': 'architecture', '/ad-hook-generator': 'voice', '/ai-website-builder': 'sites',
};
export function featureOfLanding(path: string | null | undefined): Feature | null {
  return LANDING_FEATURE[(path ?? '').replace(/\/+$/, '') || '/'] ?? null;
}

/** What the answer's cards say the person asked for. A card is a tool the AI really called: no guessing. */
export function featureOfCards(cards: Array<{ type?: string; kind?: string }>): { tool: string; feature: Feature | null } | null {
  for (const card of cards) {
    if (card.type === 'storyboard') return { tool: 'video', feature: 'video' };
    if (card.type === 'site') return { tool: 'site', feature: 'sites' };
    if (card.type === 'media') return { tool: String(card.kind ?? 'image'), feature: card.kind === 'room' ? 'interior' : card.kind === 'voice' ? 'voice' : 'product' };
    if (card.type === 'hooks' || card.type === 'script') return { tool: card.type, feature: 'product' };
  }
  return cards.some((card) => card.type === 'link') ? { tool: 'read_link', feature: null } : null;
}

/** A first guess from the words of the first message (English and Arabic), used until a tool says otherwise. */
export function featureOfPrompt(text: string | null | undefined): Feature | null {
  // Addresses are taken out first: "shop.example.com" says nothing about what the person wants.
  const t = (text ?? '').toLowerCase().replace(/https?:\/\/\S+|\b[\w-]+(\.[\w-]+)+\S*/g, ' ');
  if (!t.trim()) return null;
  const listing = /\b(listing|real estate|property|apartment|villa)\b|عقار|شقة|فيلا/.test(t);
  const selling = /\b(product|ads?|advert\w*|shopify|store|shop|amazon|aliexpress|etsy)\b|منتج|إعلان|اعلان|متجر/.test(t);
  if (/\b(video|reel|tiktok|clip|promo)\b|فيديو/.test(t)) return listing ? 'realestate' : selling ? 'product' : 'video';
  if (/\b(website|web site|landing page|web app|mobile app|online store|portfolio)\b|موقع|تطبيق|صفحة هبوط/.test(t)) return 'sites';
  if (/\b(room|interior|redesign|bedroom|kitchen|decor)\b|غرفة|ديكور|تصميم داخلي/.test(t)) return 'interior';
  if (/\b(floor ?plan|architect\w*|3d render|elevation|facade)\b|مخطط|معماري/.test(t)) return 'architecture';
  if (listing) return 'realestate';
  if (/\b(voice ?over|narration|text to speech)\b|تعليق صوتي/.test(t)) return 'voice';
  if (selling) return 'product';
  return null;
}

const VISITOR_COOKIE = 'lk_v';
export function visitorOf(req: Pick<Request, 'cookies'>): string | null {
  const value = (req.cookies as Record<string, unknown> | undefined)?.[VISITOR_COOKIE];
  return typeof value === 'string' && /^[A-Za-z0-9_-]{16,40}$/.test(value) ? value : null;
}

const quiet = (label: string) => (error: unknown) => { logger.debug({ error }, label); };

/** A page was opened. The first call for a visitor writes the first touch; later calls only move the last touch. */
export function recordTouch(visitor: string, touch: Touch, landing: string, device: string, country: string | null, language: string | null): void {
  void query(
    `INSERT INTO visitor_profiles (visitor, channel, source, referrer, landing, utm_source, utm_medium, utm_campaign, utm_term, utm_content,
                                   click_id, search_query, language, device, country, last_channel, last_source, last_landing)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$2,$3,$5)
     ON CONFLICT (visitor) DO UPDATE SET
       last_seen = NOW(),
       last_channel = CASE WHEN EXCLUDED.channel <> 'direct' THEN EXCLUDED.channel ELSE visitor_profiles.last_channel END,
       last_source = CASE WHEN EXCLUDED.channel <> 'direct' THEN EXCLUDED.source ELSE visitor_profiles.last_source END,
       last_landing = CASE WHEN EXCLUDED.channel <> 'direct' THEN EXCLUDED.landing ELSE visitor_profiles.last_landing END`,
    [visitor, touch.channel, touch.source, touch.referrer, landing.slice(0, 200), touch.utm.source, touch.utm.medium, touch.utm.campaign, touch.utm.term, touch.utm.content,
      touch.clickId, touch.searchQuery, language, device, country],
  ).catch(quiet('touch not recorded'));
}

/** The visitor is this guest or this account. Written only when it changes. */
export function linkVisitor(req: Pick<Request, 'cookies'>, who: { guestId?: string | null; userId?: string | null }): void {
  const visitor = visitorOf(req);
  if (!visitor || (!who.guestId && !who.userId)) return;
  void query(
    `UPDATE visitor_profiles SET guest_id = COALESCE($2, guest_id), user_id = COALESCE($3::uuid, user_id)
      WHERE visitor = $1 AND (($2::text IS NOT NULL AND guest_id IS DISTINCT FROM $2) OR ($3::uuid IS NOT NULL AND user_id IS DISTINCT FROM $3::uuid))`,
    [visitor, who.guestId ?? null, who.userId ?? null],
  ).catch(quiet('visitor not linked'));
}

/** The visitor sent a message. The first one is kept (300 characters) as what they came to do. */
export function noteVisitorMessage(req: Pick<Request, 'cookies'>, who: { guestId?: string | null; userId?: string | null }, text: string): void {
  const visitor = visitorOf(req);
  if (!visitor) return;
  const prompt = clip(text, 300);
  void query(
    `UPDATE visitor_profiles SET messaged_at = COALESCE(messaged_at, NOW()), first_prompt = COALESCE(first_prompt, $2), intent = COALESCE(intent, $3),
            guest_id = COALESCE($4, guest_id), user_id = COALESCE($5::uuid, user_id)
      WHERE visitor = $1`,
    [visitor, prompt, featureOfPrompt(prompt), who.guestId ?? null, who.userId ?? null],
  ).catch(quiet('visitor message not noted'));
}

/**
 * The answer came back with cards: a page was read, or a result was planned. The first real tool sets the feature,
 * except that "a video" does not replace a more exact guess (a product ad and a listing video are videos too).
 */
export function noteVisitorCards(req: Pick<Request, 'cookies'>, cards: Array<{ type?: string; kind?: string }>): void {
  const visitor = visitorOf(req);
  const found = visitor ? featureOfCards(cards) : null;
  if (!visitor || !found) return;
  const read = cards.some((card) => card.type === 'link');
  const planned = found.tool !== 'read_link';
  void query(
    `UPDATE visitor_profiles SET
       read_link_at = CASE WHEN $2 THEN COALESCE(read_link_at, NOW()) ELSE read_link_at END,
       planned_at = CASE WHEN $3 THEN COALESCE(planned_at, NOW()) ELSE planned_at END,
       first_tool = CASE WHEN $3 THEN COALESCE(first_tool, $4) ELSE first_tool END,
       intent = CASE WHEN $3 AND first_tool IS NULL AND $5::text IS NOT NULL AND NOT ($5 = 'video' AND COALESCE(intent, '') IN ('product', 'realestate')) THEN $5 ELSE intent END
     WHERE visitor = $1`,
    [visitor, read, planned, found.tool, found.feature],
  ).catch(quiet('visitor result not noted'));
}

/**
 * Visitors counted before this table existed are copied in by the migration with the channel "unclassified";
 * this names their channel from what was kept then (the sending host and utm_source). Also removes rows of
 * visitors without an account who have not been seen for 13 months, as the privacy page says.
 */
export async function maintainVisitorProfiles(): Promise<void> {
  const { rows } = await query<{ visitor: string; referrer: string | null; utm_source: string | null }>(
    "SELECT visitor, referrer, utm_source FROM visitor_profiles WHERE channel = 'unclassified' LIMIT 20000",
  );
  for (const row of rows) {
    const invited = row.utm_source === 'invite';
    const params = new URLSearchParams(row.utm_source && !invited ? { utm_source: row.utm_source } : invited ? { ref: '1' } : {});
    const touch = classifyTouch({ referrer: row.referrer ? `https://${row.referrer}/` : null, params });
    await query('UPDATE visitor_profiles SET channel = $2, source = $3, last_channel = $2, last_source = $3 WHERE visitor = $1', [row.visitor, touch.channel, touch.source]);
  }
  await query("DELETE FROM visitor_profiles WHERE user_id IS NULL AND last_seen < NOW() - INTERVAL '13 months'");
  if (rows.length) logger.info({ classified: rows.length }, 'earlier visitors classified');
}

// ---------------------------------------------------------------------------------------------------------------
// The report for /admin.

export interface ProfileRow {
  visitor: string;
  first_seen: string | Date;
  last_seen: string | Date;
  channel: string;
  source: string | null;
  referrer: string | null;
  landing: string | null;
  utm_campaign: string | null;
  search_query: string | null;
  language: string | null;
  device: string | null;
  country: string | null;
  user_id: string | null;
  first_prompt: string | null;
  intent: string | null;
  messaged_at: string | Date | null;
  read_link_at: string | Date | null;
  planned_at: string | Date | null;
  email: string | null;
  signed_up: boolean;
  paid_usd: number | string | null;
}

export interface Funnel { visitors: number; messaged: number; readLink: number; planned: number; signedUp: number; paid: number; revenueUsd: number }
export type Step = 'visited' | 'messaged' | 'read_link' | 'planned' | 'signed_up' | 'paid';

const emptyFunnel = (): Funnel => ({ visitors: 0, messaged: 0, readLink: 0, planned: 0, signedUp: 0, paid: 0, revenueUsd: 0 });

function grouped<T>(map: Map<string, T>, key: string, make: () => T): T {
  let value = map.get(key);
  if (!value) { value = make(); map.set(key, value); }
  return value;
}

/** The one sentence on top of the tab: where the most people are lost. Null until there is enough to say. */
export function biggestLeak(total: Funnel): string | null {
  if (total.visitors < 10) return null;
  const steps: Array<[number, number, string, string]> = [
    [total.visitors, total.messaged, 'visitors', 'sent a message'],
    [total.messaged, total.planned, 'people who sent a message', 'got as far as a result card'],
    [total.planned, total.signedUp, 'people who saw a result card', 'created an account'],
    [total.signedUp, total.paid, 'people who created an account', 'paid'],
  ];
  let worst: { lost: number; text: string } | null = null;
  for (const [from, to, who, did] of steps) {
    const lost = Math.max(0, from - to);
    if (from >= 5 && lost > 0 && (!worst || lost > worst.lost)) worst = { lost, text: `${lost.toLocaleString('en-US')} of ${from.toLocaleString('en-US')} ${who} never ${did}.` };
  }
  return worst ? worst.text : null;
}

export function summarizeAcquisition(rows: ProfileRow[], days: number) {
  const total = emptyFunnel();
  const channels = new Map<string, Funnel>();
  const features = new Map<string, Funnel>();
  const sources = new Map<string, Funnel & { channel: string; name: string }>();
  const landings = new Map<string, Funnel>();
  const campaigns = new Map<string, Funnel>();
  const queries = new Map<string, number>();
  const paidUsers = new Set<string>();
  // Oldest first, so a person with two devices is credited once, to the visit that came first.
  const ordered = [...rows].sort((a, b) => new Date(a.first_seen).getTime() - new Date(b.first_seen).getTime());
  const visitors = ordered.map((row) => {
    const money = Number(row.paid_usd ?? 0) || 0;
    const firstPaid = money > 0 && row.user_id !== null && !paidUsers.has(row.user_id);
    if (firstPaid && row.user_id) paidUsers.add(row.user_id);
    const landed = featureOfLanding(row.landing);
    // A landing page for product ads or listings is more exact than "a video" learned later.
    const feature = (row.intent === 'video' && (landed === 'product' || landed === 'realestate') ? landed : row.intent ?? landed) ?? '(not clear yet)';
    const step: Step = money > 0 ? 'paid' : row.signed_up ? 'signed_up' : row.planned_at ? 'planned' : row.read_link_at ? 'read_link' : row.messaged_at ? 'messaged' : 'visited';
    const add = (funnel: Funnel) => {
      funnel.visitors += 1;
      if (row.messaged_at) funnel.messaged += 1;
      if (row.read_link_at) funnel.readLink += 1;
      if (row.planned_at) funnel.planned += 1;
      if (row.signed_up) funnel.signedUp += 1;
      if (firstPaid) { funnel.paid += 1; funnel.revenueUsd += money; }
    };
    add(total);
    add(grouped(channels, row.channel, emptyFunnel));
    add(grouped(features, feature, emptyFunnel));
    add(grouped(landings, row.landing ?? '/', emptyFunnel));
    if (row.source) add(grouped(sources, `${row.channel}|${row.source}`, () => ({ ...emptyFunnel(), channel: row.channel, name: row.source ?? '' })));
    if (row.utm_campaign) add(grouped(campaigns, row.utm_campaign, emptyFunnel));
    if (row.search_query) queries.set(row.search_query, (queries.get(row.search_query) ?? 0) + 1);
    return {
      id: row.visitor.slice(0, 8), firstSeen: row.first_seen, lastSeen: row.last_seen, channel: row.channel, source: row.source, referrer: row.referrer,
      landing: row.landing ?? '/', feature, firstPrompt: row.first_prompt, step, country: row.country, device: row.device, language: row.language, email: row.email,
    };
  });
  const list = (map: Map<string, Funnel>, limit: number) => [...map].map(([name, funnel]) => ({ name, ...funnel })).sort((a, b) => b.visitors - a.visitors).slice(0, limit);
  return {
    days,
    total,
    leak: biggestLeak(total),
    channels: list(channels, 12),
    features: list(features, 12),
    landings: list(landings, 10),
    campaigns: list(campaigns, 10),
    sources: [...sources.values()].sort((a, b) => b.visitors - a.visitors).slice(0, 15),
    queries: [...queries].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count).slice(0, 15),
    // Newest first for reading; capped so the page stays light.
    visitors: visitors.reverse().slice(0, 300),
  };
}

export type AcquisitionReport = ReturnType<typeof summarizeAcquisition>;

/** Everyone seen in the last `days` days, the owner's own visits left out. */
export async function acquisitionReport(days: number): Promise<AcquisitionReport> {
  const window = Math.max(1, Math.min(365, Math.round(days)));
  const { rows } = await query<ProfileRow>(
    `SELECT p.visitor, p.first_seen, p.last_seen, p.channel, p.source, p.referrer, p.landing, p.utm_campaign, p.search_query, p.language, p.device, p.country,
            p.user_id, p.first_prompt, p.intent, p.messaged_at, p.read_link_at, p.planned_at, u.email,
            (u.id IS NOT NULL AND u.created_at >= p.first_seen - INTERVAL '10 minutes') AS signed_up,
            COALESCE((SELECT SUM(pay.amount_usd) FROM payments pay WHERE pay.user_id = p.user_id AND pay.status = 'paid'), 0) AS paid_usd
       FROM visitor_profiles p LEFT JOIN users u ON u.id = p.user_id
      WHERE p.last_seen >= NOW() - ($1::int * INTERVAL '1 day') AND COALESCE(u.is_admin, FALSE) = FALSE
      ORDER BY p.last_seen DESC LIMIT 20000`,
    [window],
  );
  return summarizeAcquisition(rows, window);
}
