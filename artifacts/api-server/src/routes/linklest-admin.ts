import { Router } from 'express';
import { z } from 'zod';
import { requireAdmin } from '../lib/auth.js';
import { query } from '../lib/pool.js';
import { sendError } from '../lib/errors.js';
import { acquisitionReport } from '../lib/acquisition.js';
import { aiHealth } from '../lib/ai-health.js';
import { KEY_GROUPS, connectorCatalog, connectorSettings, connectorSetupView, isLogoUrl, patchConnectorSettings } from '../linklest/connector-settings.js';
import { PROVIDERS } from '../linklest/connectors.js';
import { AI_ROLES, DEFAULT_AI_MODELS, adminModelOverrides, currentModelMap, isRetiredModel, type AiRole } from '../config/ai-models.js';
import { DEFAULT_PRICING, WORST_CREDIT_VALUE_USD, clearPricingCache, getPricing, mergePricing, type LinklestPricing } from '../linklest/pricing.js';
import { DEFAULT_FLAGS, mergeFlags, refreshOwnerSettings } from '../linklest/settings.js';
import { UNITS_PER_INTERNAL } from '../linklest/credits.js';
import { PRODUCTS, checkoutTotalUsd } from './paypal.js';

/**
 * The owner's cockpit: the numbers that say whether Linklest makes money and whether people love it, and the few
 * settings the owner changes without a deploy (prices, offers, models, the AI switch). Admins only.
 */
const router = Router();
router.use(requireAdmin);

/** Owner rule (Nov 2026): earn at least double the AI cost, so an action under 50% margin is flagged. */
export const TARGET_MARGIN = 0.5;
export const PAYPAL_FEE_RATE = 0.0401;
export const PAYPAL_FEE_FIXED_USD = 0.35;

/** Margin of an action from what it charged (visible credits) and what it cost (USD). */
export function actionMargin(credits: number, costUsd: number, creditValueUsd = WORST_CREDIT_VALUE_USD): number | null {
  const revenue = credits * creditValueUsd;
  if (revenue <= 0) return null;
  return (revenue - costUsd) / revenue;
}

async function audit(adminId: string, action: string, details: unknown) {
  await query('INSERT INTO admin_audit_log (admin_id, action, target_type, target_id, details) VALUES ($1,$2,$3,$4,$5)', [adminId, action, 'system', 'cockpit', details]).catch(() => {});
}

const num = (value: unknown) => Number(value ?? 0) || 0;

router.get('/overview', async (req, res) => {
  try {
    const days = [1, 7, 30].includes(Number(req.query.days)) ? Number(req.query.days) : 7;
    const since = `NOW() - INTERVAL '${days} days'`; // days is one of three constants above
    const [people, money, ai, actions, videos, feedback, funnel, mrr, traffic, series, referrers, pages, subsByPlan] = await Promise.all([
      query(`SELECT
          (SELECT COUNT(DISTINCT visitor) FROM site_visits WHERE day > CURRENT_DATE - ${days}) AS visitors,
          (SELECT COUNT(*) FROM chats WHERE user_id IS NULL AND created_at > ${since}) AS guest_chats,
          (SELECT COUNT(*) FROM users WHERE created_at > ${since}) AS signups,
          (SELECT COUNT(DISTINCT c.user_id) FROM chat_messages m JOIN chats c ON c.id = m.chat_id WHERE m.role = 'user' AND m.created_at > ${since} AND c.user_id IS NOT NULL) AS active_users`),
      query(`SELECT
          COALESCE(SUM(amount_usd) FILTER (WHERE status = 'paid'), 0) AS revenue,
          COALESCE(SUM(amount_usd) FILTER (WHERE status IN ('refunded','reversed')), 0) AS refunds,
          COUNT(DISTINCT user_id) FILTER (WHERE status = 'paid') AS paying_users,
          COUNT(*) FILTER (WHERE status = 'paid') AS payments,
          COALESCE(SUM(credits_granted) FILTER (WHERE status = 'paid'), 0) * ${UNITS_PER_INTERNAL} AS credits_sold
        FROM payments WHERE created_at > ${since}`),
      query(`SELECT model, COALESCE(SUM(cost_usd), 0) AS cost, COUNT(*) AS calls FROM ai_usage WHERE created_at > ${since} GROUP BY model
             UNION ALL
             SELECT model, COALESCE(SUM(total_cost_usd), 0) AS cost, COUNT(*) AS calls FROM generation_cost_events WHERE created_at > ${since} GROUP BY model`),
      query(`SELECT action, COUNT(*) AS count, COALESCE(SUM(credits_charged), 0) AS credits, COALESCE(SUM(cost_usd), 0) AS cost
               FROM ai_usage WHERE created_at > ${since} GROUP BY action ORDER BY action`),
      query(`SELECT
          COUNT(*) FILTER (WHERE status = 'done') AS done,
          COUNT(*) FILTER (WHERE status IN ('failed','error')) AS failed,
          COALESCE(SUM(credits_spent) FILTER (WHERE status = 'done'), 0) * ${UNITS_PER_INTERNAL} AS credits,
          COALESCE(SUM(generation_cost_usd) FILTER (WHERE status = 'done'), 0) AS cost
        FROM jobs WHERE created_at > ${since}`),
      query(`SELECT feedback, feedback_reason, COUNT(*) AS count FROM chat_messages WHERE role = 'assistant' AND feedback IS NOT NULL AND feedback <> 0 AND created_at > ${since} GROUP BY feedback, feedback_reason`),
      query(`SELECT
          (SELECT COUNT(DISTINCT COALESCE(c.user_id::text, c.guest_id)) FROM chats c WHERE c.created_at > ${since}) AS chatted,
          (SELECT COUNT(DISTINCT COALESCE(c.user_id::text, c.guest_id)) FROM chat_messages m JOIN chats c ON c.id = m.chat_id WHERE m.created_at > ${since} AND m.cards @> '[{"type":"link"}]') AS read_link,
          (SELECT COUNT(DISTINCT COALESCE(c.user_id::text, c.guest_id)) FROM chat_messages m JOIN chats c ON c.id = m.chat_id WHERE m.created_at > ${since} AND m.cards @> '[{"type":"storyboard"}]') AS storyboard,
          (SELECT COUNT(DISTINCT c.user_id) FROM chat_messages m JOIN chats c ON c.id = m.chat_id WHERE m.created_at > ${since} AND m.cards @> '[{"type":"video"}]') AS video`),
      query(`SELECT COUNT(*) AS active FROM subscriptions WHERE status = 'active'`),
      // Real visitors: people who opened the site (bots excluded), new vs returning, page views, phones.
      query(`SELECT COUNT(DISTINCT visitor) AS visitors,
                    COUNT(DISTINCT visitor) FILTER (WHERE is_new) AS new_visitors,
                    COALESCE(SUM(pageviews), 0) AS pageviews,
                    COUNT(DISTINCT visitor) FILTER (WHERE device = 'mobile') AS mobile
               FROM site_visits WHERE day > CURRENT_DATE - ${days}`),
      query(`WITH d AS (SELECT generate_series(CURRENT_DATE - ${days - 1}, CURRENT_DATE, INTERVAL '1 day')::date AS day)
             SELECT to_char(d.day, 'YYYY-MM-DD') AS day,
               (SELECT COUNT(*) FROM site_visits v WHERE v.day = d.day) AS visitors,
               (SELECT COUNT(*) FROM users u WHERE u.created_at::date = d.day) AS signups,
               (SELECT COALESCE(SUM(amount_usd), 0) FROM payments p WHERE p.status = 'paid' AND p.created_at::date = d.day) AS revenue,
               (SELECT COALESCE(SUM(cost_usd), 0) FROM ai_usage a WHERE a.created_at::date = d.day)
                 + (SELECT COALESCE(SUM(total_cost_usd), 0) FROM generation_cost_events g WHERE g.created_at::date = d.day) AS ai_cost
             FROM d ORDER BY d.day`),
      query(`SELECT COALESCE(referrer, '(direct)') AS name, COUNT(DISTINCT visitor) AS count FROM site_visits WHERE day > CURRENT_DATE - ${days} GROUP BY 1 ORDER BY 2 DESC LIMIT 8`),
      query(`SELECT first_path AS name, COUNT(DISTINCT visitor) AS count FROM site_visits WHERE day > CURRENT_DATE - ${days} GROUP BY 1 ORDER BY 2 DESC LIMIT 8`),
      query(`SELECT plan, COUNT(*) AS count FROM subscriptions WHERE status = 'active' AND auto_renew GROUP BY plan`),
    ]);
    const p = people.rows[0] ?? {};
    const m = money.rows[0] ?? {};
    const v = videos.rows[0] ?? {};
    const f = funnel.rows[0] ?? {};
    const spendByModel = new Map<string, number>();
    for (const row of ai.rows) spendByModel.set(String(row.model), (spendByModel.get(String(row.model)) ?? 0) + num(row.cost));
    const geminiSpend = [...spendByModel.values()].reduce((sum, cost) => sum + cost, 0);
    const actionRows = actions.rows.map((row) => {
      const margin = actionMargin(num(row.credits), num(row.cost));
      return { action: String(row.action), count: num(row.count), credits: num(row.credits), costUsd: num(row.cost), margin, alert: margin !== null && margin < TARGET_MARGIN };
    });
    const videoMargin = actionMargin(num(v.credits), num(v.cost));
    actionRows.push({ action: 'video', count: num(v.done), credits: num(v.credits), costUsd: num(v.cost), margin: videoMargin, alert: videoMargin !== null && videoMargin < TARGET_MARGIN });
    const up = feedback.rows.filter((row) => num(row.feedback) > 0).reduce((sum, row) => sum + num(row.count), 0);
    const down = feedback.rows.filter((row) => num(row.feedback) < 0).reduce((sum, row) => sum + num(row.count), 0);
    const revenue = num(m.revenue);
    const refunds = num(m.refunds);
    // PayPal keeps about 4.01% + $0.35 a payment (the rate checkout prices are grossed up for); an estimate until the
    // exact fee of each capture is stored.
    const paypalFees = revenue * PAYPAL_FEE_RATE + num(m.payments) * PAYPAL_FEE_FIXED_USD;
    const netRevenue = revenue - refunds - paypalFees;
    const profit = netRevenue - geminiSpend;
    const t = traffic.rows[0] ?? {};
    const monthly = subsByPlan.rows.reduce((sum, row) => {
      const product = (PRODUCTS as Record<string, { amountUsd: number; mode: string }>)[String(row.plan)];
      return sum + (product && product.mode === 'subscription' ? checkoutTotalUsd(product.amountUsd) * num(row.count) : 0);
    }, 0);
    // Are answers working right now? The last day's assistant turns from the database, plus what this process saw.
    const answers = (await query(
      `SELECT COUNT(*) AS total, COUNT(*) FILTER (WHERE status = 'error') AS failed, MAX(created_at) FILTER (WHERE status = 'error') AS last_failed,
              MAX(created_at) FILTER (WHERE status = 'done' AND (text <> '' OR cards <> '[]'::jsonb)) AS last_ok
         FROM chat_messages WHERE role = 'assistant' AND created_at > NOW() - INTERVAL '24 hours'`,
    ).catch(() => ({ rows: [] as Array<Record<string, unknown>> }))).rows[0] ?? {};
    const live = aiHealth();
    const lastFailed = answers.last_failed ? new Date(String(answers.last_failed)) : null;
    const lastOk = answers.last_ok ? new Date(String(answers.last_ok)) : null;
    // Failing = this process saw a run of failures, or the newest answers in the database all failed.
    const failingByData = num(answers.failed) >= 2 && lastFailed !== null && (lastOk === null || lastFailed > lastOk);
    const health = {
      state: live.state !== 'ok' ? live.state : failingByData ? 'failing' as const : 'ok' as const,
      answers24h: num(answers.total),
      failed24h: num(answers.failed),
      lastFailedAt: lastFailed?.toISOString() ?? live.lastFailureAt,
      lastOkAt: lastOk?.toISOString() ?? live.lastOkAt,
      /** The provider's own words for the last failed answer (owner only), so the cause is not a guess. */
      lastError: live.lastError,
    };
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      days,
      health,
      people: { visitors: num(p.visitors), guestChats: num(p.guest_chats), signups: num(p.signups), activeUsers: num(p.active_users) },
      money: {
        revenueUsd: revenue,
        refundsUsd: num(m.refunds),
        payingUsers: num(m.paying_users),
        payments: num(m.payments),
        activeSubscriptions: num(mrr.rows[0]?.active),
        creditsSold: num(m.credits_sold),
        geminiSpendUsd: geminiSpend,
        // Revenue here includes the payment fee customers pay; ≈ 4% + $0.35 per payment goes to PayPal.
        grossMargin: revenue > 0 ? (revenue - geminiSpend) / revenue : null,
        paypalFeesUsd: paypalFees,
        netRevenueUsd: netRevenue,
        profitUsd: profit,
        profitMargin: revenue > 0 ? profit / revenue : null,
        mrrUsd: monthly,
        aiCostPerUserUsd: num(p.active_users) > 0 ? geminiSpend / num(p.active_users) : null,
      },
      traffic: {
        visitors: num(t.visitors),
        newVisitors: num(t.new_visitors),
        pageviews: num(t.pageviews),
        mobileShare: num(t.visitors) > 0 ? num(t.mobile) / num(t.visitors) : null,
        signupRate: num(t.visitors) > 0 ? num(p.signups) / num(t.visitors) : null,
        referrers: referrers.rows.map((row) => ({ name: String(row.name), count: num(row.count) })),
        pages: pages.rows.map((row) => ({ name: String(row.name ?? '/'), count: num(row.count) })),
      },
      series: series.rows.map((row) => ({ day: String(row.day), visitors: num(row.visitors), signups: num(row.signups), revenueUsd: num(row.revenue), aiCostUsd: num(row.ai_cost) })),
      plans: subsByPlan.rows.map((row) => ({ plan: String(row.plan), count: num(row.count) })),
      spendByModel: [...spendByModel.entries()].map(([model, cost]) => ({ model, costUsd: cost })).sort((a, b) => b.costUsd - a.costUsd),
      actions: actionRows,
      videos: { done: num(v.done), failed: num(v.failed) },
      love: { up, down, upRate: up + down > 0 ? up / (up + down) : null, reasons: feedback.rows.filter((row) => num(row.feedback) < 0 && row.feedback_reason).map((row) => ({ reason: String(row.feedback_reason), count: num(row.count) })) },
      funnel: { chatted: num(f.chatted), readLink: num(f.read_link), storyboard: num(f.storyboard), video: num(f.video), signups: num(p.signups), paid: num(m.paying_users) },
      targetMargin: TARGET_MARGIN,
    });
  } catch (error) {
    sendError(res, error);
  }
});

/** Every account with what it paid, what its AI use cost and what is left: who is profitable, who is not. */
// Where visitors came from, what they wanted and how far they got (lib/acquisition.ts).
router.get('/acquisition', async (req, res) => {
  try {
    const days = Math.max(1, Math.min(365, Number(req.query.days) || 7));
    res.setHeader('Cache-Control', 'no-store');
    res.json(await acquisitionReport(days));
  } catch (error) {
    sendError(res, error);
  }
});

router.get('/users', async (req, res) => {
  try {
    const search = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 120) : '';
    const sort = ['recent', 'paid', 'cost', 'active'].includes(String(req.query.sort)) ? String(req.query.sort) : 'recent';
    const order = sort === 'paid' ? 'paid DESC' : sort === 'cost' ? 'ai_cost DESC' : sort === 'active' ? 'last_active DESC NULLS LAST' : 'u.created_at DESC';
    const { rows } = await query(
      `SELECT u.id, u.email, u.plan, u.created_at, u.credits_balance, u.credit_units_pending, u.is_admin,
              (SELECT MAX(m.created_at) FROM chat_messages m JOIN chats c ON c.id = m.chat_id WHERE c.user_id = u.id AND m.role = 'user') AS last_active,
              (SELECT COUNT(*) FROM chat_messages m JOIN chats c ON c.id = m.chat_id WHERE c.user_id = u.id AND m.role = 'user') AS messages,
              (SELECT COALESCE(SUM(amount_usd), 0) FROM payments p WHERE p.user_id = u.id AND p.status = 'paid') AS paid,
              (SELECT v.channel || COALESCE(' · ' || v.source, '') FROM visitor_profiles v WHERE v.user_id = u.id ORDER BY v.first_seen ASC LIMIT 1) AS found_via,
              (SELECT COALESCE(SUM(cost_usd), 0) FROM ai_usage a WHERE a.user_id = u.id)
                + (SELECT COALESCE(SUM(generation_cost_usd), 0) FROM jobs j WHERE j.user_id = u.id) AS ai_cost
         FROM users u
        WHERE ($1 = '' OR u.email ILIKE '%' || $1 || '%')
        ORDER BY ${order} LIMIT 200`,
      [search],
    );
    const [totals] = (await query(`SELECT COUNT(*) AS total, COUNT(*) FILTER (WHERE plan <> 'free') AS on_plan FROM users`)).rows;
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      total: num(totals?.total),
      onPlan: num(totals?.on_plan),
      users: rows.map((row) => {
        const paid = num(row.paid);
        const cost = num(row.ai_cost);
        return {
          id: String(row.id),
          email: String(row.email),
          plan: String(row.plan ?? 'free'),
          admin: Boolean(row.is_admin),
          createdAt: row.created_at,
          lastActive: row.last_active,
          foundVia: row.found_via ? String(row.found_via) : null,
          messages: num(row.messages),
          credits: Math.max(0, num(row.credits_balance) * UNITS_PER_INTERNAL - num(row.credit_units_pending)),
          paidUsd: paid,
          aiCostUsd: cost,
          profitUsd: paid - (paid * PAYPAL_FEE_RATE) - cost,
        };
      }),
    });
  } catch (error) {
    sendError(res, error);
  }
});

router.get('/settings', async (_req, res) => {
  try {
    const flags = await refreshOwnerSettings(true);
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      pricing: await getPricing(),
      pricingDefaults: DEFAULT_PRICING,
      models: currentModelMap(),
      modelOverrides: adminModelOverrides(),
      modelDefaults: DEFAULT_AI_MODELS,
      flags,
      flagDefaults: DEFAULT_FLAGS,
    });
  } catch (error) {
    sendError(res, error);
  }
});

// Connected apps: the picture of each app and the app keys that make its Connect button work. Secrets go in and
// never come back out; the answer only says whether one is set.
router.get('/connectors', async (_req, res) => {
  try {
    await refreshOwnerSettings(true);
    res.setHeader('Cache-Control', 'no-store');
    res.json({ providers: connectorCatalog(), groups: connectorSetupView() });
  } catch (error) {
    sendError(res, error);
  }
});

const ConnectorsPatch = z.object({
  logos: z.record(z.string(), z.string().max(200).nullable()).optional(),
  keys: z.record(z.string(), z.object({ id: z.string().max(200).optional(), secret: z.string().max(400).optional() })).optional(),
});

router.put('/connectors', async (req, res) => {
  try {
    const body = ConnectorsPatch.parse(req.body);
    const badProvider = Object.keys(body.logos ?? {}).find((id) => !(PROVIDERS as string[]).includes(id));
    const badGroup = Object.keys(body.keys ?? {}).find((id) => !KEY_GROUPS.some((group) => group.id === id));
    if (badProvider || badGroup) { res.status(400).json({ error: `Unknown app: ${badProvider ?? badGroup}`, code: 'BAD_REQUEST' }); return; }
    const badLogo = Object.values(body.logos ?? {}).find((url) => url !== null && url !== '' && !isLogoUrl(url));
    if (badLogo) { res.status(400).json({ error: 'Upload the picture first, then save it.', code: 'BAD_REQUEST' }); return; }
    await refreshOwnerSettings(true);
    const next = patchConnectorSettings(connectorSettings(), body as Parameters<typeof patchConnectorSettings>[1]);
    await query("INSERT INTO system_settings (key, value) VALUES ('connectors', $1::jsonb) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value", [JSON.stringify(next)]);
    await refreshOwnerSettings(true);
    // The log names what changed, never a key.
    await audit(req.user!.id, 'cockpit.connectors', { logos: Object.keys(body.logos ?? {}), keys: Object.keys(body.keys ?? {}) });
    res.json({ providers: connectorCatalog(), groups: connectorSetupView() });
  } catch (error) {
    sendError(res, error);
  }
});

router.put('/pricing', async (req, res) => {
  try {
    const body = z.record(z.string(), z.union([z.number(), z.string()])).parse(req.body);
    const unknown = Object.keys(body).filter((key) => !(key in DEFAULT_PRICING));
    if (unknown.length) { res.status(400).json({ error: `Unknown price: ${unknown.join(', ')}`, code: 'BAD_REQUEST' }); return; }
    const current = await getPricing();
    const next: LinklestPricing = mergePricing({ ...current, ...body });
    const rejected = Object.keys(body).filter((key) => Number(body[key]) !== next[key as keyof LinklestPricing]);
    if (rejected.length) { res.status(400).json({ error: `Out of range: ${rejected.join(', ')}`, code: 'BAD_REQUEST' }); return; }
    await query("INSERT INTO system_settings (key, value) VALUES ('linklest_pricing', $1::jsonb) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value", [JSON.stringify(next)]);
    clearPricingCache();
    await audit(req.user!.id, 'cockpit.pricing', { before: current, after: next });
    res.json({ pricing: next });
  } catch (error) {
    sendError(res, error);
  }
});

router.put('/models', async (req, res) => {
  try {
    const body = z.record(z.string(), z.string().max(80)).parse(req.body);
    const next: Partial<Record<AiRole, string>> = {};
    for (const [role, model] of Object.entries(body)) {
      if (!(AI_ROLES as readonly string[]).includes(role)) { res.status(400).json({ error: `Unknown role: ${role}`, code: 'BAD_REQUEST' }); return; }
      const id = model.trim();
      if (!id) continue; // empty = back to the default
      if (!/^[a-z0-9][a-z0-9.-]{2,79}$/.test(id) || isRetiredModel(id)) { res.status(400).json({ error: `Model not allowed: ${id}`, code: 'BAD_REQUEST' }); return; }
      next[role as AiRole] = id;
    }
    await query("INSERT INTO system_settings (key, value) VALUES ('ai_models', $1::jsonb) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value", [JSON.stringify(next)]);
    await refreshOwnerSettings(true);
    await audit(req.user!.id, 'cockpit.models', next);
    res.json({ models: currentModelMap(), modelOverrides: adminModelOverrides() });
  } catch (error) {
    sendError(res, error);
  }
});

router.put('/flags', async (req, res) => {
  try {
    const next = mergeFlags(z.object({ aiEnabled: z.boolean().optional(), campaign: z.string().max(80).optional() }).parse(req.body));
    await query("INSERT INTO system_settings (key, value) VALUES ('feature_flags', $1::jsonb) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value", [JSON.stringify(next)]);
    await refreshOwnerSettings(true);
    await audit(req.user!.id, 'cockpit.flags', next);
    res.json({ flags: next });
  } catch (error) {
    sendError(res, error);
  }
});

export default router;
