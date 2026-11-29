/**
 * THE ONE PLACE THE PRODUCT'S PUBLIC IDENTITY LIVES.
 *
 * Every page, email, meta tag, structured-data block, manifest, legal page, payment description and the
 * assistant's persona read from this object, on the server and in the browser (the web app re-exports it from
 * `artifacts/aiwebvideo/src/lib/brand.ts`). Renaming the product is a change to this file only.
 *
 * "AiWebVideo" is the name of the code repository, not of the product, and must never be shown to people.
 * Internal identifiers that keep the old name on purpose (cookie and storage keys, database names, PayPal
 * catalog lookup keys, the PM2 process name) are not part of the brand and are listed in
 * docs/company/BRAND.md with the reason each one stays.
 *
 * `siteUrl` and `supportEmail` still point at the old domain and inbox because those are the ones that
 * exist today. They change here, in one line each, once the owner has bought the new domain and created the
 * new inbox (docs/company/DECISIONS_FOR_OWNER.md, decisions 1 and 2).
 */
export const BRAND = {
  name: 'Linkreel',
  shortName: 'Linkreel',
  tagline: 'Paste a link. Get a video.',
  description:
    'Linkreel turns a website link, a product page, a map location or a few photos into finished videos and images. Paste a link, say what you want, and download the result.',
  /** Public origin, no trailing slash. NEXT_PUBLIC_APP_URL overrides it on the server at run time. */
  siteUrl: 'https://aiwebvideo.com',
  supportEmail: 'aiwebvideo0@gmail.com',
  /** The name the assistant introduces itself with. */
  aiPersonaName: 'Linkreel',
  logo: {
    mark: '/logo.svg',
    favicon: '/favicon.svg',
    icon192: '/icon-192.png',
    icon512: '/icon-512.png',
    appleTouchIcon: '/apple-touch-icon.png',
    ogImage: '/og-image.png',
  },
  colors: {
    /** The logo tile and the one accent used for links, focus and the primary action. */
    accent: '#3D6BF0',
    /** The play triangle in the mark; small highlights only. */
    highlight: '#FFC857',
    ink: '#0D0D0D',
    paper: '#FFFFFF',
  },
} as const;

export type Brand = typeof BRAND;

/** "Linkreel Cinema 2" → "Cinema 2": model names are stored with the brand in front and shown without it. */
export function withoutBrandPrefix(name: string): string {
  const prefix = `${BRAND.name} `;
  return name.startsWith(prefix) ? name.slice(prefix.length) : name;
}
