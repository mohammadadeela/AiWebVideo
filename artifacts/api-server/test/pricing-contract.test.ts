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
    assert.equal(plan.available, true, 'no plan yet: every plan can be chosen');
    assert.equal('videos' in plan, false, 'plans are credits, not video counts');
  }
  for (const pack of offer.topups) {
    assert.equal(pack.price, checkoutTotalUsd(PRODUCTS[pack.id].amountUsd), `${pack.id} price = the amount on the PayPal order`);
    assert.equal(pack.credits, BILLING_CREDIT_PRODUCTS[pack.id].credits * UNITS_PER_INTERNAL, `${pack.id} grant`);
  }
  assert.equal(offer.plans.filter((plan) => plan.popular).length, 1, 'one plan is marked most popular');
  assert.equal(offer.member, false, 'no plan: no top-ups');
  const onPlus = catalog({ plan: 'lk_plus', autoRenew: true, periodEnd: new Date() });
  assert.equal(onPlus.member, true);
  assert.equal(onPlus.currentPlan?.name, 'Plus');
  assert.deepEqual(onPlus.plans.map((plan) => [plan.id, plan.current, plan.available]), [['lk_plus', true, false], ['lk_pro', false, true], ['lk_max', false, true]]);
  const onMax = catalog({ plan: 'lk_max', autoRenew: true, periodEnd: new Date() });
  assert.deepEqual(onMax.plans.map((plan) => plan.available), [false, false, false], 'only upgrades');
  const legacy = catalog({ plan: 'creator', autoRenew: true, periodEnd: new Date() });
  assert.equal(legacy.currentPlan?.legacy, true);
  assert.ok(legacy.plans.every((plan) => plan.available), 'an earlier plan can move to any of today\'s plans');
});

test('upgrades only go up; extra credits need an account, not a plan; the old plan stops renewing after an upgrade', async () => {
  const { isUpgrade } = await import('../src/routes/paypal.js');
  assert.equal(isUpgrade('lk_plus', 'lk_pro'), true);
  assert.equal(isUpgrade('lk_pro', 'lk_plus'), false);
  assert.equal(isUpgrade('lk_max', 'lk_pro'), false);
  assert.equal(isUpgrade('creator', 'lk_plus'), true);
  const source = await readFile(path.resolve(process.cwd(), 'src/routes/paypal.ts'), 'utf8');
  assert.match(source, /await assertCanSubscribe\(req\.user!\.id, plan\)/);
  assert.doesNotMatch(source, /assertCanTopUp|PLAN_REQUIRED/, 'any account can buy extra credits');
  assert.match(source, /if \(active\) await retireOtherPlans\(req\.user!\.id, \{ paypalSubscriptionId: subscriptionId \}\)/);
  assert.match(source, /if \(active\) await retireOtherPlans\(userId, \{ paypalSubscriptionId: subscriptionId \}\)/);
  const card = await readFile(path.resolve(process.cwd(), 'src/routes/paypal-card.ts'), 'utf8');
  assert.doesNotMatch(card, /assertCanTopUp|PLAN_REQUIRED/);
  assert.match(card, /router\.post\('\/orders', requireAuth,/, 'buying needs an account');
  assert.match(source, /router\.post\('\/checkout', requireAuth,/);
  const cardSubs = await readFile(path.resolve(process.cwd(), 'src/routes/paypal-card-subscriptions.ts'), 'utf8');
  assert.match(cardSubs, /await assertCanSubscribe\(req\.user!\.id, input\.plan\)/);
  assert.match(cardSubs, /await retireOtherPlans\(userId, \{ localId:/);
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
