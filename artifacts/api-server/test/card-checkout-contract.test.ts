import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';

async function source(relativePath: string) {
  return readFile(path.resolve(process.cwd(), relativePath), 'utf8');
}

test('embedded card checkout is authenticated and restricted to server-owned one-time products', async () => {
  const text = await source('src/routes/paypal-card.ts');
  assert.match(text, /router\.get\('\/config', requireAuth/);
  assert.match(text, /router\.get\('\/methods', requireAuth/);
  assert.match(text, /router\.post\('\/orders', requireAuth/);
  assert.match(text, /router\.post\('\/orders\/:orderId\/capture', requireAuth/);
  assert.match(text, /router\.get\('\/return\/:sessionId', requireAuth/);
  assert.match(text, /ONE_TIME_PRODUCT_IDS/);
  assert.match(text, /z\.enum\(ONE_TIME_PRODUCT_IDS\)/);
  assert.match(text, /const product = PRODUCTS\[input\.plan\]/);
  assert.match(text, /expectedAmountUsd/);
  assert.match(text, /PRICE_CHANGED/);
  assert.match(text, /allowCheckout/);
  assert.match(text, /RATE_LIMITED/);
});

test('card checkout never trusts browser credit grants or payment amounts', async () => {
  const text = await source('src/routes/paypal-card.ts');
  assert.match(text, /currentCheckoutAmount\(req\.user!\.id, input\.plan\)/);
  assert.match(text, /product\.credits/);
  assert.match(text, /amount: \{ currency_code: 'USD', value: pricing\.amountUsd\.toFixed\(2\) \}/);
  assert.match(text, /validateCompletedOrder/);
  assert.match(text, /grantCreditsOnce/);
  assert.match(text, /paypal:order:\$\{orderId\}/);
  assert.doesNotMatch(text, /req\.body\.credits/);
});

test('saved cards expose only opaque local aliases and masked metadata to the browser', async () => {
  const text = await source('src/routes/paypal-card.ts');
  assert.match(text, /paypal_saved_payment_methods/);
  assert.match(text, /provider_token_ref/);
  const responseStart = text.indexOf('methods: rows.map((row) => ({');
  assert.notEqual(responseStart, -1);
  const responseEnd = text.indexOf('})),', responseStart);
  assert.notEqual(responseEnd, -1);
  const responseBlock = text.slice(responseStart, responseEnd + 4);
  assert.match(responseBlock, /id: row\.id/);
  assert.match(responseBlock, /brand: row\.brand/);
  assert.match(responseBlock, /lastDigits: row\.last_digits/);
  assert.match(responseBlock, /expiry: row\.expiry/);
  assert.doesNotMatch(responseBlock, /provider_token_ref|vault_id|providerTokenRef/i);
  assert.match(text, /WHERE id=\$1 AND user_id=\$2 AND provider='paypal'/);
  assert.match(text, /PAYMENT_METHOD_OWNERSHIP_MISMATCH/);
  assert.match(text, /paypal_saved_payment_methods\.user_id=EXCLUDED\.user_id/);
});

test('one-time saved cards are explicitly treated as subsequent customer stored credentials', async () => {
  const server = await source('src/routes/paypal-card.ts');
  assert.match(server, /vault_id: tokenRef/);
  assert.match(server, /payment_initiator: 'CUSTOMER'/);
  assert.match(server, /payment_type: 'ONE_TIME'/);
  assert.match(server, /usage: 'SUBSEQUENT'/);
});

test('delayed PayPal vault creation is subscribed and persisted for the matching customer', async () => {
  const paypal = await source('src/routes/paypal.ts');
  assert.match(paypal, /VAULT\.PAYMENT-TOKEN\.CREATED/);
  assert.match(paypal, /VAULT\.PAYMENT-TOKEN\.DELETED/);
  assert.match(paypal, /merchant_customer_id/);
  assert.match(paypal, /paypal_customer_id/);
  assert.match(paypal, /paypal_saved_payment_methods/);
  assert.match(paypal, /handleVaultPaymentTokenCreated/);
});
