/**
 * THE ONE PLACE THE PRODUCT'S PUBLIC IDENTITY LIVES.
 *
 * Every page, email, meta tag, structured-data block, manifest, legal text, payment description and the AI's
 * system prompt read from this object, on the server and in the browser (the web app re-exports it from
 * `artifacts/aiwebvideo/src/lib/brand.ts`). Renaming the product is a change to this file only.
 *
 * "AiWebVideo" is the name of the code repository, not of the product, and must never be shown to people.
 * Internal identifiers that keep the old name on purpose (cookie and storage keys, database name, PayPal
 * catalog lookup keys, the PM2 process name, server folders) are not part of the brand.
 *
 * `siteUrl` and `supportEmail` are the ones that exist today. NEXT_PUBLIC_APP_URL and SUPPORT_EMAIL override them
 * at run time, so moving to linklest.com is a server setting, not a code change (DECISIONS_FOR_OWNER.md).
 */
export const BRAND = {
  name: 'Linklest',
  shortName: 'Linklest',
  /** The AI's own name inside the chat (one name, like "ChatGPT"). */
  aiName: 'Linklest',
  /** Kept for older imports; same as aiName. */
  aiPersonaName: 'Linklest',
  tagline: 'Paste a link. Get a video.',
  description:
    'Linklest is an AI you talk to: paste any link and get a ready-to-post video, plus images, voiceover and ad copy, in one chat.',
  /** Public origin, no trailing slash. NEXT_PUBLIC_APP_URL overrides it on the server at run time. */
  siteUrl: 'https://aiwebvideo.com',
  supportEmail: 'aiwebvideo0@gmail.com',
  logo: {
    mark: '/brand/mark.svg',
    icon: '/brand/icon.svg',
    favicon: '/favicon.svg',
    icon192: '/icon-192.png',
    icon512: '/icon-512.png',
    appleTouchIcon: '/apple-touch-icon.png',
    ogImage: '/og-image.png',
  },
  colors: {
    /** The signature colour (Linklest lime): the mark, the main action, brand moments. Always with ink on it. */
    accent: '#C6F23A',
    /** The brand colour where text sits on white (AA contrast), e.g. links in emails. */
    accentText: '#4A6600',
    /** Text on lime. */
    accentInk: '#0D0D0D',
    ink: '#0D0D0D',
    /** The page colour: one light theme (browser bars, app manifest). */
    paper: '#FFFFFF',
  },
} as const;

export type Brand = typeof BRAND;

/** "Linklest Cinema 2" → "Cinema 2": model names are stored with the brand in front and shown without it. */
export function withoutBrandPrefix(name: string): string {
  const prefix = `${BRAND.name} `;
  return name.startsWith(prefix) ? name.slice(prefix.length) : name;
}

/** The public origin in force right now (server: env override; browser: the build-time value). */
export function publicSiteUrl(env: Record<string, string | undefined> = typeof process !== 'undefined' ? process.env : {}): string {
  return (env.NEXT_PUBLIC_APP_URL || BRAND.siteUrl).replace(/\/$/, '');
}

export function publicSupportEmail(env: Record<string, string | undefined> = typeof process !== 'undefined' ? process.env : {}): string {
  const configured = env.SUPPORT_EMAIL?.trim();
  return configured && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(configured) ? configured : BRAND.supportEmail;
}
