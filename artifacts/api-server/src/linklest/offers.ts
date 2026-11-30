import { pool, query } from '../lib/pool.js';
import { getPricing } from './pricing.js';
import { UNITS_PER_INTERNAL } from './credits.js';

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

// ---------------------------------------------------------------------------------------------------------------
// Invite friends: both people get credits after the friend's first purchase.
//
// Money safety:
// - Only a new account (≤ 7 days old) that has never paid can be linked to an inviter, and never to itself.
// - The reward is tied to the friend's first paid purchase (grant keys referral:friend:<payment> and
//   referral:inviter:<payment>), once per friend, under the same advisory lock as the bonus.
// - A refund or chargeback of that purchase takes both rewards back (trigger in lib/billing.ts).

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // no 0/O, 1/I
export const REFERRAL_CODE = /^[A-HJ-NP-Z2-9]{8}$/;

export function newReferralCode(random: (max: number) => number = (max) => Math.floor(Math.random() * max)): string {
  let code = '';
  for (let i = 0; i < 8; i++) code += CODE_ALPHABET[random(CODE_ALPHABET.length)];
  return code;
}

export function normalizeReferralCode(raw: unknown): string | null {
  const code = typeof raw === 'string' ? raw.trim().toUpperCase() : '';
  return REFERRAL_CODE.test(code) ? code : null;
}

/** The account's invite code, created on first use. */
export async function ensureReferralCode(userId: string): Promise<string> {
  const { rows } = await query<{ referral_code: string | null }>('SELECT referral_code FROM users WHERE id=$1', [userId]);
  if (rows[0]?.referral_code) return rows[0].referral_code;
  const { randomInt } = await import('node:crypto');
  for (let attempt = 0; attempt < 6; attempt++) {
    const code = newReferralCode((max) => randomInt(max));
    try {
      const updated = await query<{ referral_code: string }>(
        `UPDATE users SET referral_code = COALESCE(referral_code, $2) WHERE id = $1 RETURNING referral_code`,
        [userId, code],
      );
      if (updated.rows[0]?.referral_code) return updated.rows[0].referral_code;
    } catch (error) {
      if ((error as { code?: string }).code !== '23505') throw error; // taken: try another code
    }
  }
  throw new Error('Could not create an invite code.');
}

/** Links a new, never-paid account to the inviter whose code it arrived with. Returns true when linked. */
export async function claimReferral(userId: string, rawCode: unknown): Promise<boolean> {
  const code = normalizeReferralCode(rawCode);
  if (!code) return false;
  const { rowCount } = await query(
    `UPDATE users u SET referred_by = r.id, referred_at = NOW()
       FROM users r
      WHERE u.id = $1 AND r.referral_code = $2 AND r.id <> u.id
        AND u.referred_by IS NULL
        AND u.created_at > NOW() - INTERVAL '7 days'
        AND NOT EXISTS (SELECT 1 FROM payments p WHERE p.user_id = u.id AND p.status IN ${EVER_PAID})`,
    [userId, code],
  );
  return (rowCount ?? 0) > 0;
}

/** Grants both invite rewards once the invited friend has paid. Safe to call on every visit. */
export async function settleReferralRewards(userId: string): Promise<number> {
  const { referralReward } = await getPricing();
  const internal = Math.floor(referralReward / UNITS_PER_INTERNAL);
  if (internal <= 0) return 0;
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`first-purchase:${userId}`]);
    const friend = await client.query<{ referred_by: string | null; referred_at: Date | null }>('SELECT referred_by, referred_at FROM users WHERE id=$1', [userId]);
    const inviterId = friend.rows[0]?.referred_by;
    const already = await client.query(`SELECT 1 FROM credit_grants WHERE user_id=$1 AND grant_key LIKE 'referral:friend:%' LIMIT 1`, [userId]);
    if (!inviterId || already.rowCount) { await client.query('ROLLBACK'); return 0; }
    const { rows } = await client.query<{ id: string; status: string }>(
      `SELECT id, status FROM payments WHERE user_id=$1 AND status IN ${EVER_PAID} ORDER BY created_at ASC, id ASC LIMIT 1`,
      [userId],
    );
    const first = rows[0];
    if (!first || first.status !== 'paid') { await client.query('ROLLBACK'); return 0; }
    for (const [key, who, reason] of [
      [`referral:friend:${first.id}`, userId, 'Invite reward (you joined with a friend\'s link)'],
      [`referral:inviter:${first.id}`, inviterId, 'Invite reward (a friend you invited made a purchase)'],
    ] as const) {
      await client.query('INSERT INTO credit_grants(grant_key,user_id,credits,plan,reason) VALUES ($1,$2,$3,NULL,$4)', [key, who, internal, reason]);
      await client.query('UPDATE users SET credits_balance=credits_balance+$1, updated_at=NOW() WHERE id=$2', [internal, who]);
      await client.query('INSERT INTO credit_transactions(user_id,delta,reason) VALUES ($1,$2,$3)', [who, internal, reason]);
    }
    await client.query('COMMIT');
    return internal;
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}

/** What the invite panel shows. */
export async function referralSummary(userId: string): Promise<{ code: string; joined: number; rewarded: number }> {
  const code = await ensureReferralCode(userId);
  const { rows } = await query<{ joined: number; rewarded: number }>(
    `SELECT (SELECT COUNT(*)::int FROM users WHERE referred_by = $1) AS joined,
            (SELECT COUNT(*)::int FROM credit_grants WHERE user_id = $1 AND grant_key LIKE 'referral:inviter:%') AS rewarded`,
    [userId],
  );
  return { code, joined: rows[0]?.joined ?? 0, rewarded: rows[0]?.rewarded ?? 0 };
}
