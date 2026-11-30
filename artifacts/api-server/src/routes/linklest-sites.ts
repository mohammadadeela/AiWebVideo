import { randomBytes } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { Router, type Response } from 'express';
import { z } from 'zod';
import { requireAuth } from '../lib/auth.js';
import { query } from '../lib/pool.js';
import { AppError, sendError } from '../lib/errors.js';
import { logger } from '../lib/logger.js';
import { publicSiteUrl } from '../lib/brand.js';
import { saveImageFile } from '../lib/capture.js';
import { ensureLocalAsset } from '../lib/r2-storage.js';
import { chargeCredits, getVisibleCredits, refundCredits } from '../linklest/credits.js';
import { getPricing } from '../linklest/pricing.js';
import { refreshOwnerSettings } from '../linklest/settings.js';
import { chatPhotos, claimDraftCard, findOwnedMessage, updateCard } from '../linklest/store.js';
import { readAssetBuffer } from '../linklest/assets.js';
import type { SiteCard } from '../linklest/cards.js';
import { normalizeSite } from '../linklest/tools.js';
import { buildBrief } from '../linklest/builder-prompt.js';
import {
  fillImage, generateFiles, makeSitePhoto, mergeFiles, missingImages, previewToken, readPreviewToken, sandboxCsp, typeOf, zip,
  type SiteFiles,
} from '../linklest/builder.js';

/**
 * Websites and apps: build (from a planned card) or change (a new version), streamed live; then preview in a
 * sandbox, read the code, download a zip, restore an older version, publish a public link.
 */
const router = Router();

interface SiteRow { id: string; user_id: string; chat_id: string | null; kind: string; title: string; current_version: number; published_slug: string | null; published_version: number | null }
interface VersionRow { version: number; files: SiteFiles; assets: Record<string, string>; request: string; notes: string; created_at: Date }

const running = new Set<string>();

async function ownedSite(userId: string, siteId: string): Promise<SiteRow> {
  if (!/^[0-9a-f-]{36}$/i.test(siteId)) throw new AppError('This site is not available.', 404, 'NOT_FOUND');
  const { rows } = await query<SiteRow>('SELECT * FROM sites WHERE id = $1 AND user_id = $2', [siteId, userId]);
  if (!rows[0]) throw new AppError('This site is not available.', 404, 'NOT_FOUND');
  return rows[0];
}

async function versionOf(siteId: string, version: number): Promise<VersionRow | null> {
  const { rows } = await query<VersionRow>('SELECT version, files, assets, request, notes, created_at FROM site_versions WHERE site_id = $1 AND version = $2', [siteId, version]);
  return rows[0] ?? null;
}

function openStream(res: Response) {
  res.status(200);
  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-store, no-transform');
  res.setHeader('X-Accel-Buffering', 'no');
  res.removeHeader('Pragma');
  res.flushHeaders?.();
  return (event: string, data: unknown) => {
    if (res.writableEnded || res.destroyed) return;
    res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  };
}

/** Facts of the link read in this chat (names, products, prices), so the site uses real content. */
async function chatFacts(chatId: string): Promise<string> {
  const { rows } = await query<{ cards: Array<{ type?: string; title?: string; description?: string; price?: string; host?: string; siteName?: string }> }>(
    `SELECT cards FROM chat_messages WHERE chat_id = $1 AND role = 'assistant' AND cards @> '[{"type":"link"}]' ORDER BY created_at DESC LIMIT 2`,
    [chatId],
  ).catch(() => ({ rows: [] as Array<{ cards: Array<{ type?: string; title?: string; description?: string; price?: string; host?: string; siteName?: string }> }> }));
  return rows.flatMap((row) => row.cards.filter((card) => card.type === 'link'))
    .map((card) => [card.siteName || card.host, card.title, card.price, card.description].filter(Boolean).join(' — '))
    .join('\n');
}

const RunBody = z.object({
  messageId: z.string().uuid(),
  cardId: z.string().min(1).max(80),
  card: z.object({ brief: z.string().max(3000).optional(), style: z.string().max(160).optional(), title: z.string().max(80).optional() }).optional(),
});

/** Build a planned site, or apply a planned change: charged once per card, refunded if nothing usable comes out. */
router.post('/sites/run', requireAuth, async (req, res) => {
  let send: ((event: string, data: unknown) => void) | null = null;
  try {
    await refreshOwnerSettings();
    const body = RunBody.parse(req.body);
    const userId = req.user!.id;
    const message = await findOwnedMessage({ userId, guestId: null }, body.messageId);
    const stored = (message?.cards ?? []).find((card) => (card as { id?: string }).id === body.cardId) as SiteCard | undefined;
    if (!message || !stored || stored.type !== 'site') throw new AppError('This card is not available.', 404, 'NOT_FOUND');
    if (stored.state !== 'draft') { res.json({ card: stored, credits: await getVisibleCredits(userId) }); return; }

    const pricing = await getPricing();
    const brief = (body.card?.brief ?? stored.brief).trim().slice(0, 3000);
    const card: SiteCard = stored.mode === 'change'
      ? { ...stored, brief, credits: pricing.siteEdit, state: 'building', error: undefined }
      : { ...normalizeSite({ ...stored, brief, style: body.card?.style ?? stored.style, title: body.card?.title ?? stored.title }, pricing, stored.id), state: 'building' };
    if (!card.brief) throw new AppError('Describe what to build first.', 400, 'BAD_REQUEST');

    let site: SiteRow | null = null;
    let base: VersionRow | null = null;
    if (card.mode === 'change') {
      site = await ownedSite(userId, String(stored.siteId));
      base = await versionOf(site.id, site.current_version);
      if (!base) throw new AppError('Build the site first.', 400, 'NOT_READY');
      if (running.has(site.id)) throw new AppError('A change to this site is still being made.', 409, 'BUSY');
    }
    if (!(await claimDraftCard(message.id, card.id, card))) {
      const again = await findOwnedMessage({ userId, guestId: null }, message.id);
      res.json({ card: (again?.cards ?? []).find((item) => (item as { id?: string }).id === card.id) ?? stored, credits: await getVisibleCredits(userId) });
      return;
    }
    const ref = `${message.id}:${card.id}:${Date.now()}`;
    const paid = await chargeCredits(userId, card.credits, card.mode === 'change' ? 'site_change' : 'site_build', ref, card.title);
    if (!paid.ok) {
      await updateCard(message.id, card.id, { ...stored, state: 'draft' });
      throw new AppError('Not enough credits.', 402, 'INSUFFICIENT_CREDITS');
    }

    // From here the build runs to the end even if the person closes the page: they paid, so they get the result.
    send = openStream(res);
    send('card', card);
    send('credits', { credits: await getVisibleCredits(userId) });
    if (!site) {
      const created = await query<SiteRow>('INSERT INTO sites (user_id, chat_id, kind, title) VALUES ($1, $2, $3, $4) RETURNING *', [userId, message.chat_id, card.kind, card.title]);
      site = created.rows[0];
    }
    running.add(site.id);
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 9 * 60_000);
    let thinking = '';
    try {
      // Photos the person attached go into the site as assets/photo-N.jpg.
      const assets: Record<string, string> = { ...(base?.assets ?? {}) };
      let photos = 0;
      if (card.mode === 'build') {
        for (const photo of await chatPhotos(message.chat_id, 4)) {
          const buffer = await readAssetBuffer(photo.url);
          if (!buffer) continue;
          photos += 1;
          const stored = `photo-${photos}-${Date.now()}.jpg`;
          await saveImageFile(site.id, stored, buffer);
          assets[`assets/photo-${photos}.jpg`] = stored;
        }
      }
      const prompt = card.mode === 'change'
        ? card.brief
        : buildBrief({ kind: card.kind, title: card.title, brief: card.brief, style: card.style, pages: card.pages, features: card.features, language: card.language, photos, pageText: await chatFacts(message.chat_id) });
      const made = await generateFiles({
        mode: card.mode === 'change' ? 'edit' : 'build',
        prompt,
        current: base?.files,
        signal: controller.signal,
        events: {
          thinking: (text) => { thinking += text; send?.('thinking', { text }); },
          fileStart: (path) => send?.('file', { path }),
          progress: (path, bytes) => send?.('progress', { path, bytes }),
          fileDone: (path, bytes) => send?.('filedone', { path, bytes }),
          chunk: (path, text) => { if (path === 'index.html' || path === 'styles.css') send?.('chunk', { path, text }); },
        },
      });
      let files = base ? mergeFiles(base.files, made) : made.files;
      if (!files['index.html']) throw new Error('The build did not produce a page.');
      let costUsd = made.costUsd;

      // The photos the design asked for (4 on a build, 2 on a change), made one by one and shown as they arrive.
      const wanted = missingImages(files, card.mode === 'change' ? 2 : 4);
      if (wanted.length) send('images', { count: wanted.length });
      let index = Object.keys(assets).filter((path) => path.startsWith('assets/ai-')).length;
      for (const image of wanted) {
        try {
          const photo = await makeSitePhoto(image.prompt, image.format);
          index += 1;
          const storedName = `ai-${index}-${Date.now()}.png`;
          await saveImageFile(site.id, storedName, photo.data);
          const path = `assets/ai-${index}.png`;
          assets[path] = storedName;
          files = fillImage(files, image.prompt, path);
          costUsd += photo.costUsd;
          send('image', { path });
        } catch (error) {
          logger.warn({ err: error }, 'site photo failed');
        }
      }

      const version = (site.current_version ?? 0) + 1;
      await query(
        'INSERT INTO site_versions (site_id, version, files, assets, request, notes, model, cost_usd) VALUES ($1, $2, $3::jsonb, $4::jsonb, $5, $6, $7, $8)',
        [site.id, version, JSON.stringify(files), JSON.stringify(assets), card.brief.slice(0, 3000), made.notes, made.model, costUsd],
      );
      await query('UPDATE sites SET current_version = $2, title = $3, updated_at = NOW() WHERE id = $1', [site.id, version, card.mode === 'build' ? card.title : site.title]);
      await query(
        'INSERT INTO ai_usage (user_id, chat_id, message_id, action, model, input_tokens, output_tokens, thinking_tokens, cost_usd, credits_charged) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)',
        [userId, message.chat_id, message.id, card.mode === 'change' ? 'site_change' : 'site_build', made.model, made.usage.input, made.usage.output, made.usage.thinking, costUsd, card.credits],
      ).catch((error) => logger.warn({ error }, 'ai_usage insert failed'));
      const ready: SiteCard = { ...card, state: 'ready', siteId: site.id, version, files: Object.keys(files).sort(), notes: made.notes };
      await updateCard(message.id, card.id, ready);
      send('done', { card: ready, credits: await getVisibleCredits(userId), preview: `/api/sites/preview/${previewToken(site.id, version)}/` });
    } catch (error) {
      logger.error({ err: error, siteId: site.id }, 'site build failed');
      await refundCredits(userId, card.credits, card.mode === 'change' ? 'site_change_refund' : 'site_build_refund', ref, 'not made').catch((refundError) => logger.error({ refundError }, 'site refund failed'));
      // Back to a draft with a note, so the person can press Build again (nothing was charged in the end).
      const failed: SiteCard = { ...card, state: 'draft', error: 'failed' };
      await updateCard(message.id, card.id, failed);
      if (card.mode === 'build' && !site.current_version) await query('DELETE FROM sites WHERE id = $1 AND current_version = 0', [site.id]).catch(() => {});
      send('error', { card: failed, credits: await getVisibleCredits(userId), message: 'The build did not finish. Your credits were returned. Try again.' });
    } finally {
      clearTimeout(timeout);
      running.delete(site.id);
      if (!res.writableEnded) res.end();
    }
  } catch (error) {
    if (send) { send('error', { message: (error as Error).message }); if (!res.writableEnded) res.end(); return; }
    sendError(res, error);
  }
});

// ---------------------------------------------------------------------------------------------------------------

router.get('/sites/:id', requireAuth, async (req, res) => {
  try {
    const site = await ownedSite(req.user!.id, String(req.params.id));
    const wanted = Number(req.query.version) || site.current_version;
    const [version, list] = await Promise.all([
      versionOf(site.id, wanted),
      query<{ version: number; request: string; created_at: Date }>('SELECT version, request, created_at FROM site_versions WHERE site_id = $1 ORDER BY version DESC LIMIT 50', [site.id]),
    ]);
    if (!version) throw new AppError('This version is not available.', 404, 'NOT_FOUND');
    res.setHeader('Cache-Control', 'private, no-store');
    res.json({
      site: { id: site.id, title: site.title, kind: site.kind, version: site.current_version, published: site.published_slug ? `${publicSiteUrl()}/s/${site.published_slug}/` : null, publishedVersion: site.published_version },
      version: version.version,
      files: version.files,
      assets: Object.keys(version.assets ?? {}),
      notes: version.notes,
      preview: `/api/sites/preview/${previewToken(site.id, version.version)}/`,
      versions: list.rows.map((row) => ({ version: row.version, request: row.request.slice(0, 160), at: row.created_at })),
    });
  } catch (error) { sendError(res, error); }
});

router.post('/sites/:id/restore', requireAuth, async (req, res) => {
  try {
    const site = await ownedSite(req.user!.id, String(req.params.id));
    const { version } = z.object({ version: z.number().int().min(1) }).parse(req.body);
    const old = await versionOf(site.id, version);
    if (!old) throw new AppError('This version is not available.', 404, 'NOT_FOUND');
    const next = site.current_version + 1;
    await query(
      'INSERT INTO site_versions (site_id, version, files, assets, request, notes) VALUES ($1, $2, $3::jsonb, $4::jsonb, $5, $6)',
      [site.id, next, JSON.stringify(old.files), JSON.stringify(old.assets), `Restored version ${version}`, old.notes],
    );
    await query('UPDATE sites SET current_version = $2, updated_at = NOW() WHERE id = $1', [site.id, next]);
    res.json({ ok: true, version: next, preview: `/api/sites/preview/${previewToken(site.id, next)}/` });
  } catch (error) { sendError(res, error); }
});

router.post('/sites/:id/publish', requireAuth, async (req, res) => {
  try {
    const site = await ownedSite(req.user!.id, String(req.params.id));
    const { on } = z.object({ on: z.boolean() }).parse(req.body);
    if (!on) {
      await query('UPDATE sites SET published_slug = NULL, published_version = NULL, updated_at = NOW() WHERE id = $1', [site.id]);
      res.json({ ok: true, url: null });
      return;
    }
    const slug = site.published_slug ?? randomBytes(6).toString('base64url').toLowerCase().replace(/[^a-z0-9]/g, 'x');
    await query('UPDATE sites SET published_slug = $2, published_version = current_version, updated_at = NOW() WHERE id = $1', [site.id, slug]);
    res.json({ ok: true, url: `${publicSiteUrl()}/s/${slug}/` });
  } catch (error) { sendError(res, error); }
});

router.get('/sites/:id/zip', requireAuth, async (req, res) => {
  try {
    const site = await ownedSite(req.user!.id, String(req.params.id));
    const version = await versionOf(site.id, Number(req.query.version) || site.current_version);
    if (!version) throw new AppError('This version is not available.', 404, 'NOT_FOUND');
    const entries = Object.entries(version.files).map(([path, content]) => ({ path, data: Buffer.from(content, 'utf8') }));
    for (const [path, stored] of Object.entries(version.assets ?? {})) {
      const local = await ensureLocalAsset(site.id, stored).catch(() => null);
      if (local) entries.push({ path, data: await readFile(local) });
    }
    const name = (site.title || 'site').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'site';
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', `attachment; filename="${name}-v${version.version}.zip"`);
    res.setHeader('Cache-Control', 'private, no-store');
    res.end(zip(entries));
  } catch (error) { sendError(res, error); }
});

// ---------------------------------------------------------------------------------------------------------------
// Serving a version: the preview (signed link) and the published site (/s/<slug>/), both in the sandbox.

/** Published pages carry a small, fixed "Built with Linklest" badge with a report link (trust and abuse reports). */
export function withBadge(html: string, slug: string): string {
  const badge = `<a href="${publicSiteUrl()}/help?report=${encodeURIComponent(slug)}" target="_blank" rel="noopener" style="position:fixed;right:12px;bottom:12px;z-index:2147483647;font:600 12px/1 system-ui,sans-serif;padding:8px 11px;border-radius:999px;background:rgba(13,13,13,.82);color:#fff;text-decoration:none;backdrop-filter:blur(6px)">Built with Linklest · Report</a>`;
  return /<\/body>/i.test(html) ? html.replace(/<\/body>(?![\s\S]*<\/body>)/i, `${badge}</body>`) : `${html}${badge}`;
}

export async function serveSiteFile(res: Response, siteId: string, versionNumber: number, rawPath: string, published: string | null = null): Promise<void> {
  const version = await versionOf(siteId, versionNumber);
  if (!version) { res.status(404).type('text/plain').send('Not found'); return; }
  let path = decodeURIComponent(rawPath || '').replace(/^\/+/, '').toLowerCase();
  if (!path || path.endsWith('/')) path += 'index.html';
  if (path.includes('..')) { res.status(400).end(); return; }
  if (!(path in version.files) && !(path in (version.assets ?? {})) && `${path}.html` in version.files) path = `${path}.html`;
  res.removeHeader('X-Frame-Options');
  res.setHeader('Content-Security-Policy', sandboxCsp(publicSiteUrl()));
  res.setHeader('Cache-Control', 'private, max-age=60');
  res.setHeader('X-Robots-Tag', 'noindex');
  if (path in version.files) {
    const content = version.files[path];
    res.type(typeOf(path)).send(published && path.endsWith('.html') ? withBadge(content, published) : content);
    return;
  }
  const stored = version.assets?.[path];
  if (stored) {
    const local = await ensureLocalAsset(siteId, stored).catch(() => null);
    if (local) { res.type(typeOf(stored)).sendFile(local); return; }
  }
  // A missing page in a multi-page site falls back to the home page; anything else is a real 404.
  if (/\.html$/.test(path) && version.files['index.html']) { res.status(404).type('text/html').send(version.files['index.html']); return; }
  res.status(404).type('text/plain').send('Not found');
}

router.get('/sites/preview/:token/{*path}', async (req, res) => {
  try {
    const access = readPreviewToken(String(req.params.token));
    if (!access) { res.status(403).type('text/plain').send('This preview link has expired. Open it again from the chat.'); return; }
    const raw = (req.params as unknown as { path?: string | string[] }).path;
    await serveSiteFile(res, access.siteId, access.version, Array.isArray(raw) ? raw.join('/') : String(raw ?? ''));
  } catch (error) { sendError(res, error); }
});

router.get('/sites/preview/:token', (req, res) => res.redirect(301, `/api/sites/preview/${String(req.params.token)}/`));

export default router;

/** /s/<slug>/… : the published version of a site, public, in the same sandbox. */
export const publishedSites = Router();
publishedSites.get('/:slug', (req, res) => res.redirect(301, `/s/${String(req.params.slug)}/`));
publishedSites.get('/:slug/{*path}', async (req, res) => {
  try {
    const { rows } = await query<{ id: string; published_version: number | null }>('SELECT id, published_version FROM sites WHERE published_slug = $1', [String(req.params.slug).toLowerCase()]);
    const site = rows[0];
    if (!site?.published_version) { res.status(404).type('text/plain').send('This site is not published.'); return; }
    const raw = (req.params as unknown as { path?: string | string[] }).path;
    await serveSiteFile(res, site.id, site.published_version, Array.isArray(raw) ? raw.join('/') : String(raw ?? ''), String(req.params.slug).toLowerCase());
  } catch (error) { sendError(res, error); }
});
