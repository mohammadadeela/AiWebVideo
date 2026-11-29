# Progress

Updated 29 November 2026, end of the first overhaul session.

## Done

- Phase 0: backup branch `backup/pre-overhaul-20261129`; AUDIT.md with scored areas, brand check, routes, endpoints,
  providers, database, security, performance.
- Brand: one brand file for server and web app; zero user-facing "AiWebVideo" enforced by a test; light share image;
  colour and monochrome marks; interface accent unified with the logo; email header redesigned.
- Cleanup: 63 unreachable files, a dead query, a stale browser check and four stale design documents removed.
- Security: SSRF allowlist + web ports; baseline CSP; THREAT_MODEL.md, SECURITY.md.
- AI: the assistant reads the pasted page (title, brand, price, photos) before answering, as fenced untrusted data,
  and streams real status lines over SSE.
- Product: 404 page that starts a video; `/?prompt=` deep links; refund, acceptable-use and cookie policies; "ready"
  email for long productions; free-credit offer in one file with a cost-cap test.
- Data: cookie-free funnel (`funnel_events`, `/api/events`) and a funnel card in admin.
- Ops: `DEPLOY_REF=<branch|commit> ./deploy.sh` rollback; `.env.example` lists every setting; Arabic deploy guide,
  runbook, Arabic admin guide.
- Docs: STRATEGY, ROADMAP, UNIT_ECONOMICS, BRAND, STATE_MATRIX, KILL_LIST, DECISION_LOG, DECISIONS_FOR_OWNER (Arabic),
  REVIEW_ROUNDS, OWNER_REPORT_AR.

## Blocked — owner decision

Domain · support inbox · second payment provider · free credits = one video · margin fixes on four model prices ·
welcome offer 24 h · refund window and lawyer review · free-tier watermark · PayPal plan rename · admin 2FA · VPS
firewall rule · deeper analytics tool. Details and one-line instructions: DECISIONS_FOR_OWNER.md.

## Blocked — needs a real browser

Visual pass of every changed screen at 375/768/1440 px (404 page, legal pages, assistant live lines, admin funnel
card, share image in WhatsApp/Facebook previews) · Lighthouse and Core Web Vitals · screen-reader pass · full CSP ·
splitting `ChatWidgetBase.tsx` · Arabic RTL interface.

## Next

See ROADMAP.md "Now". First: open the site and check the screens above.

## Definition of done (brief, section 27)

| Gate | Status |
| --- | --- |
| Link → first useful AI output < 15 s; storyboard < 30 s | Page read ≤ 5 s + model ≤ 15 s; not measured live |
| Logged-out users reach a real preview without signing up | Yes (free link reading and assistant for visitors) |
| Full flow on mobile and desktop, English and Arabic | English yes (not re-checked visually); Arabic interface no |
| Every screen in section 7 exists or has a documented reason | Partial: brand kit, media library, referral, team, changelog, status page are on the roadmap |
| Every state-matrix row designed and tested | Partial: STATE_MATRIX.md lists Handled / Partial / Missing |
| Ledger with reserve/capture/release, auto-refund, no double charge | Yes (cached balance + journal + idempotency; tested) |
| Positive margin on every payment and video, ≥ 70 % documented | Positive everywhere; ≥ 70 % typical, 59 % worst case → owner 5 |
| SSRF, prompt injection, auth, IDOR, rate limits, headers verified by tests | SSRF, injection cleaning, rate-limit wiring, brand and credit contracts tested; headers not yet tested |
| Admin covers section 15; Arabic owner guide | Mostly; prices/free credits not editable in admin yet; guide written |
| Lighthouse ≥ 95, CWV in budget, WCAG 2.2 AA | Not measured (needs a browser) |
| SEO: sitemap, robots, schema, llms.txt, OG, ≥ 10 programmatic pages, 5 blog posts | 17 feature/use-case pages + 6 guides exist; `/for/` and `/convert/` pages and a blog not yet |
| Brand found, reviewed, applied from one config; zero "AiWebVideo" | Yes, enforced by `brand-name.test.ts` (domain and inbox pending owner) |
| Tests pass in CI; DEPLOY and RUNBOOK complete | Yes |
| Review Board ≥ 9/10 everywhere or blocked by owner | No: see REVIEW_ROUNDS.md; remaining gaps are owner- or browser-blocked |
| No secrets in repo; `.env.example` complete | Yes |
