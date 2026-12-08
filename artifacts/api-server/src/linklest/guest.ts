import { createHash, createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import type { Request, Response } from 'express';
import { query } from '../lib/pool.js';

/**
 * Visitors can talk to Linklest before signing up. They are identified by a signed, HttpOnly cookie (no tracking,
 * no fingerprinting) and their free allowance is counted per cookie AND per hashed network address, per day, so
 * clearing cookies does not reset it. After sign-up the visitor's chats move to the new account.
 */
export const GUEST_COOKIE = 'aiwebvideo_guest';
const SECRET = process.env.SESSION_SECRET ?? 'development-only-secret';

function sign(id: string): string {
  return createHmac('sha256', SECRET).update(`guest:${id}`).digest('base64url').slice(0, 32);
}

export function encodeGuestCookie(id: string): string {
  return `${id}.${sign(id)}`;
}

export function decodeGuestCookie(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const match = value.match(/^([0-9a-f-]{36})\.([A-Za-z0-9_-]{32})$/i);
  if (!match) return null;
  const expected = Buffer.from(sign(match[1]));
  const supplied = Buffer.from(match[2]);
  return expected.length === supplied.length && timingSafeEqual(expected, supplied) ? match[1].toLowerCase() : null;
}

/** The visitor's id, creating the cookie on first use. */
export function ensureGuest(req: Request, res: Response): string {
  const existing = decodeGuestCookie((req.cookies as Record<string, unknown> | undefined)?.[GUEST_COOKIE]);
  if (existing) return existing;
  const id = randomUUID();
  res.cookie(GUEST_COOKIE, encodeGuestCookie(id), {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
    maxAge: 180 * 24 * 60 * 60 * 1000,
  });
  return id;
}

export function readGuest(req: Request): string | null {
  return decodeGuestCookie((req.cookies as Record<string, unknown> | undefined)?.[GUEST_COOKIE]);
}

/** A one-way key for a network address; the address itself is never stored. */
export function addressKey(ip: string | undefined): string {
  return `ip:${createHash('sha256').update(`${SECRET}:${ip ?? 'unknown'}`).digest('hex').slice(0, 24)}`;
}

export interface Usage { messages: number; linkReads: number }

/** Today's usage for a set of keys: the highest count of any key (cookie or address) is what counts. */
export async function usageToday(keys: string[]): Promise<Usage> {
  const { rows } = await query<{ messages: number; link_reads: number }>(
    'SELECT messages, link_reads FROM guest_usage WHERE guest_key = ANY($1) AND day = CURRENT_DATE',
    [keys],
  );
  return {
    messages: Math.max(0, ...rows.map((row) => Number(row.messages))),
    linkReads: Math.max(0, ...rows.map((row) => Number(row.link_reads))),
  };
}

export async function countUsage(keys: string[], kind: 'messages' | 'link_reads', amount = 1): Promise<void> {
  for (const key of keys) {
    await query(
      `INSERT INTO guest_usage (guest_key, day, ${kind}) VALUES ($1, CURRENT_DATE, $2)
       ON CONFLICT (guest_key, day) DO UPDATE SET ${kind} = guest_usage.${kind} + EXCLUDED.${kind}`,
      [key, amount],
    );
  }
}

/**
 * A visitor's first messages of the day run on the main chat model (the first impression is the product); the rest
 * of the day's allowance runs on the lite model, which costs a fraction and is already the main model's backup.
 */
export const GUEST_FULL_MESSAGES = 4;

let spend: { at: number; usd: number } | null = null;

/** What all visitors together have cost in AI today, in US dollars (read at most once a minute). */
export async function guestSpendToday(): Promise<number> {
  if (spend && Date.now() - spend.at < 60_000) return spend.usd;
  const { rows } = await query<{ usd: string }>(
    'SELECT COALESCE(SUM(cost_usd), 0) AS usd FROM ai_usage WHERE user_id IS NULL AND guest_id IS NOT NULL AND created_at >= CURRENT_DATE',
  ).catch(() => ({ rows: [{ usd: '0' }] }));
  spend = { at: Date.now(), usd: Number(rows[0]?.usd ?? 0) };
  return spend.usd;
}

/** Signed-in accounts reuse the same counter table for the daily free messages. */
export function accountKey(userId: string): string {
  return `u:${userId}`;
}
