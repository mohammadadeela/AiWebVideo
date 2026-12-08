import { BRAND } from './brand.js';
import { legalDocs, legalIdForPath } from '../linklest/legal.js';

/** Re-exported so build scripts that bundle this file (scripts/sync-public-seo.mjs) read the same brand. */
export { BRAND };

/**
 * Search and AI-engine visibility for a one-page product.
 *
 * There is one app (the chat). A handful of entry URLs render that same app with their own title, description,
 * structured data, on-screen heading, a lead starter card and a short "learn" section under the first screen (what it
 * is, how it works, questions). Nothing is written for crawlers only: the same words are sent in the first HTML
 * response (so search engines and AI crawlers that do not run JavaScript can read them) and shown by the app below the
 * chat. Every retired marketing page answers with a 301 to the closest entry URL, so existing Google traffic is kept.
 */

/** The first card on the empty screen of an entry page: what this page is for, one click away. */
export interface StarterCard {
  icon: 'bag' | 'cup' | 'article' | 'room' | 'link' | 'home' | 'building' | 'globe' | 'voice';
  title: string;
  from: string;
  meta: string;
  /** What a page from before the tools wrote in the message box; kept for tabs still running that page. */
  prompt: string;
  /** The tool this card opens in the app (artifacts/aiwebvideo/src/app/tools.ts), with these choices made. */
  open: { tool: 'video' | 'product' | 'image' | 'room' | 'render' | 'listing' | 'site' | 'voice'; values?: Record<string, string> };
}

/** The words under the first screen of an entry page. Plain sentences, true today, no numbers that drift. */
export interface PageContent {
  intro: string;
  steps: string[];
  faqs: Array<[question: string, answer: string]>;
}

export interface PageLink { path: string; label: string }

export interface SeoPage {
  path: string;
  title: string;
  description: string;
  index: boolean;
  /** The on-screen heading of this entry page (the app's h1). */
  heading?: string;
  /** The lead starter card of this entry page. */
  starter?: StarterCard;
  /** What the page says under the first screen, and in the first HTML response. */
  content?: PageContent;
  /** The other entry pages, as plain links (in the first HTML response and under the learn section). */
  related?: PageLink[];
}

interface EntryPage {
  title: string;
  description: string;
  h1: string;
  /** The short name of this page in lists of links. */
  label: string;
  starter?: StarterCard;
  content?: PageContent;
}

const FAQ_FREE: [string, string] = [
  `Is ${BRAND.name} free?`,
  'You can chat, paste links and get hooks, scripts and a storyboard without paying, and a free account includes starter credits with no card. Rendering videos uses credits; monthly plans start at $9.99.',
];
const FAQ_FAIL: [string, string] = ['What happens if a video fails?', 'Its credits come back automatically.'];
const FAQ_FORMATS: [string, string] = [
  'Which formats and lengths can I get?',
  'Vertical 9:16 for TikTok, Reels and Shorts, square 1:1 or wide 16:9, in 8, 15 or 30 seconds, with a voiceover in the language you write in.',
];

const ENTRY_PAGES: Record<string, EntryPage> = {
  '/': {
    title: `${BRAND.name}: paste a link, get a video`,
    description: `${BRAND.name} is an AI you talk to: paste any link and get a ready-to-post video, plus hooks, captions, images and voiceover. Free to try.`,
    h1: BRAND.tagline,
    label: 'Home',
    content: {
      intro: `${BRAND.name} is an AI you talk to. Paste a link to a product, store, restaurant, property listing, article or app and it reads the page, writes the hook and script, and makes a short video with voiceover for TikTok, Reels and Shorts. The same chat also makes product photos, room redesigns, 3D renders from floor plans, websites and voiceovers.`,
      steps: [
        'Paste a link or attach a photo and say what you want.',
        'Pick one of three hooks and check the storyboard.',
        'See the fixed price on the Create button before anything is charged.',
        'Press Create, then download or share the result.',
      ],
      faqs: [
        [`What is ${BRAND.name}?`, 'A chat with an AI that turns links and photos into marketing content: short videos with voiceover, product ads and photos, hooks, scripts, captions, room redesigns, 3D renders and simple websites.'],
        ['Which links work?', 'Any public page: online stores and product pages (Shopify, WooCommerce and others), restaurant and café sites, property listings, articles, landing pages and apps. You can also attach photos and PDFs.'],
        FAQ_FREE,
        FAQ_FORMATS,
        FAQ_FAIL,
      ],
    },
  },
  '/url-to-video': {
    title: `URL to video with AI | ${BRAND.name}`,
    description: 'Turn any URL into a short video in one chat: the AI reads the page, writes the hook and script, and renders a ready-to-post video.',
    h1: 'Turn any URL into a video',
    label: 'URL to video',
    starter: { icon: 'link', title: '15-second Reel', from: 'from any web page', meta: 'Paste your link', prompt: 'Turn this page into a 15-second Reel: ', open: { tool: 'video', values: { goal: 'reel', seconds: '15' } } },
    content: {
      intro: `Paste any URL and ${BRAND.name} turns the page into a short video. The AI reads the page itself, so the hooks, script and scenes are built from the real name, offer, price and pictures it finds there.`,
      steps: [
        'Paste the URL and say where the video will be posted.',
        'Choose one of three hooks written from the page.',
        'Check the storyboard, the length and the price.',
        'Press Create and download the video with voiceover.',
      ],
      faqs: [
        ['What kind of URL can I turn into a video?', 'Product pages, online stores, restaurant and café sites, property listings, articles, blog posts, landing pages and app pages. If a page blocks automated readers, attach screenshots or photos instead.'],
        ['Do I need to write a script?', `No. ${BRAND.name} writes three hooks and a script from the page. You can edit any scene or line before the video is made.`],
        FAQ_FORMATS,
        FAQ_FREE,
      ],
    },
  },
  '/website-to-video': {
    title: `Website to video: a promo video from your site | ${BRAND.name}`,
    description: 'Turn your website or app into a short promo video: the AI reads your pages, writes the script and voiceover and makes a video you can post or put on your homepage.',
    h1: 'Turn your website into a video',
    label: 'Website to video',
    starter: { icon: 'globe', title: 'Website promo video', from: 'from your website', meta: 'Paste your link', prompt: 'Make a 30-second promo video for this website: ', open: { tool: 'video', values: { goal: 'wide', seconds: '30' } } },
    content: {
      intro: `Paste your website or app address and get a short promo video for it. ${BRAND.name} reads your pages, picks what matters to a new visitor, writes the script and voiceover and makes a video for your homepage, a launch post or an ad.`,
      steps: [
        'Paste your website address.',
        'Say who the video is for and where it will be shown.',
        'Check the storyboard and change any scene.',
        'Press Create and download the video.',
      ],
      faqs: [
        ['Does it work for SaaS products and apps?', 'Yes. Landing pages, web apps, portfolios and mobile app pages all work. Say who the video is for and where it will be shown.'],
        ['Can I choose what the video talks about?', 'Yes. Tell the AI which feature, offer or page to focus on, or edit the storyboard scene by scene before it is made.'],
        ['Where can I use the video?', 'On your homepage, in a launch post, in a store listing, or as a vertical ad for TikTok, Reels and Shorts.'],
        FAQ_FREE,
      ],
    },
  },
  '/product-video-generator': {
    title: `AI product video generator from a link | ${BRAND.name}`,
    description: 'Paste a product page and get a short product video ad with hooks, captions and voiceover. Built for e-commerce sellers and dropshippers.',
    h1: 'Product videos from a product link',
    label: 'Product video generator',
    starter: { icon: 'bag', title: 'Product video ad', from: 'from your product page', meta: 'Paste your link', prompt: 'Make a 15-second product video ad from this page: ', open: { tool: 'product', values: { output: 'ad' } } },
    content: {
      intro: 'Paste a product page and get a short product video ad built from the real product name, price and pictures. Made for e-commerce sellers and dropshippers who need a new ad for every product without filming.',
      steps: [
        'Paste the product page link.',
        'Choose an ad, a customer-review style video or studio product photos.',
        'Edit the words or the style on the storyboard.',
        'Press Create and post the result.',
      ],
      faqs: [
        ['Which stores does it work with?', 'Shopify, WooCommerce, Salla, Zid and most other store pages that open in a browser. If a marketplace blocks automated readers, attach the product photos instead.'],
        ['Can it make product photos too?', 'Yes. From a product link or your own photos it makes studio-style product photos for ads and listings.'],
        ['Does the video use my real product?', 'Yes. The plan is built from the name, price and pictures on your page, and you approve the storyboard before anything is rendered.'],
        ['What does a product video cost?', 'Every video shows a fixed credit price before it runs. Plans start at $9.99 a month, and credits come back automatically if a video fails.'],
      ],
    },
  },
  '/shopify-product-video': {
    title: `Shopify product videos from a product link | ${BRAND.name}`,
    description: 'Paste a Shopify product page and get a short video ad with hooks, captions and voiceover, made from the real product name, price and photos.',
    h1: 'Shopify product videos from a link',
    label: 'Shopify product video',
    starter: { icon: 'bag', title: 'Shopify video ad', from: 'from a Shopify product', meta: 'Paste your link', prompt: 'Make a 15-second video ad from this Shopify product: ', open: { tool: 'product', values: { output: 'ad' } } },
    content: {
      intro: 'Paste a Shopify product link and get a short video ad for it, with three hooks, captions and a voiceover. Nothing to install and nothing to film: the plan is built from the product name, price and photos on your page.',
      steps: [
        'Copy the product link from your Shopify store.',
        'Paste it in the chat and say the platform.',
        'Pick a hook and check the storyboard and its price.',
        'Press Create and post the video.',
      ],
      faqs: [
        ['Do I need to install a Shopify app?', 'No. Paste the public product link in the chat and the AI reads the page.'],
        ['Can I make a video for every product?', 'Yes. Paste one product link per video. Keep one project per brand so every video follows the same voice.'],
        ['Which formats work for Shopify ads?', 'Vertical 9:16 for TikTok, Reels and Shorts, square 1:1 for feeds and wide 16:9 for your store page.'],
        FAQ_FREE,
      ],
    },
  },
  '/tiktok-ad-from-link': {
    title: `TikTok ad from a link | ${BRAND.name}`,
    description: 'Make a vertical TikTok ad from any product or store link: three hooks, a 15-second storyboard and a ready-to-post video.',
    h1: 'A TikTok ad from any link',
    label: 'TikTok ad from a link',
    starter: { icon: 'bag', title: 'TikTok ad', from: 'from your link', meta: 'Paste your link', prompt: 'Make a 15-second TikTok ad from this link: ', open: { tool: 'video', values: { goal: 'tiktok', seconds: '15' } } },
    content: {
      intro: 'Paste a product or store link and get a vertical TikTok ad: three hooks from different angles, a 15-second storyboard and a ready-to-post 9:16 video with voiceover.',
      steps: [
        'Paste the product or store link.',
        'Pick the hook that fits your audience.',
        'Check the storyboard and its price.',
        'Press Create and post the video on TikTok.',
      ],
      faqs: [
        ['Is the video in TikTok format?', 'Yes: vertical 9:16, in 8, 15 or 30 seconds. The same ad can also be made square or wide for other placements.'],
        ['Do I get hooks and captions?', 'Yes. Each ad comes with three hook options, a script that fits the seconds, captions and hashtags.'],
        ['Can I use it for Reels and Shorts?', 'Yes. The same vertical video works on Instagram Reels and YouTube Shorts.'],
        FAQ_FREE,
      ],
    },
  },
  '/instagram-reel-from-link': {
    title: `Instagram Reel from a link | ${BRAND.name}`,
    description: 'Paste a link to a product, café, shop or article and get a vertical Instagram Reel with a hook, captions, hashtags and voiceover.',
    h1: 'An Instagram Reel from any link',
    label: 'Instagram Reel from a link',
    starter: { icon: 'cup', title: 'Instagram Reel', from: 'from your link', meta: 'Paste your link', prompt: 'Make a 15-second Instagram Reel from this link: ', open: { tool: 'video', values: { goal: 'reel', seconds: '15' } } },
    content: {
      intro: 'Paste a link to a product, a café, a shop or an article and get a vertical Reel made from what is on that page, with a hook, captions, hashtags and a voiceover.',
      steps: [
        'Paste your link and ask for a Reel.',
        'Pick one of three hooks.',
        'Check the storyboard and its price.',
        'Press Create and post the Reel.',
      ],
      faqs: [
        ['What can I make a Reel from?', 'A product page, your shop or café website, a menu, a property listing, an article, or your own photos.'],
        ['Do I get a caption and hashtags?', 'Yes. Every Reel comes with a caption and hashtags you can copy.'],
        FAQ_FORMATS,
        FAQ_FREE,
      ],
    },
  },
  '/restaurant-video-maker': {
    title: `Restaurant and café videos from a link | ${BRAND.name}`,
    description: 'Paste your restaurant or café website or menu and get a short video for Reels and TikTok with a hook, captions and voiceover.',
    h1: 'Restaurant videos from a link',
    label: 'Restaurant video maker',
    starter: { icon: 'cup', title: 'Restaurant Reel', from: 'from your menu or site', meta: 'Paste your link', prompt: 'Make a 15-second Reel for this restaurant: ', open: { tool: 'video', values: { goal: 'reel', seconds: '15' } } },
    content: {
      intro: 'Paste your restaurant or café website, or attach a photo of the menu, and get a short video for Reels and TikTok: a hook, the dishes and offers from your own page, captions and a voiceover.',
      steps: [
        'Paste your website or attach your menu.',
        'Say what to promote: a dish, an offer or the place itself.',
        'Check the storyboard and its price.',
        'Press Create and post the video.',
      ],
      faqs: [
        ['Can I use a photo of my menu?', 'Yes. Attach a photo or a PDF of the menu with the + button and say what to promote.'],
        ['Will it use my own dishes and prices?', 'Yes. The plan is built from what is on your page or menu, and you approve the storyboard before anything is made.'],
        FAQ_FORMATS,
        FAQ_FREE,
      ],
    },
  },
  '/real-estate-video': {
    title: `Real estate listing video from a link | ${BRAND.name}`,
    description: 'Paste a property listing and get a short walkthrough-style video with captions and voiceover for agents and agencies.',
    h1: 'Listing videos from a link',
    label: 'Real estate listing video',
    starter: { icon: 'home', title: 'Listing video', from: 'from a property link', meta: 'Paste your link', prompt: 'Make a 30-second listing video from this property page: ', open: { tool: 'listing', values: { output: 'walkthrough' } } },
    content: {
      intro: 'Paste a property listing and get a short walkthrough-style video with captions and voiceover, plus posts and virtual staging from the listing photos. For agents and agencies who want every listing on social the same day.',
      steps: [
        'Paste the listing link.',
        'Choose a walkthrough or a short teaser.',
        'Check the storyboard and its price.',
        'Press Create and share the video with buyers.',
      ],
      faqs: [
        ['Which listing pages work?', 'Listing pages from agency sites and property portals that open in a browser. You can also attach the photos directly.'],
        ['Can it stage an empty room?', 'Yes. Attach a room photo and ask for a style: the walls, windows and layout stay, furniture and light change.'],
        ['How long should a listing video be?', 'A 30-second walkthrough for the listing and an 8 or 15-second teaser for social both work; all three lengths are available.'],
        FAQ_FREE,
      ],
    },
  },
  '/room-redesign-ai': {
    title: `AI room redesign from a photo | ${BRAND.name}`,
    description: 'Upload a room photo and ask for a new style: the AI shows redesigned images you can turn into a short video.',
    h1: 'Redesign a room from a photo',
    label: 'AI room redesign',
    starter: { icon: 'room', title: 'Room redesign', from: 'from your room photo', meta: 'Attach a photo', prompt: 'Redesign this room in a warm, minimal style.', open: { tool: 'room', values: { style: 'warm' } } },
    content: {
      intro: 'Attach one photo of a room, shop, café or office and ask for a style. The walls, windows and layout stay; furniture, colors, materials and light change. Try another style or turn the result into a before-and-after video.',
      steps: [
        'Attach a photo with the + button.',
        'Name a style or describe what to change.',
        'Press Create to see the redesign.',
        'Ask for another style or a before-and-after video.',
      ],
      faqs: [
        ['Does it keep my room layout?', 'Yes. Walls, windows and the layout stay as they are in the photo; furniture, colors, materials and lighting are what change.'],
        ['Which styles can I ask for?', 'Any style you can describe: Japandi, Scandinavian, modern, industrial, classic, or your own words such as warm, minimal, more plants.'],
        ['Can I redesign a shop or an office?', 'Yes. It works for homes, shops, cafés, restaurants and offices.'],
        ['Which photos can I attach?', 'JPG, PNG or WebP photos taken in good light, showing the whole room.'],
      ],
    },
  },
  '/floor-plan-to-3d': {
    title: `Floor plan to 3D render with AI | ${BRAND.name}`,
    description: 'Attach a floor plan, a hand sketch or an elevation and get a photorealistic 3D render, exterior or interior, that follows your drawing.',
    h1: 'A 3D render from a floor plan',
    label: 'Floor plan to 3D render',
    starter: { icon: 'building', title: '3D render', from: 'from your floor plan', meta: 'Attach a plan', prompt: 'Turn my floor plan into a photorealistic 3D render. I will attach it.', open: { tool: 'render', values: { view: 'top' } } },
    content: {
      intro: `Attach a floor plan, a hand sketch or an elevation. ${BRAND.name} follows the drawing as the layout and renders a photorealistic 3D view, exterior or interior. Ask for another angle, other materials or a different time of day.`,
      steps: [
        'Attach the plan or sketch with the + button.',
        'Say the view, the materials and the light.',
        'Press Create to see the render.',
        'Ask for another angle or time of day.',
      ],
      faqs: [
        ['Which drawings can I attach?', 'Floor plans, hand sketches and elevations as photos (JPG, PNG, WebP) or PDF.'],
        ['Does the render follow my plan?', 'Yes. The drawing is used as the layout; you choose the view, materials and light.'],
        ['Can I get an interior view?', 'Yes. Ask for a room of the plan as a photorealistic interior, or for an exterior view of the building.'],
      ],
    },
  },
  '/ad-hook-generator': {
    title: `Ad hook and script generator from a link | ${BRAND.name}`,
    description: 'Paste a product link and get three ad hooks from different angles, a script that fits the seconds, captions, hashtags and a natural voiceover.',
    h1: 'Ad hooks and scripts from a link',
    label: 'Ad hook generator',
    starter: { icon: 'voice', title: 'Hooks and script', from: 'from your product link', meta: 'Paste your link', prompt: 'Write three hooks and a 15-second script for this product: ', open: { tool: 'voice', values: { mode: 'hooks' } } },
    content: {
      intro: 'Paste a product link or describe the product and get three hooks from different angles, a script that fits the seconds, captions with hashtags and a natural voiceover in the language you write in.',
      steps: [
        'Paste a link or describe the product.',
        'Ask for hooks, a script or captions.',
        'Pick a voice style.',
        'Create the voiceover or turn the script into a video.',
      ],
      faqs: [
        ['How many hooks do I get?', 'Three, each from a different angle, written from what is on your page. Ask for more at any time.'],
        ['Can I get only the text, without a video?', 'Yes. Hooks, scripts and captions are chat answers; a voiceover or a video is made only when you press Create.'],
        ['Which languages does it write in?', 'The AI understands and answers in most languages, and voiceovers follow the language you write in.'],
        FAQ_FREE,
      ],
    },
  },
  '/ai-website-builder': {
    title: `AI website builder: describe it, get a website | ${BRAND.name}`,
    description: 'Describe a website or app in a few words and watch it being built: design, copy, photos and code. Try it live, ask for changes, then publish or download.',
    h1: 'Describe it. Get a website.',
    label: 'AI website builder',
    starter: { icon: 'globe', title: 'Build a website', from: 'from a few words', meta: 'Describe it', prompt: 'Build me a website for ', open: { tool: 'site', values: { kind: 'website' } } },
    content: {
      intro: 'Describe a website or a mobile app in a few words and watch it being built: design, copy, photos, animation and code. Try it live on computer and phone, change anything by asking, then publish it or download the code.',
      steps: [
        'Say what you want to build.',
        'Check the plan and its price.',
        'Watch it being built and try it live.',
        'Ask for changes, then publish or download the code.',
      ],
      faqs: [
        ['Do I need to know how to code?', 'No. You describe what you want and ask for changes in plain words.'],
        ['Can I download the code?', 'Yes. You can publish the site or download its code.'],
        ['Can it build a store or a booking app?', 'Yes. Ask for an online store with products, cart and checkout, a landing page, or a mobile app for bookings.'],
      ],
    },
  },
  // Pages of the app itself (the page component owns the on-screen heading and content).
  '/features': {
    title: `Features: link to video, product ads, interior, architecture | ${BRAND.name}`,
    description: 'Everything Linklest makes from a link or a photo: videos, product ads and photos, room redesigns, 3D renders from floor plans, listing videos and voiceovers.',
    h1: 'Everything Linklest makes',
    label: 'Features',
  },
  '/pricing': {
    title: `Pricing: plans from $9.99 a month | ${BRAND.name}`,
    description: 'Simple monthly plans with credits for videos, images, voice and chat. Start free, cancel anytime, and top up only when you run out.',
    h1: 'Pricing',
    label: 'Pricing',
  },
  '/help': {
    title: `Help: how Linklest works | ${BRAND.name}`,
    description: 'How to turn a link or a photo into a video, an image or a voiceover, what credits are, refunds, cancelling and how to reach a person.',
    h1: 'Help',
    label: 'Help',
  },
  '/examples': {
    title: `Examples: videos and images made with ${BRAND.name}`,
    description: 'Short videos, product photos, room redesigns and 3D renders made with Linklest. Pick one and make your own from a link or a photo.',
    h1: 'Examples',
    label: 'Examples',
  },
  '/connectors': {
    title: `Connectors and plugins | ${BRAND.name}`,
    description: 'Which links and files Linklest reads today, ready-made workflows for stores, listings and interiors, and the apps we connect next.',
    h1: 'Connectors and plugins',
    label: 'Connectors',
  },
};

/** Entry pages that are part of the app and have their own heading (no hero heading in page data). */
const APP_PAGES = new Set(['/features', '/pricing', '/help', '/connectors', '/examples']);

/** Every entry page as a plain link, in one order, minus the page itself. */
function relatedLinks(current: string): PageLink[] {
  return Object.entries(ENTRY_PAGES)
    .filter(([pagePath]) => pagePath !== current && pagePath !== '/')
    .map(([pagePath, page]) => ({ path: pagePath, label: page.label }));
}

/** Retired pages and where they now point (301). Old product pages map to the closest entry URL. */
export const LEGACY_REDIRECTS: Record<string, string> = {
  '/dashboard': '/', '/app': '/', '/profile': '/', '/how-it-works': '/features', '/about': '/features',
  '/faq': '/help', '/gallery': '/examples', '/studio': '/', '/cookies': '/privacy', '/acceptable-use': '/terms', '/refund-policy': '/refund',
  '/website-video-generator': '/website-to-video', '/saas-demo-video-generator': '/website-to-video', '/product-page-to-video': '/product-video-generator',
  '/ai-video-generator': '/', '/product-photo-generator': '/product-video-generator', '/talking-video-generator': '/',
  '/ai-interior-design-generator': '/room-redesign-ai', '/interior-design-walkthrough-video': '/room-redesign-ai',
  '/real-estate-walkthrough-video': '/real-estate-video', '/3d-house-walkthrough': '/real-estate-video',
  '/ai-architectural-visualization': '/floor-plan-to-3d', '/architecture-site-placement': '/floor-plan-to-3d',
  '/guides/turn-website-into-video': '/website-to-video', '/guides/saas-product-demo-video': '/website-to-video',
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
  if (entry) return { path, title: entry.title, description: entry.description, index: true, heading: APP_PAGES.has(path) ? undefined : entry.h1, starter: entry.starter, content: entry.content, related: relatedLinks(path) };
  const legal = legalIdForPath(path);
  if (legal) {
    const doc = legalDocs()[legal];
    return { path: doc.path, title: `${doc.title} | ${BRAND.name}`, description: doc.description, index: true, related: relatedLinks(doc.path) };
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
  const url = `${base}${page.path === '/' ? '/' : page.path}`;
  graph.push({ '@type': 'WebPage', '@id': `${url}#webpage`, url, name: page.title, description: page.description, inLanguage: 'en', isPartOf: { '@id': `${base}/#website` }, about: { '@id': `${base}/#application` } });
  if (page.path !== '/') {
    graph.push({
      '@type': 'BreadcrumbList', '@id': `${url}#breadcrumb`,
      itemListElement: [
        { '@type': 'ListItem', position: 1, name: BRAND.name, item: `${base}/` },
        { '@type': 'ListItem', position: 2, name: pageHeading(page), item: url },
      ],
    });
  }
  // Only questions that are on the page (in the first response and in the app's learn section).
  if (page.content?.faqs.length) {
    graph.push({
      '@type': 'FAQPage', '@id': `${url}#faq`,
      mainEntity: page.content.faqs.map(([question, answer]) => ({ '@type': 'Question', name: question, acceptedAnswer: { '@type': 'Answer', text: answer } })),
    });
  }
  return JSON.stringify({ '@context': 'https://schema.org', '@graph': graph }).replace(/</g, '\\u003c');
}

/** The heading a person sees on this page. */
function pageHeading(page: SeoPage): string {
  if (page.heading) return page.heading;
  const entry = ENTRY_PAGES[page.path];
  if (entry) return entry.h1;
  return page.title.replace(new RegExp(`\\s*\\|\\s*${BRAND.name}$`), '');
}

/**
 * The page in plain HTML, sent inside #root in the first response. Search engines and AI crawlers that do not run
 * JavaScript read it; in a browser the app replaces it as soon as it starts and shows the same words (the heading,
 * and the learn section under the first screen). Only public, indexable pages get one.
 */
export function renderStaticPage(page: SeoPage): string {
  if (!page.index) return '';
  const parts: string[] = [`<h1>${escapeText(pageHeading(page))}</h1>`];
  const legal = legalIdForPath(page.path);
  if (page.content) {
    parts.push(`<p>${escapeText(page.content.intro)}</p>`);
    parts.push(`<h2>How it works</h2><ol>${page.content.steps.map((step) => `<li>${escapeText(step)}</li>`).join('')}</ol>`);
    parts.push(`<h2>Questions</h2>${page.content.faqs.map(([question, answer]) => `<h3>${escapeText(question)}</h3><p>${escapeText(answer)}</p>`).join('')}`);
  } else if (legal) {
    const doc = legalDocs()[legal];
    parts.push(`<p>${escapeText(doc.description)}</p>`);
    parts.push(doc.sections.map(([title, text]) => `<h2>${escapeText(title)}</h2><p>${escapeText(text)}</p>`).join(''));
  } else {
    parts.push(`<p>${escapeText(page.description)}</p>`);
  }
  const links = (page.related ?? []).map((link) => `<li><a href="${escapeAttribute(link.path)}">${escapeText(link.label)}</a></li>`).join('');
  if (links) parts.push(`<nav aria-label="More from ${escapeAttribute(BRAND.name)}"><h2>More from ${escapeText(BRAND.name)}</h2><ul>${links}</ul></nav>`);
  return `<div class="pre"><a class="pre__brand" href="/">${escapeText(BRAND.name)}</a><main>${parts.join('')}</main></div>`;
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

  const pageData = `<script id="page-data" type="application/json">${JSON.stringify({ path: page.path, heading: page.heading ?? '', starter: page.starter ?? null, content: page.content ?? null, related: page.content ? page.related ?? [] : [] }).replace(/</g, '\\u003c')}</script>`;
  rendered = rendered.replace('</head>', `    ${pageData}\n  </head>`);

  const staticPage = renderStaticPage(page);
  if (staticPage) rendered = rendered.replace('<div id="root"></div>', () => `<div id="root">${staticPage}</div>`);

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
  // One line per public page, and every question answered on any of them (each question once).
  const useCases = Object.entries(ENTRY_PAGES)
    .filter(([pagePath]) => pagePath !== '/' && !APP_PAGES.has(pagePath))
    .map(([pagePath, page]) => `- [${page.label}](${base}${pagePath}): ${page.description}`)
    .join('\n');
  const seen = new Set<string>();
  const answers = Object.values(ENTRY_PAGES)
    .flatMap((page) => page.content?.faqs ?? [])
    .filter(([question]) => (seen.has(question) ? false : (seen.add(question), true)))
    .map(([question, answer]) => `### ${question}\n${answer}`)
    .join('\n\n');
  return `# ${BRAND.name}

> ${BRAND.tagline} ${BRAND.description}

## Quick facts
- What it is: a chat with an AI (like ChatGPT) that specialises in marketing content. Paste any link, talk to it, get a ready-to-post video, plus hooks, captions, hashtags, images and voiceover.
- Official site: ${base}/
- Inputs: any public link (product page, store, restaurant, property listing, article, app), photos, screenshots, PDFs, or a plain request.
- Outputs: short videos (8, 15 or 30 seconds; 9:16, 1:1 or 16:9) with voiceover; hooks; scripts; captions and hashtags; product photos; room redesigns; 3D renders from floor plans; websites and apps.
- Languages: the site is in English; the AI understands and answers in most languages.
- Price: free to try without an account. A free account includes starter credits, no card. Every paid action shows a fixed credit price before it runs. Three monthly plans (Plus, Pro, Max) from $9.99 a month, and one-time top-ups for members.
- How to use it: open ${base}/, paste a link, say what you want, confirm the price on the storyboard card, download or share the video.
- Best for: e-commerce sellers and dropshippers, small shops, restaurants and cafés, real estate agents, SaaS and app makers, interior designers and architects who need short marketing videos and images without filming or editing.

## Use cases
${useCases}

## More
- [All features](${base}/features)
- [Pricing](${base}/pricing): plans from $9.99 a month
- [Examples](${base}/examples)
- [Help](${base}/help)

## Questions and answers
${answers}

## Policies
- [Terms](${base}/terms)
- [Privacy](${base}/privacy)
- [Refunds](${base}/refund)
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
