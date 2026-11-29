import { createHash, randomBytes } from 'node:crypto';
import { query } from './pool.js';

/**
 * Where visitors drop between landing and paying, measured without cookies, device storage or third parties.
 * Page events come from the browser (POST /api/events); everything after sign-up is counted from the tables the
 * product already writes (users, jobs, payments), so it cannot drift from the real numbers.
 */
export const FUNNEL_EVENTS = ['landing_view', 'composer_send', 'assistant_answered', 'pricing_view'] as const;
export type FunnelEvent = (typeof FUNNEL_EVENTS)[number];

export function isFunnelEvent(value: unknown): value is FunnelEvent {
  return typeof value === 'string' && (FUNNEL_EVENTS as readonly string[]).includes(value);
}

let salt = { day: '', value: '' };
/** Same browser on the same day → same id; tomorrow, or after a restart, a different one. Never reversible. */
export function visitorId(address: string, userAgent: string, now = new Date()): string {
  const day = now.toISOString().slice(0, 10);
  if (salt.day !== day) salt = { day, value: randomBytes(16).toString('hex') };
  return createHash('sha256').update(`${salt.value}|${address}|${userAgent.slice(0, 300)}`).digest('hex').slice(0, 20);
}

/** Best effort: measurement must never break or slow a request. */
export async function recordFunnelEvent(event: FunnelEvent, visitor: string, userId: string | null, path: string | null): Promise<void> {
  await query(
    'INSERT INTO funnel_events (event, visitor, user_id, path) VALUES ($1, $2, $3, $4)',
    [event, visitor, userId, path ? path.slice(0, 200) : null],
  ).catch(() => undefined);
}

export interface FunnelStep { step: string; label: string; count: number }

/** The funnel for the last `days` days, in order. Each count is of distinct people (visitors or accounts). */
export async function funnelReport(days: number): Promise<FunnelStep[]> {
  const since = new Date(Date.now() - Math.max(1, Math.min(365, days)) * 24 * 60 * 60 * 1000);
  const { rows } = await query<Record<string, number>>(
    `SELECT
       (SELECT COUNT(DISTINCT visitor) FROM funnel_events WHERE event='landing_view' AND created_at >= $1)::int AS landed,
       (SELECT COUNT(DISTINCT visitor) FROM funnel_events WHERE event='composer_send' AND created_at >= $1)::int AS sent,
       (SELECT COUNT(DISTINCT visitor) FROM funnel_events WHERE event='assistant_answered' AND created_at >= $1)::int AS answered,
       (SELECT COUNT(*) FROM users WHERE created_at >= $1)::int AS signed_up,
       (SELECT COUNT(DISTINCT j.user_id) FROM jobs j JOIN users u ON u.id = j.user_id
         WHERE u.created_at >= $1 AND j.credits_spent > 0)::int AS rendered,
       (SELECT COUNT(DISTINCT j.user_id) FROM jobs j JOIN users u ON u.id = j.user_id
         WHERE u.created_at >= $1 AND j.status = 'done' AND j.credits_spent > 0)::int AS delivered,
       (SELECT COUNT(DISTINCT p.user_id) FROM payments p JOIN users u ON u.id = p.user_id
         WHERE u.created_at >= $1 AND p.status = 'paid')::int AS paid`,
    [since],
  );
  const row = rows[0] ?? {};
  return [
    { step: 'landed', label: 'Visited the home page', count: Number(row.landed ?? 0) },
    { step: 'sent', label: 'Sent a link or a request', count: Number(row.sent ?? 0) },
    { step: 'answered', label: 'Got an answer from the assistant', count: Number(row.answered ?? 0) },
    { step: 'signed_up', label: 'Created an account', count: Number(row.signed_up ?? 0) },
    { step: 'rendered', label: 'Started a paid production', count: Number(row.rendered ?? 0) },
    { step: 'delivered', label: 'Received a finished result', count: Number(row.delivered ?? 0) },
    { step: 'paid', label: 'Paid', count: Number(row.paid ?? 0) },
  ];
}
