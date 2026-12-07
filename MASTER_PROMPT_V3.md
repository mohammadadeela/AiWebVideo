# MASTER PROMPT v3 — LINKLEST
## From 200 visitors and $0 to a product people find, understand in seconds, and pay for

> Save this file as `MASTER_PROMPT_V3.md` in the repo root and tell the agent:
> **"Read MASTER_PROMPT.md, then MASTER_PROMPT_V3.md. Execute V3 fully. Where they disagree, V3 wins."**
> Repo: `mohammadadeela/AiWebVideo` · Branch: `main` · Server: Hostinger VPS (`deploy.sh`).

---

## STATUS (8 Dec 2026)

**Done — Phase 1, first part.** `/admin` has an **Acquisition** tab. Every visitor has one row (`visitor_profiles`) with the
first touch (channel, source, sending page, campaign tags, landing page, language, device, country), the guest and
account they became, their first message, the first tool the AI used for them, and how far they got. Channels,
features, sources, landing pages, campaign tags and each visitor are listed; the Users tab shows "Found via".
Visitors counted before this existed are carried over with what was known then (sending host and `utm_source`).
Code: `artifacts/api-server/src/lib/acquisition.ts`. The visible word "Cockpit" is now "Admin".

**Still to do in Phase 1:** 2.5 Search Console and Bing, 2.6 the one-tap "How did you find Linklest?", 2.8 tags on
outbound links.

**What changed since this prompt was written (follow reality):**
- 2.3.1: feature entry URLs already existed (`/url-to-video`, `/product-video-generator`, `/tiktok-ad-from-link`,
  `/real-estate-video`, `/room-redesign-ai`). They are mapped to features; no new URLs were added.
- Section 4: a video of a link is now filmed from the real site (`docs/company/PROMO_ENGINE.md`) for 250 credits, the
  same as a new account's starter credits. "A 15-second video costs 1,800 credits" and "nobody can watch a real
  video without paying" no longer hold for link videos; they still hold for a video with no link.
- Section 6.1: the server now captures public sites itself, with no extension. An extension is only needed for pages
  behind a sign-in and for the agent in 6.2.

---

## 0. WHY THERE IS A v3

v2 built the product. It is live, and the numbers say it is not working yet:

- About **200 people opened the site in the last 7 days. Nobody paid. Most never signed in or signed up.**
- The owner **cannot see how each visitor found Linklest or which feature they came for.** This is his number one request.
- The sidebar has entries (Create image, Create video, Build website) that are not pages: each opens the same chat with a different pre-filled sentence. The same feature list is repeated in four places.
- Several connectors show "Coming soon" and the owner does not know what he must do to switch them on.
- The connectors page and the features page look weaker than the rest of the product.
- The owner wants a new ability: **Linklest working inside the user's own Chrome browser**, the way AI browser agents do.

v3 fixes all of this. Everything in v2 still applies: the company of senior cross-functional squads, the ownership rule (the owner never has to list what to fix), the simplicity law, Gemini only, the 2× margin rule, the hard limits, small Conventional Commits on `main`, and `pnpm build` + `pnpm test` green before every push.

**Site language: English only.** Owner documents are written in simple Arabic.

**Verify before you build.** Every number and file path below was read from the code on 7 Dec 2026. Re-check each one in the code and in the production database before acting on it. If reality differs, follow reality and note it in `docs/company/DECISION_LOG.md`.

---

## 1. PHASES (EACH ONE ENDS WITH SOMETHING THE OWNER CAN SEE)

| Phase | Result the owner sees after `deploy.sh` |
| --- | --- |
| 1. Know your visitors | `/admin` has an **Acquisition** tab: who came, from where, for which feature, how far they got |
| 2. One simple way to use everything | Shorter sidebar, a tool picker in the message box, one Explore page |
| 3. See it before you pay | A new visitor gets a real result from their own link before any paywall |
| 4. Connectors that work | Honest status, a setup guide for the owner, a redesigned page |
| 5. Linklest for Chrome: Capture | An extension that turns what the user browses into a video |
| 6. Linklest for Chrome: Agent | The AI operates the user's browser, behind an admin switch |

Phase 1 ships first and alone, because the data needs days to collect and every later decision depends on it. After each phase write in `docs/company/PROGRESS.md`, in Arabic: what changed, what to click to see it, what the owner must do.

---

## 2. PHASE 1 — KNOW EVERY VISITOR (GROWTH SQUAD + ADMIN & INSIGHTS SQUAD)

**Goal:** for every visitor the owner can answer three questions: *How did they find us? What were they looking for? Where did they stop?*

Today `artifacts/api-server/src/lib/visits.ts` stores one row per visitor per day with `first_path`, the referrer host, `utm_source`, device and country. That is not enough.

### 2.1 Capture at first touch (first-party only, never blocks the page)
- Referrer host **and path**. Strip query strings, except a search query when the referrer still carries one (Bing, DuckDuckGo, Yandex and some others).
- All five UTM fields, plus whether a click id is present (`gclid`, `fbclid`, `ttclid`, `msclkid`). Store presence only, never the id.
- Landing path, device, country, browser language.
- Keep **first touch** forever and **last touch** per visit.

### 2.2 Classify the channel
One function with tests, giving exactly one channel per visit:
`organic_search` (name the engine) · `ai_engine` (chatgpt.com, perplexity.ai, gemini.google.com, copilot.microsoft.com, claude.ai, you.com, phind.com and any `utm_source` they add) · `social` (name the network) · `paid` · `referral` (name the site) · `invite` · `share` (a link from a shared Linklest result) · `direct`.

Keep the lists in one file that is easy to extend.

### 2.3 What they were looking for (intent)
Three signals, combined into one `intent_feature` using the ids in `artifacts/aiwebvideo/src/app/features.ts`:
1. **The landing page.** Give every feature its own indexable URL (`/video-from-link`, `/product-ads`, `/interior-design`, `/architecture-render`, `/real-estate-video`, `/website-builder`, `/voiceover`). Each one opens the same single app with that tool already selected and its own title, description and structured data. These are doors into one room, not new pages in the navigation.
2. **The first message.** Store the visitor's first prompt (first 300 characters) and the first tool the agent actually called. Map tool to feature in code. No extra AI call.
3. **The search query**, when 2.1 or 2.5 provides one.

### 2.4 Follow the person, not the page view
Carry attribution through the whole chain: visitor cookie → guest id → `users` row at sign-up (`first_channel`, `first_source`, `first_landing`, `intent_feature`, `first_prompt`) → every payment. Then revenue can be grouped by channel and by feature.

### 2.5 The words people searched
Google does not send the search words to websites, so per-visitor keywords from Google are impossible. Get them the correct way:
- Pull **Google Search Console** (query × page × country: impressions, clicks, position) and **Bing Webmaster** data once a day into a table. Credentials live on the server only.
- Write `docs/company/SEARCH_SETUP_AR.md`: the exact steps for the owner to verify the domain and create the credentials.
- Until credentials exist, the tab shows a clear "Connect Search Console" state for the admin, never an error.

### 2.6 Ask once
After the first finished result, show a one-tap, skippable "How did you find Linklest?" with 5 or 6 choices and an "Other" text box. Store the answer beside the measured channel.

### 2.7 The Acquisition tab in `/admin`
- **Channels table:** channel → visitors → sent a message → read a link → saw a storyboard → signed up → paid → revenue → revenue per visitor.
- **Features table:** the same funnel grouped by `intent_feature`.
- **Landing pages** and **search queries** tables.
- **Visitors list**, newest first: time, channel and source, landing page, feature wanted, first prompt, furthest step reached, country, device. Filter by channel, feature, date and "did not sign up".
- Every user row in the Users tab shows "Found us via …".
- One sentence on top, written from the numbers: the biggest leak in the funnel this week.
- Use one label everywhere for this area: **Admin**. Remove the visible word "Cockpit" (`artifacts/aiwebvideo/src/app/admin/Cockpit.tsx`, page title and header). Internal names stay.

### 2.8 Outbound links carry their source
Shared results, downloads with a "Made with Linklest" end card, invite links and every link in emails get UTM tags, so traffic that Linklest itself creates is measured.

### 2.9 Privacy
First-party only. No third-party trackers or pixels. Network addresses hashed. Retention 13 months. Update the privacy policy text to describe exactly what is stored. Never show a visitor's data to anyone but the admin.

---

## 3. PHASE 2 — ONE SIMPLE, CLEVER WAY TO USE EVERYTHING (CORE CHAT SQUAD + DESIGN)

**Problem in the code:** `Sidebar.tsx` has `createImage`, `createVideo` and `buildSite` buttons that only call `startWith(prompt)`. The feature list also appears on the empty screen, on `/features`, on `/examples` and again at the bottom of `/connectors` as "plugins".

**Build this instead:**
- **Sidebar:** New chat · Search · Explore · Projects · Connectors. Nothing else above the chat list.
- **Tool picker in the composer.** A row of chips under the message box: Video · Image · Website · Voice · More. Choosing one changes the composer itself: what to paste or attach, the few options that matter (length, format, style), the fixed credit price, and one "Try this example" that runs on a real sample. The user can also just type; the AI still picks the tool.
- **One Explore page** replaces Features and Examples. One card per feature, each showing a **real result made by Linklest** (real video, real render, real site preview), three words on what you give and what you get, and a **Try it** button that opens the composer with that tool selected. Redirect `/features` and `/examples` to it.
- **First-visit guide:** three steps, interactive, under 20 seconds, skippable, never shown twice. It ends with the visitor's own link in the box.
- Remove the duplicated "plugins" block from the connectors page.
- Empty states teach: every empty screen shows what to do next in one line and one button.

**Acceptance:** a first-time visitor on a phone can name three things Linklest makes and start one of them within 30 seconds, without opening a menu. Test it with the e2e suite at 320 px and 390 px.

---

## 4. PHASE 3 — SEE IT BEFORE YOU PAY (MONETISATION SQUAD + AI PLATFORM SQUAD)

**What the code says today:** a visitor gets 6 messages and 2 link reads a day (`linklest/pricing.ts`). A new account gets 250 credits (`lib/offer-config.ts`). A 15-second video costs 1,800 credits. The cheapest plan is Plus at $9 for 2,500 credits. The smallest top-up is 900 credits. So **nobody can watch a real video made from their own link without paying**, and the smallest pack may not buy a single video.

**First read Phase 1 data.** Find the real leak before changing anything. Then:
- **A free "wow" that costs cents.** From the visitor's own link, with no account: the storyboard plus one real generated key frame and a short voice sample. Budget: at most $0.12 per visitor per day, enforced in code.
- **Sign-up gives the next step.** Build a watermarked, low-resolution, 5-second preview clip for new verified accounts, **behind an admin switch that is OFF by default**. Put the real cost per account and your recommendation in `docs/company/DECISIONS_FOR_OWNER.md` in Arabic. The owner switches it on.
- **Every pack buys at least one whole thing.** No product may leave the buyer unable to make the cheapest video. Fix sizes or prices and keep the 2× rule.
- **Say prices in things, not only credits:** "about 1 video" beside every plan, top-up and balance.
- **The paywall moment** shows the storyboard the user already made, the exact price, and a two-click card checkout. No redirect, no PayPal branding.
- **Sign-up friction:** Google one-tap first, email second. Ask for an account only at a moment of value, and keep the guest's chat after sign-up.
- **Lowest running cost:** cache page reads per URL, use the cheapest Gemini model that passes the evals for each step, keep the per-message spending cap, add a daily total spend cap with an admin alert, and show cost per visitor and per sign-up in Admin.

**Margin rule unchanged:** every paid action earns at least double its AI cost after payment fees. Free allowances are a marketing cost with a hard cap, reported in Admin.

---

## 5. PHASE 4 — CONNECTORS THAT WORK (TRUST & PLATFORM SQUAD + DESIGN)

**State in the code (`linklest/connectors.ts`):**
- Work now, no owner action: Shopify, WooCommerce, Zapier, Make, Webhook.
- Need server keys: Google Drive and YouTube (`GOOGLE_OAUTH_CLIENT_ID`, `GOOGLE_OAUTH_CLIENT_SECRET`), Instagram and Facebook Page (`META_APP_ID`, `META_APP_SECRET`), TikTok (`TIKTOK_CLIENT_KEY`, `TIKTOK_CLIENT_SECRET`), Canva (`CANVA_CLIENT_ID`, `CANVA_CLIENT_SECRET`).

**Do:**
- Test every working connector end to end against a real or sandbox account. Fix what fails. Add a "Test connection" button and show the last error in plain words.
- Write `docs/company/CONNECTORS_SETUP_AR.md`: for each provider, the exact clicks, the redirect URLs to paste, the permissions to request, the review each company requires, and the `.env` lines. Order: Google first, Meta second, then TikTok and Canva.
- In Admin add a **Connectors health** card: each provider, configured or not, connected users, failures in the last 7 days, and a link to its setup steps.
- For users: a provider that is not configured is shown in a separate "Coming soon" row with a "Notify me" button, never mixed with working ones and never a dead button.
- **Redesign the page:** real brand marks (follow each brand's rules) instead of letter squares, three clear groups (Bring products in · Send results out · Post to social), a one-line benefit per app, connected apps on top, and a "Send to" menu on every finished result.

---

## 6. PHASE 5 AND 6 — LINKLEST FOR CHROME (NEW SQUAD: BROWSER)

The owner wants Linklest to work in the user's own browser. Build it in two steps on one Manifest V3 extension. Ask for the fewest permissions that work.

### 6.1 Phase 5: Capture (cheap, safe, ships first)
- On any page: one click sends the page to Linklest ("Make a video from this page").
- **Session capture:** the user presses Record, browses normally, and the extension saves screenshots of what they see. Linklest turns them into an edited video: cuts, zooms on what matters, captions, voiceover, music bed.
- Screenshots are made on the user's machine at no AI cost. Only the final edit is charged, at a fixed credit price shown before it starts.
- Signs in with the Linklest account. Shows the credit balance.
- Write `docs/company/CHROME_STORE_AR.md`: how the owner opens a Chrome Web Store developer account, the listing text, screenshots, and the privacy answers the store asks for.

### 6.2 Phase 6: Agent (behind an admin switch, OFF by default)
- The user writes a task in the Linklest side panel. The server runs a loop with the **Gemini Computer Use tool**: screenshot → next action → the extension performs it → new screenshot. Read the current Gemini API documentation for the supported models and action list before writing code. Do not assume.
- **Safety, not optional:** the user sees every step live and can stop at any moment. The agent must ask before it pays, buys, posts, sends, deletes, changes a password or enters a card. Blocklist banking and government sites. Turn on prompt-injection detection. Never store page contents or passwords. Keep a log the user can read.
- **Price:** credits per step with a maximum per task, shown before starting. The 2× rule applies. Not available to guests.
- **Playbooks** on Explore: ready tasks such as "Make ad videos for every product on this store", "Record a tutorial of this web app", "Collect these competitor pages into a comparison video".
- **Honesty rule:** Linklest never promises income. No "make $X" claims anywhere in the product, the store listing or the marketing. Say what the tool does.

---

## 7. QUALITY PASS ON EVERYTHING (ALL SQUADS + REVIEW BOARD)

- Walk every screen as a new visitor, a free account, a paying account and the admin, on a phone and a desktop. Rebuild anything that is confusing, slow, wordy, duplicated or weaker than the best AI products.
- Connectors, Explore and Admin get the same visual quality as the chat.
- Performance budget, accessibility, security review and the threat model are updated for the new surfaces: attribution data, search credentials and the extension.
- Tests for everything new: channel classifier, attribution chain from visit to payment, redirects, tool picker, free preview budget, pack sizes, connector states, extension messaging.
- Update `docs/company/UNIT_ECONOMICS.md` to the real current prices and credits.

---

## 8. HARD LIMITS (ADDED TO v2's)

- Never commit secrets. Search, connector and Gemini keys live on the server only.
- Never lose users' data, credits, subscriptions or payments. Migrations only add.
- Anything that costs money or cannot be undone ships behind a switch that is OFF, with an Arabic entry in `DECISIONS_FOR_OWNER.md`.
- Do not break `deploy.sh`. If the build fails the old site stays live.
- No third-party trackers. No dark patterns, countdowns or fake scarcity.

---

## 9. DEFINITION OF DONE

1. The owner opens `/admin` → Acquisition and sees, for each visitor of the last 7 days: where they came from, which feature they wanted, their first prompt and where they stopped.
2. Revenue and sign-ups can be grouped by channel and by feature.
3. The sidebar has five entries. No entry opens the chat with only a different sentence.
4. A visitor gets a real result from their own link before any paywall, inside the free budget.
5. Every pack buys at least one whole video. Prices are shown in things.
6. Every connector is either working and tested, or clearly "Coming soon" with owner setup steps written.
7. The Chrome extension Capture mode works end to end. Agent mode works behind its switch with every safety rule tested.
8. `pnpm build` and `pnpm test` pass. The e2e suite covers the new flows.

## 10. FINAL REPORT (SIMPLE ARABIC): `docs/company/OWNER_REPORT_AR.md`

- What changed, phase by phase, and what to click to see each change.
- **What only the owner can do**, as a numbered list with links to the guides: Search Console and Bing verification, Google OAuth client, Meta app, TikTok and Canva apps, Chrome Web Store account, and each switch waiting in `DECISIONS_FOR_OWNER.md`.
- The funnel numbers before and after.
- The three biggest leaks that remain and what the company will do next.
