# UX spec (Linklest one page)

Status: **Live** = in the Phase 2 build · **P3/P4/P5** = phase that ships it. Events are sent to `/api/events`
(wired in P4 with the A/B flags). Every label is in `src/app/i18n.ts` (EN + AR); every icon is an own SVG.

Shared states for every button: default · hover (surface tint) · focus (2 px accent ring, `:focus-visible`) · pressed
(scale .98) · disabled (40% ink, no pointer) · loading (spinner replaces icon, label kept for screen readers).
Touch targets ≥ 44 px on mobile. Errors: one short sentence + one action, as a toast or inline card.

## Composer

| Element | On click / input | Keyboard | Screen reader | Mobile | Error | Event | Money | Status |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Text box | Auto-grows to 8 lines; max 8000 chars | Enter sends, Shift+Enter new line, `/` focuses | "Paste a link or ask anything" | Fixed above the keyboard | Over limit: input stops | — | — | Live |
| Link chip | Appears when a link is typed/pasted: favicon, title, ✕ removes it | Tab to ✕ | "Link: {title}" | Same | Unreadable page: chip shows the host only | `link_detected` | — | Live |
| Attach | Opens file picker: images (resized to 1600 px), PDF, ≤ 4 files | Enter/Space | "Attach" | Opens camera/gallery | Wrong type/too big: toast | `attach` | — | Live |
| Drag & drop / paste image | Same as Attach | — | — | — | Same | `attach` | — | Live |
| Mic | Starts speech-to-text in the chat language; tap again stops | Enter/Space | "Voice input" / "Stop voice input" | Same | No permission: toast | `mic` | — | Live (browser STT; Gemini Transcribe P4) |
| Model picker | Menu: **Linklest Fast** (1 credit) · **Linklest Pro** (4 credits), price per message on each | Arrows, Enter, Esc | "Model: Linklest Fast" | Bottom sheet | Pro while signed out → sign-up modal | `mode_change` | Pro needs an account | Live |
| Send | Sends; becomes **Stop** while streaming | Enter | "Send" | Same | Offline: banner, button disabled | `message_sent` | Free limit / no credits → inline card | Live |
| Stop | Stops the stream; keeps what arrived; charge stays only if text arrived | Esc | "Stop" | Same | — | `stop` | — | Live |

## Messages

| Element | Behaviour | Status |
| --- | --- | --- |
| Thinking block | "Thinking…" with the moving logo while the model thinks; then "Thought for N s", collapsed; click expands the thought summaries | Live |
| Status steps | Live lines for tool work ("Reading allbirds.com", "Writing hooks"), check mark when done | Live |
| Answer | Streams token by token with a soft cursor; safe markdown (links only http/https) | Live |
| Copy | Copies the answer text; icon turns to a check for 1.5 s | Live |
| Regenerate | Last answer only; re-runs at the same price (shown in the tooltip) | Live |
| 👍 / 👎 | Toggle; 👎 asks for an optional one-line reason; saved for admin | Live |
| Suggestion chips | 2–3 next steps from the model ("Make it 15 s", "Arabic voiceover"); click sends it | Live |
| Edit my message | Pencil on hover → edit in place → resend (branches from there) | P3 |
| Continue | Shown when a stream was cut by the network | P3 |
| Share | In the chat menu (sidebar), makes a read-only `/share/:id` link | Live |

## Cards

| Card | Behaviour | Money | Status |
| --- | --- | --- | --- |
| Link | Photo, title, price, host; click opens the page in a new tab | — | Live |
| Hooks | 3–5 hooks with their angle; best one marked; click sends "Use hook N" | — | Live |
| Script | Scenes with voice lines; copy | — | Live |
| Storyboard | Length, format, voice, scenes (visual text editable); one primary button **Create · N credits** | Signed out → sign-up modal; not enough credits → upgrade card, work kept | Live |
| Rendering | Progress bar + stage (Reading · Planning · Rendering · Finishing); survives reloads | Failed → credits returned automatically, one-line notice | Live |
| Video | Player, Download, Share | Free download with watermark → "Get Pro" (P4) | Live (watermark P4) |
| Drag to reorder scenes, resize 9:16/1:1/16:9, variations, image grid, voice player | — | — | P4 |
| Canvas panel (large view on the right / full-screen sheet on mobile) | Opens from a video/storyboard for edits and versions | — | P4 |
| Notice | Sign-up (visitor limit) · Upgrade (out of credits) · Error; one recommended button + "Not now" | The 3 money moments | Live (watermark moment P4) |

## Sidebar

| Element | Behaviour | Keyboard | Status |
| --- | --- | --- | --- |
| Logo | Goes to a new empty chat | — | Live |
| New chat | Empty chat, composer focused (exists once; the top-bar shortcut only shows while the sidebar is closed) | Ctrl/Cmd+Shift+O | Live |
| Search | Filters chats by title as you type | Ctrl/Cmd+K | Live |
| History | Pinned · Today · Yesterday · Previous 7 days · Older; video thumbnail when a chat made one | Arrows/Enter | Live |
| Chat menu | Rename (inline), Pin, Share, Delete (confirm dialog) | Enter/Esc | Live |
| Credits meter | "N credits" (signed in) / "N free messages left" (visitor) | — | Live |
| Upgrade | Opens the upgrade modal (the only place besides the money moments) | — | Live |
| Account menu | Settings, Language, Help, Log out | — | Live (Billing P4) |
| Collapse | Hides the sidebar; on mobile it is a drawer behind the menu button | — | Live |

## Modals

All: centred on desktop, bottom sheet on mobile, focus trapped, Esc and backdrop close, return focus on close.

| Modal | Content | Status |
| --- | --- | --- |
| Sign up / Log in | Google · email → 6-digit code; the chat continues where it was | Live |
| Upgrade | Free vs Pro (≤ 5 rows), 3 top-ups, 3 FAQ; prices from `/api/plans`; PayPal in 2 clicks; monthly/annual toggle | Live (annual P4) |
| Settings | Account, Language EN/AR, Theme light/dark/system, Help, legal links, version (commit) | Live (export / delete account P4) |
| Billing | Plan, credits history, invoices, buy credits, Cancel in one click | P4 |
| Legal | Terms, Privacy, Refund (same text as the server pages) | Live |

## Empty state

Logo mark, tagline (≤ 6 words), composer, 4 chips: "Shoe product → TikTok ad", "Café page → Reel",
"Article → explainer", "Room photo → redesign". Signed out: **Log in** and **Sign up free** top right. On SEO entry
URLs the first chip is the page's own example. Nothing else above the fold (≤ 12 words). Live.
