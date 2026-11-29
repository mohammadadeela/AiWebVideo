import { pool, query } from '../lib/pool.js';
import { getPricing } from './pricing.js';

/**
 * Linklest's two permanent offers (no timers, no fake scarcity). This file holds the first-purchase bonus: extra
 * credits on an account's first purchase, a top-up or the first Pro month.
 *
 * Money safety:
 * - Only payments made after the offer started count, so existing customers do not get surprise credits.
 * - At most one bonus per account, ever (a row in credit_grants under a per-account advisory lock).
 * - The grant key names the payment (growth:first-purchase:<payment id>), so a refund or chargeback of that payment
 *   claws the bonus back with the purchase (trigger in lib/billing.ts).
 */
export const FIRST_PURCHASE_SINCE = new Date('2026-11-30T00:00:00Z');
const EVER_PAID = `('paid','refunded','reversed')`;

/** Internal credits added for a purchase that granted `purchasedInternal` credits. */
export function firstPurchaseBonusCredits(purchasedInternal: number, percent: number): number {
  const bounded = Math.max(0, Math.min(100, Math.floor(percent)));
  return Math.max(0, Math.floor((Math.max(0, purchasedInternal) * bounded) / 100));
}

/** True while an account has never paid (the upgrade modal then shows the bonus). */
export async function firstPurchaseOpen(userId: string): Promise<boolean> {
  const { rows } = await query(`SELECT 1 FROM payments WHERE user_id=$1 AND status IN ${EVER_PAID} LIMIT 1`, [userId]);
  return rows.length === 0;
}

/** The bonus percent this visitor or account would get on a purchase now (0 when none). */
export async function firstPurchaseBonusFor(userId: string | null): Promise<number> {
  const { firstPurchaseBonus } = await getPricing();
  if (!firstPurchaseBonus) return 0;
  if (!userId) return firstPurchaseBonus;
  return (await firstPurchaseOpen(userId)) ? firstPurchaseBonus : 0;
}

/**
 * Grants the bonus for the account's first paid purchase. Safe to call on every visit: it does nothing once granted,
 * when the first payment predates the offer, or when that payment was refunded.
 */
export async function settleFirstPurchaseBonus(userId: string): Promise<number> {
  const { firstPurchaseBonus } = await getPricing();
  if (!firstPurchaseBonus) return 0;
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`first-purchase:${userId}`]);
    const already = await client.query(`SELECT 1 FROM credit_grants WHERE user_id=$1 AND grant_key LIKE 'growth:first-purchase:%' LIMIT 1`, [userId]);
    if (already.rowCount) { await client.query('ROLLBACK'); return 0; }
    const { rows } = await client.query<{ id: string; credits_granted: number; status: string; created_at: Date }>(
      `SELECT id, credits_granted, status, created_at FROM payments
        WHERE user_id=$1 AND status IN ${EVER_PAID}
        ORDER BY created_at ASC, id ASC LIMIT 1`,
      [userId],
    );
    const first = rows[0];
    const credits = first ? firstPurchaseBonusCredits(Number(first.credits_granted), firstPurchaseBonus) : 0;
    if (!first || first.status !== 'paid' || new Date(first.created_at) < FIRST_PURCHASE_SINCE || !credits) {
      await client.query('ROLLBACK');
      return 0;
    }
    await client.query(
      'INSERT INTO credit_grants(grant_key,user_id,credits,plan,reason) VALUES ($1,$2,$3,NULL,$4)',
      [`growth:first-purchase:${first.id}`, userId, credits, `First purchase bonus (+${firstPurchaseBonus}%)`],
    );
    await client.query('UPDATE users SET credits_balance=credits_balance+$1, updated_at=NOW() WHERE id=$2', [credits, userId]);
    await client.query('INSERT INTO credit_transactions(user_id,delta,reason) VALUES ($1,$2,$3)', [userId, credits, `First purchase bonus (+${firstPurchaseBonus}%)`]);
    await client.query('COMMIT');
    return credits;
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}
