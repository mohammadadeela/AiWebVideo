import { pool } from './pool.js';
import { CREDIT_DISPLAY_MULTIPLIER } from './growth-offers.js';
import { OFFER } from './offer-config.js';

/**
 * Talking to the assistant is metered. Each signed-in person gets OFFER.chatFreeMessagesPerDay free messages a day;
 * after that every message uses OFFER.chatCreditsPerMessage customer credits. Customer credits are internal x5 and the
 * ledger only holds whole internal credits, so charges collect per person and one internal credit is debited (with a
 * credit_transactions row) each time they reach 5. A person with no credits left can still read, but not send.
 */

export interface ChatAllowance {
  /** True when this message may be sent. */
  allowed: boolean;
  /** True when this message is beyond today's free allowance and uses credits. */
  paid: boolean;
  freeLeftToday: number;
}

export interface ChatCharge {
  freeLeftToday: number;
  /** Customer credits this message used (0 when free). Named so the x5 converter leaves it alone: already customer units. */
  messageCredits: number;
  /** Customer-facing balance after the message, when it changed or was read. */
  balanceDisplay: number | null;
}

/** Pure rule, shared by the check and the charge so they can never disagree. */
export function chatStep(state: { messagesToday: number; unbilledDisplay: number; balanceInternal: number }) {
  const messagesToday = state.messagesToday + 1;
  const paid = messagesToday > OFFER.chatFreeMessagesPerDay;
  let unbilled = state.unbilledDisplay + (paid ? OFFER.chatCreditsPerMessage : 0);
  let debitInternal = 0;
  while (unbilled >= CREDIT_DISPLAY_MULTIPLIER) {
    unbilled -= CREDIT_DISPLAY_MULTIPLIER;
    debitInternal += 1;
  }
  // A paid message needs at least one whole internal credit behind it, so nobody chats on credit.
  const allowed = !paid || state.balanceInternal >= Math.max(1, debitInternal);
  return { allowed, paid, messagesToday, unbilledDisplay: unbilled, debitInternal };
}

/** The metering day is the UTC calendar day, the same in JavaScript and in SQL. */
const today = () => new Date().toISOString().slice(0, 10);

/** Read-only check before the model is called. */
export async function checkChatAllowance(userId: string): Promise<ChatAllowance> {
  const { rows } = await pool.query<{ day: string; messages_today: number; unbilled_display: number; credits_balance: number }>(
    `SELECT to_char(c.day, 'YYYY-MM-DD') AS day, c.messages_today, c.unbilled_display, u.credits_balance
       FROM users u LEFT JOIN chat_usage c ON c.user_id = u.id WHERE u.id = $1`,
    [userId],
  );
  const row = rows[0];
  const sameDay = row?.day === today();
  const step = chatStep({
    messagesToday: sameDay ? Number(row?.messages_today ?? 0) : 0,
    unbilledDisplay: Number(row?.unbilled_display ?? 0),
    balanceInternal: Number(row?.credits_balance ?? 0),
  });
  return { allowed: step.allowed, paid: step.paid, freeLeftToday: Math.max(0, OFFER.chatFreeMessagesPerDay - (step.messagesToday - 1)) };
}

/** Counts one answered message and takes its credits, atomically. Called only after the answer exists. */
export async function chargeChatMessage(userId: string): Promise<ChatCharge> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query(
      `INSERT INTO chat_usage (user_id, day, messages_today, unbilled_display) VALUES ($1, $2::date, 0, 0)
       ON CONFLICT (user_id) DO NOTHING`,
      [userId, today()],
    );
    const { rows } = await client.query<{ day: string; messages_today: number; unbilled_display: number; credits_balance: number }>(
      `SELECT to_char(c.day, 'YYYY-MM-DD') AS day, c.messages_today, c.unbilled_display, u.credits_balance
         FROM chat_usage c JOIN users u ON u.id = c.user_id WHERE c.user_id = $1 FOR UPDATE OF c, u`,
      [userId],
    );
    const row = rows[0];
    const sameDay = row?.day === today();
    const step = chatStep({
      messagesToday: sameDay ? Number(row?.messages_today ?? 0) : 0,
      unbilledDisplay: Number(row?.unbilled_display ?? 0),
      balanceInternal: Number(row?.credits_balance ?? 0),
    });
    let balanceInternal = Number(row?.credits_balance ?? 0);
    if (step.debitInternal > 0) {
      // The answer was already given; if the balance ran out in a race, the debt is not created: the charge waits.
      const debit = Math.min(step.debitInternal, Math.max(0, balanceInternal));
      if (debit > 0) {
        await client.query('UPDATE users SET credits_balance = credits_balance - $1, updated_at = NOW() WHERE id = $2', [debit, userId]);
        await client.query('INSERT INTO credit_transactions (user_id, delta, reason) VALUES ($1, $2, $3)', [
          userId,
          -debit,
          `Assistant chat: ${debit * CREDIT_DISPLAY_MULTIPLIER} messages`,
        ]);
        balanceInternal -= debit;
      }
    }
    await client.query(
      `UPDATE chat_usage SET day = $4::date, messages_today = $2, unbilled_display = $3, updated_at = NOW() WHERE user_id = $1`,
      [userId, step.messagesToday, step.unbilledDisplay, today()],
    );
    await client.query('COMMIT');
    return {
      freeLeftToday: Math.max(0, OFFER.chatFreeMessagesPerDay - step.messagesToday),
      messageCredits: step.paid ? OFFER.chatCreditsPerMessage : 0,
      balanceDisplay: balanceInternal * CREDIT_DISPLAY_MULTIPLIER,
    };
  } catch (error) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}
