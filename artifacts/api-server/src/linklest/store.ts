import { randomBytes } from 'node:crypto';
import { query } from '../lib/pool.js';
import { signAssetTree } from '../lib/asset-access.js';

/** Chats and messages. Every read and write is scoped to its owner (account id or visitor id): no IDOR. */

export interface Owner { userId: string | null; guestId: string | null }

export interface ChatRow {
  id: string;
  user_id: string | null;
  guest_id: string | null;
  title: string;
  pinned: boolean;
  thumbnail_url: string | null;
  share_id: string | null;
  summary: string | null;
  brand_kit: unknown;
  project_id?: string | null;
  created_at: Date;
  updated_at: Date;
}

export interface MessageRow {
  id: string;
  chat_id: string;
  role: 'user' | 'assistant';
  text: string;
  thinking: string;
  thinking_ms: number | null;
  cards: unknown[];
  attachments: unknown[];
  history: unknown[] | null;
  mode: string | null;
  model: string | null;
  credits_charged: number;
  status: string;
  feedback: number | null;
  created_at: Date;
}

function ownerClause(owner: Owner, alias = ''): { sql: string; values: unknown[] } {
  const prefix = alias ? `${alias}.` : '';
  if (owner.userId) return { sql: `${prefix}user_id = $OWNER`, values: [owner.userId] };
  if (owner.guestId) return { sql: `${prefix}user_id IS NULL AND ${prefix}guest_id = $OWNER`, values: [owner.guestId] };
  return { sql: '$OWNER::text IS NULL AND FALSE', values: [null] };
}

function withOwner(sql: string, values: unknown[], owner: Owner, alias = ''): [string, unknown[]] {
  const clause = ownerClause(owner, alias);
  const index = values.length + 1;
  return [sql.replace('$OWNER_CLAUSE', clause.sql.replace('$OWNER', `$${index}`)), [...values, ...clause.values]];
}

export async function createChat(owner: Owner, title: string): Promise<ChatRow> {
  const { rows } = await query<ChatRow>(
    'INSERT INTO chats (user_id, guest_id, title) VALUES ($1, $2, $3) RETURNING *',
    [owner.userId, owner.userId ? null : owner.guestId, title.slice(0, 120)],
  );
  return rows[0];
}

export async function getChat(owner: Owner, chatId: string): Promise<ChatRow | null> {
  if (!/^[0-9a-f-]{36}$/i.test(chatId)) return null;
  const [sql, values] = withOwner('SELECT * FROM chats WHERE id = $1 AND deleted_at IS NULL AND $OWNER_CLAUSE LIMIT 1', [chatId], owner);
  const { rows } = await query<ChatRow>(sql, values);
  return rows[0] ?? null;
}

export async function listChats(owner: Owner, search = ''): Promise<Array<Pick<ChatRow, 'id' | 'title' | 'pinned' | 'thumbnail_url' | 'updated_at'>>> {
  const term = search.trim().slice(0, 80);
  const [sql, values] = withOwner(
    `SELECT id, title, pinned, thumbnail_url, updated_at FROM chats
      WHERE deleted_at IS NULL AND $OWNER_CLAUSE
        AND ($1 = '' OR title ILIKE '%' || $1 || '%' OR EXISTS (
          SELECT 1 FROM chat_messages m WHERE m.chat_id = chats.id AND m.text ILIKE '%' || $1 || '%'))
      ORDER BY pinned DESC, updated_at DESC LIMIT 200`,
    [term],
    owner,
  );
  const { rows } = await query<Pick<ChatRow, 'id' | 'title' | 'pinned' | 'thumbnail_url' | 'updated_at'>>(sql, values);
  return signAssetTree(rows);
}

export async function updateChat(owner: Owner, chatId: string, patch: { title?: string; pinned?: boolean }): Promise<boolean> {
  if (!/^[0-9a-f-]{36}$/i.test(chatId)) return false;
  const [sql, values] = withOwner(
    `UPDATE chats SET title = COALESCE($2, title), pinned = COALESCE($3, pinned), updated_at = updated_at
      WHERE id = $1 AND deleted_at IS NULL AND $OWNER_CLAUSE`,
    [chatId, patch.title?.trim().slice(0, 120) || null, typeof patch.pinned === 'boolean' ? patch.pinned : null],
    owner,
  );
  const result = await query(sql, values);
  return (result.rowCount ?? 0) > 0;
}

export async function deleteChat(owner: Owner, chatId: string): Promise<boolean> {
  if (!/^[0-9a-f-]{36}$/i.test(chatId)) return false;
  const [sql, values] = withOwner('UPDATE chats SET deleted_at = NOW() WHERE id = $1 AND deleted_at IS NULL AND $OWNER_CLAUSE', [chatId], owner);
  const result = await query(sql, values);
  return (result.rowCount ?? 0) > 0;
}

export async function touchChat(chatId: string, patch: { title?: string; thumbnailUrl?: string } = {}): Promise<void> {
  await query(
    `UPDATE chats SET updated_at = NOW(),
       title = CASE WHEN $2::text IS NOT NULL AND (title = '' OR title IS NULL) THEN $2 ELSE title END,
       thumbnail_url = COALESCE($3, thumbnail_url)
     WHERE id = $1`,
    [chatId, patch.title ?? null, patch.thumbnailUrl ?? null],
  );
}

export async function setChatTitle(chatId: string, title: string): Promise<void> {
  await query('UPDATE chats SET title = $2 WHERE id = $1', [chatId, title.slice(0, 120)]);
}

export async function listMessages(chatId: string, limit = 200): Promise<MessageRow[]> {
  const { rows } = await query<MessageRow>(
    `SELECT * FROM (SELECT * FROM chat_messages WHERE chat_id = $1 AND status <> 'replaced' ORDER BY created_at DESC LIMIT $2) recent ORDER BY created_at ASC`,
    [chatId, limit],
  );
  return rows;
}

export async function insertMessage(message: {
  chatId: string;
  role: 'user' | 'assistant';
  text?: string;
  attachments?: unknown[];
  mode?: string;
  status?: string;
}): Promise<MessageRow> {
  const { rows } = await query<MessageRow>(
    `INSERT INTO chat_messages (chat_id, role, text, attachments, mode, status)
     VALUES ($1, $2, $3, $4::jsonb, $5, $6) RETURNING *`,
    [message.chatId, message.role, message.text ?? '', JSON.stringify(message.attachments ?? []), message.mode ?? null, message.status ?? 'done'],
  );
  return rows[0];
}

export async function finishMessage(id: string, patch: {
  text: string;
  thinking: string;
  thinkingMs: number | null;
  cards: unknown[];
  history: unknown[];
  model: string;
  creditsCharged: number;
  status: string;
}): Promise<void> {
  await query(
    `UPDATE chat_messages SET text = $2, thinking = $3, thinking_ms = $4, cards = $5::jsonb, history = $6::jsonb,
       model = $7, credits_charged = $8, status = $9 WHERE id = $1`,
    [id, patch.text, patch.thinking, patch.thinkingMs, JSON.stringify(patch.cards), JSON.stringify(patch.history), patch.model, patch.creditsCharged, patch.status],
  );
}

export async function updateUserMessageHistory(id: string, history: unknown[]): Promise<void> {
  await query('UPDATE chat_messages SET history = $2::jsonb WHERE id = $1', [id, JSON.stringify(history)]);
}

/** Replace one card inside a message (e.g. a render card moving from "rendering" to "ready"). */
export async function updateCard(messageId: string, cardId: string, card: unknown): Promise<void> {
  await query(
    `UPDATE chat_messages SET cards = (
       SELECT COALESCE(jsonb_agg(CASE WHEN c->>'id' = $2 THEN $3::jsonb ELSE c END), '[]'::jsonb)
         FROM jsonb_array_elements(cards) c)
     WHERE id = $1`,
    [messageId, cardId, JSON.stringify(card)],
  );
}

/**
 * Moves a storyboard from draft to rendering exactly once: the row only changes while that card is still a draft,
 * so a double tap, a retry or a second tab can never start (and charge) a second video.
 */
export async function claimDraftCard(messageId: string, cardId: string, card: unknown): Promise<boolean> {
  const result = await query(
    `UPDATE chat_messages SET cards = (
       SELECT COALESCE(jsonb_agg(CASE WHEN c->>'id' = $2 THEN $3::jsonb ELSE c END), '[]'::jsonb)
         FROM jsonb_array_elements(cards) c)
     WHERE id = $1
       AND EXISTS (SELECT 1 FROM jsonb_array_elements(cards) d WHERE d->>'id' = $2 AND d->>'state' = 'draft')`,
    [messageId, cardId, JSON.stringify(card)],
  );
  return (result.rowCount ?? 0) > 0;
}

export async function appendCard(messageId: string, card: unknown): Promise<void> {
  await query("UPDATE chat_messages SET cards = cards || $2::jsonb WHERE id = $1", [messageId, JSON.stringify([card])]);
}

/** Find a message's card for its owner (used to confirm a storyboard). */
export async function findOwnedMessage(owner: Owner, messageId: string): Promise<(MessageRow & { chat_owner_user: string | null }) | null> {
  if (!/^[0-9a-f-]{36}$/i.test(messageId)) return null;
  const [sql, values] = withOwner(
    `SELECT m.*, c.user_id AS chat_owner_user FROM chat_messages m JOIN chats c ON c.id = m.chat_id
      WHERE m.id = $1 AND c.deleted_at IS NULL AND $OWNER_CLAUSE LIMIT 1`,
    [messageId],
    owner,
    'c',
  );
  const { rows } = await query<MessageRow & { chat_owner_user: string | null }>(sql, values);
  return rows[0] ?? null;
}

export async function setFeedback(owner: Owner, messageId: string, value: 1 | -1 | 0, reason?: string): Promise<boolean> {
  const message = await findOwnedMessage(owner, messageId);
  if (!message || message.role !== 'assistant') return false;
  await query('UPDATE chat_messages SET feedback = $2, feedback_reason = $3 WHERE id = $1', [messageId, value || null, reason?.slice(0, 500) || null]);
  return true;
}

/** After sign-up/sign-in: the visitor's chats become the account's, so the conversation continues where it was. */
export async function claimGuestChats(guestId: string, userId: string): Promise<number> {
  const result = await query('UPDATE chats SET user_id = $2, guest_id = NULL WHERE user_id IS NULL AND guest_id = $1', [guestId, userId]);
  return result.rowCount ?? 0;
}

export async function shareChat(owner: Owner, chatId: string): Promise<string | null> {
  const chat = await getChat(owner, chatId);
  if (!chat) return null;
  if (chat.share_id) return chat.share_id;
  const id = randomBytes(9).toString('base64url');
  await query('UPDATE chats SET share_id = $2 WHERE id = $1 AND share_id IS NULL', [chatId, id]);
  const again = await getChat(owner, chatId);
  return again?.share_id ?? id;
}

export async function getSharedChat(shareId: string): Promise<{ chat: ChatRow; messages: MessageRow[] } | null> {
  if (!/^[A-Za-z0-9_-]{8,24}$/.test(shareId)) return null;
  const { rows } = await query<ChatRow>('SELECT * FROM chats WHERE share_id = $1 AND deleted_at IS NULL LIMIT 1', [shareId]);
  if (!rows[0]) return null;
  return { chat: rows[0], messages: await listMessages(rows[0].id) };
}

/** What the browser sees for a message: no provider history, signed media links. */
export function publicMessage(row: MessageRow) {
  return signAssetTree({
    id: row.id,
    role: row.role,
    text: row.text,
    thinking: row.thinking,
    thinkingMs: row.thinking_ms,
    cards: row.cards ?? [],
    attachments: row.attachments ?? [],
    mode: row.mode,
    credits: row.credits_charged,
    status: row.status,
    feedback: row.feedback,
    createdAt: row.created_at,
  });
}

/** Photos people attached in a chat, newest first (references for images and room redesigns). */
export async function chatPhotos(chatId: string, limit = 3): Promise<Array<{ name: string; type: string; url: string }>> {
  const { rows } = await query<{ attachments: Array<{ name: string; type: string; url: string }> }>(
    "SELECT attachments FROM chat_messages WHERE chat_id = $1 AND role = 'user' AND jsonb_array_length(attachments) > 0 ORDER BY created_at DESC LIMIT 6",
    [chatId],
  );
  return rows.flatMap((row) => row.attachments ?? []).filter((file) => /^image\//.test(file.type) && typeof file.url === 'string').slice(0, limit);
}

/** Photos of the page most recently read in a chat (product pictures from the link card), newest first. */
export async function chatLinkImages(chatId: string, limit = 2): Promise<string[]> {
  const { rows } = await query<{ cards: Array<{ type?: string; images?: string[] }> }>(
    `SELECT cards FROM chat_messages WHERE chat_id = $1 AND role = 'assistant' AND cards @> '[{"type":"link"}]' ORDER BY created_at DESC LIMIT 1`,
    [chatId],
  );
  const card = (rows[0]?.cards ?? []).find((item) => item?.type === 'link');
  // A page's own pictures are web addresses; the street photos of a place (linklest/place.ts) are our own stored files.
  return (card?.images ?? []).filter((url): url is string => typeof url === 'string' && (/^https?:\/\//.test(url) || url.startsWith('/api/assets/'))).slice(0, limit);
}

/**
 * Editing the last message: the old question and its answer are set aside (status 'replaced', kept in the database)
 * and the edited text is sent as a new message. Refused when that answer holds something made or being made
 * (a video, an image, a voiceover), so nothing paid for ever disappears from the chat.
 */
export async function replaceLastUserMessage(chatId: string, userMessageId: string): Promise<'ok' | 'not_last' | 'has_results'> {
  const { rows } = await query<{ id: string; role: string; cards: Array<{ type?: string; state?: string }> }>(
    `SELECT id, role, cards FROM chat_messages WHERE chat_id = $1 AND status <> 'replaced'
      AND created_at >= (SELECT created_at FROM chat_messages WHERE id = $2 AND chat_id = $1 AND role = 'user')
      ORDER BY created_at ASC`,
    [chatId, userMessageId],
  );
  if (!rows.length || rows[0].id !== userMessageId || rows.filter((row) => row.role === 'user').length !== 1) return 'not_last';
  const made = rows.some((row) => (row.cards ?? []).some((card) => card.type === 'video'
    || (card.type === 'media' && card.state !== 'draft')
    || (card.type === 'storyboard' && card.state !== 'draft')));
  if (made) return 'has_results';
  await query(`UPDATE chat_messages SET status = 'replaced' WHERE id = ANY($1::uuid[])`, [rows.map((row) => row.id)]);
  return 'ok';
}
