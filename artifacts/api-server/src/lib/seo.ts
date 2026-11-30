import { BRAND } from './brand.js';
import { legalDocs, legalIdForPath } from '../linklest/legal.js';

/** Re-exported so build scripts that bundle this file (scripts/sync-public-seo.mjs) read the same brand. */
export { BRAND };

/**
 * Search and AI-engine visibility for a one-page product.
 *
 * There is one app (the chat). A handful of entry URLs render that same app with their own title, description,
 * structured data, on-screen heading and a lead starter card. Nothing is hidden for crawlers only: what a search engine
 * reads is what a person sees. Every retired marketing page answers with a 301 to the closest entry URL, so existing
 * Google traffic is kept.
 */

/** The first card on the empty screen of an entry page: what this page is for, one click away. */
export interface StarterCard {
  icon: 'bag' | 'cup' | 'article' | 'room' | 'link' | 'home';
  title: string;
  from: string;
  meta: string;
  prompt: string;
}

export interface SeoPage {
  path: string;
  title: string;
  description: string;
  index: boolean;
  /** The on-screen heading of this entry page (the app's h1). */
  heading?: string;
  /** The lead starter card of this entry page. */
  starter?: StarterCard;
}

interface EntryPage {
  title: string;
  description: string;
  h1: string;
  starter?: StarterCard;
}

const ENTRY_PAGES: Record<string, EntryPage> = {
  '/': {
    title: `${BRAND.name}: paste a link, get a video`,
    description: `${BRAND.name} is an AI you talk to: paste any link and get a ready-to-post video, plus hooks, captions, images and voiceover. Free to try.`,
    h1: BRAND.tagline,
  },
  '/url-to-video': {
    title: `URL to video with AI | ${BRAND.name}`,
    description: 'Turn any URL into a short video in one chat: the AI reads the page, writes the hook and script, and renders a ready-to-post video.',
    h1: 'Turn any URL into a video',
    starter: { icon: 'link', title: '15-second Reel', from: 'from any web page', meta: 'Paste your link', prompt: 'Turn this page into a 15-second Reel: ' },
  },
  '/product-video-generator': {
    title: `AI product video generator from a link | ${BRAND.name}`,
    description: 'Paste a product page and get a short product video ad with hooks, captions and voiceover. Built for e-commerce sellers and dropshippers.',
    h1: 'Product videos from a product link',
    starter: { icon: 'bag', title: 'Product video ad', from: 'from your product page', meta: 'Paste your link', prompt: 'Make a 15-second product video ad from this page: ' },
  },
  '/tiktok-ad-from-link': {
    title: `TikTok ad from a link | ${BRAND.name}`,
    description: 'Make a vertical TikTok ad from any product or store link: three hooks, a 15-second storyboard and a ready-to-post video.',
    h1: 'A TikTok ad from any link',
    starter: { icon: 'bag', title: 'TikTok ad', from: 'from your link', meta: 'Paste your link', prompt: 'Make a 15-second TikTok ad from this link: ' },
  },
  '/real-estate-video': {
    title: `Real estate listing video from a link | ${BRAND.name}`,
    description: 'Paste a property listing and get a short walkthrough-style video with captions and voiceover for agents and agencies.',
    h1: 'Listing videos from a link',
    starter: { icon: 'home', title: 'Listing video', from: 'from a property link', meta: 'Paste your link', prompt: 'Make a 30-second listing video from this property page: ' },
  },
  '/room-redesign-ai': {
    title: `AI room redesign from a photo | ${BRAND.name}`,
    description: 'Upload a room photo and ask for a new style: the AI shows redesigned images you can turn into a short video.',
    h1: 'Redesign a room from a photo',
    starter: { icon: 'room', title: 'Room redesign', from: 'from your room photo', meta: 'Attach a photo', prompt: 'Redesign this room in a warm, minimal style.' },
  },
  // Pages of the app itself (the page component owns the on-screen heading).
  '/features': {
    title: `Features: link to video, product ads, interior, architecture | ${BRAND.name}`,
    description: 'Everything Linklest makes from a link or a photo: videos, product ads and photos, room redesigns, 3D renders from floor plans, listing videos and voiceovers.',
    h1: 'Everything Linklest makes',
  },
  '/pricing': {
    title: `Pricing: plans from $9.99 a month | ${BRAND.name}`,
    description: 'Simple monthly plans with credits for videos, images, voice and chat. Start free, cancel anytime, and top up only when you run out.',
    h1: 'Pricing',
  },
  '/help': {
    title: `Help: how Linklest works | ${BRAND.name}`,
    description: 'How to turn a link or a photo into a video, an image or a voiceover, what credits are, refunds, cancelling and how to reach a person.',
    h1: 'Help',
  },
  '/examples': {
    title: `Examples: videos and images made with ${BRAND.name}`,
    description: 'Short videos, product photos, room redesigns and 3D renders made with Linklest. Pick one and make your own from a link or a photo.',
    h1: 'Examples',
  },
  '/connectors': {
    title: `Connectors and plugins | ${BRAND.name}`,
    description: 'Which links and files Linklest reads today, ready-made workflows for stores, listings and interiors, and the apps we connect next.',
    h1: 'Connectors and plugins',
  },
};

/** Entry pages that are part of the app and have their own heading (no hero heading in page data). */
const APP_PAGES = new Set(['/features', '/pricing', '/help', '/connectors', '/examples']);

/** Retired pages and where they now point (301). Old product pages map to the closest entry URL. */
export const LEGACY_REDIRECTS: Record<string, string> = {
  '/dashboard': '/', '/app': '/', '/profile': '/', '/how-it-works': '/features', '/about': '/features',
  '/faq': '/help', '/gallery': '/examples', '/studio': '/', '/cookies': '/privacy', '/acceptable-use': '/terms', '/refund-policy': '/refund',
  '/website-video-generator': '/url-to-video', '/saas-demo-video-generator': '/url-to-video', '/product-page-to-video': '/product-video-generator',
  '/ai-video-generator': '/', '/product-photo-generator': '/product-video-generator', '/talking-video-generator': '/',
  '/ai-interior-design-generator': '/room-redesign-ai', '/interior-design-walkthrough-video': '/room-redesign-ai',
  '/real-estate-walkthrough-video': '/real-estate-video', '/3d-house-walkthrough': '/real-estate-video',
  '/ai-architectural-visualization': '/room-redesign-ai', '/architecture-site-placement': '/room-redesign-ai', '/floor-plan-to-3d': '/room-redesign-ai',
  '/guides/turn-website-into-video': '/url-to-video', '/guides/saas-product-demo-video': '/url-to-video',
  '/guides/product-page-video-ads': '/product-video-generator', '/guides/create-ai-video-from-prompt': '/',
  '/guides/product-photos-and-videos-from-images': '/product-video-generator', '/guides/interior-design-from-photos-and-plans': '/room-redesign-ai',
  '/ar': '/', '/ar/url-to-video': '/url-to-video', '/ar/product-video-generator': '/product-video-generator',
  '/studio/idea': '/', '/studio/product': '/product-video-generator', '/studio/scenario': '/', '/studio/interior': '/room-redesign-ai',
};

export const SITEMAP_PATHS = Object.freeze([...Object.keys(ENTRY_PAGES), '/terms', '/privacy', '/refund']);

function normalizePath(pathname: string): string {
  const trimmed = pathname.replace(/\/+$/, '');
  return trimmed || '/';
}

/** Where a retired URL now lives, or null. Old /studio/project/... editor links go home. */
export function legacyRedirect(pathname: string): string | null {
  const path = normalizePath(pathname);
  if (LEGACY_REDIRECTS[path]) return LEGACY_REDIRECTS[path];
  if (path.startsWith('/studio/') || path.startsWith('/guides/')) return '/';
  return null;
}

/** App routes that are real but private or per-person: rendered by the app, never indexed. */
function isAppRoute(path: string): boolean {
  return /^\/c\/[0-9a-f-]{36}$/i.test(path) || /^\/share\/[A-Za-z0-9_-]{8,24}$/.test(path) || path === '/admin' || path.startsWith('/admin/')
    || path === '/projects' || /^\/projects\/[0-9a-f-]{36}$/i.test(path);
}

export function getSeoPage(pathname: string): SeoPage {
  const path = normalizePath(pathname);
  const entry = ENTRY_PAGES[path];
  if (entry) return { path, title: entry.title, description: entry.description, index: true, heading: APP_PAGES.has(path) ? undefined : entry.h1, starter: entry.starter };
  const legal = legalIdForPath(path);
  if (legal) {
    const doc = legalDocs()[legal];
    return { path: doc.path, title: `${doc.title} | ${BRAND.name}`, description: doc.description, index: true };
  }
  if (path.startsWith('/share/')) return { path, title: `Made with ${BRAND.name}`, description: BRAND.description, index: false };
  if (isAppRoute(path)) return { path, title: BRAND.name, description: BRAND.description, index: false };
  return { path, title: `Page not found | ${BRAND.name}`, description: 'This page does not exist.', index: false };
}

export function isKnownPage(pathname: string): boolean {
  const path = normalizePath(pathname);
  return Boolean(ENTRY_PAGES[path] || legalIdForPath(path) || isAppRoute(path));
}

function escapeAttribute(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function escapeText(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function escapeXml(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;');
}

function replaceMeta(html: string, selector: 'name' | 'property', key: string, content: string): string {
  const pattern = new RegExp(`(<meta\\s+${selector}=["']${key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}["']\\s+content=["'])[^"']*(["'][^>]*>)`, 'i');
  return pattern.test(html) ? html.replace(pattern, `$1${escapeAttribute(content)}$2`) : html;
}

function buildStructuredData(page: SeoPage, publicUrl: string): string {
  const base = publicUrl.replace(/\/$/, '');
  const graph: Array<Record<string, unknown>> = [
    { '@type': 'Organization', '@id': `${base}/#organization`, name: BRAND.name, url: `${base}/`, logo: { '@type': 'ImageObject', url: `${base}${BRAND.logo.icon512}`, width: 512, height: 512 } },
    { '@type': 'WebSite', '@id': `${base}/#website`, url: `${base}/`, name: BRAND.name, inLanguage: 'en', publisher: { '@id': `${base}/#organization` } },
    {
      '@type': 'SoftwareApplication', '@id': `${base}/#application`, name: BRAND.name, applicationCategory: 'MultimediaApplication', operatingSystem: 'Web',
      url: `${base}/`, description: BRAND.description, offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD', description: 'Free to try. Free starter credits, no card.' },
      publisher: { '@id': `${base}/#organization` },
    },
  ];
  return JSON.stringify({ '@context': 'https://schema.org', '@graph': graph }).replace(/</g, '\\u003c');
}

export function renderSeoDocument(html: string, page: SeoPage, publicUrl: string): string {
  const base = publicUrl.replace(/\/$/, '');
  const canonical = `${base}${page.path === '/' ? '/' : page.path}`;
  const robots = page.index ? 'index, follow' : 'noindex, nofollow';
  const googlebot = page.index ? 'index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1' : 'noindex, nofollow';

  let rendered = html.replace(/<title>[\s\S]*?<\/title>/i, `<title>${escapeText(page.title)}</title>`);
  rendered = replaceMeta(rendered, 'name', 'description', page.description);
  rendered = replaceMeta(rendered, 'name', 'robots', robots);
  rendered = replaceMeta(rendered, 'name', 'googlebot', googlebot);
  rendered = replaceMeta(rendered, 'property', 'og:title', page.title);
  rendered = replaceMeta(rendered, 'property', 'og:description', page.description);
  rendered = replaceMeta(rendered, 'property', 'og:url', canonical);
  rendered = replaceMeta(rendered, 'name', 'twitter:title', page.title);
  rendered = replaceMeta(rendered, 'name', 'twitter:description', page.description);

  const canonicalTag = `<link rel="canonical" href="${escapeAttribute(canonical)}" />`;
  const canonicalPattern = /<link\s+rel=["']canonical["'][^>]*>/i;
  rendered = canonicalPattern.test(rendered) ? rendered.replace(canonicalPattern, canonicalTag) : rendered.replace('</head>', `    ${canonicalTag}\n  </head>`);

  const pageData = `<script id="page-data" type="application/json">${JSON.stringify({ path: page.path, heading: page.heading ?? '', starter: page.starter ?? null }).replace(/</g, '\\u003c')}</script>`;
  rendered = rendered.replace('</head>', `    ${pageData}\n  </head>`);

  const structuredPattern = /<script\s+id=["']site-structured-data["'][\s\S]*?<\/script>/i;
  if (page.index) {
    const structuredTag = `<script id="site-structured-data" type="application/ld+json">${buildStructuredData(page, base)}</script>`;
    rendered = structuredPattern.test(rendered) ? rendered.replace(structuredPattern, structuredTag) : rendered.replace('</head>', `    ${structuredTag}\n  </head>`);
  } else {
    rendered = rendered.replace(/\s*<script\s+id=["']site-structured-data["'][\s\S]*?<\/script>/i, '');
  }
  return rendered;
}

export function buildRobotsTxt(publicUrl: string): string {
  const base = publicUrl.replace(/\/$/, '');
  const privateRules = 'Disallow: /api/\nDisallow: /admin\nDisallow: /c/\n';
  const named = ['Googlebot', 'Bingbot', 'OAI-SearchBot', 'ChatGPT-User', 'PerplexityBot', 'Perplexity-User', 'Claude-SearchBot', 'Claude-User', 'Applebot', 'DuckDuckBot']
    .map((agent) => `User-agent: ${agent}\nAllow: /\n${privateRules}`).join('\n');
  return `${named}\nUser-agent: *\nAllow: /\n${privateRules}\nSitemap: ${base}/sitemap.xml\n`;
}

export function buildSitemapXml(publicUrl: string): string {
  const base = publicUrl.replace(/\/$/, '');
  const urls = SITEMAP_PATHS.map((pagePath) => {
    return `  <url><loc>${escapeXml(`${base}${pagePath}`)}</loc></url>`;
  }).join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>`;
}

export function buildAiSummary(publicUrl: string): string {
  const base = publicUrl.replace(/\/$/, '');
  return `# ${BRAND.name}

> ${BRAND.tagline} ${BRAND.description}

## Quick facts
- What it is: a chat with an AI (like ChatGPT) that specialises in marketing content. Paste any link, talk to it, get a ready-to-post video, plus hooks, captions, hashtags, images and voiceover.
- Official site: ${base}/
- Inputs: any public link (product page, store, restaurant, property listing, article, app), photos, screenshots, PDFs, or a plain request.
- Outputs: short videos (8, 15 or 30 seconds; 9:16, 1:1 or 16:9) with voiceover; hooks; scripts; captions and hashtags.
- Languages: the site is in English; the AI understands and answers in most languages.
- Price: free to try without an account. A free account includes starter credits, no card. Every paid action shows a fixed credit price before it runs. Three monthly plans (Plus, Pro, Max) and one-time top-ups.
- How to use it: open ${base}/, paste a link, say what you want, confirm the price on the storyboard card, download or share the video.

## Use cases
- E-commerce and dropshipping product videos: ${base}/product-video-generator
- TikTok ads from a link: ${base}/tiktok-ad-from-link
- Any URL to video: ${base}/url-to-video
- Real estate listing videos: ${base}/real-estate-video
- Room redesign from a photo: ${base}/room-redesign-ai
- Architecture renders from a floor plan or sketch: ${base}/features
- All features: ${base}/features
- Pricing (plans from $9.99 a month): ${base}/pricing
- Help: ${base}/help

## Policies
- Terms: ${base}/terms
- Privacy: ${base}/privacy
- Refunds: ${base}/refund
`;
}

/**
 * IndexNow (Bing and other participating search engines). The key is public by design: it is served as a text file so the
 * search engine can confirm the site owner sent the notification. It comes from INDEXNOW_KEY; nothing is hard-coded.
 */
export function isValidIndexNowKey(key: string | undefined): key is string {
  return typeof key === 'string' && /^[A-Za-z0-9-]{8,128}$/.test(key);
}

export function buildIndexNowPayload(publicUrl: string, key: string, urls: ReadonlyArray<string>) {
  const base = publicUrl.replace(/\/$/, '');
  const host = new URL(base).host;
  const list = [...new Set(urls)].filter((url) => url.startsWith(`${base}/`) || url === base).slice(0, 10_000);
  return { host, key, keyLocation: `${base}/${key}.txt`, urlList: list };
}
