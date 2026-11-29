import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { PRODUCTS } from '../src/routes/paypal.js';
import { BILLING_CREDIT_PRODUCTS } from '../src/lib/billing-products.js';
import { OFFER } from '../src/lib/offer-config.js';
import { STARTER_CREDITS_DISPLAY } from '../src/lib/growth-offers.js';

import { upgradeOffer } from '../src/routes/linklest-render.js';

const web = (file: string) => readFile(path.resolve(process.cwd(), '../aiwebvideo/src/app', file), 'utf8');

test('the upgrade modal shows exactly what PayPal charges and the server grants', () => {
  const offer = upgradeOffer(null);
  assert.equal(offer.pro.price, PRODUCTS.creator.amountUsd);
  assert.equal(offer.pro.credits, BILLING_CREDIT_PRODUCTS.creator.credits * 5);
  assert.equal(offer.packs.length, 3, 'at most three top-up sizes');
  for (const pack of offer.packs) {
    assert.equal(pack.price, PRODUCTS[pack.id].amountUsd, `${pack.id} price`);
    assert.equal(pack.credits, PRODUCTS[pack.id].credits * 5, `${pack.id} credits`);
    assert.equal(pack.credits, BILLING_CREDIT_PRODUCTS[pack.id].credits * 5, `${pack.id} grant`);
  }
  assert.equal(upgradeOffer('creator').pro.current, true);
});

test('the browser has no copy of prices: amounts come from /api/plans and /api/me', async () => {
  const dialogs = await web('components/Dialogs.tsx');
  assert.match(dialogs, /\/api\/plans/);
  assert.doesNotMatch(dialogs, /\$\s?[1-9]|\d+\.99|\?\? \d+ *\}/, 'no hard-coded price or credit fallback');
  assert.equal(STARTER_CREDITS_DISPLAY, OFFER.starterCredits, 'the offer must be a multiple of 5 so nothing is lost in rounding');
  const i18n = await web('i18n.ts');
  assert.doesNotMatch(i18n, /\b(750|150|40)\s+credits/i, 'credit amounts are placeholders, never literals');
});

test('pack names announce the real credit amounts customers receive', () => {
  assert.equal(PRODUCTS.topup50.name, `${PRODUCTS.topup50.credits * 5} Credits`);
  assert.equal(PRODUCTS.topup100.name, `${PRODUCTS.topup100.credits * 5} Credits`);
  assert.equal(PRODUCTS.topup250.name, `${PRODUCTS.topup250.credits * 5} Credits`);
});
