# Kill list (Linklest v2)

Everything removed or merged, with the reason. Git keeps all of it (`backup/pre-linklest-20261129`).

## Pages → one page

| Removed | Now | Why |
| --- | --- | --- |
| `/pricing`, `/plans`, `/credits`, `/billing` | Upgrade modal (301 → `/`) | No pricing page (section 7.6). |
| `/dashboard`, `/projects`, `/studio`, `/studio/*`, `/create`, `/new` | Chat history in the sidebar (301 → `/`) | Projects are chats. |
| `/profile`, `/account`, `/settings` | Settings modal | One page. |
| `/features`, `/how-it-works`, `/examples`, `/gallery`, `/about`, `/blog`, `/guides/*` | The empty state + SEO entry URLs | Marketing pages users never needed to use the product. |
| `/website-video-generator`, `/ai-interior-design-generator`, other old landing URLs | Matching SEO entry URL | Keeps search ranking via 301. |
| `/refund-policy` | `/refund` | One legal URL per policy. |

## Front end

- The old router `App.tsx`, `app.css`, `finished-chat-compact.css`, `generation-canvas-overrides.css` (duplicate overrides).
- All landing, chat, billing, account, dashboard and system components; most of `src/lib/*` (studio state, recent files,
  sliders, site targets, prompt drafts, purchase options). Kept only what the internal admin imports.
- Old logos (`logo.svg`, `brand/logo-*.svg`) → new Linklest mark, icon and wordmark.
- Emoji icons in the UI → own SVG icons (`src/app/icons.tsx`).

## Back end

- `veo-base.ts` / `veo-premium.ts` / `veo.ts` → `video-base.ts` / `video-render.ts` / `video.ts` on Gemini Omni Flash.
  Every `veo-*` and `imagen-*` model ID is rejected by `isRetiredModel`.
- Legacy TTS preview model → `gemini-3.8-flash-tts`.
- Server-side rendering of the old marketing pages and examples in `app.ts` → `renderSeoDocument` for entry URLs.

## Offers and pricing

- The five-minute 20% first-purchase discount with a countdown (`OFFER.welcomeOfferMinutes = 0`) → first-purchase
  bonus with no deadline. Reason: no pressure timers (section 7.4).
- Showing a price without the payment fee and adding the fee at PayPal → the modal shows the real total.
- The "Room photo → redesign" example chip, until the room tool is back as a chat tool (Phase 4): an example must work.

## Tests

Removed with the UI they checked: creative-ideas, landing-features-nav, link-phone-generate-contract,
purchase-signin-contract, capture-and-previews, one-box-composer, prompt-draft-contract, purchase-options,
site-target-ui, card-fields-mount-contract, checkout-redesign-contract, checkout-ui-contract,
finish-scroll-street-drag-contract, live-generation-ux-contract, restored-workspace-features, site-content-cleanup,
stop-production-dialog-contract, website-photos-source, slider-drag-contract, composer-toolbar-contract, seo,
seo-search-architecture, gemini-video-config. Replaced by `linklest-core.test.ts`, `linklest-web.test.ts` and
`ai-models.test.ts`.

## Still to remove (needs a package install, done in CI-only commits later)

Dependencies only the old UI used (to verify one by one against the admin): `wouter`, `framer-motion`, parts of
`@radix-ui/*`. The lockfile is frozen in this workspace, so they stay until a commit can regenerate it.
