# State and edge-case matrix

Status: **Handled** = code path and a person-facing message exist (evidence named); **Partial** = handled but not the
designed experience the brief asks for; **Missing** = not handled. "Tested" = an automated test covers it. Nothing in
this table was clicked through in a browser during the overhaul (see AUDIT.md, limits).

## Link and page problems

| Case | Status | Evidence / next step |
| --- | --- | --- |
| Invalid URL | Handled, tested | `INVALID_URL`, `PRODUCT_INVALID_URL` (400) with plain message; `product-extraction-pipeline.test.ts` |
| Private / internal address | Handled, tested | `SSRF_BLOCKED`; `ssrf.test.ts` |
| Unreachable site, timeout | Handled, tested | `PRODUCT_TIMEOUT`, `CAPTURE_TIMEOUT`, `PRODUCT_READ_FAILED` with "upload photos instead" |
| Bot protection / 403 / 429 | Handled, tested | `PRODUCT_BLOCKED`, bot-wall detection; product name kept and photo upload offered (`product-blocked-fallback.test.ts`) |
| Login wall / paywall | Partial | Treated as blocked/no product; no specific "this page needs a login" message |
| Link is an image | Handled | `DIRECT_IMAGE`: used as the reference photo |
| PDF | Missing | Not supported as input |
| Huge page | Handled | 6 MB HTML cap, 8 MB capture text cap |
| No images found | Handled, tested | `PRODUCT_IMAGES_MISSING` / `NO_IMAGE_FOUND` with upload offer |
| Non-product page | Handled | Website mode; the assistant chooses website vs product from the address |
| Redirects, short links | Handled, tested | Each hop re-validated, ≤ 5 hops, cookies kept per host |
| Same link again | Handled | Product reads cached 6 h, page facts 6 h, failures 3–10 min; `POST /jobs/:id/reuse` |
| Adult / forbidden content | Partial | Provider safety filters; acceptable-use page; no own classifier |
| Page in another language | Handled | Assistant answers in the person's language; narration language selectable |

## Chat and assistant

| Case | Status | Evidence / next step |
| --- | --- | --- |
| Empty message | Handled | `ASSISTANT_EMPTY`; send button disabled on empty |
| Very long message | Handled | 2 000 characters per message, 12 messages kept |
| Unrelated request | Handled, tested | `understood=false`, one-sentence redirect with suggestions (`assistant.test.ts`) |
| Prompt injection in the page | Handled, tested | Fenced DATA block, cleaned text, assistant cannot spend (`page-facts.test.ts`) |
| Model timeout / bad answer | Handled | 15 s timeout; any failure → the request starts the direct way, words kept |
| Stream interrupted | Handled | Missing `turn` event → same fallback as a failed answer |
| Stop during generation | Handled, tested | `POST /jobs/:id/cancel`; credits for unfinished work restored (`cancellation-queue-contract.test.ts`) |
| New message while answering | Handled | Composer is busy until the answer settles |
| Visitor rate limit | Handled | "Sign in to keep talking" after 10 turns / 10 min or 40 / day |

## Render and jobs

| Case | Status | Evidence / next step |
| --- | --- | --- |
| Queued / in progress with stages | Handled | Live production card with stages and ETA; provider queue with retries |
| Partial failure | Handled, tested | Partial delivery keeps finished parts and refunds the missing part (`partial-video-delivery.test.ts`) |
| Total failure | Handled, tested | Reserved credits refunded automatically with the reason (`credits-integrity.test.ts`) |
| Provider overloaded | Handled, tested | Back-off and retry on 429/503 (`gemini-retry.test.ts`); no second provider |
| Tab closed or refreshed mid-render | Handled | Job continues server-side; workspace restores it from the job id; ready email after 90 s |
| Two tabs / double click on Create | Handled, tested | One reservation per job (`already_started`) |
| Capacity full | Handled | `PRODUCTION_CAPACITY` message |
| Maintenance | Handled | `MAINTENANCE_MODE` from admin |

## Credits and billing

| Case | Status | Evidence / next step |
| --- | --- | --- |
| Not enough credits | Handled | Request kept as a waiting card, purchase window opens with the cheapest pack that covers it, starts by itself after payment |
| Payment failed / pending / webhook late | Handled | Embedded checkout states; balance polled after checkout; webhook idempotent |
| Refund / chargeback | Handled, tested | Database trigger claws back credits; balance may go negative and blocks paid work |
| Plan downgrade / cancel | Handled | Cancel stops renewal at period end; projects kept |
| Promo codes | Missing | Only the time-limited welcome discount exists |
| Free-credit farming | Partial | Verified email or Google required; no disposable-email or device checks |

## Account

| Case | Status | Evidence / next step |
| --- | --- | --- |
| Session expired mid-action | Handled | Prepared request kept 24 h in browser storage and resumed after sign-in |
| Email not verified | Handled | 6-digit code before an account exists |
| Account suspended | Handled | `account_status` checked at sign-in; admin can suspend |
| Delete account / export data | Missing | Not self-service; by request to support |
| Offline | Handled | Connection banner; network errors become plain messages |

## Device

| Case | Status | Evidence / next step |
| --- | --- | --- |
| Phone keyboard over the input, 320 px screens | Partial | Phone composer fixes exist (19 Nov); not re-checked in this round |
| iOS autoplay | Handled | Muted, inline, poster frames |
| Slow network | Handled | Blur-up images, posters, lazy routes |
| Right-to-left Arabic | Missing | Roadmap (next quarter) |
| In-app browsers (Instagram, Facebook) | Handled | Storage failures tolerated, sign-in cookie verified (`phone-auth-resilience.test.ts`) |
