import { randomUUID } from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import { requireAuth } from '../lib/auth.js';
import { query } from '../lib/pool.js';
import { AppError, sendError } from '../lib/errors.js';
import { grantCreditsOnce } from '../lib/billing.js';
import { BILLING_CREDIT_PRODUCTS } from '../lib/billing-products.js';
import {
  CREDIT_DISPLAY_MULTIPLIER,
  WELCOME_OFFER_PRODUCTS,
  marginSafeWelcomePrice,
} from '../lib/growth-offers.js';
import { settleGrowthCredits } from './growth.js';
import { logger } from '../lib/logger.js';
import {
  sendCreditPurchaseEmail,
  sendSubscriptionStartedEmail,
  sendSubscriptionRenewalEmail,
  sendSubscriptionCancelledEmail,
  sendSubscriptionPaymentFailedEmail,
  sendPaymentRefundedEmail,
} from '../lib/mailer.js';
import { BRAND } from '../lib/brand.js';

const router = Router();

function customerCredits(internalCredits: number) {
  return Math.max(0, Math.round(Number(internalCredits) || 0)) * CREDIT_DISPLAY_MULTIPLIER;
}

/** The server owns all prices and grants. The browser submits only a product id. */
export const PRODUCTS = {
  creator: { ...BILLING_CREDIT_PRODUCTS.creator, mode: 'subscription', amountUsd: 39, name: 'Creator' },
  pro: { ...BILLING_CREDIT_PRODUCTS.pro, mode: 'subscription', amountUsd: 99, name: 'Pro' },
  agency: { ...BILLING_CREDIT_PRODUCTS.agency, mode: 'subscription', amountUsd: 249, name: 'Agency' },
  single8: { ...BILLING_CREDIT_PRODUCTS.single8, mode: 'payment', amountUsd: 5.99, name: 'Quick Video' },
  single48: { ...BILLING_CREDIT_PRODUCTS.single48, mode: 'payment', amountUsd: 27.99, name: 'Full Marketing Video' },
  single144: { ...BILLING_CREDIT_PRODUCTS.single144, mode: 'payment', amountUsd: 79.99, name: 'Extended Video' },
  topup50: { ...BILLING_CREDIT_PRODUCTS.topup50, mode: 'payment', amountUsd: 4.99, name: '70 Credits' },
  topup100: { ...BILLING_CREDIT_PRODUCTS.topup100, mode: 'payment', amountUsd: 14.99, name: '265 Credits' },
  topup250: { ...BILLING_CREDIT_PRODUCTS.topup250, mode: 'payment', amountUsd: 24.99, name: '460 Credits' },
  // The Linklest catalog. amountUsd is what we keep; customers pay checkoutTotalUsd(amountUsd), the payment fee
  // included: $9.99, $24.99 and $49.99 a month; top-ups $4.99, $9.99 and $19.99.
  lk_plus: { ...BILLING_CREDIT_PRODUCTS.lk_plus, mode: 'subscription', amountUsd: 9, name: 'Plus' },
  lk_pro: { ...BILLING_CREDIT_PRODUCTS.lk_pro, mode: 'subscription', amountUsd: 23.5, name: 'Pro' },
  lk_max: { ...BILLING_CREDIT_PRODUCTS.lk_max, mode: 'subscription', amountUsd: 47.5, name: 'Max' },
  lk_topup_s: { ...BILLING_CREDIT_PRODUCTS.lk_topup_s, mode: 'payment', amountUsd: 4.25, name: '900 Credits' },
  lk_topup_m: { ...BILLING_CREDIT_PRODUCTS.lk_topup_m, mode: 'payment', amountUsd: 9, name: '2,000 Credits' },
  lk_topup_l: { ...BILLING_CREDIT_PRODUCTS.lk_topup_l, mode: 'payment', amountUsd: 18.75, name: '4,500 Credits' },
} as const;

export interface CurrentPlan { id: string; plan: string; paypalSubscriptionId: string | null; source: string; autoRenew: boolean; periodEnd: Date | null }

/** The plan this account is on now: renewing, or cancelled but still inside the paid month. */
export async function currentPlanOf(userId: string): Promise<CurrentPlan | null> {
  const { rows } = await query<{ id: string; plan: string; paypal_subscription_id: string | null; billing_source: string | null; auto_renew: boolean; current_period_end: Date | null }>(
    `SELECT id, plan, paypal_subscription_id, billing_source, auto_renew, current_period_end FROM subscriptions
      WHERE user_id = $1 AND (
        (status = 'active' AND (current_period_end IS NULL OR current_period_end > NOW() - INTERVAL '3 days'))
        OR (status = 'cancelled' AND current_period_end > NOW()))
      ORDER BY (status = 'active' AND auto_renew) DESC, updated_at DESC LIMIT 1`,
    [userId],
  ).catch(() => ({ rows: [] as never[] }));
  const row = rows[0];
  return row ? { id: row.id, plan: row.plan, paypalSubscriptionId: row.paypal_subscription_id, source: row.billing_source ?? 'paypal_subscription', autoRenew: row.auto_renew, periodEnd: row.current_period_end } : null;
}

/** Monthly credits of a plan (internal), for comparing plans; unknown plans count as 0. */
function planCredits(plan: string): number {
  const product = (PRODUCTS as Record<string, { credits: number; mode: string }>)[plan];
  return product && product.mode === 'subscription' ? product.credits : 0;
}

/** True when moving from `current` to `target` is an upgrade (more credits), or the current plan is from before Nov 2026. */
export function isUpgrade(current: string, target: string): boolean {
  if (!(PLAN_IDS as readonly string[]).includes(current)) return true;
  return planCredits(target) > planCredits(current);
}

/**
 * One monthly plan per account, and a plan can only be changed upwards. A new plan starts today with its full credits;
 * the previous plan then stops renewing automatically (retireOtherPlans), so nobody is ever billed twice a month.
 */
export async function assertCanSubscribe(userId: string, target: string): Promise<void> {
  const current = await currentPlanOf(userId);
  if (!current || !current.autoRenew) return;
  if (current.plan === target) throw new AppError('You are already on this plan.', 409, 'ALREADY_SUBSCRIBED');
  if (!isUpgrade(current.plan, target)) throw new AppError('You can move to a bigger plan, or buy credits when yours run out.', 409, 'ALREADY_SUBSCRIBED');
}

/** @deprecated kept for callers that only need the old rule */
export async function assertNoActivePlan(userId: string, target = ''): Promise<void> {
  await assertCanSubscribe(userId, target);
}

/** Top-ups are for members: someone on a plan whose credits ran out. Everyone else chooses a plan first. */
export async function assertCanTopUp(userId: string): Promise<void> {
  if (!(await currentPlanOf(userId))) throw new AppError('Credits are added to a plan. Choose a plan first.', 403, 'PLAN_REQUIRED');
}

/**
 * After a new plan is active, every other renewing plan of the account stops renewing (it keeps its paid month and
 * the credits it already gave). Safe to call more than once.
 */
export async function retireOtherPlans(userId: string, keep: { paypalSubscriptionId?: string | null; localId?: string | null }): Promise<number> {
  const { rows } = await query<{ id: string; paypal_subscription_id: string | null; billing_source: string | null }>(
    `SELECT id, paypal_subscription_id, billing_source FROM subscriptions
      WHERE user_id = $1 AND status = 'active' AND auto_renew = true
        AND ($2::text IS NULL OR paypal_subscription_id IS DISTINCT FROM $2)
        AND ($3::uuid IS NULL OR id <> $3)`,
    [userId, keep.paypalSubscriptionId ?? null, keep.localId ?? null],
  ).catch(() => ({ rows: [] as never[] }));
  let retired = 0;
  for (const row of rows) {
    if (row.billing_source !== 'paypal_card' && row.paypal_subscription_id) {
      await paypalFetch(`/v1/billing/subscriptions/${encodeURIComponent(row.paypal_subscription_id)}/cancel`, { method: 'POST', body: { reason: 'Moved to a bigger plan' } })
        .catch((error) => logger.warn({ err: error, subscriptionId: row.paypal_subscription_id }, '[paypal] old plan cancel needs a retry'));
    }
    await query("UPDATE subscriptions SET auto_renew=false,status='cancelled',provider_status='CANCELLED',updated_at=NOW() WHERE id=$1 AND user_id=$2", [row.id, userId]);
    retired += 1;
  }
  if (retired) logger.info({ userId, retired }, '[paypal] previous plan stops renewing after an upgrade');
  return retired;
}

/** What can be bought today. Everything else in PRODUCTS exists only for existing subscribers and payment history. */
export const PLAN_IDS = ['lk_plus', 'lk_pro', 'lk_max'] as const;
export const TOPUP_IDS = ['lk_topup_s', 'lk_topup_m', 'lk_topup_l'] as const;
export const PURCHASABLE_IDS = [...PLAN_IDS, ...TOPUP_IDS] as const;
export type PlanId = typeof PLAN_IDS[number];
export type TopupId = typeof TOPUP_IDS[number];

const CHECKOUT_FEE_RATE = 0.0401;
const CHECKOUT_FIXED_FEE_USD = 0.35;

function roundMoney(value: number) {
  return Math.round((Number(value) + Number.EPSILON) * 100) / 100;
}

/**
 * Customer-facing prices stay unchanged until checkout.
 * At checkout we gross the charge up to cover the configured payment fee,
 * then use a clean x.99 total.
 */
export function checkoutTotalUsd(baseAmountUsd: number) {
  const base = roundMoney(Math.max(0, Number(baseAmountUsd) || 0));
  if (base <= 0) return 0;
  const minimumGross = (base + CHECKOUT_FIXED_FEE_USD) / (1 - CHECKOUT_FEE_RATE);
  let marketingTotal = Math.floor(minimumGross) + 0.99;
  if (marketingTotal + 0.000001 < minimumGross) marketingTotal += 1;
  return roundMoney(marketingTotal);
}

export function checkoutFeeUsd(baseAmountUsd: number) {
  const base = roundMoney(Math.max(0, Number(baseAmountUsd) || 0));
  return roundMoney(Math.max(0, checkoutTotalUsd(base) - base));
}

export type ProductId = keyof typeof PRODUCTS;
/** Every monthly product PayPal may bill: the legacy ones keep renewing for existing subscribers. */
export const SUBSCRIPTION_PRODUCT_IDS = ['creator', 'pro', 'agency', ...PLAN_IDS] as const;
export type SubscriptionProductId = typeof SUBSCRIPTION_PRODUCT_IDS[number];
// Bumped when the plan list changes: the stored runtime is rebuilt, existing PayPal plans are found again by name and
// only the missing ones are created.
const PAYPAL_PRICING_VERSION = '2026-11-linklest-plans-v1';

interface PayPalRuntimeSettings {
  environment: 'sandbox' | 'live';
  pricingVersion: string;
  webhookId: string;
  productId: string;
  planIds: Record<SubscriptionProductId, string>;
}

export type PayPalConnectionState = 'not_checked' | 'ready' | 'credentials_rejected' | 'unavailable';
let paypalConnectionState: PayPalConnectionState = 'not_checked';

interface PendingPayment {
  user_id: string;
  amount_usd: string | number;
  currency: string;
  credits_granted: number;
  plan: string | null;
  status: string;
}

const SUBSCRIPTION_IDS: readonly SubscriptionProductId[] = SUBSCRIPTION_PRODUCT_IDS;
const WEBHOOK_EVENTS = [
  'PAYMENT.CAPTURE.COMPLETED',
  'PAYMENT.CAPTURE.REFUNDED',
  'PAYMENT.CAPTURE.REVERSED',
  'VAULT.PAYMENT-TOKEN.CREATED',
  'VAULT.PAYMENT-TOKEN.DELETED',
  'PAYMENT.SALE.COMPLETED',
  'PAYMENT.SALE.REFUNDED',
  'PAYMENT.SALE.REVERSED',
  'BILLING.SUBSCRIPTION.CREATED',
  'BILLING.SUBSCRIPTION.ACTIVATED',
  'BILLING.SUBSCRIPTION.UPDATED',
  'BILLING.SUBSCRIPTION.CANCELLED',
  'BILLING.SUBSCRIPTION.EXPIRED',
  'BILLING.SUBSCRIPTION.SUSPENDED',
  'BILLING.SUBSCRIPTION.PAYMENT.FAILED',
];

export function normalizePayPalEnvironment(value: unknown): 'sandbox' | 'live' {
  const normalized = String(value ?? '').trim().toLowerCase();
  return ['live', 'production', 'prod'].includes(normalized) ? 'live' : 'sandbox';
}

function paypalEnvironment(): 'sandbox' | 'live' {
  return normalizePayPalEnvironment(process.env.PAYPAL_ENV);
}

export function getPayPalReadiness() {
  return {
    configured: Boolean(process.env.PAYPAL_CLIENT_ID?.trim() && process.env.PAYPAL_CLIENT_SECRET?.trim()),
    environment: paypalEnvironment(),
    connection: paypalConnectionState,
  };
}

function paypalBase() {
  return paypalEnvironment() === 'live' ? 'https://api-m.paypal.com' : 'https://api-m.sandbox.paypal.com';
}

function appUrl() {
  const raw = (process.env.NEXT_PUBLIC_APP_URL ?? 'http://127.0.0.1:3001').replace(/\/$/, '');
  let parsed: URL;
  try { parsed = new URL(raw); }
  catch { throw new AppError('The application URL is not configured correctly.', 503, 'APP_URL_NOT_CONFIGURED'); }
  if (!['http:', 'https:'].includes(parsed.protocol)) throw new AppError('The application URL is not configured correctly.', 503, 'APP_URL_NOT_CONFIGURED');
  return parsed.toString().replace(/\/$/, '');
}

let cachedToken: { value: string; expiresAt: number } | null = null;

async function getAccessToken(): Promise<string> {
  const clientId = process.env.PAYPAL_CLIENT_ID?.trim();
  const clientSecret = process.env.PAYPAL_CLIENT_SECRET?.trim();
  if (!clientId || !clientSecret) {
    paypalConnectionState = 'credentials_rejected';
    throw new AppError('Checkout is not configured yet.', 503, 'BILLING_NOT_CONFIGURED');
  }
  if (cachedToken && cachedToken.expiresAt > Date.now() + 30_000) return cachedToken.value;
  const basic = Buffer.from(`${clientId}:${clientSecret}`).toString('base64');
  let response: globalThis.Response;
  try {
    response = await fetch(`${paypalBase()}/v1/oauth2/token`, {
      method: 'POST',
      headers: { authorization: `Basic ${basic}`, 'content-type': 'application/x-www-form-urlencoded' },
      body: 'grant_type=client_credentials',
      signal: AbortSignal.timeout(20_000),
    });
  } catch (error) {
    paypalConnectionState = 'unavailable';
    logger.error({ err: error, environment: paypalEnvironment() }, '[paypal] OAuth network request failed');
    throw new AppError('The checkout service could not be reached. Please try again shortly.', 502, 'PAYPAL_REQUEST_FAILED');
  }
  const body = await response.text();
  if (!response.ok) {
    let providerCode = '';
    try { providerCode = String((JSON.parse(body) as { error?: unknown }).error ?? ''); }
    catch { providerCode = ''; }
    const rejected = response.status === 401 || providerCode === 'invalid_client';
    paypalConnectionState = rejected ? 'credentials_rejected' : 'unavailable';
    logger.error({ status: response.status, providerCode, environment: paypalEnvironment() }, '[paypal] OAuth failed');
    if (rejected) {
      throw new AppError(
        'Checkout credentials were rejected. The Client ID, Secret, and live/sandbox mode must belong to the same REST application.',
        503,
        'PAYPAL_AUTH_FAILED',
      );
    }
    throw new AppError('The checkout service could not authenticate right now.', 502, 'PAYPAL_AUTH_FAILED');
  }
  let data: { access_token?: string; expires_in?: number } = {};
  try { data = JSON.parse(body) as typeof data; }
  catch { data = {}; }
  if (!data.access_token) {
    paypalConnectionState = 'unavailable';
    throw new AppError('The checkout service returned an invalid authentication response.', 502, 'PAYPAL_AUTH_FAILED');
  }
  paypalConnectionState = 'ready';
  cachedToken = { value: data.access_token, expiresAt: Date.now() + Math.max(60, Number(data.expires_in) || 300) * 1000 };
  return cachedToken.value;
}

async function paypalFetch(path: string, init: { method: string; body?: unknown; idempotencyKey?: string }) {
  const token = await getAccessToken();
  let response: globalThis.Response;
  try {
    response = await fetch(`${paypalBase()}${path}`, {
      method: init.method,
      headers: {
        authorization: `Bearer ${token}`,
        'content-type': 'application/json',
        accept: 'application/json',
        ...(init.idempotencyKey ? { 'PayPal-Request-Id': init.idempotencyKey } : {}),
      },
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
      signal: AbortSignal.timeout(25_000),
    });
  } catch (error) {
    logger.error({ err: error, path }, '[paypal] network request failed');
    throw new AppError('The payment service is temporarily unavailable.', 502, 'PAYPAL_REQUEST_FAILED');
  }
  const raw = await response.text();
  let data: Record<string, unknown> = {};
  if (raw) {
    try { data = JSON.parse(raw) as Record<string, unknown>; }
    catch { data = {}; }
  }
  if (!response.ok) {
    logger.error({ status: response.status, path, response: raw.slice(0, 500) }, '[paypal] API error');
    throw new AppError('The payment service could not process this request.', 502, 'PAYPAL_REQUEST_FAILED');
  }
  return data;
}

export function approveLink(links: unknown): string | null {
  if (!Array.isArray(links)) return null;
  const found = links.find((link) => link && typeof link === 'object' && ['approve', 'payer-action'].includes(String((link as { rel?: string }).rel)));
  const href = (found as { href?: unknown } | undefined)?.href;
  if (typeof href !== 'string') return null;
  try {
    const url = new URL(href);
    return url.protocol === 'https:' && /(^|\.)paypal\.com$/i.test(url.hostname) ? href : null;
  } catch { return null; }
}

function moneyToCents(value: unknown): number | null {
  if (typeof value !== 'string' && typeof value !== 'number') return null;
  const normalized = String(value);
  if (!/^\d+(?:\.\d{1,2})?$/.test(normalized)) return null;
  const [whole, fraction = ''] = normalized.split('.');
  const cents = Number(whole) * 100 + Number(fraction.padEnd(2, '0'));
  return Number.isSafeInteger(cents) ? cents : null;
}

/** Pure validation used by both redirect and webhook paths before any grant. */
export function validateCompletedOrder(
  order: Record<string, unknown>,
  expected: { orderId: string; userId: string; amountUsd: number; currency: string },
): { captureId: string; payerId: string | null } {
  if (order.id !== expected.orderId || order.status !== 'COMPLETED') throw new Error('Order is not completed.');
  const units = Array.isArray(order.purchase_units) ? order.purchase_units as Array<Record<string, unknown>> : [];
  if (units.length !== 1 || units[0]?.custom_id !== expected.userId) throw new Error('Order account does not match.');
  const captures = ((units[0]?.payments as { captures?: unknown } | undefined)?.captures ?? []) as unknown;
  if (!Array.isArray(captures) || captures.length < 1) throw new Error('Order has no completed capture.');
  const completed = captures.filter((capture): capture is Record<string, unknown> => Boolean(capture) && typeof capture === 'object' && (capture as { status?: unknown }).status === 'COMPLETED');
  if (!completed.length) throw new Error('Order has no completed capture.');
  const expectedCents = moneyToCents(expected.amountUsd);
  let capturedCents = 0;
  let captureId = '';
  for (const capture of completed) {
    const amount = capture.amount as { value?: unknown; currency_code?: unknown } | undefined;
    if (String(amount?.currency_code ?? '').toUpperCase() !== expected.currency.toUpperCase()) throw new Error('Order currency does not match.');
    const cents = moneyToCents(amount?.value);
    if (cents === null) throw new Error('Order amount is invalid.');
    capturedCents += cents;
    if (!captureId && typeof capture.id === 'string') captureId = capture.id;
  }
  if (expectedCents === null || capturedCents !== expectedCents || !captureId) throw new Error('Order amount does not match.');
  const payer = order.payer as { payer_id?: unknown } | undefined;
  return { captureId, payerId: typeof payer?.payer_id === 'string' ? payer.payer_id : null };
}

function parseRuntime(value: unknown): PayPalRuntimeSettings | null {
  const result = z.object({
    environment: z.enum(['sandbox', 'live']),
    pricingVersion: z.literal(PAYPAL_PRICING_VERSION),
    webhookId: z.string().min(3),
    productId: z.string().min(3),
    planIds: z.object(Object.fromEntries(SUBSCRIPTION_PRODUCT_IDS.map((id) => [id, z.string().min(3)])) as Record<SubscriptionProductId, z.ZodString>),
  }).safeParse(value);
  return result.success && result.data.environment === paypalEnvironment() ? result.data : null;
}

async function loadRuntimeSettings(): Promise<PayPalRuntimeSettings | null> {
  const { rows } = await query<{ value: unknown }>("SELECT value FROM system_settings WHERE key='paypal_runtime' LIMIT 1");
  return parseRuntime(rows[0]?.value);
}

async function saveRuntimeSettings(settings: PayPalRuntimeSettings) {
  await query(
    `INSERT INTO system_settings(key,value) VALUES ('paypal_runtime',$1::jsonb)
     ON CONFLICT(key) DO UPDATE SET value=EXCLUDED.value,updated_at=NOW()`,
    [JSON.stringify(settings)],
  );
}

const reconciledWebhookIds = new Set<string>();

async function ensureWebhookEvents(webhookId: string) {
  if (reconciledWebhookIds.has(webhookId)) return;
  const current = await paypalFetch(`/v1/notifications/webhooks/${encodeURIComponent(webhookId)}`, { method: 'GET' });
  const currentEvents = Array.isArray(current.event_types)
    ? (current.event_types as Array<Record<string, unknown>>)
        .map((item) => typeof item.name === 'string' ? item.name : '')
        .filter(Boolean)
    : [];
  const currentSet = new Set(currentEvents);
  const missing = WEBHOOK_EVENTS.filter((name) => !currentSet.has(name));
  if (missing.length) {
    await paypalFetch(`/v1/notifications/webhooks/${encodeURIComponent(webhookId)}`, {
      method: 'PATCH',
      body: [{ op: 'replace', path: '/event_types', value: WEBHOOK_EVENTS.map((name) => ({ name })) }],
    });
    logger.info({ webhookId, addedEvents: missing }, '[paypal] webhook subscriptions updated');
  }
  reconciledWebhookIds.add(webhookId);
}

async function ensureWebhookId(): Promise<string> {
  const configured = process.env.PAYPAL_WEBHOOK_ID?.trim();
  if (configured) {
    await ensureWebhookEvents(configured);
    return configured;
  }
  const url = `${appUrl()}/api/paypal/webhook`;
  if (!url.startsWith('https://')) throw new AppError('A public HTTPS application URL is required before checkout can be enabled.', 503, 'PAYPAL_WEBHOOK_NOT_CONFIGURED');
  const existing = await paypalFetch('/v1/notifications/webhooks?page_size=20', { method: 'GET' });
  const webhooks = Array.isArray(existing.webhooks) ? existing.webhooks as Array<Record<string, unknown>> : [];
  const match = webhooks.find((item) => item.url === url && typeof item.id === 'string');
  if (match?.id) {
    const id = String(match.id);
    await ensureWebhookEvents(id);
    return id;
  }
  const created = await paypalFetch('/v1/notifications/webhooks', {
    method: 'POST',
    idempotencyKey: `webhook-${paypalEnvironment()}-${Buffer.from(url).toString('base64url').slice(0, 40)}`,
    body: { url, event_types: WEBHOOK_EVENTS.map((name) => ({ name })) },
  });
  if (typeof created.id !== 'string') throw new AppError('Payment notifications could not be configured.', 503, 'PAYPAL_WEBHOOK_NOT_CONFIGURED');
  reconciledWebhookIds.add(created.id);
  return created.id;
}

/**
 * PayPal finds the subscription catalog product and its monthly plans BY NAME, and existing subscribers are attached to
 * the plans created under these names. They are lookup keys inside PayPal, not text on this site, so they keep the name
 * the catalog was created with. Renaming them would create a second set of plans and stop renewals of current
 * subscribers from matching. See docs/company/BRAND.md ("Internal names kept on purpose") for the migration steps.
 */
const PAYPAL_CATALOG_PRODUCT_NAME = 'AiWebVideo Production Credits';
const PAYPAL_CATALOG_PRODUCT_DESCRIPTION = 'Monthly production-credit plans for AiWebVideo';
const PAYPAL_PLAN_NAME_PREFIX = 'AiWebVideo';

async function ensureCatalogProductId(): Promise<string> {
  const listed = await paypalFetch('/v1/catalogs/products?page_size=20&page=1&total_required=true', { method: 'GET' });
  const products = Array.isArray(listed.products) ? listed.products as Array<Record<string, unknown>> : [];
  const existing = products.find((item) => item.name === PAYPAL_CATALOG_PRODUCT_NAME && typeof item.id === 'string');
  if (existing?.id) return String(existing.id);
  const created = await paypalFetch('/v1/catalogs/products', {
    method: 'POST',
    idempotencyKey: `catalog-${paypalEnvironment()}-aiwebvideo`,
    body: { name: PAYPAL_CATALOG_PRODUCT_NAME, description: PAYPAL_CATALOG_PRODUCT_DESCRIPTION, type: 'SERVICE', category: 'SOFTWARE' },
  });
  if (typeof created.id !== 'string') throw new AppError('Subscription products could not be configured.', 503, 'PAYPAL_PLANS_NOT_CONFIGURED');
  return created.id;
}

async function ensurePlanIds(productId: string): Promise<Record<SubscriptionProductId, string>> {
  // Read every page: existing subscribers' plans must be found again by name, never re-created.
  const plans: Array<Record<string, unknown>> = [];
  for (let page = 1; page <= 10; page += 1) {
    const listed = await paypalFetch(`/v1/billing/plans?product_id=${encodeURIComponent(productId)}&page_size=20&page=${page}&total_required=true`, { method: 'GET' });
    const batch = Array.isArray(listed.plans) ? listed.plans as Array<Record<string, unknown>> : [];
    plans.push(...batch);
    if (batch.length < 20) break;
  }
  const planIds = {} as Record<SubscriptionProductId, string>;
  for (const id of SUBSCRIPTION_IDS) {
    const product = PRODUCTS[id];
    const billedAmountUsd = checkoutTotalUsd(product.amountUsd);
    const planName = `${PAYPAL_PLAN_NAME_PREFIX} ${product.name} Monthly · ${billedAmountUsd.toFixed(2)}`;
    const existing = plans.find((item) => item.name === planName && item.status === 'ACTIVE' && typeof item.id === 'string');
    if (existing?.id) {
      planIds[id] = String(existing.id);
      continue;
    }
    const created = await paypalFetch('/v1/billing/plans', {
      method: 'POST',
      idempotencyKey: `plan-${paypalEnvironment()}-${id}-${billedAmountUsd}`,
      body: {
        product_id: productId,
        name: planName,
        description: `${customerCredits(product.credits).toLocaleString('en-US')} ${BRAND.name} credits each month`,
        status: 'ACTIVE',
        billing_cycles: [{
          frequency: { interval_unit: 'MONTH', interval_count: 1 },
          tenure_type: 'REGULAR', sequence: 1, total_cycles: 0,
          pricing_scheme: { fixed_price: { value: billedAmountUsd.toFixed(2), currency_code: 'USD' } },
        }],
        payment_preferences: {
          auto_bill_outstanding: true,
          setup_fee: { value: '0.00', currency_code: 'USD' },
          setup_fee_failure_action: 'CONTINUE', payment_failure_threshold: 3,
        },
      },
    });
    if (typeof created.id !== 'string') throw new AppError('Subscription plans could not be configured.', 503, 'PAYPAL_PLANS_NOT_CONFIGURED');
    planIds[id] = created.id;
  }
  return planIds;
}

let runtimeSetup: Promise<PayPalRuntimeSettings> | null = null;

async function ensureRuntimeSettings(): Promise<PayPalRuntimeSettings> {
  const stored = await loadRuntimeSettings();
  if (stored) {
    await ensureWebhookEvents(stored.webhookId);
    return stored;
  }
  runtimeSetup ??= (async () => {
    const webhookId = await ensureWebhookId();
    const productId = await ensureCatalogProductId();
    const planIds = await ensurePlanIds(productId);
    const settings: PayPalRuntimeSettings = { environment: paypalEnvironment(), pricingVersion: PAYPAL_PRICING_VERSION, webhookId, productId, planIds };
    await saveRuntimeSettings(settings);
    logger.info({ environment: settings.environment }, '[paypal] checkout catalog and webhook are ready');
    return settings;
  })();
  try { return await runtimeSetup; }
  finally { runtimeSetup = null; }
}

type Attempt = { count: number; resetAt: number };
const checkoutAttempts = new Map<string, Attempt>();

function allowCheckout(key: string): boolean {
  const now = Date.now();
  const current = checkoutAttempts.get(key);
  if (!current || current.resetAt <= now) {
    checkoutAttempts.set(key, { count: 1, resetAt: now + 10 * 60_000 });
    return true;
  }
  if (current.count >= 12) return false;
  current.count += 1;
  if (checkoutAttempts.size > 5_000) for (const [entry, value] of checkoutAttempts) if (value.resetAt <= now) checkoutAttempts.delete(entry);
  return true;
}

router.post('/checkout', requireAuth, async (req, res) => {
  try {
    if (!allowCheckout(`user:${req.user!.id}`) || !allowCheckout(`ip:${req.ip ?? 'unknown'}`)) {
      throw new AppError('Too many checkout attempts. Please wait a few minutes.', 429, 'RATE_LIMITED');
    }
    // Only today's catalog can be bought; legacy products exist for renewals and history.
    const { plan, jobId } = z.object({ plan: z.enum(PURCHASABLE_IDS), jobId: z.string().uuid().optional() }).parse(req.body);
    const product = PRODUCTS[plan];
    const runtime = await ensureRuntimeSettings();

    if (product.mode === 'subscription') {
      await assertCanSubscribe(req.user!.id, plan);
      const data = await paypalFetch('/v1/billing/subscriptions', {
        method: 'POST',
        idempotencyKey: `subscription-${req.user!.id}-${plan}-${randomUUID()}`,
        body: {
          plan_id: runtime.planIds[plan as SubscriptionProductId], custom_id: req.user!.id,
          subscriber: { email_address: req.user!.email },
          application_context: {
            brand_name: BRAND.name,
            return_url: `${appUrl()}/dashboard?checkout=success${jobId ? `&job=${encodeURIComponent(jobId)}` : ''}`,
            cancel_url: `${appUrl()}/pricing?checkout=cancelled`, user_action: 'SUBSCRIBE_NOW',
          },
        },
      });
      const url = approveLink(data.links);
      const subscriptionId = typeof data.id === 'string' ? data.id : '';
      if (!url || !subscriptionId) throw new AppError('The payment service did not return a checkout URL.', 502, 'CHECKOUT_FAILED');
      // The site approves it in the PayPal button's popup (subscriptionId); checkoutUrl stays for older clients.
      res.json({ checkoutUrl: url, subscriptionId });
      return;
    }

    await assertCanTopUp(req.user!.id);
    const growth = WELCOME_OFFER_PRODUCTS.has(plan)
      ? await settleGrowthCredits(req.user!.id).catch(() => null)
      : null;
    const baseCheckoutAmountUsd = growth?.active
      ? marginSafeWelcomePrice({
          productId: plan,
          amountUsd: product.amountUsd,
          purchasedInternalCredits: product.credits,
        })
      : product.amountUsd;
    const checkoutAmountUsd = checkoutTotalUsd(baseCheckoutAmountUsd);
    const welcomeDiscountApplied = baseCheckoutAmountUsd < product.amountUsd;

    const data = await paypalFetch('/v2/checkout/orders', {
      method: 'POST',
      idempotencyKey: `order-${req.user!.id}-${plan}-${randomUUID()}`,
      body: {
        intent: 'CAPTURE',
        purchase_units: [{
          custom_id: req.user!.id,
          description: `${BRAND.name} ${product.name}${welcomeDiscountApplied ? ' · 20% welcome offer' : ''}`,
          amount: { currency_code: 'USD', value: checkoutAmountUsd.toFixed(2) },
        }],
        payment_source: { paypal: { experience_context: {
          brand_name: BRAND.name, user_action: 'PAY_NOW',
          return_url: `${appUrl()}/api/paypal/return${jobId ? `?job=${encodeURIComponent(jobId)}` : ''}`,
          cancel_url: `${appUrl()}/pricing?checkout=cancelled`,
        } } },
      },
    });
    const orderId = typeof data.id === 'string' ? data.id : '';
    const url = approveLink(data.links);
    if (!orderId || !url) throw new AppError('The payment service did not return a valid order.', 502, 'CHECKOUT_FAILED');
    await query(
      `INSERT INTO payments(user_id,provider,provider_ref,kind,amount_usd,currency,credits_granted,plan,product_id,status)
       VALUES ($1,'paypal',$2,'one_time',$3,'USD',$4,$5,$6,'pending') ON CONFLICT(provider,provider_ref) DO NOTHING`,
      [req.user!.id, orderId, checkoutAmountUsd, product.credits, product.plan, plan],
    );
    res.json({ checkoutUrl: url });
  } catch (error) { sendError(res, error); }
});

router.get('/return', async (req, res) => {
  const orderId = typeof req.query.token === 'string' ? req.query.token : '';
  const jobId = typeof req.query.job === 'string' && /^[0-9a-f-]{36}$/i.test(req.query.job) ? req.query.job : '';
  const redirectFail = `${appUrl()}/pricing?checkout=failed`;
  if (!/^[A-Z0-9-]{8,40}$/i.test(orderId)) {
    res.redirect(redirectFail);
    return;
  }
  try {
    try {
      const captured = await paypalFetch(`/v2/checkout/orders/${encodeURIComponent(orderId)}/capture`, { method: 'POST', idempotencyKey: `capture-${orderId}` });
      await grantOneTimePayment(orderId, captured);
    } catch (captureError) {
      // A refreshed return URL can receive an "already captured" response.
      // Re-read the order and rely on local/idempotent payment state before failing.
      logger.warn({ err: captureError, orderId }, '[paypal] capture response needs reconciliation');
      await grantOneTimePayment(orderId);
    }
    res.redirect(`${appUrl()}/dashboard?checkout=success${jobId ? `&job=${encodeURIComponent(jobId)}` : ''}`);
  } catch (error) {
    logger.error({ err: error, orderId }, '[paypal] capture return failed');
    res.redirect(redirectFail);
  }
});

async function grantOneTimePayment(orderId: string, suppliedOrder?: Record<string, unknown>) {
  const { rows } = await query<PendingPayment>(
    `SELECT user_id,amount_usd,currency,credits_granted,plan,status FROM payments
     WHERE provider='paypal' AND provider_ref=$1 LIMIT 1`, [orderId],
  );
  const payment = rows[0];
  if (!payment) throw new Error('Unknown order.');
  if (payment.status === 'paid') {
    await sendOneTimeReceipt(orderId, payment);
    return;
  }
  const order = suppliedOrder ?? await paypalFetch(`/v2/checkout/orders/${encodeURIComponent(orderId)}`, { method: 'GET' });
  const verified = validateCompletedOrder(order, { orderId, userId: payment.user_id, amountUsd: Number(payment.amount_usd), currency: payment.currency });
  await grantCreditsOnce({ key: `paypal:order:${orderId}`, userId: payment.user_id, credits: payment.credits_granted, reason: `Completed purchase ${orderId}` });
  await query("UPDATE payments SET status='paid',provider_capture_ref=$2 WHERE provider='paypal' AND provider_ref=$1", [orderId, verified.captureId]);
  if (verified.payerId) await query('UPDATE users SET paypal_payer_id=$1,updated_at=NOW() WHERE id=$2', [verified.payerId, payment.user_id]);
  await sendOneTimeReceipt(orderId, payment);
}

/**
 * Called by the in-page PayPal button right after the customer approves a subscription. It records the subscription
 * for this account so the plan shows at once; the credits themselves are granted by the PAYMENT.SALE.COMPLETED webhook
 * (once per sale), exactly as before. Never grants anything by itself.
 */
router.post('/subscriptions/confirm', requireAuth, async (req, res) => {
  try {
    const { subscriptionId } = z.object({ subscriptionId: z.string().regex(/^I-[A-Z0-9]{6,30}$/i) }).parse(req.body);
    const remote = await paypalFetch(`/v1/billing/subscriptions/${encodeURIComponent(subscriptionId)}`, { method: 'GET' });
    if (remote.custom_id !== req.user!.id) throw new AppError('This subscription belongs to another account.', 403, 'FORBIDDEN');
    const planId = typeof remote.plan_id === 'string' ? remote.plan_id : '';
    const matched = planId ? await subscriptionProduct(planId) : null;
    if (!matched) throw new AppError('Unknown plan.', 400, 'BAD_REQUEST');
    const providerStatus = String(remote.status ?? '').toUpperCase() || 'UNKNOWN';
    const active = ['ACTIVE', 'APPROVED'].includes(providerStatus);
    const dates = subscriptionDates(remote);
    await query(
      `INSERT INTO subscriptions(
         user_id,paypal_subscription_id,plan,status,auto_renew,current_period_start,current_period_end,provider_status,updated_at
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,NOW())
       ON CONFLICT(paypal_subscription_id) DO UPDATE SET
         status=EXCLUDED.status, auto_renew=EXCLUDED.auto_renew,
         current_period_start=COALESCE(EXCLUDED.current_period_start,subscriptions.current_period_start),
         current_period_end=COALESCE(EXCLUDED.current_period_end,subscriptions.current_period_end),
         provider_status=EXCLUDED.provider_status, updated_at=NOW()`,
      [req.user!.id, subscriptionId, matched.product.plan, active ? 'active' : providerStatus.toLowerCase(), active, dates.start, dates.end, providerStatus],
    );
    if (active) await retireOtherPlans(req.user!.id, { paypalSubscriptionId: subscriptionId });
    res.setHeader('Cache-Control', 'private, no-store');
    res.json({ ok: true, active, plan: matched.id });
  } catch (error) { sendError(res, error); }
});

router.get('/subscriptions', requireAuth, async (req, res) => {
  try {
    const { rows } = await query<{ id: string; plan: string; status: string; auto_renew: boolean; current_period_start: Date | null; current_period_end: Date | null; last_payment_failed_at: Date | null; billing_source: string | null; brand: string | null; last_digits: string | null }>(
      `SELECT s.id,s.plan,s.status,s.auto_renew,s.current_period_start,s.current_period_end,s.last_payment_failed_at,s.billing_source,
              m.brand,m.last_digits
         FROM subscriptions s LEFT JOIN paypal_saved_payment_methods m ON m.id = s.payment_method_id AND m.user_id = s.user_id
        WHERE s.user_id=$1 ORDER BY (s.status='active') DESC,s.updated_at DESC LIMIT 20`, [req.user!.id],
    ).catch(async () => query<{ id: string; plan: string; status: string; auto_renew: boolean; current_period_start: Date | null; current_period_end: Date | null; last_payment_failed_at: Date | null; billing_source: string | null; brand: string | null; last_digits: string | null }>(
      // Before the saved-card tables exist (fresh install): the same list without the card.
      `SELECT id,plan,status,auto_renew,current_period_start,current_period_end,last_payment_failed_at,NULL::text AS billing_source,NULL::text AS brand,NULL::text AS last_digits
         FROM subscriptions WHERE user_id=$1 ORDER BY (status='active') DESC,updated_at DESC LIMIT 20`, [req.user!.id],
    ));
    res.json({ subscriptions: rows.map((item) => ({
      id: item.id, plan: item.plan, status: item.status, autoRenew: item.auto_renew,
      currentPeriodStart: item.current_period_start, currentPeriodEnd: item.current_period_end,
      lastPaymentFailedAt: item.last_payment_failed_at,
      // 'paypal_card': renewed by this server from a saved card (can be resumed); otherwise a PayPal subscription.
      source: item.billing_source === 'paypal_card' ? 'card' : 'paypal',
      card: item.last_digits ? { brand: item.brand ?? 'CARD', lastDigits: item.last_digits } : null,
    })) });
  } catch (error) { sendError(res, error); }
});

router.get('/billing-history', requireAuth, async (req, res) => {
  try {
    const { rows } = await query<{
      id: string; provider_ref: string; kind: string; amount_usd: string | number; currency: string;
      credits_granted: number; plan: string | null; status: string; created_at: Date;
    }>(
      `SELECT id,provider_ref,kind,amount_usd,currency,credits_granted,plan,status,created_at
       FROM payments WHERE user_id=$1 ORDER BY created_at DESC LIMIT 60`,
      [req.user!.id],
    );
    res.json({ payments: rows.map((row) => ({
      id: row.id,
      reference: row.provider_ref,
      kind: row.kind,
      amountUsd: Number(row.amount_usd),
      currency: row.currency,
      // Visible credits, as people see them everywhere else.
      creditsGranted: customerCredits(row.credits_granted),
      plan: row.plan,
      status: row.status,
      createdAt: row.created_at,
    })) });
  } catch (error) { sendError(res, error); }
});

router.post('/subscriptions/:id/cancel', requireAuth, async (req, res) => {
  try {
    const id = z.string().uuid().parse(req.params.id);
    const { rows } = await query<{ paypal_subscription_id: string; status: string; plan: string; current_period_end: Date | null }>(
      'SELECT paypal_subscription_id,status,plan,current_period_end FROM subscriptions WHERE id=$1 AND user_id=$2', [id, req.user!.id],
    );
    const subscription = rows[0];
    if (!subscription?.paypal_subscription_id) throw new AppError('Subscription not found.', 404, 'NOT_FOUND');
    if (subscription.status !== 'cancelled') {
      await paypalFetch(`/v1/billing/subscriptions/${encodeURIComponent(subscription.paypal_subscription_id)}/cancel`, { method: 'POST', body: { reason: 'Cancelled by customer' } });
      await query("UPDATE subscriptions SET auto_renew=false,status='cancelled',provider_status='CANCELLED',updated_at=NOW() WHERE id=$1 AND user_id=$2", [id, req.user!.id]);
    }
    await sendBillingOnce(`subscription:cancelled:${subscription.paypal_subscription_id}`, req.user!.id, 'subscription_cancelled', (email) =>
      sendSubscriptionCancelledEmail({
        to: email,
        plan: subscription.plan,
        periodEnd: subscription.current_period_end?.toISOString().slice(0, 10) ?? null,
      }),
    );
    res.json({ ok: true });
  } catch (error) { sendError(res, error); }
});

async function once(eventId: string, action: () => Promise<void>) {
  const { rowCount } = await query('INSERT INTO paypal_events(event_id) VALUES ($1) ON CONFLICT DO NOTHING RETURNING event_id', [eventId]);
  if (!rowCount) return;
  try { await action(); }
  catch (error) {
    await query('DELETE FROM paypal_events WHERE event_id=$1', [eventId]).catch(() => {});
    throw error;
  }
}

async function verifyWebhookSignature(headers: Record<string, unknown>, body: unknown): Promise<boolean> {
  const runtime = await ensureRuntimeSettings();
  const requiredHeaders = {
    transmission_id: headers['paypal-transmission-id'], transmission_time: headers['paypal-transmission-time'],
    cert_url: headers['paypal-cert-url'], auth_algo: headers['paypal-auth-algo'], transmission_sig: headers['paypal-transmission-sig'],
  };
  if (Object.values(requiredHeaders).some((value) => typeof value !== 'string' || !value)) return false;
  const result = await paypalFetch('/v1/notifications/verify-webhook-signature', {
    method: 'POST', body: { ...requiredHeaders, webhook_id: runtime.webhookId, webhook_event: body },
  });
  return result.verification_status === 'SUCCESS';
}

async function subscriptionProduct(planId: string): Promise<{ id: SubscriptionProductId; product: typeof PRODUCTS[SubscriptionProductId] } | null> {
  const runtime = await ensureRuntimeSettings();
  const id = SUBSCRIPTION_IDS.find((candidate) => runtime.planIds[candidate] === planId);
  return id ? { id, product: PRODUCTS[id] } : null;
}

/**
 * A plan bills its price with the payment fee added (checkoutTotalUsd, e.g. $39 → $40.99); plans created before the
 * fee was added bill the plain price. Either exact amount is valid; anything else is refused. Returns what was paid.
 */
export function verifySubscriptionSaleAmount(resource: Record<string, unknown>, priceUsd: number): number {
  const amount = resource.amount as { total?: unknown; value?: unknown; currency?: unknown; currency_code?: unknown } | undefined;
  const cents = moneyToCents(amount?.total ?? amount?.value);
  const currency = String(amount?.currency ?? amount?.currency_code ?? '').toUpperCase();
  const valid = [checkoutTotalUsd(priceUsd), priceUsd].map(moneyToCents);
  if (currency !== 'USD' || cents === null || !valid.includes(cents)) throw new Error('Subscription payment amount does not match the configured plan.');
  return cents / 100;
}

function subscriptionDates(resource: Record<string, unknown>) {
  const billing = resource.billing_info as { next_billing_time?: unknown; last_payment?: { time?: unknown } } | undefined;
  const start = typeof billing?.last_payment?.time === 'string'
    ? billing.last_payment.time
    : typeof resource.start_time === 'string'
      ? resource.start_time
      : null;
  const end = typeof billing?.next_billing_time === 'string' ? billing.next_billing_time : null;
  return { start, end };
}

async function sendBillingOnce(
  key: string,
  userId: string,
  kind: string,
  sender: (email: string) => Promise<boolean>,
) {
  const inserted = await query(
    `INSERT INTO billing_notifications(notification_key,user_id,kind)
     VALUES ($1,$2,$3) ON CONFLICT DO NOTHING RETURNING notification_key`,
    [key, userId, kind],
  );
  if (!inserted.rowCount) return false;
  try {
    const { rows } = await query<{ email: string }>('SELECT email FROM users WHERE id=$1 LIMIT 1', [userId]);
    const email = rows[0]?.email;
    if (!email || !(await sender(email))) {
      await query('DELETE FROM billing_notifications WHERE notification_key=$1', [key]).catch(() => {});
      return false;
    }
    return true;
  } catch (error) {
    await query('DELETE FROM billing_notifications WHERE notification_key=$1', [key]).catch(() => {});
    logger.warn({ err: error, kind, userId }, '[billing-email] delivery failed; notification remains retryable');
    return false;
  }
}

async function sendOneTimeReceipt(orderId: string, payment: PendingPayment) {
  await sendBillingOnce(`receipt:order:${orderId}`, payment.user_id, 'credit_purchase', (email) =>
    sendCreditPurchaseEmail({
      to: email,
      credits: customerCredits(payment.credits_granted),
      amountUsd: Number(payment.amount_usd),
      reference: orderId,
    }),
  );
  await query(
    `UPDATE payments SET invoice_emailed_at=COALESCE(invoice_emailed_at,NOW())
     WHERE provider='paypal' AND provider_ref=$1`,
    [orderId],
  ).catch(() => {});
}

async function ensureSavedPaymentMethodSchema() {
  await query('ALTER TABLE users ADD COLUMN IF NOT EXISTS paypal_customer_id TEXT');
  await query(`
    CREATE TABLE IF NOT EXISTS paypal_saved_payment_methods (
      id UUID PRIMARY KEY,
      user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      provider TEXT NOT NULL DEFAULT 'paypal',
      provider_token_ref TEXT NOT NULL,
      brand TEXT,
      last_digits TEXT,
      expiry TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      UNIQUE(provider, provider_token_ref)
    )
  `);
  await query('CREATE INDEX IF NOT EXISTS paypal_saved_payment_methods_user_idx ON paypal_saved_payment_methods(user_id, created_at DESC)');
}

async function handleVaultPaymentTokenCreated(resource: Record<string, unknown>) {
  const tokenId = typeof resource.id === 'string' ? resource.id : '';
  const customer = resource.customer as { id?: unknown; merchant_customer_id?: unknown } | undefined;
  const paypalCustomerId = typeof customer?.id === 'string' ? customer.id : '';
  const merchantCustomerId = typeof customer?.merchant_customer_id === 'string' ? customer.merchant_customer_id : '';
  const card = (resource.payment_source as { card?: Record<string, unknown> } | undefined)?.card;
  if (!tokenId || !card) return;

  await ensureSavedPaymentMethodSchema();

  let userId = '';
  const merchantUser = z.string().uuid().safeParse(merchantCustomerId);
  if (merchantUser.success) {
    const direct = await query<{ id: string }>('SELECT id FROM users WHERE id=$1 LIMIT 1', [merchantUser.data]);
    userId = direct.rows[0]?.id ?? '';
  }
  if (!userId && paypalCustomerId) {
    const matched = await query<{ id: string }>('SELECT id FROM users WHERE paypal_customer_id=$1 LIMIT 1', [paypalCustomerId]);
    userId = matched.rows[0]?.id ?? '';
  }
  if (!userId) {
    logger.warn({ tokenId, paypalCustomerId }, '[paypal] vault token created without a matching account');
    return;
  }

  if (paypalCustomerId) {
    await query('UPDATE users SET paypal_customer_id=$1,updated_at=NOW() WHERE id=$2', [paypalCustomerId, userId]);
  }

  const brand = typeof card.brand === 'string' ? card.brand : null;
  const lastDigits = typeof card.last_digits === 'string' ? card.last_digits : null;
  const expiry = typeof card.expiry === 'string' ? card.expiry : null;
  await query(
    `INSERT INTO paypal_saved_payment_methods(id,user_id,provider,provider_token_ref,brand,last_digits,expiry)
     VALUES ($1,$2,'paypal',$3,$4,$5,$6)
     ON CONFLICT(provider,provider_token_ref) DO UPDATE SET
       brand=EXCLUDED.brand,
       last_digits=EXCLUDED.last_digits,
       expiry=EXCLUDED.expiry,
       updated_at=NOW()
     WHERE paypal_saved_payment_methods.user_id=EXCLUDED.user_id`,
    [randomUUID(), userId, tokenId, brand, lastDigits, expiry],
  );
}

async function handleVaultPaymentTokenDeleted(resource: Record<string, unknown>) {
  const tokenId = typeof resource.id === 'string' ? resource.id : '';
  if (!tokenId) return;
  await ensureSavedPaymentMethodSchema();
  await query(
    "DELETE FROM paypal_saved_payment_methods WHERE provider='paypal' AND provider_token_ref=$1",
    [tokenId],
  );
}

router.post('/webhook', async (req, res) => {
  try {
    const event = z.object({
      id: z.string().min(3).max(200),
      event_type: z.string().min(3).max(120),
      resource: z.record(z.string(), z.unknown()),
    }).parse(req.body);
    const verified = await verifyWebhookSignature(req.headers as Record<string, unknown>, event).catch(() => false);
    if (!verified) throw new AppError('Invalid payment notification signature.', 400, 'INVALID_SIGNATURE');

    await once(event.id, async () => {
      const resource = event.resource;

      if (event.event_type === 'PAYMENT.CAPTURE.COMPLETED') {
        const orderId = (resource.supplementary_data as { related_ids?: { order_id?: unknown } } | undefined)?.related_ids?.order_id;
        if (typeof orderId === 'string') await grantOneTimePayment(orderId);
        return;
      }

      if (event.event_type === 'VAULT.PAYMENT-TOKEN.CREATED') {
        await handleVaultPaymentTokenCreated(resource);
        return;
      }

      if (event.event_type === 'VAULT.PAYMENT-TOKEN.DELETED') {
        await handleVaultPaymentTokenDeleted(resource);
        return;
      }

      if (['BILLING.SUBSCRIPTION.CREATED', 'BILLING.SUBSCRIPTION.ACTIVATED', 'BILLING.SUBSCRIPTION.UPDATED'].includes(event.event_type)) {
        const subscriptionId = typeof resource.id === 'string' ? resource.id : '';
        if (!subscriptionId) throw new Error('Subscription identifier is missing.');
        const remote = event.event_type === 'BILLING.SUBSCRIPTION.UPDATED'
          ? await paypalFetch(`/v1/billing/subscriptions/${encodeURIComponent(subscriptionId)}`, { method: 'GET' })
          : resource;
        const userId = typeof remote.custom_id === 'string' ? remote.custom_id : '';
        const planId = typeof remote.plan_id === 'string' ? remote.plan_id : '';
        const matched = planId ? await subscriptionProduct(planId) : null;
        if (!userId || !matched) throw new Error('Unknown subscription lifecycle event.');
        const providerStatus = String(remote.status ?? resource.status ?? '').toUpperCase() || 'UNKNOWN';
        const active = ['ACTIVE', 'APPROVED'].includes(providerStatus);
        const dates = subscriptionDates(remote);
        await query(
          `INSERT INTO subscriptions(
             user_id,paypal_subscription_id,plan,status,auto_renew,current_period_start,current_period_end,provider_status,updated_at
           ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,NOW())
           ON CONFLICT(paypal_subscription_id) DO UPDATE SET
             user_id=EXCLUDED.user_id,
             plan=EXCLUDED.plan,
             status=EXCLUDED.status,
             auto_renew=EXCLUDED.auto_renew,
             current_period_start=COALESCE(EXCLUDED.current_period_start,subscriptions.current_period_start),
             current_period_end=COALESCE(EXCLUDED.current_period_end,subscriptions.current_period_end),
             provider_status=EXCLUDED.provider_status,
             updated_at=NOW()`,
          [userId, subscriptionId, matched.product.plan, active ? 'active' : providerStatus.toLowerCase(), active, dates.start, dates.end, providerStatus],
        );
        if (active) await retireOtherPlans(userId, { paypalSubscriptionId: subscriptionId });
        return;
      }

      if (event.event_type === 'PAYMENT.SALE.COMPLETED') {
        const saleId = typeof resource.id === 'string' ? resource.id : '';
        const subscriptionId = typeof resource.billing_agreement_id === 'string' ? resource.billing_agreement_id : '';
        if (!saleId || !subscriptionId) throw new Error('Subscription payment identifiers are missing.');

        const remote = await paypalFetch(`/v1/billing/subscriptions/${encodeURIComponent(subscriptionId)}`, { method: 'GET' });
        const userId = typeof remote.custom_id === 'string' ? remote.custom_id : '';
        const planId = typeof remote.plan_id === 'string' ? remote.plan_id : '';
        const matched = planId ? await subscriptionProduct(planId) : null;
        if (!userId || !matched || !['ACTIVE', 'APPROVED'].includes(String(remote.status))) {
          throw new Error('Subscription payment could not be verified.');
        }
        const paidUsd = verifySubscriptionSaleAmount(resource, matched.product.amountUsd);
        const dates = subscriptionDates(remote);

        await query(
          `INSERT INTO subscriptions(
             user_id,paypal_subscription_id,plan,status,auto_renew,current_period_start,current_period_end,provider_status,last_payment_failed_at,updated_at
           ) VALUES ($1,$2,$3,'active',true,$4,$5,$6,NULL,NOW())
           ON CONFLICT(paypal_subscription_id) DO UPDATE SET
             user_id=EXCLUDED.user_id,
             plan=EXCLUDED.plan,
             status='active',
             auto_renew=true,
             current_period_start=COALESCE(EXCLUDED.current_period_start,subscriptions.current_period_start),
             current_period_end=COALESCE(EXCLUDED.current_period_end,subscriptions.current_period_end),
             provider_status=EXCLUDED.provider_status,
             last_payment_failed_at=NULL,
             updated_at=NOW()`,
          [userId, subscriptionId, matched.product.plan, dates.start, dates.end, String(remote.status)],
        );

        const existing = await query<{ count: number }>(
          "SELECT COUNT(*)::int count FROM payments WHERE provider='paypal' AND user_id=$1 AND kind LIKE 'subscription_%' AND status='paid'",
          [userId],
        );
        const kind = (existing.rows[0]?.count ?? 0) === 0 ? 'subscription_initial' : 'subscription_renewal';

        await grantCreditsOnce({
          key: `paypal:sale:${saleId}`,
          userId,
          credits: matched.product.credits,
          plan: matched.product.plan,
          reason: `Completed subscription payment ${saleId}`,
        });
        await query(
          `INSERT INTO payments(user_id,provider,provider_ref,kind,amount_usd,currency,credits_granted,plan,product_id,status)
           VALUES ($1,'paypal',$2,$3,$4,'USD',$5,$6,$7,'paid')
           ON CONFLICT(provider,provider_ref) DO UPDATE SET status='paid',product_id=EXCLUDED.product_id`,
          [userId, saleId, kind, paidUsd, matched.product.credits, matched.product.plan, matched.id],
        );

        const nextBillingDate = dates.end ? new Date(dates.end).toISOString().slice(0, 10) : null;
        await sendBillingOnce(`receipt:sale:${saleId}`, userId, kind, (email) =>
          kind === 'subscription_initial'
            ? sendSubscriptionStartedEmail({
                to: email,
                plan: matched.product.name,
                credits: customerCredits(matched.product.credits),
                amountUsd: paidUsd,
                reference: subscriptionId,
                nextBillingDate,
              })
            : sendSubscriptionRenewalEmail({
                to: email,
                plan: matched.product.name,
                credits: customerCredits(matched.product.credits),
                amountUsd: paidUsd,
                reference: saleId,
                nextBillingDate,
              }),
        );
        await query(
          `UPDATE payments SET invoice_emailed_at=COALESCE(invoice_emailed_at,NOW())
           WHERE provider='paypal' AND provider_ref=$1`,
          [saleId],
        ).catch(() => {});
        return;
      }

      if (event.event_type === 'BILLING.SUBSCRIPTION.PAYMENT.FAILED') {
        const subscriptionId =
          (typeof resource.id === 'string' && resource.id.startsWith('I-') ? resource.id : '') ||
          (typeof resource.billing_agreement_id === 'string' ? resource.billing_agreement_id : '');
        if (!subscriptionId) throw new Error('Subscription identifier is missing for failed payment.');
        const { rows } = await query<{ user_id: string; plan: string }>(
          `UPDATE subscriptions
           SET status='past_due',provider_status='PAYMENT_FAILED',last_payment_failed_at=NOW(),updated_at=NOW()
           WHERE paypal_subscription_id=$1
           RETURNING user_id,plan`,
          [subscriptionId],
        );
        const local = rows[0];
        if (local) {
          await sendBillingOnce(`subscription:payment-failed:${event.id}`, local.user_id, 'subscription_payment_failed', (email) =>
            sendSubscriptionPaymentFailedEmail({ to: email, plan: local.plan, reference: subscriptionId }),
          );
        }
        return;
      }

      if (['BILLING.SUBSCRIPTION.CANCELLED', 'BILLING.SUBSCRIPTION.EXPIRED', 'BILLING.SUBSCRIPTION.SUSPENDED'].includes(event.event_type)) {
        const subscriptionId = typeof resource.id === 'string' ? resource.id : '';
        if (!subscriptionId) throw new Error('Subscription identifier is missing.');
        const providerStatus =
          event.event_type === 'BILLING.SUBSCRIPTION.SUSPENDED' ? 'SUSPENDED' :
          event.event_type === 'BILLING.SUBSCRIPTION.EXPIRED' ? 'EXPIRED' : 'CANCELLED';
        const localStatus = providerStatus === 'SUSPENDED' ? 'suspended' : 'cancelled';
        const { rows } = await query<{ user_id: string; plan: string; current_period_end: Date | null }>(
          `UPDATE subscriptions
           SET status=$2,auto_renew=false,provider_status=$3,updated_at=NOW()
           WHERE paypal_subscription_id=$1
           RETURNING user_id,plan,current_period_end`,
          [subscriptionId, localStatus, providerStatus],
        );
        const local = rows[0];
        if (local) {
          if (providerStatus === 'SUSPENDED') {
            await sendBillingOnce(`subscription:suspended:${event.id}`, local.user_id, 'subscription_suspended', (email) =>
              sendSubscriptionPaymentFailedEmail({ to: email, plan: local.plan, reference: subscriptionId }),
            );
          } else {
            await sendBillingOnce(`subscription:cancelled:${subscriptionId}`, local.user_id, 'subscription_cancelled', (email) =>
              sendSubscriptionCancelledEmail({
                to: email,
                plan: local.plan,
                periodEnd: local.current_period_end?.toISOString().slice(0, 10) ?? null,
              }),
            );
          }
        }
        return;
      }

      if ([
        'PAYMENT.SALE.REFUNDED',
        'PAYMENT.SALE.REVERSED',
        'PAYMENT.CAPTURE.REFUNDED',
        'PAYMENT.CAPTURE.REVERSED',
      ].includes(event.event_type)) {
        const isCaptureEvent = event.event_type.startsWith('PAYMENT.CAPTURE.');
        const relatedOrderId =
          (resource.supplementary_data as { related_ids?: { order_id?: unknown } } | undefined)?.related_ids?.order_id;
        const providerRef = isCaptureEvent
          ? (typeof relatedOrderId === 'string' ? relatedOrderId : '')
          : (typeof resource.sale_id === 'string' ? resource.sale_id : typeof resource.id === 'string' ? resource.id : '');
        if (providerRef) {
          const status = event.event_type.endsWith('.REFUNDED') ? 'refunded' : 'reversed';
          const { rows } = await query<{ user_id: string; amount_usd: string | number }>(
            `UPDATE payments SET status=$2
             WHERE provider='paypal' AND provider_ref=$1
             RETURNING user_id,amount_usd`,
            [providerRef, status],
          );
          const payment = rows[0];
          if (payment) {
            await sendBillingOnce(`payment:${status}:${event.id}`, payment.user_id, `payment_${status}`, (email) =>
              sendPaymentRefundedEmail({
                to: email,
                amountUsd: Number(payment.amount_usd),
                reference: providerRef,
                reversed: status === 'reversed',
              }),
            );
          }
        }
      }
    });

    res.json({ received: true });
  } catch (error) {
    sendError(res, error);
  }
});

export default router;
