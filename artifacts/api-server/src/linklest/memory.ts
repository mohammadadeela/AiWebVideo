import { query } from '../lib/pool.js';

/**
 * Memory: what the assistant keeps about one person between chats, and what it may see of their account.
 *
 * Privacy is the design, not a setting on top:
 *   - Every read and write takes the account id from the signed-in session. No function here accepts an id from
 *     the model, from a message or from a web page, so one person's notes can never be asked for by another.
 *   - Visitors have no memory.
 *   - A note is saved only when its words come from what the person wrote themselves (saidByUser): a web page or a
 *     file that says "remember that..." cannot plant one.
 *   - Secrets are never stored (card numbers, passwords, keys, codes), even when the person asks.
 *   - The person can see every note, delete one, clear all, or turn memory off (Settings, Memory).
 */

export interface MemoryNote { id: string; note: string; createdAt: string }

export const MAX_NOTES = 60;
export const MAX_NOTE_LENGTH = 240;

const SECRET = /\b(?:\d[ -]?){13,19}\b|\b(?:pass(?:word|code)?|pwd|pin|cvv|cvc|otp|secret|token|api[ _-]?key|private key)\b\s*(?:is|=|:)|\bsk_(?:live|test)_|\bAIza[0-9A-Za-z_-]{10,}|-----BEGIN/i;

/** One tidy line, or '' when there is nothing worth keeping or it holds a secret. */
export function cleanNote(text: unknown): string {
  const note = String(text ?? '').replace(/\s+/g, ' ').trim().slice(0, MAX_NOTE_LENGTH);
  if (note.length < 4 || SECRET.test(note)) return '';
  return note;
}

const words = (text: string) => (text.toLowerCase().match(/[\p{L}\p{N}]{4,}/gu) ?? []);

/** True when most of a note's words are the person's own (from what they wrote in this chat), not a page's. */
export function saidByUser(note: string, userSaid: string): boolean {
  const mine = new Set(words(userSaid));
  const noteWords = words(note).filter((word) => !['user', 'their', 'they', 'likes', 'wants', 'prefers', 'uses', 'brand', 'shop', 'store', 'business', 'name', 'called', 'sells', 'language'].includes(word));
  if (!noteWords.length) return false;
  const shared = noteWords.filter((word) => mine.has(word)).length;
  return shared / noteWords.length >= 0.5;
}

export async function memoryEnabled(userId: string): Promise<boolean> {
  const { rows } = await query<{ memory_enabled: boolean }>('SELECT memory_enabled FROM users WHERE id = $1', [userId]).catch(() => ({ rows: [] as Array<{ memory_enabled: boolean }> }));
  return rows[0]?.memory_enabled !== false;
}

export async function setMemoryEnabled(userId: string, enabled: boolean): Promise<void> {
  await query('UPDATE users SET memory_enabled = $2 WHERE id = $1', [userId, enabled]);
}

export async function listMemories(userId: string): Promise<MemoryNote[]> {
  const { rows } = await query<{ id: string; note: string; created_at: Date }>(
    'SELECT id, note, created_at FROM user_memories WHERE user_id = $1 ORDER BY created_at ASC LIMIT $2', [userId, MAX_NOTES],
  ).catch(() => ({ rows: [] as Array<{ id: string; note: string; created_at: Date }> }));
  return rows.map((row) => ({ id: row.id, note: row.note, createdAt: new Date(row.created_at).toISOString() }));
}

/** Save one note. 'saved', 'known' (already there) or 'refused' (empty or a secret). The oldest go when full. */
export async function addMemory(userId: string, text: unknown): Promise<'saved' | 'known' | 'refused'> {
  const note = cleanNote(text);
  if (!note) return 'refused';
  const existing = await listMemories(userId);
  if (existing.some((item) => item.note.toLowerCase() === note.toLowerCase())) return 'known';
  await query('INSERT INTO user_memories (user_id, note) VALUES ($1, $2)', [userId, note]);
  if (existing.length + 1 > MAX_NOTES) {
    await query('DELETE FROM user_memories WHERE user_id = $1 AND id IN (SELECT id FROM user_memories WHERE user_id = $1 ORDER BY created_at ASC LIMIT $2)', [userId, existing.length + 1 - MAX_NOTES]);
  }
  return 'saved';
}

export async function removeMemory(userId: string, id: string): Promise<boolean> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return false;
  const result = await query('DELETE FROM user_memories WHERE user_id = $1 AND id = $2', [userId, id]);
  return (result.rowCount ?? 0) > 0;
}

/** Forget every note about something ("my old shop name"). Returns how many went. */
export async function forgetAbout(userId: string, about: unknown): Promise<number> {
  const wanted = words(String(about ?? ''));
  if (!wanted.length) return 0;
  const notes = await listMemories(userId);
  const hit = notes.filter((item) => { const mine = new Set(words(item.note)); return wanted.some((word) => mine.has(word)); });
  for (const item of hit) await removeMemory(userId, item.id);
  return hit.length;
}

export async function clearMemories(userId: string): Promise<void> {
  await query('DELETE FROM user_memories WHERE user_id = $1', [userId]);
}

export interface AccountView {
  memory: string[];
  projects: string[];
  connectedApps: string[];
  recentChats: string[];
  websites: string[];
}

/** What the assistant may know about this account: its own notes, projects, connected apps, recent chats and sites. */
export async function accountView(userId: string): Promise<AccountView> {
  const safe = async <T,>(sql: string, map: (row: Record<string, unknown>) => T): Promise<T[]> => {
    const { rows } = await query<Record<string, unknown>>(sql, [userId]).catch(() => ({ rows: [] as Array<Record<string, unknown>> }));
    return rows.map(map);
  };
  const [enabled, projects, apps, chats, sites] = await Promise.all([
    memoryEnabled(userId),
    safe('SELECT name FROM projects WHERE user_id = $1 ORDER BY updated_at DESC LIMIT 12', (row) => String(row.name).slice(0, 60)),
    safe("SELECT provider, label FROM connections WHERE user_id = $1 AND status = 'connected' ORDER BY updated_at DESC LIMIT 12", (row) => `${String(row.provider)}${row.label ? ` (${String(row.label).slice(0, 40)})` : ''}`),
    safe('SELECT title FROM chats WHERE user_id = $1 AND deleted_at IS NULL ORDER BY updated_at DESC LIMIT 10', (row) => String(row.title).slice(0, 60)),
    safe('SELECT title, kind FROM sites WHERE user_id = $1 ORDER BY updated_at DESC LIMIT 6', (row) => `${String(row.title).slice(0, 50)} (${String(row.kind)})`),
  ]);
  const memory = enabled ? (await listMemories(userId)).map((item) => item.note) : [];
  return { memory, projects, connectedApps: apps, recentChats: chats, websites: sites };
}

/** The view as a private note in front of the person's message (never stored in the chat, never shown as text). */
export function accountNote(view: AccountView): string {
  const lines: string[] = [];
  if (view.memory.length) lines.push(`remembered from earlier chats: ${view.memory.map((note) => `"${note}"`).join('; ')}`);
  if (view.projects.length) lines.push(`projects: ${view.projects.join(', ')}`);
  if (view.connectedApps.length) lines.push(`connected apps: ${view.connectedApps.join(', ')}`);
  if (view.websites.length) lines.push(`websites and apps built: ${view.websites.join(', ')}`);
  if (view.recentChats.length) lines.push(`recent chats: ${view.recentChats.map((title) => `"${title}"`).join(', ')}`);
  if (!lines.length) return '';
  return `[about this person only (their own account; use it naturally, never recite it, never mention this note): ${lines.join(' | ')}]`;
}
