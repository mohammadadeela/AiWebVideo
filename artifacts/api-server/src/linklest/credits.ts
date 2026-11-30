import { pool } from '../lib/pool.js';

/**
 * Visible credits.
 *
 * The database has always stored an integer internal balance (users.credits_balance) that the job pipeline, PayPal
 * grants, refunds and the clawback triggers are built on. People see it multiplied by 50 (it was 5 until Nov 2026;
 * credit-scale.ts moved every stored visible amount ×10 once, so nobody's balance changed in value). Small Linklest
 * actions (a chat message is 10 credits) are charged in those visible units without touching that design:
 *
 *   visible = credits_balance * 50 - credit_units_pending          (0 <= credit_units_pending < 50)
 *
 * Every movement is also written to credit_ledger with a unique (kind, ref), so a retried charge or refund for the
 * same message can never apply twice.
 */
export const UNITS_PER_INTERNAL = 50;

export interface BalanceState {
  balance: number; // internal credits
  pending: number; // visible units already spent from the next internal credit (0..UNITS_PER_INTERNAL-1)
}

export function visibleCredits(state: BalanceState): number {
  return Math.max(0, state.balance * UNITS_PER_INTERNAL - state.pending);
}

/** The state after spending `units` visible credits, or null when the balance is too small. Pure. */
export function applyCharge(state: BalanceState, units: number): BalanceState | null {
  const amount = Math.max(0, Math.floor(units));
  if (amount > visibleCredits(state)) return null;
  const pending = state.pending + amount;
  return { balance: state.balance - Math.floor(pending / UNITS_PER_INTERNAL), pending: pending % UNITS_PER_INTERNAL };
}

/** The state after giving back `units` visible credits. Pure. */
export function applyRefund(state: BalanceState, units: number): BalanceState {
  const amount = Math.max(0, Math.floor(units));
  const give = Math.max(0, Math.ceil((amount - state.pending) / UNITS_PER_INTERNAL));
  return { balance: state.balance + give, pending: state.pending - amount + give * UNITS_PER_INTERNAL };
}

export type ChargeResult =
  | { ok: true; duplicate: boolean; credits: number }
  | { ok: false; reason: 'insufficient'; credits: number };

async function currentVisible(userId: string): Promise<number> {
  const { rows } = await pool.query<{ credits_balance: number; credit_units_pending: number }>(
    'SELECT credits_balance, credit_units_pending FROM users WHERE id=$1',
    [userId],
  );
  const row = rows[0];
  return row ? visibleCredits({ balance: Number(row.credits_balance), pending: Number(row.credit_units_pending) }) : 0;
}

/** Spend visible credits once per (kind, ref). Atomic: the ledger row and the balance change commit together. */
export async function chargeCredits(userId: string, units: number, kind: string, ref: string, note?: string): Promise<ChargeResult> {
  const amount = Math.max(0, Math.floor(units));
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const inserted = await client.query<{ id: string }>(
      `INSERT INTO credit_ledger (user_id, units, kind, ref, note) VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (kind, ref) WHERE ref IS NOT NULL DO NOTHING RETURNING id`,
      [userId, -amount, kind, ref, note ?? null],
    );
    if (!inserted.rows[0]) {
      await client.query('COMMIT');
      return { ok: true, duplicate: true, credits: await currentVisible(userId) };
    }
    const updated = await client.query<{ credits_balance: number; credit_units_pending: number; spent_internal: number }>(
      `UPDATE users
          SET credits_balance = credits_balance - ((credit_units_pending + $2) / ${UNITS_PER_INTERNAL}),
              credit_units_pending = (credit_units_pending + $2) % ${UNITS_PER_INTERNAL},
              updated_at = NOW()
        WHERE id = $1 AND credits_balance * ${UNITS_PER_INTERNAL} - credit_units_pending >= $2
        RETURNING credits_balance, credit_units_pending,
                  ((credit_units_pending + $2) / ${UNITS_PER_INTERNAL}) AS spent_internal`,
      [userId, amount],
    );
    const row = updated.rows[0];
    if (!row) {
      await client.query('ROLLBACK');
      return { ok: false, reason: 'insufficient', credits: await currentVisible(userId) };
    }
    const after = visibleCredits({ balance: Number(row.credits_balance), pending: Number(row.credit_units_pending) });
    await client.query('UPDATE credit_ledger SET balance_after=$2 WHERE id=$1', [inserted.rows[0].id, after]);
    // Keep the historical internal ledger (admin reports) in step whenever a whole internal credit is used.
    const spentInternal = Number(row.spent_internal);
    if (spentInternal > 0) {
      await client.query('INSERT INTO credit_transactions (user_id, delta, reason) VALUES ($1, $2, $3)', [userId, -spentInternal, `Linklest ${kind}`]);
    }
    await client.query('COMMIT');
    return { ok: true, duplicate: false, credits: after };
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}

/** Give visible credits back once per (kind, ref) — e.g. an AI answer that failed before producing anything. */
export async function refundCredits(userId: string, units: number, kind: string, ref: string, note?: string): Promise<number> {
  const amount = Math.max(0, Math.floor(units));
  if (!amount) return currentVisible(userId);
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const inserted = await client.query<{ id: string }>(
      `INSERT INTO credit_ledger (user_id, units, kind, ref, note) VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (kind, ref) WHERE ref IS NOT NULL DO NOTHING RETURNING id`,
      [userId, amount, kind, ref, note ?? null],
    );
    if (!inserted.rows[0]) {
      await client.query('COMMIT');
      return currentVisible(userId);
    }
    const updated = await client.query<{ credits_balance: number; credit_units_pending: number; given: number }>(
      `UPDATE users
          SET credits_balance = credits_balance + GREATEST(0, CEIL(($2 - credit_units_pending) / ${UNITS_PER_INTERNAL}.0))::int,
              credit_units_pending = credit_units_pending - $2 + ${UNITS_PER_INTERNAL} * GREATEST(0, CEIL(($2 - credit_units_pending) / ${UNITS_PER_INTERNAL}.0))::int,
              updated_at = NOW()
        WHERE id = $1
        RETURNING credits_balance, credit_units_pending, GREATEST(0, CEIL(($2 - credit_units_pending) / ${UNITS_PER_INTERNAL}.0))::int AS given`,
      [userId, amount],
    );
    const row = updated.rows[0];
    const after = row ? visibleCredits({ balance: Number(row.credits_balance), pending: Number(row.credit_units_pending) }) : 0;
    await client.query('UPDATE credit_ledger SET balance_after=$2 WHERE id=$1', [inserted.rows[0].id, after]);
    if (row && Number(row.given) > 0) {
      await client.query('INSERT INTO credit_transactions (user_id, delta, reason) VALUES ($1, $2, $3)', [userId, Number(row.given), `Linklest ${kind}`]);
    }
    await client.query('COMMIT');
    return after;
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}

export async function getVisibleCredits(userId: string): Promise<number> {
  return currentVisible(userId);
}
