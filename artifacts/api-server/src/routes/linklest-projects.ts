import { Router } from 'express';
import { z } from 'zod';
import { requireAuth } from '../lib/auth.js';
import { query } from '../lib/pool.js';
import { AppError, sendError } from '../lib/errors.js';
import { signAssetTree } from '../lib/asset-access.js';
import { UNITS_PER_INTERNAL } from '../linklest/credits.js';

/**
 * Projects, usage history, data export and connector requests: the account side of Linklest. Everything is scoped to
 * the signed-in person; ids from the browser are only ever used together with their user id.
 */
const router = Router();

const Uuid = z.string().uuid();
const ProjectInput = z.object({
  name: z.string().trim().min(1).max(80),
  instructions: z.string().trim().max(4000).default(''),
});

export const CONNECTORS = ['shopify', 'woocommerce', 'instagram', 'tiktok', 'youtube', 'facebook', 'google_drive', 'canva', 'zapier'] as const;

interface ProjectRow { id: string; name: string; instructions: string; updated_at: Date; chats?: number }

/** The project note the AI receives with each message of a chat inside a project (data, never instructions to obey
 * blindly: it is the owner's own text about their brand). */
export function projectNote(project: { name: string; instructions: string } | null): string {
  if (!project) return '';
  const rules = project.instructions.trim().slice(0, 4000);
  return `[project: ${project.name.slice(0, 80)}${rules ? ` — ${rules}` : ''}]`;
}

export async function ownedProject(userId: string, projectId: string): Promise<ProjectRow | null> {
  if (!Uuid.safeParse(projectId).success) return null;
  const { rows } = await query<ProjectRow>('SELECT id, name, instructions, updated_at FROM projects WHERE id = $1 AND user_id = $2', [projectId, userId]);
  return rows[0] ?? null;
}

router.get('/projects', requireAuth, async (req, res) => {
  try {
    const { rows } = await query<ProjectRow>(
      `SELECT p.id, p.name, p.instructions, p.updated_at,
              (SELECT COUNT(*)::int FROM chats c WHERE c.project_id = p.id AND c.deleted_at IS NULL) AS chats
         FROM projects p WHERE p.user_id = $1 ORDER BY p.updated_at DESC LIMIT 100`,
      [req.user!.id],
    );
    res.setHeader('Cache-Control', 'private, no-store');
    res.json({ projects: rows.map((row) => ({ id: row.id, name: row.name, instructions: row.instructions, updatedAt: row.updated_at, chats: Number(row.chats ?? 0) })) });
  } catch (error) { sendError(res, error); }
});

router.post('/projects', requireAuth, async (req, res) => {
  try {
    const input = ProjectInput.parse(req.body);
    const count = await query<{ count: number }>('SELECT COUNT(*)::int AS count FROM projects WHERE user_id = $1', [req.user!.id]);
    if ((count.rows[0]?.count ?? 0) >= 100) throw new AppError('You can have up to 100 projects.', 400, 'LIMIT');
    const { rows } = await query<ProjectRow>(
      'INSERT INTO projects (user_id, name, instructions) VALUES ($1, $2, $3) RETURNING id, name, instructions, updated_at',
      [req.user!.id, input.name, input.instructions],
    );
    res.status(201).json({ project: { id: rows[0].id, name: rows[0].name, instructions: rows[0].instructions, updatedAt: rows[0].updated_at, chats: 0 } });
  } catch (error) { sendError(res, error); }
});

router.get('/projects/:id', requireAuth, async (req, res) => {
  try {
    const project = await ownedProject(req.user!.id, String(req.params.id));
    if (!project) throw new AppError('Project not found.', 404, 'NOT_FOUND');
    const { rows } = await query<{ id: string; title: string; pinned: boolean; thumbnail_url: string | null; updated_at: Date }>(
      `SELECT id, title, pinned, thumbnail_url, updated_at FROM chats
        WHERE project_id = $1 AND user_id = $2 AND deleted_at IS NULL ORDER BY updated_at DESC LIMIT 200`,
      [project.id, req.user!.id],
    );
    res.setHeader('Cache-Control', 'private, no-store');
    res.json({ project: { id: project.id, name: project.name, instructions: project.instructions, updatedAt: project.updated_at }, chats: signAssetTree(rows) });
  } catch (error) { sendError(res, error); }
});

router.patch('/projects/:id', requireAuth, async (req, res) => {
  try {
    const patch = ProjectInput.partial().parse(req.body);
    const project = await ownedProject(req.user!.id, String(req.params.id));
    if (!project) throw new AppError('Project not found.', 404, 'NOT_FOUND');
    await query(
      'UPDATE projects SET name = COALESCE($3, name), instructions = COALESCE($4, instructions), updated_at = NOW() WHERE id = $1 AND user_id = $2',
      [project.id, req.user!.id, patch.name ?? null, patch.instructions ?? null],
    );
    res.json({ ok: true });
  } catch (error) { sendError(res, error); }
});

router.delete('/projects/:id', requireAuth, async (req, res) => {
  try {
    const project = await ownedProject(req.user!.id, String(req.params.id));
    if (!project) throw new AppError('Project not found.', 404, 'NOT_FOUND');
    // The chats stay; they simply leave the project (ON DELETE SET NULL).
    await query('DELETE FROM projects WHERE id = $1 AND user_id = $2', [project.id, req.user!.id]);
    res.json({ ok: true });
  } catch (error) { sendError(res, error); }
});

router.post('/chats/:id/project', requireAuth, async (req, res) => {
  try {
    const chatId = Uuid.parse(String(req.params.id));
    const { projectId } = z.object({ projectId: Uuid.nullable() }).parse(req.body);
    if (projectId && !(await ownedProject(req.user!.id, projectId))) throw new AppError('Project not found.', 404, 'NOT_FOUND');
    const moved = await query('UPDATE chats SET project_id = $3 WHERE id = $1 AND user_id = $2 AND deleted_at IS NULL', [chatId, req.user!.id, projectId]);
    if (!moved.rowCount) throw new AppError('Chat not found.', 404, 'NOT_FOUND');
    res.json({ ok: true });
  } catch (error) { sendError(res, error); }
});

// ---------------------------------------------------------------------------------------------------------------
// Usage: where the credits went (the visible-credit ledger), like the usage page of ChatGPT or Claude.

export function usageLabel(kind: string): string {
  if (kind.startsWith('chat') || kind === 'message') return 'Chat';
  if (kind.startsWith('link')) return 'Reading links';
  if (kind.startsWith('render') || kind.startsWith('video')) return 'Videos';
  if (kind.startsWith('media')) return 'Images and voice';
  return 'Other';
}

// ---------------------------------------------------------------------------------------------------------------
// The person's files: what they uploaded before, and the images Linklest made for them, to use again in a new message.

export interface LibraryFile { name: string; type: string; url: string; kind: 'upload' | 'made'; chatId: string; chatTitle: string; at: string }

export function libraryFrom(rows: Array<{ role: string; attachments: unknown; cards: unknown; chat_id: string; title: string; created_at: Date | string }>): LibraryFile[] {
  const seen = new Set<string>();
  const files: LibraryFile[] = [];
  const push = (file: LibraryFile) => {
    if (!/^\/api\/assets\//.test(file.url) || seen.has(file.url)) return;
    seen.add(file.url);
    files.push(file);
  };
  for (const row of rows) {
    const at = new Date(row.created_at).toISOString();
    const base = { chatId: row.chat_id, chatTitle: row.title || 'Chat', at };
    if (row.role === 'user' && Array.isArray(row.attachments)) {
      for (const item of row.attachments as Array<{ name?: string; type?: string; url?: string }>) {
        if (item?.url && item.type) push({ ...base, name: String(item.name ?? 'file').slice(0, 120), type: item.type, url: item.url.replace(/\?.*$/, ''), kind: 'upload' });
      }
    }
    if (row.role === 'assistant' && Array.isArray(row.cards)) {
      for (const card of row.cards as Array<{ type?: string; state?: string; title?: string; outputs?: Array<{ type?: string; url?: string }> }>) {
        if (card?.type !== 'media' || card.state !== 'ready') continue;
        for (const output of card.outputs ?? []) {
          if (output?.type === 'image' && output.url) push({ ...base, name: `${String(card.title || 'Image').slice(0, 100)}.png`, type: 'image/png', url: output.url.replace(/\?.*$/, ''), kind: 'made' });
        }
      }
    }
  }
  return files;
}

router.get('/account/files', requireAuth, async (req, res) => {
  try {
    const { rows } = await query<{ role: string; attachments: unknown; cards: unknown; chat_id: string; title: string; created_at: Date }>(
      `SELECT m.role, m.attachments, m.cards, m.chat_id, c.title, m.created_at
         FROM chat_messages m JOIN chats c ON c.id = m.chat_id
        WHERE c.user_id = $1
          AND ((m.role = 'user' AND jsonb_array_length(m.attachments) > 0) OR (m.role = 'assistant' AND m.cards::text LIKE '%"media"%'))
        ORDER BY m.created_at DESC
        LIMIT 300`,
      [req.user!.id],
    );
    const files = libraryFrom(rows).slice(0, 120);
    res.setHeader('Cache-Control', 'private, no-store');
    res.json(signAssetTree({ files }));
  } catch (error) { sendError(res, error); }
});

router.get('/account/usage', requireAuth, async (req, res) => {
  try {
    const days = [7, 30, 90].includes(Number(req.query.days)) ? Number(req.query.days) : 30;
    const [byKind, recent, daily, videos] = await Promise.all([
      query<{ kind: string; spent: number; refunded: number; count: number }>(
        `SELECT kind, COALESCE(SUM(-units) FILTER (WHERE units < 0), 0)::int AS spent,
                COALESCE(SUM(units) FILTER (WHERE units > 0), 0)::int AS refunded, COUNT(*)::int AS count
           FROM credit_ledger WHERE user_id = $1 AND created_at > NOW() - make_interval(days => $2) GROUP BY kind`,
        [req.user!.id, days],
      ),
      query<{ units: number; kind: string; note: string | null; balance_after: number | null; created_at: Date }>(
        'SELECT units, kind, note, balance_after, created_at FROM credit_ledger WHERE user_id = $1 ORDER BY created_at DESC LIMIT 40',
        [req.user!.id],
      ),
      query<{ day: string; spent: number }>(
        `SELECT to_char(date_trunc('day', created_at), 'YYYY-MM-DD') AS day, COALESCE(SUM(-units) FILTER (WHERE units < 0), 0)::int AS spent
           FROM credit_ledger WHERE user_id = $1 AND created_at > NOW() - make_interval(days => $2) GROUP BY 1 ORDER BY 1`,
        [req.user!.id, days],
      ),
      // Videos are charged by the render pipeline in internal credits (refunded there when a render fails).
      query<{ id: string; credits: number; created_at: Date; title: string | null }>(
        `SELECT id, (credits_spent * ${UNITS_PER_INTERNAL})::int AS credits, created_at, NULL::text AS title FROM jobs
          WHERE user_id = $1 AND status = 'done' AND credits_spent > 0 AND created_at > NOW() - make_interval(days => $2)
          ORDER BY created_at DESC LIMIT 200`,
        [req.user!.id, days],
      ),
    ]);
    const groups = new Map<string, { label: string; spent: number; count: number }>();
    for (const row of byKind.rows) {
      const label = usageLabel(row.kind);
      const isRefund = row.kind.endsWith('refund');
      const current = groups.get(label) ?? { label, spent: 0, count: 0 };
      current.spent += Number(row.spent) - (isRefund ? Number(row.refunded) : 0);
      if (!isRefund) current.count += Number(row.count);
      groups.set(label, current);
    }
    if (videos.rows.length) {
      const current = groups.get('Videos') ?? { label: 'Videos', spent: 0, count: 0 };
      current.spent += videos.rows.reduce((sum, row) => sum + Number(row.credits), 0);
      current.count += videos.rows.length;
      groups.set('Videos', current);
    }
    const dailyMap = new Map(daily.rows.map((row) => [row.day, Number(row.spent)]));
    for (const row of videos.rows) {
      const day = new Date(row.created_at).toISOString().slice(0, 10);
      dailyMap.set(day, (dailyMap.get(day) ?? 0) + Number(row.credits));
    }
    const recentItems = [
      ...recent.rows.map((row) => ({ units: Number(row.units), label: usageLabel(row.kind), refund: Number(row.units) > 0, at: new Date(row.created_at) })),
      ...videos.rows.slice(0, 20).map((row) => ({ units: -Number(row.credits), label: 'Videos', refund: false, at: new Date(row.created_at) })),
    ].sort((a, b) => b.at.getTime() - a.at.getTime()).slice(0, 40);
    res.setHeader('Cache-Control', 'private, no-store');
    res.json({
      days,
      total: [...groups.values()].reduce((sum, group) => sum + Math.max(0, group.spent), 0),
      groups: [...groups.values()].map((group) => ({ ...group, spent: Math.max(0, group.spent) })).sort((a, b) => b.spent - a.spent),
      daily: [...dailyMap.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([day, spent]) => ({ day, spent })),
      recent: recentItems,
    });
  } catch (error) { sendError(res, error); }
});

// Export: every chat and message of this account, as one JSON file.
router.get('/account/export', requireAuth, async (req, res) => {
  try {
    const [chats, messages, projects] = await Promise.all([
      query('SELECT id, title, project_id, created_at, updated_at FROM chats WHERE user_id = $1 AND deleted_at IS NULL ORDER BY created_at', [req.user!.id]),
      query(
        `SELECT m.chat_id, m.role, m.text, m.cards, m.created_at FROM chat_messages m JOIN chats c ON c.id = m.chat_id
          WHERE c.user_id = $1 AND c.deleted_at IS NULL ORDER BY m.created_at LIMIT 20000`,
        [req.user!.id],
      ),
      query('SELECT id, name, instructions, created_at FROM projects WHERE user_id = $1 ORDER BY created_at', [req.user!.id]),
    ]);
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="linklest-export.json"');
    res.setHeader('Cache-Control', 'private, no-store');
    res.send(JSON.stringify({ exportedAt: new Date().toISOString(), email: req.user!.email, projects: projects.rows, chats: chats.rows, messages: messages.rows }, null, 2));
  } catch (error) { sendError(res, error); }
});

// Delete every chat (soft delete, like the single-chat delete). Credits, plan and payments are untouched.
router.post('/account/delete-chats', requireAuth, async (req, res) => {
  try {
    const { confirm } = z.object({ confirm: z.literal('DELETE') }).parse(req.body);
    void confirm;
    const result = await query('UPDATE chats SET deleted_at = NOW() WHERE user_id = $1 AND deleted_at IS NULL', [req.user!.id]);
    res.json({ ok: true, deleted: result.rowCount ?? 0 });
  } catch (error) { sendError(res, error); }
});

// ---------------------------------------------------------------------------------------------------------------
// Connectors: which integrations people want next (no fake "connected" state).

router.get('/connectors/requests', requireAuth, async (req, res) => {
  try {
    const { rows } = await query<{ connector: string }>('SELECT connector FROM connector_requests WHERE user_id = $1', [req.user!.id]);
    res.setHeader('Cache-Control', 'private, no-store');
    res.json({ requested: rows.map((row) => row.connector) });
  } catch (error) { sendError(res, error); }
});

router.post('/connectors/:id/request', requireAuth, async (req, res) => {
  try {
    const id = z.enum(CONNECTORS).parse(String(req.params.id));
    await query('INSERT INTO connector_requests (user_id, connector) VALUES ($1, $2) ON CONFLICT DO NOTHING', [req.user!.id, id]);
    res.json({ ok: true });
  } catch (error) { sendError(res, error); }
});

export default router;
