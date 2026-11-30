import { Router } from 'express';
import { z } from 'zod';
import { requireAdmin } from '../lib/auth.js';
import { query } from '../lib/pool.js';
import { sendError } from '../lib/errors.js';
import { AI_ROLES, DEFAULT_AI_MODELS, adminModelOverrides, currentModelMap, isRetiredModel, type AiRole } from '../config/ai-models.js';
import { DEFAULT_PRICING, WORST_CREDIT_VALUE_USD, clearPricingCache, getPricing, mergePricing, type LinklestPricing } from '../linklest/pricing.js';
import { DEFAULT_FLAGS, mergeFlags, refreshOwnerSettings } from '../linklest/settings.js';
import { UNITS_PER_INTERNAL } from '../linklest/credits.js';

/**
 * The owner's cockpit: the numbers that say whether Linklest makes money and whether people love it, and the few
 * settings the owner changes without a deploy (prices, offers, models, the AI switch). Admins only.
 */
const router = Router();
router.use(requireAdmin);

/** Owner rule (Nov 2026): earn at least double the AI cost, so an action under 50% margin is flagged. */
export const TARGET_MARGIN = 0.5;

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
    const [people, money, ai, actions, videos, feedback, funnel, mrr] = await Promise.all([
      query(`SELECT
          (SELECT COUNT(DISTINCT guest_key) FROM guest_usage WHERE day > CURRENT_DATE - ${days} AND guest_key NOT LIKE 'ip:%' AND guest_key NOT LIKE 'u:%') AS visitors,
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
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      days,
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
      },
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
