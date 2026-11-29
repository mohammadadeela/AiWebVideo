# Unit economics (Linklest v2)

Prices are Gemini list prices checked on 29 Nov 2026 (ai.google.dev pricing). Payment fee assumed 5% (PayPal).
Recheck before changing any price; the admin margin view (Phase 5) will use the real numbers from `ai_usage`.

## What one visible credit earns

| Bought as | Price | Visible credits | $ per credit (after 5% fee) |
| --- | --- | --- | --- |
| Pro (Creator) month | $39 | 750 | $0.049 |
| Top-up S | $4.99 | 70 | $0.068 |
| Top-up M | $14.99 | 265 | $0.054 |
| Top-up L | $24.99 | 460 | $0.052 |

Worst case for margins: **$0.049 per credit** (a Pro subscriber who spends everything).

## Cost per action

| Action | Price (credits) | Revenue (worst) | Gemini cost | Margin |
| --- | --- | --- | --- | --- |
| Fast message, no tools (≈3k in, 600 out incl. thinking, gemini-3.8-flash $1.5/$7.5 per M) | 1 | $0.049 | $0.009 | **82%** |
| Fast message reading a link (≈9k in over 2 steps, 900 out) | 1 | $0.049 | $0.020 | **59%** |
| Fast message link → hooks → storyboard (≈15k in over 3 steps, 1.2k out) | 1 | $0.049 | $0.031 | **37%** |
| Pro message (gemini-4-argon $4/$20, ≈6k in, 1.5k out incl. high thinking) | 4 | $0.196 | $0.054 | **72%** |
| Title + suggestions (flash-lite, once per chat) | 0 | — | $0.0005 | — |
| Video 8 s, voice, 1080p (Omni $0.153/s + planner + TTS ≈ $0.05) | 110 | $5.39 | $1.27 | **76%** |
| Video 15 s, voice, 1080p | 180 | $8.82 | $2.35 | **73%** |
| Video 30 s, voice, 1080p | 330 | $16.17 | $4.64 | **71%** |

## What this means

- Video, Pro chat and plain chat are above the 70% target.
- **A Fast message that does a lot of tool work is below target.** It is also the message that leads to a video sale
  (≈73% margin on 180 credits), so the session as a whole stays far above target. Options, in order of preference:
  1. Lower its cost: send the page text only once (not again in later steps), keep thinking `low` in Fast, use
     implicit context caching for the fixed system prompt and tool list (Phase 5).
  2. Charge tool-heavy turns 2 credits (simple rule: "reading a link costs 2"). Owner decision (`DECISIONS_FOR_OWNER.md` §6).
- Free allowance cost: 10 Fast messages/day ≈ $0.09–0.20 per active free user per day at worst. Visitors: 6 messages
  + 2 link reads ≈ $0.06. The admin will alert when free usage cost exceeds the set daily budget (Phase 5).
- Starter credits (sign-up grant) are paid only once per verified account; the cost cap test stays in `offer-config`.

## Phase 4 targets

Pro at $29/month (owner decision) should grant ≈ 500 visible credits (≈ 2–3 videos of 15 s + chat) to stay ≥ 70%
after fees: 500 × $2.35/180 ≈ $6.5 video cost + chat ≈ $1.5 against $27.55 after fees → ≈ 71% at full use.
