# Unit economics

All numbers come from the code, so they stay true when the code changes:
prices and grants — `artifacts/api-server/src/routes/paypal.ts` (`PRODUCTS`) and `lib/billing-products.ts`;
credit prices of each model — `lib/generation-models.ts` and `lib/credits.ts`; provider list prices —
`lib/generation-models.ts` (`providerCostUsd`, `videoModelProviderCostPerSecond`) and `lib/costs.ts`;
real spend per production — table `generation_cost_events` (written for every paid provider call).

## The formula

```
gross margin of a purchase = 1 − (provider cost of the credits it buys) ÷ (price the customer pays, net of fees)

provider cost per internal credit = provider price of one unit ÷ internal credits charged for that unit
revenue per internal credit       = product price ÷ internal credits granted
```

The customer pays a separate checkout fee sized so PayPal's percentage and fixed fee are covered
(`checkoutTotalUsd`), so "net of fees" is the listed product price. People see internal credits × 5.

The live version of this number: admin → Reports shows provider cost per production from
`generation_cost_events` next to the credits charged; `SELECT SUM(total_cost_usd) FROM generation_cost_events
WHERE created_at > now() - interval '30 days'` against 30-day revenue in `payments` is the real gross margin.

## Provider cost of one internal credit

| What is made | Provider price | Credits charged | Cost per credit |
| --- | --- | --- | ---: |
| Cinema 1 video (Veo lite) | $0.08 / s | 1 / s | $0.080 |
| Cinema 2 video 1080p (Veo fast) | $0.12 / s | 2 / s | $0.060 |
| Cinema 2 video 4K | $0.30 / s | 3 / s | $0.100 |
| Cinema Pro 1080p (Veo standard) | $0.40 / s | 4 / s | $0.100 |
| Cinema Pro 4K | $0.60 / s | 6 / s | $0.100 |
| Graphic 1 / Space 1 image | $0.0336 | 1 | $0.034 |
| Graphic 2 / Space 2 image 2K | $0.101 | 1 | **$0.101** |
| Graphic 2 / Space 2 image 4K | $0.151 | 2 | $0.076 |
| Graphic Pro / Space Pro image | $0.24 | 3 | $0.080 |
| Narration | ≈ $0.03 per video | 6 | $0.005 |
| Storyboard / assistant text | ≈ $0.01–0.03 per production | 0 | — |

## Margin of every product

| Product | Price | Internal credits | Revenue / credit | Margin, typical (Cinema 2 1080p) | Margin, worst case (Graphic 2 2K) |
| --- | ---: | ---: | ---: | ---: | ---: |
| Starter pack | $4.99 | 14 | $0.356 | 83 % | 72 % |
| Creator pack | $14.99 | 53 | $0.283 | 79 % | 64 % |
| Studio pack | $24.99 | 92 | $0.272 | 78 % | 63 % |
| Quick Video | $5.99 | 22 | $0.272 | 78 % | 63 % |
| Full Marketing Video | $27.99 | 102 | $0.274 | 78 % | 63 % |
| Extended Video | $79.99 | 294 | $0.272 | 78 % | 63 % |
| Creator plan / month | $39 | 150 | $0.260 | 77 % | 61 % |
| Pro plan / month | $99 | 400 | $0.248 | 76 % | 59 % |
| Agency plan / month | $249 | 1 000 | $0.249 | 76 % | 59 % |

No product loses money in any case: the worst case still keeps 59 % of the price. The 70 % target holds for the
typical mix but **not** when a plan's credits are spent on Graphic 2 at 2K, Cinema 2 at 4K or Cinema Pro.

Example productions at the lowest revenue per credit ($0.249, Agency plan):

| Production | Credits | Provider cost | Revenue | Margin |
| --- | ---: | ---: | ---: | ---: |
| 8 s Cinema 2 1080p video with narration | 22 | $0.99 | $5.48 | 82 % |
| 48 s Cinema 2 1080p video with narration | 102 | $5.81 | $25.40 | 77 % |
| 8 s Cinema 1 video, no narration | 8 | $0.67 | $1.99 | 66 % |
| Set of 4 images, Graphic 2 at 2K | 4 | $0.43 | $1.00 | 57 % |

## What would make every case ≥ 70 % (owner decision, not applied)

To reach 70 % at $0.249 per credit, no model may cost more than $0.075 per credit:

| Change | Effect |
| --- | --- |
| Graphic 2 / Space 2 at 2K: 1 → 2 credits per image | $0.051 per credit; a set of 4 images goes from 20 to 40 shown credits |
| Cinema 2 at 4K: 3 → 4 credits per second | $0.075 per credit |
| Cinema Pro: 4 → 6 credits/s at 1080p, 6 → 8 at 4K | $0.067 / $0.075 per credit |
| Cinema 1: 1 → 1 credit/s, but plans at ≥ $0.27 per credit | Keeps the cheapest video cheap; lifts plan margin to ≥ 70 % for it |

These change what paying customers get for their credits, so they are listed in DECISIONS_FOR_OWNER.md
(decision 5) and are not applied. Each one is a single number in `generation-models.ts`, and the
`pricing-margins.test.ts` contract keeps the web app's price table in step with it.

## Free credits

- Today: 25 shown credits (5 internal) per new account, granted once (`grant_key = growth:starter:<user>`).
  Worst-case provider cost $0.52, but they cannot make a video (cheapest is 40), only one set of four images.
- Proposal (decision 4): 40 shown credits = one 8-second Cinema 1 video. Provider cost $0.64 for the video, $0.82
  worst case if spent on images. Set in one place: `artifacts/api-server/src/lib/offer-config.ts`. A test caps the
  grant at $1 of provider cost per account.
- Abuse limit today: sign-up needs a verified email (6-digit code) or a Google account. Disposable-email and
  device signals are on the roadmap; until they exist, a higher grant raises the value of fake accounts.
