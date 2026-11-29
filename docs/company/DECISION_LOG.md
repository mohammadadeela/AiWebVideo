# Decision log

Newest first. What was decided, why, and what was rejected.

### 2026-11-29 (round 2) · One page, like a chat app
- **Decided (founder request, team design):** `/` is the app: sidebar (new chat, history once signed in, credits,
  account) + one centred composer. No marketing sections. Visitors see the same page with Log in / Sign up in the
  header and a short card in the sidebar; sign-in opens over the page. After sign-in the same page continues at
  `/dashboard` (where every saved-chat link and resume path already points, so nothing in the proven production
  flow changes).
- **Kept:** the feature, guide, pricing and legal URLs stay online for Google and AI search, linked from the
  server-rendered page text, but nothing in the app sends people to them. Removing them would throw away the
  search traffic the founder also asked for.
- **Rejected:** moving the signed-in app to `/` (it would change how live productions resume and redirect, a risk
  not worth taking without a browser test); deleting the search pages.

### 2026-11-29 (round 2) · The assistant is metered in credits
- **Decided:** 10 free messages a day per account, then 1 customer credit per message (1 internal credit per 5
  messages, journalled). Visitors: 5 messages a day, then sign up. All three numbers in `offer-config.ts`.
- **Why:** the founder asked that chatting uses credits. A message costs the site about $0.003; one customer credit
  sells for about $0.05, so chat is profitable from the first paid message. A small daily free allowance keeps the
  "talk to it" experience alive for new people whose 25 starter credits are meant for their first creation.
- **Rejected:** charging from the first message (a new account's starter credits would be gone after a short
  conversation, before any video); charging one internal credit (5 customer credits) per message (too expensive
  per message, about 50× the cost).

### 2026-11-29 · Work on a branch, then fast-forward `main`
- **Decided:** all overhaul commits go to `overhaul` first; CI (typecheck, tests, production build) must pass on
  every push; `main` is fast-forwarded to `overhaul` only when green.
- **Why:** the founder asked for all work on `main` *and* for `main` never to be broken. The overhaul environment
  cannot install packages or build locally, so CI is the only full check. This keeps both promises.
- **Rejected:** pushing straight to `main` (one bad push would break the deploy script, which always deploys `main`).

### 2026-11-29 · Backup is a branch, not a tag
- **Decided:** `backup/pre-overhaul-20261129` holds the exact pre-overhaul state.
- **Why:** pushing tags is blocked from the overhaul environment; a branch serves the same purpose and
  `DEPLOY_REF=backup/pre-overhaul-20261129 ./deploy.sh` rolls the site back to it.

### 2026-11-29 · One brand file, shared by server and web app
- **Decided:** `artifacts/api-server/src/lib/brand.ts` is the single source; the web app re-exports it, `index.html`
  uses placeholders filled at build time, generated public files read it in the build script.
- **Why:** a rename must be one edit (founder rule). Putting it inside the server's `src` lets the server keep its
  `rootDir` and lets the web app import it without a new workspace package (which would need a lockfile change).
- **Rejected:** a new `lib/brand` workspace package (lockfile), a JSON file at the repo root (outside the server's
  `rootDir`), duplicating the constant with a contract test (two edits per rename).

### 2026-11-29 · Remove "formerly AiWebVideo" from search data too
- **Decided:** no `alternateName: AiWebVideo` in structured data, no "former name" in `llms.txt`.
- **Why:** the founder's rule covers meta tags and anything users can see. Searches for the old name still reach the
  site while it lives on `aiwebvideo.com`; after the domain move, 301 redirects carry the ranking.
- **Rejected:** keeping the alternate name for SEO (the previous team's choice), as it contradicts the rule.

### 2026-11-29 · PayPal plan names keep the old name (internal lookup keys)
- **Why:** existing subscriptions are attached to plans PayPal finds by name. Renaming would orphan renewals. The
  visible checkout name and order descriptions do use the brand.

### 2026-11-29 · Keep the current stack
- **Decided:** stay on Vite + React + Express + PostgreSQL rather than migrate to Next.js.
- **Why:** the stack is sound, server-renders SEO copy already, deploys as one process on the VPS and has a large
  test suite. A framework migration would cost weeks and risk the working payment and generation flows for little
  user benefit.

### 2026-11-29 · Consolidate the 24 team deliverables into fewer documents
- **Decided:** about fifteen documents in `docs/company/` instead of forty-plus (e.g. PRD + flows + personas in
  STRATEGY.md; threat model and security split only where the brief asked by name).
- **Why:** the brief's own rule, "prefer deleting over adding", applies to documents too. Every document here is
  grounded in the code; none restates another.

### 2026-11-29 · The assistant reads the link before it answers, and streams real status lines
- **Decided:** a fast, browser-free, SSRF-checked page read (5 s budget, cached); facts go to the model as a fenced
  DATA block; the server writes the status lines from its own actions and streams them over SSE.
- **Why:** "it must feel like the site has its own AI" and "never fake thinking". Real lines from real work are
  honest; the model's raw reasoning is never shown.
- **Rejected:** streaming the model's JSON token by token (unreadable partial JSON), showing model "thoughts".

### 2026-11-29 · Free credits: make the amount one number, do not change it
- **Decided:** `offer-config.ts` holds starter credits, welcome-offer minutes and discount. Values unchanged.
- **Why:** giving away a video costs real money per sign-up; that is the owner's call (DECISIONS_FOR_OWNER.md, 4).
  The guard test now caps free credits at $1 of provider cost instead of forbidding any free generation, so the
  owner's recommended value (40) works without touching tests.

### 2026-11-29 · Live legal pages without a "template" banner
- **Decided:** refund, acceptable-use and cookie pages go live with wording that matches the code; the "review with
  a lawyer" note lives in the source, the decisions file and the owner report.
- **Why:** a "template" label on a live checkout's legal pages reduces trust; the risk is covered by the owner's
  review item.

### 2026-11-29 · SSRF: allowlist instead of denylist
- **Why:** a denylist misses ranges (NAT64, 6to4, Teredo were missing) and any range added later. Only
  public-unicast addresses and web ports are allowed now.

### 2026-11-29 · No visual redesign in this round
- **Decided:** no layout or colour changes to existing screens.
- **Why:** the site could not be opened in a browser from the overhaul environment, so a redesign could not be
  checked at 375/768/1440 px. The previous round (19 Nov) already moved to the light, one-box design the founder
  asked for. New screens (404) reuse existing tokens and components only.
