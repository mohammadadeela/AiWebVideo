# Unit economics (Linklest v2)

Gemini list prices checked on 29 Nov 2026 (ai.google.dev pricing). Every PayPal total includes the payment fee
(`checkoutTotalUsd`: 4.01% + $0.35, rounded up to .99), so after the fee we keep the list price. Recheck before
changing any price; the admin margin view (Phase 5) will use the real numbers saved in `ai_usage`.

## What one visible credit earns (after the payment fee)

| Bought as | Customer pays | We keep | Visible credits | $ per credit | First purchase (+50% bonus) |
| --- | --- | --- | --- | --- | --- |
| Pro (Creator) month | $40.99 | $39.00 | 750 | $0.052 | $0.035 (1,125 credits) |
| Top-up S | $5.99 | $4.99 | 70 | $0.071 | $0.048 (105) |
| Top-up M | $15.99 | $14.99 | 265 | $0.057 | $0.038 (395) |
| Top-up L | $26.99 | $24.99 | 460 | $0.054 | $0.036 (690) |

Planning value: **$0.049 per credit** (`WORST_CREDIT_VALUE_USD`), slightly under the cheapest regular rate.

## Cost per action

| Action | Price (credits) | Revenue at $0.049 | Gemini cost | Margin |
| --- | --- | --- | --- | --- |
| Fast message, no tools (≈3k in, 600 out incl. thinking; gemini-3.8-flash $1.5/$7.5 per M) | 1 | $0.049 | $0.009 | **82%** |
| Fast message that reads a link (≈9k in over 2 steps, 900 out) | 1 + 1 link | $0.098 | $0.020 | **80%** |
| Fast message link → hooks → storyboard (≈15k in over 3 steps, 1.2k out) | 1 + 1 link | $0.098 | $0.031 | **68%** |
| Pro message (gemini-4-argon $4/$20; ≈6k in, 1.5k out incl. high thinking) | 4 | $0.196 | $0.054 | **72%** |
| Image or room redesign (gemini-3.1-flash-image, 2K ≈ $0.101) | 8 | $0.39 | $0.10 | **74%** |
| Voiceover up to 60 s (Flash TTS ≈ $0.0005/s) | 2 | $0.098 | ≤ $0.03 | **≥ 69%** (typical 30 s: 85%) |
| Video 8 s, voice, 1080p (Omni $0.153/s + planner + TTS ≈ $0.05) | 110 | $5.39 | $1.27 | **76%** |
| Video 15 s, voice, 1080p | 180 | $8.82 | $2.35 | **73%** |
| Video 30 s, voice, 1080p | 330 | $16.17 | $4.64 | **71%** |

## Guards that keep every message profitable

- **Spending cap per message** (`turnBudgetUsd`): the agent stops calling tools once a message has used 60% of what
  its credits earn (free messages: $0.02). So the worst case of any message is a 40% margin, the typical case 70–82%.
- **Link price** charged once per message that reads a page; never covered by the free allowance.
- **History compaction**: a long chat costs the same per message as a short one (≈ 40k characters re-sent at most).
- **Free allowances**: visitors 6 messages + 2 link reads a day (≈ $0.06), accounts 10 Fast messages a day without
  links (≈ $0.09 at most). Both counted per signed cookie and per hashed network address.
- **Videos** are charged before rendering and refunded automatically on failure; a storyboard can start only once.

## Offers

- **First purchase +50%**: one time per account. On a Pro first month the video margin drops to ≈ 62%
  ($0.035 per credit), on a small top-up to ≈ 72%. It is an acquisition cost, paid once.
- **Invite friends**: 50 credits to each person after the friend's first purchase (≈ $0.65 each if spent on video).
  On the smallest first purchase ($4.99 with the bonus and both rewards, all spent on video) we still keep ≈ 45%.
  Refunds take both rewards back.
- Starter credits on sign-up: 25 (≈ $0.33 if spent on chat). Not enough for a video (see owner decision §8).
