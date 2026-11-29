/**
 * Links: finding them in what people type, guessing what kind of page they are, and the ideas Linklest offers for
 * each kind. Shared by the server (price of a message) and the web app (link chip and idea chips), so both agree.
 * Pure functions only: no imports, safe in the browser.
 */

export type LinkKind = 'product' | 'property' | 'food' | 'article' | 'video' | 'app' | 'site';

export type LinkIdea =
  | 'tiktok_ad' | 'ugc_review' | 'reel' | 'square_ad' | 'property_tour' | 'menu_reel' | 'offer_ad'
  | 'explainer' | 'short_teaser' | 'promo_video' | 'hooks' | 'product_photo';

const LINK = /(?:https?:\/\/)?(?:[a-z0-9-]+\.)+[a-z]{2,}(?::\d{2,5})?(?:\/[^\s<>"'`)\]]*)?/i;
const LINK_ALL = new RegExp(LINK.source, 'gi');
const EMAIL_BEFORE = /[^\s@]+@$/;

function clean(match: string): string | null {
  const trimmed = match.replace(/[.,;:!?)\]'"»]+$/, '');
  const full = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  try {
    const url = new URL(full);
    if (!/\.[a-z]{2,}$/i.test(url.hostname)) return null;
    // "file.txt" or "v1.2" are not links; a bare host needs a known-looking ending or a path.
    if (!/^https?:\/\//i.test(trimmed) && !trimmed.includes('/') && !/\.(com|net|org|io|ai|co|app|shop|store|me|info|biz|site|online|tv|video|dev|sa|ae|ps|jo|eg|qa|kw|bh|om|ma|tn|dz|iq|lb|sy|ly|sd|ye|uk|de|fr|es|it|tr|in|us|ca|au)$/i.test(url.hostname)) return null;
    return full;
  } catch {
    return null;
  }
}

/** The first link in a text, normalised to https://… (or null). E-mail addresses are not links. */
export function findLink(text: string): string | null {
  return findLinks(text)[0] ?? null;
}

/** Up to `max` distinct links in a text. */
export function findLinks(text: string, max = 3): string[] {
  const found: string[] = [];
  for (const match of text.matchAll(LINK_ALL)) {
    if (EMAIL_BEFORE.test(text.slice(0, match.index ?? 0))) continue;
    const url = clean(match[0]);
    if (url && !found.includes(url)) found.push(url);
    if (found.length >= max) break;
  }
  return found;
}

/** The text with one link taken out (as it was typed: with or without https://), for "idea" chips and the ✕. */
export function withoutLink(text: string, url: string): string {
  const bare = url.replace(/^https?:\/\//i, '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return text.replace(new RegExp(`(?:https?:\\/\\/)?${bare}`, 'i'), '').replace(/[ \t]{2,}/g, ' ').trim();
}

/** What kind of page a link probably is, from its address (and from what the reader found, when known). */
export function linkKind(url: string, hint: { kind?: string; price?: string } = {}): LinkKind {
  let host = '';
  let pathname = '';
  try {
    const parsed = new URL(/^https?:\/\//i.test(url) ? url : `https://${url}`);
    host = parsed.hostname.replace(/^www\./, '').toLowerCase();
    pathname = parsed.pathname.toLowerCase();
  } catch {
    return 'site';
  }
  if (/(^|\.)(youtube\.com|youtu\.be|vimeo\.com|tiktok\.com)$/.test(host)) return 'video';
  if (/(zillow|realtor|redfin|rightmove|zoopla|idealista|bayut|propertyfinder|dubizzle|aqar|airbnb|booking)\./.test(host)
    || /\/(property|properties|listing|listings|homedetails|rent|for-sale|apartment|villa)s?(\/|$)/.test(pathname)) return 'property';
  if (/(ubereats|doordash|deliveroo|talabat|hungerstation|jahez|careem|opentable|yelp|tripadvisor)\./.test(host)
    || /(restaurant|cafe|coffee|bakery|pizza|burger|grill|kitchen|menu)/.test(host + pathname)) return 'food';
  if (hint.kind === 'product' || hint.price
    || /(amazon|ebay|etsy|aliexpress|shopify|noon|namshi|temu|shein|walmart|target|ikea)\./.test(host)
    || /\/(products?|p|dp|item|items|shop|store)\//.test(pathname)) return 'product';
  if (/(apps\.apple\.com|play\.google\.com|producthunt\.com)$/.test(host)) return 'app';
  if (/(medium\.com|substack\.com|wikipedia\.org|blogspot\.com|wordpress\.com|news|blog)/.test(host)
    || /\/(blog|news|article|articles|post|posts|story|wiki)\//.test(pathname)) return 'article';
  return 'site';
}

/** The ideas shown under a pasted link: the best one first, four at most. */
export const LINK_IDEAS: Record<LinkKind, LinkIdea[]> = {
  product: ['tiktok_ad', 'product_photo', 'ugc_review', 'hooks'],
  property: ['property_tour', 'reel', 'square_ad', 'hooks'],
  food: ['menu_reel', 'offer_ad', 'tiktok_ad', 'hooks'],
  article: ['explainer', 'short_teaser', 'reel', 'hooks'],
  video: ['short_teaser', 'hooks', 'explainer', 'reel'],
  app: ['promo_video', 'tiktok_ad', 'explainer', 'hooks'],
  site: ['promo_video', 'tiktok_ad', 'reel', 'hooks'],
};

export function ideasFor(url: string, hint: { kind?: string; price?: string } = {}): LinkIdea[] {
  return LINK_IDEAS[linkKind(url, hint)];
}
