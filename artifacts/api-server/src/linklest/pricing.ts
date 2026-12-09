import { query } from '../lib/pool.js';

/**
 * Every price the AI core charges, in visible credits, and the free allowances. One fixed price per action, shown
 * on the button before anything is spent. The owner changes any number in /admin (system_settings
 * 'linklest_pricing') without a deploy. The rule (owner, Nov 2026): every credit earns at least 2× what it costs in AI.
 * The defaults below do that at Gemini list prices even on the cheapest plan (docs/company/UNIT_ECONOMICS.md), the
 * spending cap below enforces it per message, and the admin margin view alerts when real usage says otherwise.
 */
export interface LinklestPricing {
  /** One message in Fast mode (Gemini Flash with light thinking). */
  chatFast: number;
  /** One message in Pro mode (the strongest Gemini model, deeper thinking). */
  chatPro: number;
  /** Reading a web page for a message (fetch + the extra AI work on it), once per message, never free for accounts. */
  linkRead: number;
  /** Free Fast messages per day for every signed-in account (habit, not a trial). Never covers the link price. */
  freeDailyMessages: number;
  /** Before sign-up: messages per day per visitor, and how many of them may read a link. */
  guestMessages: number;
  guestLinkReads: number;
  /**
   * The most all visitors together may cost in AI in one day, in US cents. When it is reached, visitors are asked to
   * sign up until the next day: a flood of visitors or robots can never cost more than this. 0 = no visitor chat.
   */
  guestBudgetCents: number;
  /** Generations (Phase 4 tools). */
  image: number;
  voice: number;
  /** A video of a link, filmed from the real site (script and voice by AI, no video model). One price for any length. */
  siteVideo: number;
  /** A whole website or app (strongest model + up to 4 photos), and one change to it. */
  siteBuild: number;
  siteEdit: number;
  /** Extra credits, in percent, on an account's first purchase. 0 = off (the default since Nov 2026). */
  firstPurchaseBonus: number;
  /** Invite friends: credits for each of the two people when the invited friend makes a first purchase. 0 = off (default). */
  referralReward: number;
}

// Visible credits (×50 of the internal balance since Nov 2026: a message is 10 credits, a 15-second video 1,800).
export const DEFAULT_PRICING: LinklestPricing = {
  chatFast: 10,
  chatPro: 40,
  linkRead: 10,
  // Owner, Dec 2026: off. New accounts have their starter credits; a few free messages a day earned nothing.
  freeDailyMessages: 0,
  // Dec 2026, owner: a visitor should be able to have a real conversation before being asked to sign up, like the
  // big chat apps, without it costing much. Ten messages a day is about 7 cents at most per visitor today (0.7 cent
  // a message measured live; the first GUEST_FULL_MESSAGES run on the main model, the rest on the lite one), and
  // guestBudgetCents caps all visitors together.
  guestMessages: 10,
  guestLinkReads: 3,
  guestBudgetCents: 300,
  image: 80,
  voice: 20,
  // Equal to the starter credits of a new account (lib/offer-config.ts), so the first video is free after sign-up.
  siteVideo: 250,
  siteBuild: 800,
  siteEdit: 500,
  // Owner, Nov 2026: plans and top-ups only, no other offers.
  firstPurchaseBonus: 0,
  referralReward: 0,
};

const LIMITS: Record<keyof LinklestPricing, [number, number]> = {
  chatFast: [0, 500],
  chatPro: [0, 1000],
  linkRead: [0, 500],
  freeDailyMessages: [0, 200],
  guestMessages: [0, 50],
  guestLinkReads: [0, 20],
  guestBudgetCents: [0, 100000],
  image: [0, 5000],
  voice: [0, 5000],
  siteVideo: [0, 20000],
  siteBuild: [0, 20000],
  siteEdit: [0, 20000],
  firstPurchaseBonus: [0, 100],
  referralReward: [0, 5000],
};

/**
 * The most a message may spend on Gemini, so every message earns at least double its cost: 50% of what its credits
 * earn at the cheapest rate a credit is sold for (Max: $47.50 kept for 15,000 credits ≈ $0.00317 per credit), and a
 * small fixed budget for free messages. Checked between agent steps; the agent stops calling tools once it is used up.
 */
export const WORST_CREDIT_VALUE_USD = 0.0031;
export const MAX_COST_SHARE = 0.5;
export const FREE_TURN_BUDGET_USD = 0.02;
export function turnBudgetUsd(creditsCharged: number): number {
  return Math.max(FREE_TURN_BUDGET_USD, Math.max(0, creditsCharged) * WORST_CREDIT_VALUE_USD * MAX_COST_SHARE);
}

/** Merge an admin override onto the defaults; anything missing, non-numeric or out of range keeps the default. */
export function mergePricing(override: unknown): LinklestPricing {
  const next: LinklestPricing = { ...DEFAULT_PRICING };
  if (!override || typeof override !== 'object') return next;
  for (const key of Object.keys(DEFAULT_PRICING) as Array<keyof LinklestPricing>) {
    const raw = (override as Record<string, unknown>)[key];
    const value = typeof raw === 'number' ? raw : typeof raw === 'string' && raw.trim() ? Number(raw) : NaN;
    const [min, max] = LIMITS[key];
    if (Number.isFinite(value) && value >= min && value <= max) next[key] = Math.round(value);
  }
  return next;
}

let cached: { value: LinklestPricing; at: number } | null = null;

export async function getPricing(): Promise<LinklestPricing> {
  if (cached && Date.now() - cached.at < 30_000) return cached.value;
  try {
    const { rows } = await query<{ value: unknown }>("SELECT value FROM system_settings WHERE key='linklest_pricing' LIMIT 1");
    cached = { value: mergePricing(rows[0]?.value), at: Date.now() };
  } catch {
    cached = { value: { ...DEFAULT_PRICING }, at: Date.now() };
  }
  return cached.value;
}

export function clearPricingCache(): void {
  cached = null;
}

export type ChatMode = 'fast' | 'pro';

export function messagePrice(pricing: LinklestPricing, mode: ChatMode): number {
  return mode === 'pro' ? pricing.chatPro : pricing.chatFast;
}

/** Lengths a video filmed from a link can have. 60 and 90 are the full promo: more pages, a phone scene, more narration. */
export const SITE_VIDEO_SECONDS = [8, 15, 30, 60, 90] as const;

/**
 * What a video filmed from a link costs. Up to 30 seconds is the base price; a full promo takes twice or three times
 * the narration and the rendering, and is priced the same way (60 s: 2x, 90 s: 3x), so the margin stays the same.
 */
export function siteVideoPrice(pricing: Pick<LinklestPricing, 'siteVideo'>, seconds: number): number {
  return pricing.siteVideo * (seconds > 60 ? 3 : seconds > 30 ? 2 : 1);
}
