# Review Board rounds

Team 24 scores every area 1–10 and names the defects; the teams fix; repeat. A score of 9+ needs evidence, not
intent. "Blocked" means the next point depends on an owner decision or on opening the site in a real browser, which
the overhaul environment could not do (AUDIT.md, limits).

## Scores

| Area | Round 1 (before) | Round 2 | Round 3 (now) | What holds it below 9 |
| --- | ---: | ---: | ---: | --- |
| Product focus (link → video) | 6 | 7 | 7 | Seven modes still share the first screen; free credits cannot make a video (owner 4) |
| Brand consistency | 5 | 8 | 9 | Domain and inbox still carry the old name (owner 1, 2); PayPal plan names (owner 9) |
| Visual design / theme | 7 | 7 | 7 | Not checked in a browser this round (blocked); Arabic type missing |
| Conversational AI | 6 | 8 | 8 | Edit-by-chat on finished videos and hook variations not built |
| Core pipeline | 8 | 8 | 8 | No second video provider; no free-tier watermark (owner 8) |
| Credits and money safety | 8 | 8 | 8 | Admin bootstrap writes no journal row; promo codes missing |
| Pricing / unit economics | 5 | 6 | 7 | Worst-case margin 59 % (owner 5); entry plan $39 vs competitors' $15–29 |
| Payments | 7 | 7 | 7 | One provider; merchant-of-record option waits on owner 3 |
| Security | 7 | 8 | 8 | DNS rebinding needs the firewall rule (owner 11); full CSP needs a browser pass; admin 2FA |
| Admin console | 7 | 7 | 8 | Prices and free credits not editable without a deploy |
| SEO / GEO | 8 | 8 | 8 | No Arabic pages, programmatic `/for/` and `/convert/` pages, per-video share pages |
| Legal | 4 | 7 | 7 | Lawyer review (owner 7); self-service account deletion/export |
| Accessibility | 6 | 6 | 6 | No screen-reader or contrast audit in a browser (blocked) |
| Localization (Arabic) | 2 | 2 | 2 | Not started; first item of next quarter |
| Analytics | 1 | 1 | 6 | Funnel exists; download/share/upgrade events and A/B testing missing |
| Lifecycle email | 4 | 5 | 6 | Nudge, credits-low and win-back emails missing |
| Code health | 5 | 7 | 7 | `ChatWidgetBase.tsx` still 3 455 lines; unused packages need a lockfile update |
| Deploy / ops | 6 | 7 | 8 | Monitoring accounts (UptimeRobot, Sentry) are owner tasks |
| Growth loops | 3 | 4 | 4 | Watermark, share pages and referral not built |

## Round 1 — baseline (state at `c0d60c8`)

Findings are in AUDIT.md. Board's top five: (1) the repository name is visible to customers in many places;
(2) free credits cannot make the product's promised output; (3) SSRF denylist gaps; (4) no refund, acceptable-use or
cookie policy; (5) 63 dead files and stale design documents that describe the rejected dark theme.

## Round 2 — after the first pass

Fixed: one brand file and a test that blocks the repository name; dead code and stale docs removed; SSRF allowlist,
web ports only, baseline CSP; refund, acceptable-use and cookie pages; 404 page with the paste box; `/?prompt=` deep
links; the assistant reads the pasted link before answering; deploy rollback switch; free-credit amount moved to one
file with a cost-cap test.

Board defects raised in round 2:

| Defect | Found how | Round 3 |
| --- | --- | --- |
| Every customer email still showed "AiWebVideo" in its header (split across two `<span>`s, so the scan missed it), on the old dark purple bar | Reading `mailer.ts` while adding the "ready" email | Fixed: new light header from the brand file; the test now catches split names |
| The share image (`og-image.png`) was the rejected dark design | Looking at the file | Fixed: redrawn on the light theme |
| Interface accent `#2563eb` ≠ logo blue `#3D6BF0` | Brand review | Fixed; contrast re-checked (4.61:1) |
| The assistant's "thinking" lines were animated after a single JSON answer (not live) | Reading the thread component | Fixed: server-sent status lines from real work |
| Customers leave long renders and never come back | Funnel review | Fixed: "production ready" email after 90 s |
| No measurement at all | Analytics area = 1 | Fixed: cookie-free funnel in admin |
| A contract test failed in CI after the live-status markup change | CI | Fixed in the same hour |
| Client timeout (18 s) shorter than page read + model (21 s) | Code review of the new flow | Fixed: 5 s read budget, 28 s client timeout |

## Round 3 — what blocks 9/10 now

Only two kinds of work remain: **owner decisions** (DECISIONS_FOR_OWNER.md: domain, inbox, payment provider, free
credits, margins, welcome offer, refund window, watermark, firewall) and **work that needs a real browser** (visual
pass at 375/768/1440 px, Lighthouse, screen reader, full CSP, splitting `ChatWidgetBase.tsx`, Arabic RTL). The
quality gates in the brief cannot honestly be ticked until both happen; PROGRESS.md lists them one by one.
