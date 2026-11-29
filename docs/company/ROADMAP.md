# Roadmap

Ordered by expected impact on the north star (videos downloaded or shared per week) for the effort. "Owner" means the
item waits for a decision in DECISIONS_FOR_OWNER.md.

## Now (next two weeks)

| Item | Why | Size |
| --- | --- | --- |
| Open the overhaul in a real browser at 375 / 768 / 1440 px and fix what looks wrong | This round could not be checked visually | S |
| Free credits = one short video (owner 4) + "Made with Linkreel" end card on free videos (owner 8) | First video before paying; every free video advertises | M |
| Welcome offer 24 h (owner 6) | The 5-minute window ends before people finish | XS |
| ~~Product analytics with funnel events~~ — done cookie-free (admin → Overview → Funnel); deeper tooling is owner 12 | Where visitors drop | done |
| VPS firewall rule against internal-network fetches (owner 11) | Closes the DNS-rebinding gap | XS |
| Remove unused npm packages (KILL_LIST.md) | Faster installs and deploys | XS |

Funnel events in place: `landing_view`, `composer_send`, `assistant_answered`, `pricing_view`, and from the database
sign-up, paid production, delivered result, payment. Next to add: `downloaded`, `shared`, `upgrade_shown`, `checkout_started`.

## Next (this quarter)

| Item | Why |
| --- | --- |
| Arabic interface (RTL, IBM Plex Sans Arabic, translated composer, pricing, legal) + Arabic SEO pages with hreflang | The wedge market; the assistant already speaks Arabic |
| Dialect voices in the narration picker (Gulf, Levant, Egyptian, MSA) | Clear differentiator |
| Edit a finished video by chat: shorter, other language, new hook, resize — re-render only what changed | The "talk to it" promise after the first result |
| "Make 3 hooks" and a hook score before rendering | Cheap text step that improves every ad |
| Public share page per video (`/v/<id>`, `VideoObject` schema, "Make one like this") | Shared results become landing pages |
| Referral: both sides get credits after the friend's first purchase | Growth without farming |
| Programmatic pages: `/for/shoe-stores`, `/for/real-estate`, `/convert/shopify-product-to-video`, … each with a real example | Search and AI-answer traffic |
| Admin: edit free credits, prices and model credit costs without a deploy | Pricing tests without engineering |
| Lifecycle emails: no render after 24 h, credits low, out of credits, 14-day win-back | Bring back people who left |
| Merchant-of-record checkout as a second provider (owner 3) | Global tax and a safer payout path |
| Full Content-Security-Policy (start in Report-Only) | Defence in depth |
| Split `ChatWidgetBase.tsx` (3 455 lines) once visual tests exist | Maintainability |

## Later

Batch mode (CSV of links) and brand kits for agencies · team seats and review links for clients · Chrome extension
("make a video of this page") · WhatsApp bot (send a link, get a video) · Shopify / WooCommerce app (every new product
gets a video) · public API · posting coach (caption, hashtags, time) · weekly trend-hook drop · multi-format export
in one click · Ad Score with one-click fixes · status page and public changelog · NPS after the third video ·
abuse reporting on results · disposable-email blocking · admin TOTP.

## What the founder did not ask for but a top company would do (added by the teams)

| Team | Addition | Status |
| --- | --- | --- |
| Product | 404 page that still starts a video | Done |
| Product | `/?prompt=` deep links (for share links, the extension, emails) | Done |
| AI | The assistant reads the pasted page before answering and streams real status lines | Done |
| Lifecycle | "Your production is ready" email for long renders | Done |
| Legal | Refund, acceptable-use and cookie policies, copyright reporting address | Done |
| Ops | One-command rollback (`DEPLOY_REF=… ./deploy.sh`) | Done |
| Security | SSRF allowlist, baseline CSP, threat model | Done |
| Brand | A test that fails the build if the repository name reaches users | Done |
| Data | Real gross margin per production from `generation_cost_events` in admin reports | Exists; documented |
| Support | In-app "report a problem with this result" | Later |
| Ops | Uptime monitor (e.g. UptimeRobot free) on `/api/health` and error tracking (Sentry free tier) | Now — owner creates the accounts |
| Finance | Cost anomaly alert: email the owner when daily provider spend is 2× the 7-day average | Next |
