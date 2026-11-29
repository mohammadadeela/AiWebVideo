import { BRAND } from './brand.js';
import { legalDocs, legalIdForPath } from '../linklest/legal.js';

/** Re-exported so build scripts that bundle this file (scripts/sync-public-seo.mjs) read the same brand. */
export { BRAND };

/**
 * Search and AI-engine visibility for a one-page product.
 *
 * There is one app (the chat). A handful of entry URLs render that same app with their own title, description,
 * structured data and a pre-filled example chip, plus a short "About" block below the fold that crawlers read.
 * Every retired marketing page answers with a 301 to the closest entry URL, so existing Google traffic is kept.
 */

export interface SeoPage {
  path: string;
  title: string;
  description: string;
  index: boolean;
  /** Example the app pre-fills for this entry page (shown as the first suggestion chip). */
  example?: string;
  lang?: 'en' | 'ar';
}

interface EntryPage {
  title: string;
  description: string;
  h1: string;
  about: string;
  example: string;
  faq: Array<[string, string]>;
  lang: 'en' | 'ar';
}

const FAQ_EN: Array<[string, string]> = [
  [`Is ${BRAND.name} free?`, `Yes. You can chat and analyse a link without an account, and a free account comes with starter credits. Every paid action shows its fixed price first.`],
  ['What links work?', 'Product pages, online stores, restaurant and café pages, property listings, articles, apps and most public websites.'],
  ['What do I get?', 'A ready-to-post short video (9:16, 1:1 or 16:9) with voiceover, plus hooks, captions, hashtags and images, all in one chat.'],
];

const FAQ_AR: Array<[string, string]> = [
  [`هل ${BRAND.name} مجاني؟`, 'نعم. تستطيع المحادثة وتحليل رابط بدون حساب، والحساب المجاني يأتي برصيد مجاني. كل عملية مدفوعة تعرض سعرها الثابت أولاً.'],
  ['ما الروابط التي تعمل؟', 'صفحات المنتجات، المتاجر، المطاعم والمقاهي، إعلانات العقارات، المقالات، التطبيقات ومعظم المواقع العامة.'],
  ['ماذا أحصل؟', 'فيديو قصير جاهز للنشر مع تعليق صوتي، ومعه أفكار افتتاحية ونص منشور وهاشتاغات وصور، كلها في محادثة واحدة.'],
];

const ENTRY_PAGES: Record<string, EntryPage> = {
  '/': {
    title: `${BRAND.name}: paste a link, get a video`,
    description: `${BRAND.name} is an AI you talk to: paste any link and get a ready-to-post video, plus hooks, captions, images and voiceover. Free to try.`,
    h1: BRAND.tagline,
    about: `${BRAND.name} turns any link into marketing that is ready to post. Paste a product page, a store, a café, a listing or an article, and the AI reads it, writes scroll-stopping hooks, plans a short video and makes it after you confirm the price. Ask for captions, hashtags, a voiceover or images in the same chat. It works in English and Arabic.`,
    example: 'https://example-shop.com/sneakers → 15s TikTok ad',
    faq: FAQ_EN,
    lang: 'en',
  },
  '/url-to-video': {
    title: `URL to video with AI | ${BRAND.name}`,
    description: 'Turn any URL into a short video in one chat: the AI reads the page, writes the hook and script, and renders a ready-to-post video.',
    h1: 'Turn any URL into a video',
    about: `Paste any public web address. ${BRAND.name} reads the page, finds what matters (product, offer, price, photos), proposes hooks and a storyboard, then renders a 9:16, 1:1 or 16:9 video with voiceover after you confirm.`,
    example: 'Turn this page into a 15s Reel: ',
    faq: FAQ_EN,
    lang: 'en',
  },
  '/product-video-generator': {
    title: `AI product video generator from a link | ${BRAND.name}`,
    description: 'Paste a product page and get a short product video ad with hooks, captions and voiceover. Built for e-commerce sellers and dropshippers.',
    h1: 'Product videos from a product link',
    about: `For online sellers: paste your product page and ${BRAND.name} uses the real product name, price and photos to write hooks and make a short product video ad, plus captions and hashtags for TikTok, Reels and Shorts.`,
    example: 'Make a product video ad for: ',
    faq: FAQ_EN,
    lang: 'en',
  },
  '/tiktok-ad-from-link': {
    title: `TikTok ad from a link | ${BRAND.name}`,
    description: 'Make a vertical TikTok ad from any product or store link: three hooks, a 15-second storyboard and a ready-to-post video.',
    h1: 'A TikTok ad from any link',
    about: `Paste a link and ask for a TikTok ad. ${BRAND.name} writes three hooks from different angles, picks the strongest, plans a 9:16 video and renders it with voiceover once you confirm.`,
    example: 'TikTok ad from this link: ',
    faq: FAQ_EN,
    lang: 'en',
  },
  '/real-estate-video': {
    title: `Real estate listing video from a link | ${BRAND.name}`,
    description: 'Paste a property listing and get a short walkthrough-style video with captions and voiceover for agents and agencies.',
    h1: 'Listing videos from a link',
    about: `Real estate agents paste a listing link or photos; ${BRAND.name} writes the hook, plans a walkthrough-style short video and renders it with voiceover in English or Arabic.`,
    example: 'Listing video for: ',
    faq: FAQ_EN,
    lang: 'en',
  },
  '/room-redesign-ai': {
    title: `AI room redesign from a photo | ${BRAND.name}`,
    description: 'Upload a room photo and ask for a new style: the AI shows redesigned images you can turn into a short video.',
    h1: 'Redesign a room from a photo',
    about: `Attach a photo of a room and describe the style you want. ${BRAND.name} proposes redesigns as images you can refine in the chat, then turn into a short before-and-after video.`,
    example: 'Redesign this room in a warm minimal style',
    faq: FAQ_EN,
    lang: 'en',
  },
  '/ar': {
    title: `${BRAND.name}: الصق رابطاً واحصل على فيديو`,
    description: `${BRAND.name} ذكاء اصطناعي تتحدث معه: الصق أي رابط واحصل على فيديو جاهز للنشر مع أفكار افتتاحية ونص منشور وتعليق صوتي بالعربية.`,
    h1: 'الصق رابطاً. احصل على فيديو.',
    about: `${BRAND.name} يحوّل أي رابط إلى محتوى تسويقي جاهز للنشر. الصق صفحة منتج أو متجر أو مطعم أو إعلان عقار، فيقرأها الذكاء الاصطناعي ويكتب أفكاراً افتتاحية قوية ويخطط لفيديو قصير وينفذه بعد أن توافق على السعر، مع تعليق صوتي بالعربية واللهجات.`,
    example: 'إعلان تيك توك ١٥ ثانية لهذا الرابط: ',
    faq: FAQ_AR,
    lang: 'ar',
  },
  '/ar/url-to-video': {
    title: `تحويل الرابط إلى فيديو بالذكاء الاصطناعي | ${BRAND.name}`,
    description: 'حوّل أي رابط إلى فيديو قصير في محادثة واحدة: قراءة الصفحة، أفكار افتتاحية، سيناريو، وفيديو جاهز مع تعليق صوتي.',
    h1: 'حوّل أي رابط إلى فيديو',
    about: `الصق أي رابط عام، و${BRAND.name} يقرأ الصفحة ويستخرج المنتج والسعر والصور، ثم يقترح أفكاراً وسيناريو وينفذ فيديو بمقاس ٩:١٦ أو ١:١ أو ١٦:٩ مع تعليق صوتي بالعربية.`,
    example: 'حوّل هذه الصفحة إلى ريلز ١٥ ثانية: ',
    faq: FAQ_AR,
    lang: 'ar',
  },
  '/ar/product-video-generator': {
    title: `صانع فيديو المنتجات من رابط | ${BRAND.name}`,
    description: 'الصق رابط منتجك واحصل على إعلان فيديو قصير مع نص منشور وهاشتاغات وتعليق صوتي. مناسب للمتاجر الإلكترونية والدروبشيبينغ.',
    h1: 'فيديو منتجك من رابطه',
    about: `للبائعين أونلاين: الصق رابط المنتج و${BRAND.name} يستخدم اسمه وسعره وصوره الحقيقية لكتابة أفكار افتتاحية وصنع إعلان فيديو قصير لتيك توك وريلز وشورتس.`,
    example: 'اصنع إعلان فيديو لهذا المنتج: ',
    faq: FAQ_AR,
    lang: 'ar',
  },
};

/** Retired pages and where they now point (301). Old product pages map to the closest entry URL. */
export const LEGACY_REDIRECTS: Record<string, string> = {
  '/dashboard': '/', '/app': '/', '/profile': '/', '/pricing': '/', '/features': '/', '/how-it-works': '/', '/about': '/',
  '/faq': '/', '/examples': '/', '/studio': '/', '/cookies': '/privacy', '/acceptable-use': '/terms', '/refund-policy': '/refund',
  '/website-video-generator': '/url-to-video', '/saas-demo-video-generator': '/url-to-video', '/product-page-to-video': '/product-video-generator',
  '/ai-video-generator': '/', '/product-photo-generator': '/product-video-generator', '/talking-video-generator': '/',
  '/ai-interior-design-generator': '/room-redesign-ai', '/interior-design-walkthrough-video': '/room-redesign-ai',
  '/real-estate-walkthrough-video': '/real-estate-video', '/3d-house-walkthrough': '/real-estate-video',
  '/ai-architectural-visualization': '/room-redesign-ai', '/architecture-site-placement': '/room-redesign-ai', '/floor-plan-to-3d': '/room-redesign-ai',
  '/guides/turn-website-into-video': '/url-to-video', '/guides/saas-product-demo-video': '/url-to-video',
  '/guides/product-page-video-ads': '/product-video-generator', '/guides/create-ai-video-from-prompt': '/',
  '/guides/product-photos-and-videos-from-images': '/product-video-generator', '/guides/interior-design-from-photos-and-plans': '/room-redesign-ai',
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
  return /^\/c\/[0-9a-f-]{36}$/i.test(path) || /^\/share\/[A-Za-z0-9_-]{8,24}$/.test(path) || path === '/admin' || path.startsWith('/admin/');
}

export function getSeoPage(pathname: string): SeoPage {
  const path = normalizePath(pathname);
  const entry = ENTRY_PAGES[path];
  if (entry) return { path, title: entry.title, description: entry.description, index: true, example: entry.example, lang: entry.lang };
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
  const entry = ENTRY_PAGES[page.path];
  const graph: Array<Record<string, unknown>> = [
    { '@type': 'Organization', '@id': `${base}/#organization`, name: BRAND.name, url: `${base}/`, logo: { '@type': 'ImageObject', url: `${base}${BRAND.logo.icon512}`, width: 512, height: 512 } },
    { '@type': 'WebSite', '@id': `${base}/#website`, url: `${base}/`, name: BRAND.name, inLanguage: ['en', 'ar'], publisher: { '@id': `${base}/#organization` } },
    {
      '@type': 'SoftwareApplication', '@id': `${base}/#application`, name: BRAND.name, applicationCategory: 'MultimediaApplication', operatingSystem: 'Web',
      url: `${base}/`, description: BRAND.description, offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD', description: 'Free to try. Free starter credits, no card.' },
      publisher: { '@id': `${base}/#organization` },
    },
  ];
  if (entry) {
    graph.push({
      '@type': 'FAQPage',
      '@id': `${base}${page.path}#faq`,
      inLanguage: entry.lang,
      mainEntity: entry.faq.map(([question, answer]) => ({ '@type': 'Question', name: question, acceptedAnswer: { '@type': 'Answer', text: answer } })),
    });
  }
  return JSON.stringify({ '@context': 'https://schema.org', '@graph': graph }).replace(/</g, '\\u003c');
}

/** The crawlable block. Visually it sits below the fold in a collapsed "About" (the app takes the screen). */
function renderSnapshot(page: SeoPage): string {
  const entry = ENTRY_PAGES[page.path];
  if (entry) {
    const faq = entry.faq.map(([q, a]) => `<h3>${escapeText(q)}</h3><p>${escapeText(a)}</p>`).join('');
    const links = Object.entries(ENTRY_PAGES).filter(([path]) => path !== page.path && ENTRY_PAGES[path].lang === entry.lang)
      .map(([path, item]) => `<li><a href="${escapeAttribute(path)}">${escapeText(item.h1)}</a></li>`).join('');
    const label = entry.lang === 'ar' ? `عن ${BRAND.name}` : `About ${BRAND.name}`;
    return `<details class="about" lang="${entry.lang}" dir="${entry.lang === 'ar' ? 'rtl' : 'ltr'}"><summary>${escapeText(label)}</summary><h1>${escapeText(entry.h1)}</h1><p>${escapeText(entry.about)}</p>${faq}<ul>${links}</ul></details>`;
  }
  const legal = legalIdForPath(page.path);
  if (legal) {
    const doc = legalDocs()[legal];
    const sections = doc.sections.map(([heading, body]) => `<h2>${escapeText(heading)}</h2><p>${escapeText(body)}</p>`).join('');
    return `<details class="about"><summary>${escapeText(doc.title)}</summary><h1>${escapeText(doc.title)}</h1><p>Updated ${escapeText(doc.updated)}</p>${sections}</details>`;
  }
  return '';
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
  if (page.lang === 'ar') rendered = rendered.replace(/<html lang="en"/i, '<html lang="ar" dir="rtl"');

  const canonicalTag = `<link rel="canonical" href="${escapeAttribute(canonical)}" />`;
  const canonicalPattern = /<link\s+rel=["']canonical["'][^>]*>/i;
  rendered = canonicalPattern.test(rendered) ? rendered.replace(canonicalPattern, canonicalTag) : rendered.replace('</head>', `    ${canonicalTag}\n  </head>`);

  const pageData = `<script id="page-data" type="application/json">${JSON.stringify({ example: page.example ?? '', lang: page.lang ?? '' }).replace(/</g, '\\u003c')}</script>`;
  rendered = rendered.replace('</head>', `    ${pageData}\n  </head>`);

  const structuredPattern = /<script\s+id=["']site-structured-data["'][\s\S]*?<\/script>/i;
  if (page.index) {
    const structuredTag = `<script id="site-structured-data" type="application/ld+json">${buildStructuredData(page, base)}</script>`;
    rendered = structuredPattern.test(rendered) ? rendered.replace(structuredPattern, structuredTag) : rendered.replace('</head>', `    ${structuredTag}\n  </head>`);
    const snapshot = renderSnapshot(page);
    if (snapshot) rendered = rendered.replace('<div id="seo"></div>', `<div id="seo">${snapshot}</div>`);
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
    const alternates = pagePath === '/' ? `<xhtml:link rel="alternate" hreflang="ar" href="${escapeXml(`${base}/ar`)}"/>` : pagePath === '/ar' ? `<xhtml:link rel="alternate" hreflang="en" href="${escapeXml(`${base}/`)}"/>` : '';
    return `  <url><loc>${escapeXml(`${base}${pagePath}`)}</loc>${alternates}</url>`;
  }).join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">\n${urls}\n</urlset>`;
}

export function buildAiSummary(publicUrl: string): string {
  const base = publicUrl.replace(/\/$/, '');
  return `# ${BRAND.name}

> ${BRAND.tagline} ${BRAND.description}

## Quick facts
- What it is: a chat with an AI (like ChatGPT) that specialises in marketing content. Paste any link, talk to it, get a ready-to-post video, plus hooks, captions, hashtags, images and voiceover.
- Official site: ${base}/ (Arabic: ${base}/ar)
- Inputs: any public link (product page, store, restaurant, property listing, article, app), photos, screenshots, PDFs, or a plain request.
- Outputs: short videos (8, 15 or 30 seconds; 9:16, 1:1 or 16:9) with voiceover; hooks; scripts; captions and hashtags.
- Languages: English and Arabic (including dialects), plus most major languages.
- Price: free to try without an account. A free account includes starter credits, no card. Every paid action shows a fixed credit price before it runs. One paid plan (Pro) and one-time top-ups.
- How to use it: open ${base}/, paste a link, say what you want, confirm the price on the storyboard card, download or share the video.

## Use cases
- E-commerce and dropshipping product videos: ${base}/product-video-generator
- TikTok ads from a link: ${base}/tiktok-ad-from-link
- Any URL to video: ${base}/url-to-video
- Real estate listing videos: ${base}/real-estate-video
- Room redesign from a photo: ${base}/room-redesign-ai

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
