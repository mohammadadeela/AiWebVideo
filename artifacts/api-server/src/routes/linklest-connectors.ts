import { Router } from 'express';
import { z } from 'zod';
import { requireAuth } from '../lib/auth.js';
import { query } from '../lib/pool.js';
import { AppError, sendError } from '../lib/errors.js';
import { logger } from '../lib/logger.js';
import { publicSiteUrl } from '../lib/brand.js';
import { signPrivateAssetUrl } from '../lib/asset-access.js';
import { readAssetBuffer } from '../linklest/assets.js';
import {
  PROVIDERS, driveSave, githubAuthUrl, githubConfigured, githubExchange, googleAuthUrl, googleConfigured, googleExchange, normalizeShop, normalizeStoreUrl,
  normalizeWebhook, providerState, readState, seal, sendWebhook, shopifyProducts, shopifyVerify, signState, unseal, wooProducts,
  wooVerify, youtubeUpload, type ProviderId, type StoreProduct,
} from '../linklest/connectors.js';
import { socialConfigured } from '../linklest/connectors.js';
import { connectorCatalog, connectorSettings } from '../linklest/connector-settings.js';
import { refreshOwnerSettings } from '../linklest/settings.js';
import {
  authUrl, canvaConnect, canvaFresh, canvaOpen, canvaSize, facebookPublish, instagramPublish, metaConnect, openState, packTokens, pkce, sealState,
  tiktokConnect, tiktokFresh, tiktokSendDraft, unpackTokens,
} from '../linklest/social.js';

/** Connected apps for the signed-in person. Secrets never leave the server; every app call is scoped to its owner. */
const router = Router();

// App keys the owner saved in the cockpit are in force before any app call (read at most every 30 s).
router.use('/connectors', async (_req, _res, next) => {
  await refreshOwnerSettings().catch(() => undefined);
  next();
});

interface ConnectionRow { id: string; provider: ProviderId; label: string; settings: Record<string, unknown>; secret: string | null; status: string; last_error: string | null; updated_at: Date }

export async function connectionOf(userId: string, provider: ProviderId): Promise<ConnectionRow | null> {
  const { rows } = await query<ConnectionRow>('SELECT * FROM connections WHERE user_id = $1 AND provider = $2 LIMIT 1', [userId, provider]);
  return rows[0] ?? null;
}

async function save(userId: string, provider: ProviderId, label: string, settings: Record<string, unknown>, secret: string): Promise<void> {
  await query(
    `INSERT INTO connections (user_id, provider, label, settings, secret, status, last_error, updated_at)
     VALUES ($1, $2, $3, $4::jsonb, $5, 'connected', NULL, NOW())
     ON CONFLICT (user_id, provider) DO UPDATE SET label = EXCLUDED.label, settings = EXCLUDED.settings, secret = EXCLUDED.secret,
       status = 'connected', last_error = NULL, updated_at = NOW()`,
    [userId, provider, label.slice(0, 120), JSON.stringify(settings), seal(secret)],
  );
}

function absolute(url: string): string {
  return url.startsWith('http') ? url : `${publicSiteUrl()}${url}`;
}

// What anyone may see before signing in: which apps can be connected today, and their pictures.
router.get('/connectors/catalog', async (_req, res) => {
  try {
    res.setHeader('Cache-Control', 'public, max-age=60');
    res.json({ providers: connectorCatalog() });
  } catch (error) { sendError(res, error); }
});

router.get('/connectors', requireAuth, async (req, res) => {
  try {
    const [{ rows }, requested] = await Promise.all([
      query<ConnectionRow>('SELECT id, provider, label, settings, status, last_error, updated_at FROM connections WHERE user_id = $1', [req.user!.id]),
      query<{ connector: string }>('SELECT connector FROM connector_requests WHERE user_id = $1', [req.user!.id]).catch(() => ({ rows: [] as Array<{ connector: string }> })),
    ]);
    res.setHeader('Cache-Control', 'private, no-store');
    res.json({
      providers: PROVIDERS.map((id) => {
        const row = rows.find((item) => item.provider === id);
        return { id, state: providerState(id), connected: Boolean(row && row.status === 'connected'), label: row?.label ?? '', error: row?.last_error ?? null, logo: connectorSettings().logos[id] ?? null };
      }),
      requested: requested.rows.map((row) => row.connector),
    });
  } catch (error) { sendError(res, error); }
});

router.post('/connectors/shopify', requireAuth, async (req, res) => {
  try {
    const body = z.object({ shop: z.string().max(200), token: z.string().trim().min(10).max(200) }).parse(req.body);
    const shop = normalizeShop(body.shop);
    if (!shop) throw new AppError('Use your store address ending in .myshopify.com.', 400, 'BAD_STORE');
    const info = await shopifyVerify(shop, body.token).catch((error) => { throw new AppError(String((error as Error).message), 400, 'CONNECT_FAILED'); });
    await save(req.user!.id, 'shopify', info.name, { shop, domain: info.domain }, body.token);
    res.json({ ok: true, label: info.name });
  } catch (error) { sendError(res, error); }
});

router.post('/connectors/woocommerce', requireAuth, async (req, res) => {
  try {
    const body = z.object({ url: z.string().max(300), key: z.string().trim().min(10).max(200), secret: z.string().trim().min(10).max(200) }).parse(req.body);
    const url = normalizeStoreUrl(body.url);
    if (!url) throw new AppError('Use your store address starting with https://', 400, 'BAD_STORE');
    const info = await wooVerify(url, { key: body.key, secret: body.secret }).catch((error) => { throw new AppError(String((error as Error).message), 400, 'CONNECT_FAILED'); });
    await save(req.user!.id, 'woocommerce', info.name, { url }, JSON.stringify({ key: body.key, secret: body.secret }));
    res.json({ ok: true, label: info.name });
  } catch (error) { sendError(res, error); }
});

const HookProvider = z.enum(['zapier', 'make', 'webhook']);

router.post('/connectors/hook/:provider', requireAuth, async (req, res) => {
  try {
    const provider = HookProvider.parse(String(req.params.provider)) as ProviderId;
    const { url: raw } = z.object({ url: z.string().max(1000) }).parse(req.body);
    const url = normalizeWebhook(raw);
    if (!url) throw new AppError('Use an https address.', 400, 'BAD_URL');
    await sendWebhook(url, { event: 'test', title: 'Linklest is connected', url: null, chatUrl: null, createdAt: new Date().toISOString() })
      .catch((error) => { throw new AppError(`The address did not accept a test: ${(error as Error).message}`, 400, 'CONNECT_FAILED'); });
    await save(req.user!.id, provider, new URL(url).hostname, { host: new URL(url).hostname }, url);
    res.json({ ok: true, label: new URL(url).hostname });
  } catch (error) { sendError(res, error); }
});

router.delete('/connectors/:provider', requireAuth, async (req, res) => {
  try {
    const provider = z.enum(PROVIDERS as [ProviderId, ...ProviderId[]]).parse(String(req.params.provider));
    await query('DELETE FROM connections WHERE user_id = $1 AND provider = $2', [req.user!.id, provider]);
    res.json({ ok: true });
  } catch (error) { sendError(res, error); }
});

// Products from the connected stores, for the "From my store" picker in the chat.
router.get('/connectors/products', requireAuth, async (req, res) => {
  try {
    const products: Array<StoreProduct & { store: string }> = [];
    const errors: string[] = [];
    const shopify = await connectionOf(req.user!.id, 'shopify');
    if (shopify) {
      const token = unseal(shopify.secret);
      if (token) await shopifyProducts(String(shopify.settings.shop), String(shopify.settings.domain ?? shopify.settings.shop), token)
        .then((list) => products.push(...list.map((item) => ({ ...item, store: shopify.label }))))
        .catch((error) => errors.push(`Shopify: ${(error as Error).message}`));
    }
    const woo = await connectionOf(req.user!.id, 'woocommerce');
    if (woo) {
      const keys = (() => { try { return JSON.parse(unseal(woo.secret) ?? 'null') as { key: string; secret: string } | null; } catch { return null; } })();
      if (keys) await wooProducts(String(woo.settings.url), keys)
        .then((list) => products.push(...list.map((item) => ({ ...item, store: woo.label }))))
        .catch((error) => errors.push(`WooCommerce: ${(error as Error).message}`));
    }
    res.setHeader('Cache-Control', 'private, no-store');
    res.json({ products, errors, connected: Boolean(shopify || woo) });
  } catch (error) { sendError(res, error); }
});

// ---------------------------------------------------------------------------------------------------------------
// Google sign-in for Drive and YouTube

router.get('/connectors/google/start', requireAuth, async (req, res) => {
  try {
    const provider = z.enum(['google_drive', 'youtube']).parse(String(req.query.provider));
    if (!googleConfigured()) { res.redirect(`${publicSiteUrl()}/connectors?connect=unavailable`); return; }
    res.redirect(googleAuthUrl(provider, signState({ userId: req.user!.id, provider })));
  } catch (error) { sendError(res, error); }
});

router.get('/connectors/google/callback', requireAuth, async (req, res) => {
  const back = (result: string) => res.redirect(`${publicSiteUrl()}/connectors?${result}`);
  try {
    const state = readState(String(req.query.state ?? ''));
    if (!state || state.userId !== req.user!.id || (state.provider !== 'google_drive' && state.provider !== 'youtube')) { back('connect=failed'); return; }
    if (typeof req.query.error === 'string') { back('connect=cancelled'); return; }
    const { refreshToken, email } = await googleExchange(String(req.query.code ?? ''));
    await save(req.user!.id, state.provider, email ?? 'Google', { email }, refreshToken);
    back(`connected=${state.provider}`);
  } catch (error) {
    logger.warn({ err: error }, 'google connect failed');
    back('connect=failed');
  }
});

// ---------------------------------------------------------------------------------------------------------------
// GitHub sign-in, so a video can be made of a site whose code is private.

router.get('/connectors/github/start', requireAuth, async (req, res) => {
  try {
    if (!githubConfigured()) { res.redirect(`${publicSiteUrl()}/connectors?connect=unavailable`); return; }
    res.redirect(githubAuthUrl(signState({ userId: req.user!.id, provider: 'github' })));
  } catch (error) { sendError(res, error); }
});

router.get('/connectors/github/callback', requireAuth, async (req, res) => {
  const back = (result: string) => res.redirect(`${publicSiteUrl()}/connectors?${result}`);
  try {
    const state = readState(String(req.query.state ?? ''));
    if (!state || state.userId !== req.user!.id || state.provider !== 'github') { back('connect=failed'); return; }
    if (typeof req.query.error === 'string') { back('connect=cancelled'); return; }
    const { token, login } = await githubExchange(String(req.query.code ?? ''));
    await save(req.user!.id, 'github', login ?? 'GitHub', { login }, token);
    back('connected=github');
  } catch (error) {
    logger.warn({ err: error }, 'github connect failed');
    back('connect=failed');
  }
});

const SendBody = z.object({ url: z.string().min(1).max(2000), title: z.string().max(200).default('Linklest'), kind: z.enum(['video', 'image', 'audio']).default('video') });

const ASSET = /^\/api\/assets\/([0-9a-f-]{36})\/([a-z0-9][a-z0-9._-]{0,180})(?:\?.*)?$/i;

/** Only this person's own results: files live under one of their chats (images, voice) or video jobs. */
export async function ownsAsset(userId: string, url: string): Promise<boolean> {
  const match = url.match(ASSET);
  if (!match) return false;
  const { rows } = await query<{ ok: number }>(
    `SELECT 1 AS ok FROM chats WHERE id = $1 AND user_id = $2
     UNION ALL SELECT 1 FROM jobs WHERE id = $1 AND user_id = $2 LIMIT 1`,
    [match[1], userId],
  );
  return rows.length > 0;
}

async function readResult(userId: string, url: string): Promise<Buffer> {
  if (!(await ownsAsset(userId, url))) throw new AppError('This file is not available any more.', 404, 'NOT_FOUND');
  const buffer = await readAssetBuffer(url.replace(/\?.*$/, ''));
  if (!buffer) throw new AppError('This file is not available any more.', 404, 'NOT_FOUND');
  return buffer;
}

router.post('/connectors/google_drive/save', requireAuth, async (req, res) => {
  try {
    const body = SendBody.parse(req.body);
    const connection = await connectionOf(req.user!.id, 'google_drive');
    const token = unseal(connection?.secret);
    if (!connection || !token) throw new AppError('Connect Google Drive first.', 400, 'NOT_CONNECTED');
    const file = await readResult(req.user!.id, body.url);
    const extension = body.kind === 'video' ? 'mp4' : body.kind === 'audio' ? 'm4a' : 'png';
    const mime = body.kind === 'video' ? 'video/mp4' : body.kind === 'audio' ? 'audio/mp4' : 'image/png';
    const saved = await driveSave(token, (connection.settings.folderId as string | undefined) ?? null, file, `${body.title.replace(/[\\/:*?"<>|]/g, ' ').trim() || 'Linklest'}.${extension}`, mime)
      .catch((error) => { throw new AppError(String((error as Error).message), 502, 'SEND_FAILED'); });
    if (saved.folderId !== connection.settings.folderId) {
      await query("UPDATE connections SET settings = settings || jsonb_build_object('folderId', $2::text), updated_at = NOW() WHERE id = $1", [connection.id, saved.folderId]);
    }
    res.json({ ok: true, link: saved.link });
  } catch (error) { sendError(res, error); }
});

router.post('/connectors/youtube/upload', requireAuth, async (req, res) => {
  try {
    const body = SendBody.extend({ description: z.string().max(4900).default('') }).parse(req.body);
    if (body.kind !== 'video') throw new AppError('Only videos go to YouTube.', 400, 'BAD_REQUEST');
    const connection = await connectionOf(req.user!.id, 'youtube');
    const token = unseal(connection?.secret);
    if (!connection || !token) throw new AppError('Connect YouTube first.', 400, 'NOT_CONNECTED');
    const file = await readResult(req.user!.id, body.url);
    const uploaded = await youtubeUpload(token, file, body.title, `${body.description}\n\nMade with Linklest`.trim())
      .catch((error) => { throw new AppError(String((error as Error).message), 502, 'SEND_FAILED'); });
    res.json({ ok: true, link: uploaded.link });
  } catch (error) { sendError(res, error); }
});

// Send one result to a connected automation now (Zapier, Make, webhook).
router.post('/connectors/hook/:provider/send', requireAuth, async (req, res) => {
  try {
    const provider = HookProvider.parse(String(req.params.provider)) as ProviderId;
    const body = SendBody.parse(req.body);
    const connection = await connectionOf(req.user!.id, provider);
    const url = unseal(connection?.secret);
    if (!connection || !url) throw new AppError('Connect it first.', 400, 'NOT_CONNECTED');
    if (!(await ownsAsset(req.user!.id, body.url))) throw new AppError('This file is not available any more.', 404, 'NOT_FOUND');
    const link = absolute(signPrivateAssetUrl(body.url.replace(/\?.*$/, ''), 7 * 24 * 3600));
    await sendWebhook(url, { event: body.kind === 'video' ? 'video.ready' : body.kind === 'audio' ? 'voice.ready' : 'image.ready', title: body.title, url: link, chatUrl: null, createdAt: new Date().toISOString() })
      .catch((error) => { throw new AppError(String((error as Error).message), 502, 'SEND_FAILED'); });
    res.json({ ok: true });
  } catch (error) { sendError(res, error); }
});

// ---------------------------------------------------------------------------------------------------------------
// Instagram, Facebook Pages, TikTok and Canva

const Social = z.enum(['instagram', 'facebook', 'tiktok', 'canva']);

router.get('/connectors/oauth/:provider/start', requireAuth, async (req, res) => {
  try {
    const provider = Social.parse(String(req.params.provider));
    if (!socialConfigured(provider)) { res.redirect(`${publicSiteUrl()}/connectors?connect=unavailable`); return; }
    const codes = provider === 'canva' ? pkce() : null;
    const state = sealState({ userId: req.user!.id, provider, ...(codes ? { verifier: codes.verifier } : {}) });
    res.redirect(authUrl(provider, state, codes?.challenge));
  } catch (error) { sendError(res, error); }
});

router.get('/connectors/oauth/:provider/callback', requireAuth, async (req, res) => {
  const back = (result: string) => res.redirect(`${publicSiteUrl()}/connectors?${result}`);
  try {
    const provider = Social.parse(String(req.params.provider));
    const state = openState(String(req.query.state ?? ''));
    if (!state || state.userId !== req.user!.id || state.provider !== provider) { back('connect=failed'); return; }
    if (typeof req.query.error === 'string' || !req.query.code) { back('connect=cancelled'); return; }
    const code = String(req.query.code);
    const connected = provider === 'tiktok' ? await tiktokConnect(code)
      : provider === 'canva' ? await canvaConnect(code, state.verifier ?? '')
        : await metaConnect(provider, code);
    await save(req.user!.id, provider, connected.label, connected.settings, connected.secret);
    back(`connected=${provider}`);
  } catch (error) {
    logger.warn({ err: error }, 'social connect failed');
    back(`connect=failed&reason=${encodeURIComponent(String((error as Error).message).slice(0, 200))}`);
  }
});

const PublishBody = SendBody.extend({ caption: z.string().max(2200).default(''), format: z.string().max(10).default('1:1') });

router.post('/connectors/:provider/publish', requireAuth, async (req, res) => {
  try {
    const provider = Social.parse(String(req.params.provider));
    const body = PublishBody.parse(req.body);
    if (body.kind === 'audio' && provider !== 'canva') throw new AppError('Voiceovers go into a video first.', 400, 'BAD_REQUEST');
    if (provider === 'tiktok' && body.kind !== 'video') throw new AppError('Only videos go to TikTok.', 400, 'BAD_REQUEST');
    const connection = await connectionOf(req.user!.id, provider);
    const secret = unseal(connection?.secret);
    if (!connection || !secret) throw new AppError('Connect it first.', 400, 'NOT_CONNECTED');
    if (!(await ownsAsset(req.user!.id, body.url))) throw new AppError('This file is not available any more.', 404, 'NOT_FOUND');
    const caption = (body.caption || body.title).slice(0, 2200);
    const clean = body.url.replace(/\?.*$/, '');
    // Meta downloads the file itself: a signed link valid for a day (Instagram pictures must be JPEG).
    const publicUrl = absolute(signPrivateAssetUrl(clean, 24 * 3600)) + (provider === 'instagram' && body.kind === 'image' ? '&w=960' : '');
    const failed = (error: unknown) => { throw new AppError(String((error as Error).message), 502, 'SEND_FAILED'); };
    let link: string | null = null;
    if (provider === 'facebook') link = await facebookPublish(connection.settings, secret, { url: publicUrl, kind: body.kind as 'video' | 'image', caption }).catch(failed);
    else if (provider === 'instagram') link = await instagramPublish(connection.settings, secret, { url: publicUrl, kind: body.kind as 'video' | 'image', caption }).catch(failed);
    else {
      const stored = unpackTokens(secret);
      if (!stored) throw new AppError('Connect it again.', 400, 'NOT_CONNECTED');
      const fresh = await (provider === 'tiktok' ? tiktokFresh(stored) : canvaFresh(stored)).catch(failed);
      if (fresh.changed) await query('UPDATE connections SET secret = $2, updated_at = NOW() WHERE id = $1', [connection.id, seal(packTokens(fresh.tokens))]);
      const file = await readResult(req.user!.id, body.url);
      if (provider === 'tiktok') await tiktokSendDraft(fresh.tokens, file).catch(failed);
      else link = await canvaOpen(fresh.tokens, file, body.title || 'Linklest', body.kind, canvaSize(body.format)).catch(failed);
    }
    await query('UPDATE connections SET last_error = NULL, updated_at = NOW() WHERE id = $1', [connection.id]);
    res.json({ ok: true, link });
  } catch (error) {
    if (error instanceof AppError && error.code === 'SEND_FAILED') {
      await query("UPDATE connections SET last_error = $3, updated_at = NOW() WHERE user_id = $1 AND provider = $2", [req.user!.id, String(req.params.provider), error.message.slice(0, 300)]).catch(() => {});
    }
    sendError(res, error);
  }
});

export default router;
