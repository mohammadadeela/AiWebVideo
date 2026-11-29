# Brand

## The one place it lives

`artifacts/api-server/src/lib/brand.ts` holds the name, short name, tagline, description, public origin, support
inbox, assistant persona name, logo paths and colours. Everything reads it:

| Where | How |
| --- | --- |
| Web app (every page, nav, footer, legal pages, assistant UI, model names) | `src/lib/brand.ts` re-exports it |
| `index.html` title, meta, Open Graph, JSON-LD, `<noscript>` | `%BRAND_NAME%`, `%SITE_URL%`, `%BRAND_DESCRIPTION%` filled by the `brandHtml()` Vite plugin |
| `site.webmanifest`, `llms.txt`, `ai.txt`, `sitemap.xml`, `robots.txt` | Written by `scripts/sync-public-seo.mjs` on every build |
| Server-rendered SEO copy and structured data | `lib/seo.ts` |
| Emails (header, footer, links, button colour) | `lib/mailer.ts` |
| PayPal checkout name and order descriptions | `routes/paypal*.ts` |
| Assistant and studio prompts | `lib/assistant.ts`, `lib/studio-direction.ts` |
| Page reader user agent seen by site owners | `lib/capture.ts` |

`test/brand-name.test.ts` fails the build if the repository name appears anywhere people can see it, or if the old
domain or inbox is written outside the brand file.

### Renaming the product

1. Edit `name`, `shortName`, `aiPersonaName` (and `tagline`/`description` if needed) in `brand.ts`.
2. Replace `public/logo.svg`, `favicon.svg` and the PNG icons (same file names) if the mark changes.
3. Push. The build regenerates the manifest and AI files; the tests check nothing was missed.

### Moving to a new domain or inbox

Change `siteUrl` or `supportEmail` in `brand.ts`, set `NEXT_PUBLIC_APP_URL` on the server, point the new domain at
the server, and 301-redirect the old domain page for page (Nginx `return 301 https://NEW$request_uri;`).

## Review of the current name and logo (Team 3 + Review Board)

**Name: Linkreel — 8/10. Keep.**

| Criterion | Score | Note |
| --- | ---: | --- |
| Short | 9 | 8 letters, 2 syllables |
| Says what it does | 9 | "link" + "reel" (short video) — the whole product in one word |
| Easy in English | 9 | One obvious spelling and pronunciation |
| Easy in Arabic | 7 | لينك ريل — both halves are familiar loanwords to Arabic social-media users; no bad meaning found |
| Works as a verb | 8 | "Linkreel it" reads naturally |
| Distinct / trademark | 6 | Generic compound; similar names exist for link-in-bio and video tools. A trademark search is needed before paying for marketing |
| Domain | ? | `linkreel.com` is very likely taken; `.ai`, `.app`, `getlinkreel.com`, `linkreel.video` must be checked by the owner |

Because the score is ≥ 8 the name stays, as the rules require. Domain and trademark checks are owner tasks
(DECISIONS_FOR_OWNER.md, decision 1). Shortlist **only if** the domain or trademark check fails: Reelink,
Linkcut, Pastereel, Clipwise, Vidlink.

**Logo: 8/10. Keep.** Blue rounded tile, a white half-link opening into a yellow play triangle: the link becoming a
video, readable at 16 px because it is two bold shapes. Done in the overhaul: the interface accent now uses the tile blue `#3D6BF0` (it was `#2563eb`), monochrome and colour
marks were added (`public/brand/logo-color.svg`, `logo-mono-black.svg`, `logo-mono-white.svg`), and the share image
(`public/og-image.png`) was redrawn on the light theme (template: `docs/company/brand/og-image.html`). Still to do: a
wordmark SVG and a share image generated per page. Contrast checked: white on `#3D6BF0` is 4.61:1 and `#3D6BF0` on white
is the same 4.61:1, both above the 4.5:1 AA minimum; the dim grey text `#74747e` is 4.62:1, at the limit, so it must not get lighter.

## Visual identity in use

Light by default (near-white paper, deep ink, one blue accent, yellow only in the mark), optional dark mode in the
footer, Geist for Latin text, rounded cards and pill inputs, short motion with `prefers-reduced-motion` respected.
Arabic type (IBM Plex Sans Arabic) arrives with the Arabic interface (roadmap).

## Internal names kept on purpose (never shown to people)

| Name | Where | Why it stays |
| --- | --- | --- |
| `aiwebvideo_session` cookie, `aiwebvideo_*` / `aiwebvideo:*` storage keys and browser events | client, `app.ts` | Renaming signs everyone out and loses saved drafts |
| `#aiwebvideo-card-*` ids, `data-aiwebvideo-*` attributes, `x-aiwebvideo-asset` | checkout, page reader, editor | Internal DOM hooks |
| Database `aiwebvideo`, PM2 app `aiwebvideo-web`, `/var/www/aiwebvideo`, `/var/lib/aiwebvideo`, R2 prefix `aiwebvideo` | server | Moving them is an infrastructure migration with no customer benefit |
| PayPal catalog product "AiWebVideo Production Credits" and plan names "AiWebVideo <Plan> Monthly" | `routes/paypal.ts` constants | PayPal finds the existing plans by these names; renaming creates new plans and breaks renewals of current subscribers. Migration: create new plans under the brand name, move new subscriptions to them, keep the old ones until the last subscriber leaves |
| `AIWEBVIDEO STUDIO DIRECTION` marker | `studio-direction.ts` | Splits stored briefs; old jobs contain it |
| Repository name `AiWebVideo`, package `@workspace/aiwebvideo` | GitHub, pnpm | The repository is not the product |
