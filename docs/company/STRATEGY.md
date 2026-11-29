# Strategy

## What we are

**Linkreel turns any link into a ready-to-post video, through an AI you talk to.** The link is the core; the
conversation is how people use it. Everything else the product can do (prompt videos, talking scenes, interiors,
architecture) is secondary and must never compete with "paste a link" on the first screen.

**North star: weekly activated videos** (videos downloaded or shared per week). Supporting: time from landing to the
first useful answer (target < 15 s; the assistant now reads the link and answers with its real name and price),
free → paid conversion, gross margin per production (UNIT_ECONOMICS.md), 30-day retention.

## Who it is for (in order)

1. **E-commerce sellers and dropshippers** who need product ads for TikTok, Reels and Shorts every week. Job: "turn
   this product page into an ad I can post today, without filming."
2. **Small shops with an online store or Instagram page** (the founder's own shoe shop is this customer). Job: "a
   professional video of my shop or my new arrivals, in my language."
3. **Social media managers and small agencies** doing this for many clients. Job: "many videos, each on-brand,
   quickly." Needs batch, brand kits, seats.
4. **Affiliate marketers, real-estate agents, app makers, bloggers.** Job: "turn this page into a video."
5. **The Arabic-speaking market as a wedge.** Few competitors offer natural Arabic voice-over in Gulf, Levant and
   Egyptian dialects with a right-to-left interface. The assistant already answers in Arabic; the interface does not
   yet (roadmap, first quarter).

## The market (checked November 2026)

| Product | Entry price | What it is strong at | What it lacks against us |
| --- | --- | --- | --- |
| Creatify | Free (10 credits, watermark); Standard $15/mo, Pro $55, Ultra $95, Business $195; credits expire after 2 months | URL-to-video ads with avatars, ad cloning, ad launching | Avatar-first look; no chat-first flow |
| Topview | Free (watermark); Pro about $29/mo | Product link to UGC ads, avatars, API | Same avatar look; English-first |
| InVideo AI | Free (watermark); Plus $20/mo for 75 credits | Prompt to full video with stock and voice, chat editing | Generic videos, not built around a product page |
| HeyGen | $29 / $49 / $149 per month | Avatars and translation | Not a link-to-ad tool |

Where we can win: (a) **real footage generated from the real product page** with the site's own logo at the end,
not a stock avatar; (b) **a conversation, not a form**; (c) **Arabic**; (d) honest pricing — exact cost shown
before anything is spent, failed work refunded automatically.

Where we lose today: entry price. Our cheapest monthly plan is $39 while competitors start at $15–29, and our free
credits cannot make a video while theirs can make a watermarked one. Both are owner decisions (4 and 5 in
DECISIONS_FOR_OWNER.md); the recommended fix is free credits for one watermarked video and a $19 "Starter" monthly
plan.

## Positioning and messages

- **Promise:** Paste a link. Get a video.
- **Pillars:** (1) It reads your page, so the video shows your real product, price and logo. (2) You talk to it like
  to a producer: length, shape, language, changes. (3) You see the price before anything is made, and failed work is
  refunded by itself.
- **Proof to collect:** real before/after examples in the public gallery (empty until the owner publishes some),
  time-to-video measured on real links, Arabic voice samples.

## Product priorities (what we do next, in order)

1. **Activation:** a visitor's first video without paying (free credits decision + watermark), and the assistant
   reading the link (done).
2. **Arabic interface** with RTL, starting with the home page, composer, pricing and legal pages.
3. **Measurement:** funnel events (TRACKING in ROADMAP.md) so every later decision uses data.
4. **Edit by chat on a finished video** (shorter, other language, price in the first scene) as cheap partial
   re-renders.
5. **Growth loops:** watermark → "Make one like this" landing, public share page per video, referral credits after the
   friend's first purchase.
6. **Agencies:** batch from a list of links, brand kit, seats.

## Scope rules

- The home page shows one box. Feature choice is a chip under it, never a form above it.
- A new feature must shorten the path from link to video, or it waits.
- Every AI call and render has a known cost, a cap and a log line (`generation_cost_events`).
