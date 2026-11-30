import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { PLAN_IDS, PRODUCTS, PURCHASABLE_IDS, SUBSCRIPTION_PRODUCT_IDS, TOPUP_IDS, checkoutTotalUsd, verifySubscriptionSaleAmount } from '../src/routes/paypal.js';
import { BILLING_CREDIT_PRODUCTS } from '../src/lib/billing-products.js';
import { OFFER } from '../src/lib/offer-config.js';
import { CREDIT_DISPLAY_MULTIPLIER, STARTER_CREDITS_DISPLAY } from '../src/lib/growth-offers.js';
import { UNITS_PER_INTERNAL } from '../src/linklest/credits.js';
import { DEFAULT_PRICING, MAX_COST_SHARE, WORST_CREDIT_VALUE_USD } from '../src/linklest/pricing.js';
import { videoPrice } from '../src/linklest/tools.js';
import { catalog } from '../src/routes/linklest-render.js';

const web = (file: string) => readFile(path.resolve(process.cwd(), '../aiwebvideo/src/app', file), 'utf8');
const perCredit = (id: (typeof PURCHASABLE_IDS)[number]) => PRODUCTS[id].amountUsd / (PRODUCTS[id].credits * UNITS_PER_INTERNAL);

test('three monthly plans and three top-ups, at the prices the owner sees: $9.99/$24.99/$49.99 and $4.99/$9.99/$19.99', () => {
  assert.deepEqual(PLAN_IDS.map((id) => checkoutTotalUsd(PRODUCTS[id].amountUsd)), [9.99, 24.99, 49.99]);
  assert.deepEqual(TOPUP_IDS.map((id) => checkoutTotalUsd(PRODUCTS[id].amountUsd)), [4.99, 9.99, 19.99]);
  assert.deepEqual(PLAN_IDS.map((id) => PRODUCTS[id].credits * UNITS_PER_INTERNAL), [2_500, 7_000, 15_000]);
  assert.deepEqual(TOPUP_IDS.map((id) => PRODUCTS[id].credits * UNITS_PER_INTERNAL), [900, 2_000, 4_500]);
  for (const id of PLAN_IDS) assert.equal(PRODUCTS[id].mode, 'subscription');
  for (const id of TOPUP_IDS) assert.equal(PRODUCTS[id].mode, 'payment');
  for (const id of TOPUP_IDS) assert.equal(BILLING_CREDIT_PRODUCTS[id].plan, null, 'a top-up never changes the account plan');
  // Existing subscribers keep renewing on their old products.
  for (const id of ['creator', 'pro', 'agency'] as const) assert.ok((SUBSCRIPTION_PRODUCT_IDS as readonly string[]).includes(id));
});

test('owner rule: every credit sold earns at least 2x its worst typical AI cost, and the cheapest rate is the planning value', () => {
  // Worst typical AI cost per visible credit (docs/company/UNIT_ECONOMICS.md): a Fast message that reads a link and
  // writes hooks and a storyboard costs about $0.031 for 20 credits.
  const worstCostPerCredit = 0.031 / (DEFAULT_PRICING.chatFast + DEFAULT_PRICING.linkRead);
  for (const id of PURCHASABLE_IDS) {
    assert.ok(perCredit(id) >= 2 * worstCostPerCredit, `${id}: $${perCredit(id).toFixed(5)} per credit is under 2x cost`);
    assert.ok(perCredit(id) >= WORST_CREDIT_VALUE_USD, `${id} is below the planning value used by the spending cap`);
  }
  assert.equal(MAX_COST_SHARE, 0.5, 'a message may spend at most half of what its credits earn');
  // Videos: cost per second of Omni 1080p is fixed; even at the cheapest credit the price is at least 2x.
  const cheapest = Math.min(...PURCHASABLE_IDS.map(perCredit));
  assert.ok(videoPrice(15, true) * cheapest >= 2 * 2.35, '15-second video');
  assert.ok(videoPrice(30, true) * cheapest >= 2 * 4.64, '30-second video');
  assert.ok(DEFAULT_PRICING.image * cheapest >= 2 * 0.101, 'image');
});

test('top-ups cost more per credit than any plan, and bigger plans are cheaper per credit', () => {
  const plans = PLAN_IDS.map(perCredit);
  for (const id of TOPUP_IDS) assert.ok(perCredit(id) > Math.max(...plans), `${id} should cost more per credit than every plan`);
  assert.ok(plans[0] > plans[1] && plans[1] > plans[2], 'Plus > Pro > Max per credit');
});

test('the plans window shows exactly what PayPal charges (fee included) and the server grants', () => {
  const offer = catalog(null);
  assert.equal(offer.plans.length, 3);
  assert.equal(offer.topups.length, 3);
  for (const plan of offer.plans) {
    assert.equal(plan.price, checkoutTotalUsd(PRODUCTS[plan.id].amountUsd));
    assert.equal(plan.credits, BILLING_CREDIT_PRODUCTS[plan.id].credits * UNITS_PER_INTERNAL);
    assert.ok(plan.points.length >= 2);
  }
  for (const pack of offer.topups) {
    assert.equal(pack.price, checkoutTotalUsd(PRODUCTS[pack.id].amountUsd), `${pack.id} price = the amount on the PayPal order`);
    assert.equal(pack.credits, BILLING_CREDIT_PRODUCTS[pack.id].credits * UNITS_PER_INTERNAL, `${pack.id} grant`);
  }
  assert.equal(offer.plans.filter((plan) => plan.popular).length, 1, 'one plan is marked most popular');
  assert.equal(catalog('lk_pro').plans.find((plan) => plan.id === 'lk_pro')?.current, true);
  assert.equal(catalog('creator').legacyPlan, true, 'an earlier plan is recognised and kept');
});

test('the browser has no copy of prices: amounts come from /api/plans and /api/me', async () => {
  const dialogs = await web('components/Dialogs.tsx');
  assert.match(dialogs, /api\.plans\(\)/);
  assert.match(await web('api.ts'), /request<Catalog>\('\/api\/plans'\)/);
  assert.doesNotMatch(dialogs, /\$\s?[1-9]|\d+\.99|\?\? \d+ *\}/, 'no hard-coded price or credit fallback');
  assert.doesNotMatch(await web('components/Checkout.tsx'), /\d+\.99/, 'checkout shows the catalog price');
  assert.equal(CREDIT_DISPLAY_MULTIPLIER, UNITS_PER_INTERNAL, 'one display scale everywhere');
  assert.equal(STARTER_CREDITS_DISPLAY, OFFER.starterCredits, 'the starter grant must be a whole number of internal credits');
  const i18n = await web('i18n.ts');
  assert.doesNotMatch(i18n, /\b(2,500|7,000|15,000|750|150)\s+credits/i, 'credit amounts are placeholders, never literals');
});

test('pack names announce the real credit amounts customers receive', () => {
  for (const id of TOPUP_IDS) assert.equal(PRODUCTS[id].name, `${(PRODUCTS[id].credits * UNITS_PER_INTERNAL).toLocaleString('en-US')} Credits`);
});

test('a subscription payment is credited when PayPal bills the plan price with the fee, or the old plain price', () => {
  const sale = (total: string, currency = 'USD') => ({ amount: { total, currency } });
  assert.equal(verifySubscriptionSaleAmount(sale(checkoutTotalUsd(39).toFixed(2)), 39), checkoutTotalUsd(39));
  assert.equal(verifySubscriptionSaleAmount(sale('39.00'), 39), 39);
  assert.equal(verifySubscriptionSaleAmount(sale('24.99'), PRODUCTS.lk_pro.amountUsd), 24.99);
  assert.throws(() => verifySubscriptionSaleAmount(sale('1.00'), 39));
  assert.throws(() => verifySubscriptionSaleAmount(sale(checkoutTotalUsd(39).toFixed(2), 'EUR'), 39));
});
