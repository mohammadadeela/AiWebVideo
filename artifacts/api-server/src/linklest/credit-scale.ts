import { pool } from '../lib/pool.js';
import { logger } from '../lib/logger.js';
import { UNITS_PER_INTERNAL } from './credits.js';

/**
 * One-time move of every stored visible-credit amount from ×5 to ×50 (Nov 2026: "credits feel bigger, same value").
 *
 * The internal balance (users.credits_balance) never changes. Only the numbers stored in visible units are multiplied
 * by 10, so every account keeps exactly the same buying power: 750 credits before are 7,500 after, and a message that
 * cost 1 now costs 10. It runs at startup, before the server accepts requests, inside one transaction under an
 * advisory lock, and records itself in system_settings so it can never run twice. If anything fails, nothing changes
 * and the server does not start (the deploy health check then fails loudly instead of charging the wrong amounts).
 */
export const CREDIT_SCALE_KEY = 'linklest_credit_scale';
const FROM_UNITS = 5;

/** Visible prices stored in the owner's pricing override; counts (free messages per day) are not credits. */
export const SCALED_PRICE_KEYS = ['chatFast', 'chatPro', 'linkRead', 'image', 'voice', 'referralReward'] as const;

export function scalePricingOverride(value: unknown, factor: number): unknown {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return value;
  const next: Record<string, unknown> = { ...(value as Record<string, unknown>) };
  for (const key of SCALED_PRICE_KEYS) {
    const raw = next[key];
    const number = typeof raw === 'number' ? raw : typeof raw === 'string' && raw.trim() ? Number(raw) : NaN;
    if (Number.isFinite(number)) next[key] = Math.round(number * factor);
  }
  return next;
}

export async function ensureCreditScale(): Promise<'already' | 'migrated'> {
  const factor = UNITS_PER_INTERNAL / FROM_UNITS;
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query("SELECT pg_advisory_xact_lock(hashtext('linklest_credit_scale'))");
    const marker = await client.query<{ value: { unitsPerInternal?: number } | null }>('SELECT value FROM system_settings WHERE key=$1', [CREDIT_SCALE_KEY]);
    if (Number(marker.rows[0]?.value?.unitsPerInternal) === UNITS_PER_INTERNAL) {
      await client.query('COMMIT');
      return 'already';
    }
    // The old range check (pending < 5) is replaced by db/linklest.sql; drop it here too in case the migration
    // step of the deploy did not run first.
    await client.query('ALTER TABLE users DROP CONSTRAINT IF EXISTS users_credit_units_pending_range');
    const users = await client.query('UPDATE users SET credit_units_pending = credit_units_pending * $1 WHERE credit_units_pending <> 0', [factor]);
    const ledger = await client.query('UPDATE credit_ledger SET units = units * $1, balance_after = balance_after * $1', [factor]);
    await client.query('UPDATE ai_usage SET credits_charged = credits_charged * $1 WHERE credits_charged <> 0', [factor]);
    await client.query('UPDATE chat_messages SET credits_charged = credits_charged * $1 WHERE credits_charged <> 0', [factor]);
    const pricing = await client.query<{ value: unknown }>("SELECT value FROM system_settings WHERE key='linklest_pricing' FOR UPDATE");
    if (pricing.rows[0]) {
      await client.query("UPDATE system_settings SET value=$1::jsonb, updated_at=NOW() WHERE key='linklest_pricing'", [JSON.stringify(scalePricingOverride(pricing.rows[0].value, factor))]);
    }
    await client.query(
      `INSERT INTO system_settings (key, value) VALUES ($1, $2::jsonb)
       ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW()`,
      [CREDIT_SCALE_KEY, JSON.stringify({ unitsPerInternal: UNITS_PER_INTERNAL, from: FROM_UNITS, at: new Date().toISOString() })],
    );
    await client.query('COMMIT');
    logger.info({ factor, users: users.rowCount, ledger: ledger.rowCount }, '[credits] visible credits moved to the new scale');
    return 'migrated';
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}
