import { isProviderBillingUnavailable } from './provider-queue.js';

/**
 * Is the AI answering? A small in-memory record of how the last chat turns ended, for the owner's cockpit.
 *
 * Why it exists: when the AI provider's prepaid balance runs out, every answer fails with the same quiet
 * "could not answer" line, visitors leave, and nothing told the owner. This names that state ("billing") the moment it
 * happens and says when the owner should be emailed. The cockpit also counts failed answers of the last day from the
 * database, so the picture survives a restart.
 */
export type AiHealthState = 'ok' | 'failing' | 'billing';

export interface AiHealth {
  state: AiHealthState;
  /** When the current run of failures started (ISO), or null while answers work. */
  failingSince: string | null;
  lastFailureAt: string | null;
  lastOkAt: string | null;
  consecutiveFailures: number;
  /** What the provider said the last time an answer failed (no keys, cut short), for the owner only. */
  lastError: string | null;
}

/** A run of this many failed answers with no success in between is shown to the owner as "failing". */
export const FAILING_AFTER = 3;
/** The owner is emailed about an empty provider balance at most this often. */
export const ALERT_EVERY_MS = 6 * 60 * 60 * 1000;

const record = {
  billing: false,
  failures: 0,
  failingSince: null as Date | null,
  lastFailureAt: null as Date | null,
  lastOkAt: null as Date | null,
  lastAlertAt: 0,
  lastError: null as string | null,
};

/**
 * Records an AI turn that produced nothing. Returns true when the owner should be told now: the provider refused the
 * call for billing reasons (prepaid balance empty, billing off) and no alert went out in the last six hours.
 */
export function noteAiFailure(error: unknown, now: Date = new Date()): boolean {
  record.failures += 1;
  record.lastFailureAt = now;
  record.lastError = describeFailure(error);
  if (!record.failingSince) record.failingSince = now;
  const cause = (error as { cause?: unknown } | null)?.cause;
  if (!isProviderBillingUnavailable(error) && !(cause && isProviderBillingUnavailable(cause))) return false;
  record.billing = true;
  if (now.getTime() - record.lastAlertAt < ALERT_EVERY_MS) return false;
  record.lastAlertAt = now.getTime();
  return true;
}

/** Records an AI turn that answered: whatever was wrong is over. */
export function noteAiSuccess(now: Date = new Date()): void {
  record.billing = false;
  record.failures = 0;
  record.failingSince = null;
  record.lastOkAt = now;
}

/** A failure in one line the owner can act on: the status and the provider's words, with anything key-like removed. */
export function describeFailure(error: unknown): string {
  // A wrapper error carries the provider's own error as its cause: that is the one worth reading.
  const wrapped = error as { cause?: unknown; message?: unknown } | null;
  if (wrapped && wrapped.cause && wrapped.message === 'failed before output') return describeFailure(wrapped.cause);
  const item = error as { status?: unknown; code?: unknown; message?: unknown } | null;
  const status = item && (typeof item.status === 'number' || typeof item.status === 'string') ? `${item.status} ` : '';
  const code = item && typeof item.code === 'string' ? `${item.code} ` : '';
  const message = item && typeof item.message === 'string' ? item.message : String(error ?? 'unknown error');
  return `${status}${code}${message}`.replace(/AIza[0-9A-Za-z_-]{10,}/g, '[key]').replace(/key=[^&\s"']+/gi, 'key=[key]').replace(/\s+/g, ' ').trim().slice(0, 300);
}

export function aiHealth(): AiHealth {
  return {
    state: record.billing ? 'billing' : record.failures >= FAILING_AFTER ? 'failing' : 'ok',
    failingSince: record.failingSince?.toISOString() ?? null,
    lastFailureAt: record.lastFailureAt?.toISOString() ?? null,
    lastOkAt: record.lastOkAt?.toISOString() ?? null,
    consecutiveFailures: record.failures,
    lastError: record.failures > 0 ? record.lastError : null,
  };
}

/** For tests. */
export function resetAiHealth(): void {
  record.billing = false;
  record.failures = 0;
  record.failingSince = null;
  record.lastFailureAt = null;
  record.lastOkAt = null;
  record.lastAlertAt = 0;
  record.lastError = null;
}
