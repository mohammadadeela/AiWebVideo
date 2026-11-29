import { pool } from './pool.js';

/** Atomically grants purchased credits once and attaches the plan to the same account. */
export async function grantCreditsOnce(input: { key: string; userId: string; credits: number; plan?: string | null; reason: string }): Promise<boolean> {
  if (!Number.isInteger(input.credits) || input.credits <= 0) return false;
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const inserted = await client.query(
      `INSERT INTO credit_grants(grant_key,user_id,credits,plan,reason) VALUES ($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING RETURNING grant_key`,
      [input.key, input.userId, input.credits, input.plan ?? null, input.reason],
    );
    if (!inserted.rowCount) { await client.query('ROLLBACK'); return false; }
    const updated = await client.query<{ credits_balance: number }>(
      `UPDATE users SET credits_balance=credits_balance+$1, plan=COALESCE($2,plan), updated_at=NOW() WHERE id=$3 RETURNING credits_balance`,
      [input.credits, input.plan ?? null, input.userId],
    );
    if (!updated.rowCount) throw new Error('Credit grant target user no longer exists.');
    await client.query(`INSERT INTO credit_transactions(user_id,delta,reason) VALUES ($1,$2,$3)`, [input.userId, input.credits, input.reason]);
    await client.query('COMMIT');
    console.info(`[credits] grant user=${input.userId} amount=${input.credits} balance=${updated.rows[0]?.credits_balance ?? 'unknown'} key=${input.key}`);
    return true;
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    throw error;
  } finally { client.release(); }
}

/**
 * Removes credits after a verified refund/reversal. The caller must own the
 * idempotency transition. The balance is intentionally allowed to go negative:
 * if a customer already consumed refunded credits, that debt blocks all future
 * paid generation until later purchases cover it.
 */
export async function debitCredits(input: { userId: string; credits: number; reason: string }): Promise<number | null> {
  if (!Number.isInteger(input.credits) || input.credits <= 0) return null;
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const updated = await client.query<{ credits_balance: number }>(
      `UPDATE users
          SET credits_balance=credits_balance-$1, updated_at=NOW()
        WHERE id=$2
        RETURNING credits_balance`,
      [input.credits, input.userId],
    );
    if (!updated.rowCount) throw new Error('Credit debit target user no longer exists.');
    await client.query(
      `INSERT INTO credit_transactions(user_id,delta,reason) VALUES ($1,$2,$3)`,
      [input.userId, -input.credits, input.reason],
    );
    await client.query('COMMIT');
    const balance = updated.rows[0]?.credits_balance ?? null;
    console.info(`[credits] debit user=${input.userId} amount=${input.credits} balance=${balance ?? 'unknown'} reason=${input.reason}`);
    return balance;
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}

/**
 * Install a database-level money-protection trigger before the HTTP server
 * starts. PayPal refund/reversal webhooks already change `payments.status`.
 * The trigger makes that status transition and its credit clawback one atomic
 * transaction, so a crash between the two cannot leave refunded credits live.
 *
 * It fires only on paid -> refunded/reversed, making duplicate PayPal events
 * idempotent at the payment row itself. A bonus tied to that payment (the first-
 * purchase bonus) is clawed back too; the free starter grant remains separate.
 */
export async function ensurePaymentClawbackProtection(): Promise<void> {
  const client = await pool.connect();
  try {
    await client.query(`
      CREATE OR REPLACE FUNCTION aiwebvideo_claw_back_refunded_payment_credits()
      RETURNS trigger
      LANGUAGE plpgsql
      AS $$
      DECLARE
        welcome_bonus integer := 0;
        total_debit integer := 0;
        inviter_id uuid;
        inviter_reward integer := 0;
      BEGIN
        IF OLD.status = 'paid' AND NEW.status IN ('refunded', 'reversed') THEN
          SELECT COALESCE(SUM(credits), 0)
            INTO welcome_bonus
            FROM credit_grants
           WHERE grant_key IN (
             'growth:welcome20:' || OLD.id::text,
             'growth:first-purchase:' || OLD.id::text,
             'referral:friend:' || OLD.id::text
           );

          -- The inviter's reward for this purchase is taken back too (they may have spent it: the balance can go
          -- negative, which blocks paid work until a later purchase covers it, exactly like the buyer's own credits).
          SELECT user_id, COALESCE(credits, 0)
            INTO inviter_id, inviter_reward
            FROM credit_grants
           WHERE grant_key = 'referral:inviter:' || OLD.id::text
           LIMIT 1;
          IF inviter_id IS NOT NULL AND inviter_reward > 0 THEN
            UPDATE users SET credits_balance = credits_balance - inviter_reward, updated_at = NOW() WHERE id = inviter_id;
            INSERT INTO credit_transactions(user_id, delta, reason)
            VALUES (inviter_id, -inviter_reward, 'Invite reward taken back: payment ' || OLD.id::text || ' was ' || NEW.status);
          END IF;

          total_debit := GREATEST(0, COALESCE(OLD.credits_granted, 0)) + GREATEST(0, COALESCE(welcome_bonus, 0));

          IF total_debit > 0 THEN
            UPDATE users
               SET credits_balance = credits_balance - total_debit,
                   updated_at = NOW()
             WHERE id = OLD.user_id;

            INSERT INTO credit_transactions(user_id, delta, reason)
            VALUES (
              OLD.user_id,
              -total_debit,
              'PayPal ' || NEW.status || ' clawback for payment ' || OLD.id::text
            );
          END IF;
        END IF;
        RETURN NEW;
      END;
      $$;

      DROP TRIGGER IF EXISTS aiwebvideo_payment_credit_clawback ON payments;
      CREATE TRIGGER aiwebvideo_payment_credit_clawback
      AFTER UPDATE OF status ON payments
      FOR EACH ROW
      WHEN (OLD.status IS DISTINCT FROM NEW.status)
      EXECUTE FUNCTION aiwebvideo_claw_back_refunded_payment_credits();
    `);
  } finally {
    client.release();
  }
}
