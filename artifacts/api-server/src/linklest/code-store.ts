import { query } from '../lib/pool.js';
import type { CodeRead } from './code-reader.js';

/**
 * What was read from a person's code, kept for the video that uses it. A row belongs to one account and is only
 * ever loaded with that account's id. Rows older than two weeks are removed whenever a new one is saved.
 */
export async function saveCodeRead(userId: string, source: 'github' | 'zip', read: CodeRead): Promise<string> {
  await query("DELETE FROM code_reads WHERE created_at < NOW() - INTERVAL '14 days'").catch(() => undefined);
  const { rows } = await query<{ id: string }>(
    'INSERT INTO code_reads (user_id, source, name, files, digest, paths) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id',
    [userId, source, read.name, read.files, read.digest, JSON.stringify(read.paths)],
  );
  return rows[0].id;
}

export async function loadCodeRead(userId: string, id: string): Promise<CodeRead | null> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const { rows } = await query<{ name: string; files: number; digest: string; paths: string[] | string }>(
    'SELECT name, files, digest, paths FROM code_reads WHERE id = $1 AND user_id = $2 LIMIT 1', [id, userId],
  );
  const row = rows[0];
  if (!row) return null;
  const paths = typeof row.paths === 'string' ? JSON.parse(row.paths) as string[] : row.paths;
  return { name: row.name, files: Number(row.files), digest: row.digest, paths: Array.isArray(paths) ? paths : [] };
}
