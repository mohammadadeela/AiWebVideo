/**
 * The new-customer offer, in one place for the server and the web app (which re-exports it from src/lib/pricing.ts).
 * Changing a number here and deploying changes the grant, every page that mentions it, and the checks that guard it.
 *
 * Owner decision pending (docs/company/DECISIONS_FOR_OWNER.md, decision 4): 25 starter credits cannot make any video
 * today (the cheapest, an 8-second Cinema 1 video, is 40). Setting `starterCredits` to 40 lets every new account make
 * one short video; worst-case provider cost about $0.82 per account that uses it. The guard in
 * growth-conversion-contract.test.ts keeps the grant under $1 of provider cost.
 */
export const OFFER = {
  /** Customer-facing credits every new account receives once, with no card. Must be a multiple of 5. */
  starterCredits: 25,
  /** How long the first-purchase discount stays open after the first sign-in. */
  welcomeOfferMinutes: 5,
  /** First-purchase discount on one-time credit packs (never below 2x modeled provider cost; see growth-offers.ts). */
  welcomeDiscountPercent: 20,
  /** Assistant messages a signed-in person can send each day before messages start using credits. */
  chatFreeMessagesPerDay: 10,
  /** Customer-facing credits one assistant message uses after the free ones (billed 5 at a time: 1 internal credit). */
  chatCreditsPerMessage: 1,
  /** Messages a visitor without an account can send per day before being asked to sign up. */
  visitorChatMessagesPerDay: 5,
} as const;
