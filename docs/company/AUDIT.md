# Audit (Linklest v2, 29 Nov 2026)

Short map of what exists and what happens to it. Backup: branch `backup/pre-linklest-20261129` at `98ae91b`.

## Urgent fixes (Phase 0, done, on `main` since `aa8ded4`)

| Problem | Fix |
| --- | --- |
| Video used `veo-3.1-*` previews (shut down 22 Oct 2026) → video generation broken | Gemini Omni Flash `gemini-omni-1.1-flash` via the Interactions API; retired IDs are rejected even from env. |
| Voice used `gemini-3.1-flash-tts-preview` (legacy) | `gemini-3.8-flash-tts`. |
| Model IDs spread across 8 files | One map: `src/config/ai-models.ts` (env + admin override). |

## Pages (front end)

| Before | Decision |
| --- | --- |
| ~20 user pages: landing, pricing, dashboard, studio + project, profile, features, how-it-works, examples, guides, 6 landing variants | **Delete.** One page (`/`, `/c/:id`, `/share/:id`) + modals; 301s in `LEGACY_REDIRECTS`. |
| `/terms`, `/privacy`, `/refund-policy` | **Keep** as `/terms`, `/privacy`, `/refund` (server-rendered + modal). |
| `/admin` | **Keep** until the Phase 5 cockpit. |

## API

| Group | Decision |
| --- | --- |
| `routes/linklest.ts` (new): `/api/me`, `/api/chats*`, `/api/chat` (SSE), `/api/share/:id`, `/api/messages/:id/feedback`, `/api/auth/code/*` | New core. |
| `routes/linklest-render.ts` (new): `/api/chat/render*`, `/api/plans`, `/api/link-preview` | New. |
| `jobs.ts`, `capture.ts`, `uploads.ts`, `studio*.ts`, `architecture.ts`, `product-reference.ts` | **Keep** as the render engine behind the chat; Phase 4 turns the studio features into chat tools, then removes the unused routes. |
| `user.ts` (auth, account), `paypal*.ts`, `growth.ts`, `events.ts` | **Keep and refactor** (Phase 4: new pricing, offers). |
| `assistant.ts` (old composer assistant) | **Delete in Phase 4** once nothing calls it (the new UI does not). |
| `admin.ts` | **Keep**, extend in Phase 5 (models, prices, margins). |

## Database

Kept: `users`, `jobs`, `assets`, `credit_transactions`, `payments`, `subscriptions`, `system_settings` and the rest.
Added (`db/linklest.sql`, additive only): `chats`, `chat_messages`, `ai_usage`, `credit_ledger`, `guest_usage`,
`email_login_codes`; `users.credit_units_pending`, `display_name`, `locale`. Migration verifies user count and total
balance are unchanged.

## Gemini calls

| Where | Role → model |
| --- | --- |
| Chat agent (`linklest/agent.ts`) | `chat` gemini-3.8-flash · `pro` gemini-4-argon · `fast` (titles/suggestions) gemini-3.5-flash-lite |
| Storyboard/script planner (`lib/gemini.ts`, `voiceover.ts`) | `planner` gemini-3.8-flash |
| Video scenes (`lib/video-render.ts`) | `video` gemini-omni-1.1-flash |
| Voice (`voiceover.ts`) | `tts` gemini-3.8-flash-tts |
| Images (`imagen.ts`, `studio-image.ts`) | `image` gemini-3.1-flash-image · `imagePro` gemini-3-pro-image |

## Security snapshot

Kept: SSRF allowlist for every fetched URL, HttpOnly session cookie, rate limits on auth/payments, signed asset URLs.
New: owner-scoped chat queries (no IDOR), signed visitor cookie, hashed visitor IPs, page text as untrusted DATA,
model cannot spend credits, attachment magic-byte checks, email codes hashed with 5 attempts. Phase 5: DNS pinning,
full CSP, security tests per section 9.
