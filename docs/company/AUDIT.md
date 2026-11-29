# Phase 0 audit

State audited: `main` at `c0d60c8` (19 Nov 2026), before the November 2026 overhaul. A copy of that exact state
is kept on the branch `backup/pre-overhaul-20261129` (git tags cannot be pushed from the overhaul environment;
the branch serves the same purpose and is never modified).

Method: read the code, ran an import-graph scan for unreachable files, grepped every user-facing string for the
repository name, recomputed unit economics from the price and model catalogs, and ran the test suite (CI:
typecheck, 80+ test files, production build). What could not be done from the overhaul environment is stated
at the end; it limits some scores.

## Scores (1–10, before the overhaul)

| Area | Score | Evidence |
| --- | ---: | --- |
| Product focus (link → video) | 6 | One composer, link detection, free link reading before sign-up. But seven creation modes (website, product, prompt, talking, interior, architecture, CAD) compete for the same first screen, and the landing page explains features instead of showing results. |
| Brand consistency | 5 | Name "Linkreel" and a link-into-play mark exist, but "AiWebVideo" was still user-visible: footer ("formerly AiWebVideo"), structured data `alternateName`, `llms.txt`, assistant/studio prompts, PayPal checkout brand name and order descriptions, download file names, studio project titles, the saved marketing heading in the database. The brand was hard-coded in ~250 places across client and server. |
| Visual design / theme | 7 | Light default with one accent and optional dark mode, Geist type, calm layout. Token naming is confusing (`text-white` means "ink"), the accent in CSS (`#2563eb`) differs from the logo tile (`#3D6BF0`), fonts load from Google instead of being self-hosted. |
| Conversational AI | 6 | Real assistant (`/api/assistant/chat`): structured plan, clamped values, rate limits, never spends credits. Not streamed: the "thinking" lines are animated in the browser after one JSON answer, and the assistant does not read the pasted page before answering. |
| Core pipeline (capture → storyboard → render) | 8 | Mature: multi-stage product extraction, Playwright capture with per-request SSRF checks, Veo/Imagen generation with retries, partial delivery, brand ending with the site's real logo. |
| Credits and money safety | 8 | Reservation before paid work (`reserveGenerationCredits` with row lock), idempotent grants (`credit_grants`), refund/reversal clawback in a database trigger, checkout fee grossed up so PayPal fees never eat the price. Balance is a cached column plus a journal (`credit_transactions`), not a pure ledger; admin bootstrap sets 999 999 credits without a journal row. |
| Pricing and unit economics | 5 | Packs and plans are margin-checked against Veo costs, but: the free grant (25 credits) cannot make any video (cheapest is 40); the $4.99 pack (70) cannot make the default video (80); the welcome offer lasts 5 minutes; worst-case gross margin is below the 70 % target on plans (Graphic 2 at 2K costs $0.101 per credit sold at $0.249 → 59 %). See UNIT_ECONOMICS.md. |
| Payments | 7 | PayPal orders, embedded card fields, saved cards, managed subscriptions, signed webhooks, idempotent events. Only one provider; a Merchant-of-Record option is not wired (owner decision, Palestine payout constraints). |
| Security | 7 | HttpOnly sessions with versioning, origin check on cookie-authenticated writes, Firebase verification, per-route rate limits, SSRF validation on every hop, signed private asset URLs, admin router behind `requireAdmin`, audit log. Gaps: SSRF used a denylist of ranges (NAT64/6to4/Teredo not covered) and allowed any port; DNS-rebinding window between check and fetch; no CSP; in-memory rate limits reset on restart. |
| Admin console | 7 | Overview, reports, homepage media, users, productions, system settings, activity log, link checker, role control. Prices, free credits and model costs are not editable without a deploy. |
| SEO / GEO | 8 | Server-rendered copy per public page, unique titles, JSON-LD (WebSite, Organization, SoftwareApplication, FAQPage, BreadcrumbList), sitemap, robots naming answer-engine crawlers, `llms.txt`, IndexNow. Missing: hreflang/Arabic pages, `/for/[industry]` and `/convert/[source]` programmatic pages, gallery pages with `VideoObject`. |
| Legal | 4 | Privacy and Terms only. No refund policy, acceptable-use policy, cookie policy or copyright notice process. |
| Accessibility | 6 | Reduced-motion handling, focus rings, ARIA live text in the assistant thread, 44 px targets on phones in the composer. Not audited with a screen reader or contrast tool. |
| Localization (Arabic) | 2 | No i18n framework, no RTL layout, English only. The assistant replies in the user's language; the interface does not. |
| Analytics | 1 | No product analytics or funnel events at all. Admin shows business totals from the database. |
| Lifecycle email | 4 | Verification, password reset, welcome, receipts, subscription started/renewed/cancelled/failed, refund notices. No "video ready", "credits low", nudge or win-back emails. |
| Code health | 5 | Strong test culture (contract tests for prices, credits, SEO). But 63 unreachable files (52 unused UI primitives, three unrouted Studio pages of ~2 400 lines, a duplicate 404 page, the unused watermark and partial-Veo modules), a 3 455-line `ChatWidgetBase.tsx`, and stale design docs describing the abandoned space theme. |
| Deploy / ops | 6 | One-command `deploy.sh` with environment and database-target safety checks, PM2, health check. No rollback switch, no uptime monitoring or error tracking configured, no documented backup restore. |
| Growth loops | 3 | No referral, no share pages, no watermark on free output (the watermark module existed but was never called), empty public gallery until the owner uploads examples. |

## Brand check

- Current brand found in the new frontend: **Linkreel**, tagline "Paste a link. Get a video.", mark = blue rounded
  tile with a link half-loop turning into a yellow play triangle (`public/logo.svg`, `public/favicon.svg`,
  PNG icons 16/32/180/192/512, `og-image.png`). Defined in `src/lib/brand.ts` (client only).
- User-facing "AiWebVideo" occurrences at `c0d60c8` (all removed by the overhaul unless noted):
  `Footer.tsx` copyright line; `index.html` JSON-LD `alternateName` and `<noscript>`; `useSeo.ts` `alternateName`;
  `seo.ts` home eyebrow, FAQ answer, JSON-LD and `llms.txt`/`ai.txt` ("formerly", "Former name");
  `studio-direction.ts` ("You are AiWebVideo's senior …", sent to the model); `capture.ts` user agent seen by site
  owners; `watermark.ts` default text (module unused); `paypal.ts` checkout `brand_name`, order and plan
  descriptions; `paypal-card*.ts` order descriptions; `studio.ts` default project title and revision label;
  `schema.sql` seeded marketing heading "Made with AiWebVideo" (also already stored in production databases);
  `ResultGrid.tsx` download file name `aiwebvideo-video-1`.
- Kept, because they are not visible to people or because renaming breaks something (listed in BRAND.md):
  storage/cookie keys, DOM ids, PM2/database/folder names, PayPal catalog lookup names.
- Still visible and only changeable by the owner: the domain `aiwebvideo.com` and the inbox
  `aiwebvideo0@gmail.com`. Both now live only in `artifacts/api-server/src/lib/brand.ts`.

## Stack

| Layer | What it is |
| --- | --- |
| Hosting | Hostinger KVM **VPS** (Ubuntu), Nginx → one Node 20 process on port 3001 under PM2 (`aiwebvideo-web`), `deploy.sh` |
| Frontend | Vite 7, React 19, wouter router, Tailwind CSS 4, Radix primitives, lucide icons, Firebase Auth client |
| Backend | Express 5 (TypeScript, bundled with esbuild), raw SQL via `pg`, zod validation, pino logs |
| Database | PostgreSQL, additive SQL migrations in `artifacts/api-server/db/*.sql`, applied by `db/migrate.mjs` |
| AI | Google Gemini (assistant, storyboard, text), Veo 3.1 lite/fast/standard (video), Gemini image models (images), Gemini TTS (narration) |
| Media | Playwright Chromium (site capture), FFmpeg (mastering, posters, brand ending), Cloudflare R2 (storage) with local fallback |
| Payments | PayPal Orders, Card Fields, Vault (saved cards), Subscriptions, webhooks |
| Email | SMTP via nodemailer |
| Maps | Google Maps/Street View (optional key), Mapillary (optional token) |
| CI | GitHub Actions: typecheck, tests, production build |

## Routes (client)

Keep: `/`, `/dashboard` (workspace), `/pricing`, `/profile`, `/admin/*`, `/studio`, `/studio/project/:id`, all 17
feature and use-case pages, 6 guides, `/examples`, `/features`, `/how-it-works`, `/about`, `/faq`, `/privacy`,
`/terms`. Added: `/refund-policy`, `/acceptable-use`, `/cookies`. Deleted (never routed): `StudioPage`,
`StudioWorkspacePage`, `StudioEditorPage`, `pages/not-found.tsx`.

## API endpoints

All under `/api`. Auth = `requireAuth` (signed-in), `tryAuth` (optional), admin = `requireAdmin` on the whole router.

| Group | Endpoints | Notes |
| --- | --- | --- |
| Health | `GET /health` | Unmounted duplicate `/healthz` router deleted |
| Auth & user | `/auth/*`, `/user/*`: login, register (code), resend, forgot/reset, change password, Firebase exchange, logout, me, jobs, usage | Rate limited per IP and per account. `POST /user/topup` is a legacy stub that answers 400 |
| Capture | `POST /capture` (tryAuth) | Free website reading for visitors |
| Assistant | `GET /assistant/status`, `POST /assistant/chat` (tryAuth) | 10/10 min and 40/day per visitor IP, 40/10 min per account |
| Product reference | `POST /product-reference/extract` | 30/10 min per IP, 6 concurrent |
| Architecture | `POST /architecture/location`, `GET /street-view`, `/street-view/image`, `/photos` | Own rate limits; API keys stay server-side |
| Uploads | `POST /uploads`, `/uploads/drawing-preview`, `/uploads/:jobId/add` | Size/type limits, rate limited |
| Jobs | get, claim, patch, workflow, delete, cancel, messages, reuse, preflight, storyboard, quote, render | Ownership checked; render reserves credits atomically |
| Studio editor | projects CRUD, media, history, AI plan/apply, operations, exports | Owner-scoped queries |
| Payments | `/paypal/*`, `/paypal-card/*` (orders, capture, return, methods, subscriptions, webhook) | Webhook signature verified, events idempotent |
| Growth | `GET /growth/welcome` | Grants starter credits once, welcome offer window |
| Admin | overview, reports, marketing upload/optimize/save, link-check, users list/detail/patch, jobs list/patch, settings, audit | Every change written to `admin_audit_log` |
| Assets | `GET /assets/:jobId/:file` | Signed, expiring URLs for private files; marketing files public |

## External providers and cost per call

From `generation-models.ts` and `costs.ts` (list prices the code assumes):

| Provider call | Cost |
| --- | --- |
| Veo 3.1 lite (Cinema 1) | $0.08 per second |
| Veo 3.1 fast (Cinema 2) | $0.12/s at 1080p, $0.30/s at 4K |
| Veo 3.1 standard (Cinema Pro) | $0.40/s at 1080p, $0.60/s at 4K |
| Gemini Flash Lite image (Graphic 1 / Space 1) | $0.0336 per image |
| Gemini Flash image (Graphic 2 / Space 2) | $0.101 (2K), $0.151 (4K) per image |
| Gemini Pro image (Graphic Pro / Space Pro) | $0.24 per image |
| Gemini text (assistant, storyboard) | $0.50 / $3.00 per million input/output tokens |
| Gemini TTS | ≈ $0.0005 per second of audio |
| PayPal | ≈ 3.5–5 % + fixed fee, passed to the buyer as a checkout fee |

## Database

Tables: users, pending_verifications, pending_password_resets, password_history, jobs, job_messages, assets,
subscriptions, credit_transactions, credit_grants, paypal_events, payments, system_settings,
generation_cost_events, admin_audit_log, billing_notifications, studio_* (projects, assets, revisions, exports,
ai_operations, events), paypal_saved_payment_methods, paypal_managed_subscription_* (intents, returns, renewals).

- Indexes exist on every foreign key used in queries and on history/report orderings.
- Credits: cached `users.credits_balance` + journal `credit_transactions` + idempotency `credit_grants`. Every code
  path that changes the balance writes a journal row in the same transaction, except the admin bootstrap.
- PII: email, password hash (bcrypt), PayPal payer id, saved-card brand/last-4/expiry (no card numbers).
- Missing compared with the target model: referrals, promo codes, brand kits, analytics events, email events.

## Security findings

| Finding | Severity | Status |
| --- | --- | --- |
| SSRF denylist missed NAT64 (64:ff9b::/96), 6to4, Teredo and any future special range; any port allowed | Medium | Fixed: public-unicast allowlist, IPv4-mapped handled, web ports only, tests |
| DNS rebinding between the address check and the fetch | Medium | Documented; closed at the network layer by the firewall rule in DEPLOY_AR.md |
| No Content-Security-Policy | Low | Baseline enforced (`frame-ancestors 'none'; base-uri 'self'; object-src 'none'`); full allowlist needs a browser pass |
| Rate limits are in memory | Low | Acceptable with one PM2 process; must move to the database or Redis before running more than one |
| Secrets in the repository | None found | Scanned for Google, OpenAI, AWS, GitHub and private-key patterns; `.env.example` has placeholders only |
| Admin bootstrap grants 999 999 credits without a journal row | Low | Admin only; listed for the ledger work |

## Performance

- Route-level code splitting already in place (every page is `lazy`).
- Unused UI primitives were never bundled (tree-shaken), so deleting them changes repository size, not bundle size.
- Fonts come from Google Fonts (third-party request on first paint); self-hosting is on the roadmap.
- Core Web Vitals and Lighthouse were not measured (see limits).

## What could not be checked from the overhaul environment

The overhaul ran in a sandbox without package installs or a way to download the CI build. Typecheck, tests and the
production build ran on every push in GitHub Actions, and pure-logic tests also ran locally, but the site itself
was **not opened in a browser**: no screenshots at 375/768/1440 px, no Lighthouse, no screen-reader pass, no live
payment, sign-in or generation. Visual and live-flow scores above therefore come from reading the code.
