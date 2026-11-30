import { createHash, randomBytes } from 'node:crypto';
import { publicSiteUrl } from '../lib/brand.js';
import { safeRequest, seal, unseal } from './connectors.js';

/**
 * Instagram, Facebook Pages, TikTok and Canva: sign in with the platform, then publish or open results there.
 * Each platform needs the owner's app keys (see DECISIONS_FOR_OWNER §15). With the keys in place the owner's own
 * accounts work at once (the apps start in development mode); everyone else can connect after the platform reviews
 * the app. Without the keys the app shows "Coming soon" and can be requested.
 */

export type SocialId = 'instagram' | 'facebook' | 'tiktok' | 'canva';
export const SOCIAL: SocialId[] = ['instagram', 'facebook', 'tiktok', 'canva'];

type Env = Record<string, string | undefined>;

export const socialRedirect = (provider: SocialId) => `${publicSiteUrl()}/api/connectors/oauth/${provider}/callback`;

// ---------------------------------------------------------------------------------------------------------------
// The sign-in round trip: encrypted state (who, which app, the PKCE secret), valid for 15 minutes.

export function sealState(value: { userId: string; provider: SocialId; verifier?: string }): string {
  return seal(JSON.stringify({ ...value, at: Date.now() }));
}

export function openState(state: string): { userId: string; provider: SocialId; verifier?: string } | null {
  try {
    const parsed = JSON.parse(unseal(state) ?? 'null') as { userId: string; provider: SocialId; verifier?: string; at: number } | null;
    if (!parsed || Date.now() - parsed.at > 15 * 60_000) return null;
    return { userId: parsed.userId, provider: parsed.provider, verifier: parsed.verifier };
  } catch { return null; }
}

export function pkce(): { verifier: string; challenge: string } {
  const verifier = randomBytes(48).toString('base64url');
  return { verifier, challenge: createHash('sha256').update(verifier).digest('base64url') };
}

export function authUrl(provider: SocialId, state: string, challenge?: string, env: Env = process.env): string {
  const redirect = socialRedirect(provider);
  if (provider === 'instagram' || provider === 'facebook') {
    const scope = provider === 'instagram'
      ? 'pages_show_list,pages_read_engagement,business_management,instagram_basic,instagram_content_publish'
      : 'pages_show_list,pages_read_engagement,pages_manage_posts';
    return `https://www.facebook.com/v21.0/dialog/oauth?${new URLSearchParams({ client_id: env.META_APP_ID ?? '', redirect_uri: redirect, state, response_type: 'code', scope })}`;
  }
  if (provider === 'tiktok') {
    return `https://www.tiktok.com/v2/auth/authorize/?${new URLSearchParams({ client_key: env.TIKTOK_CLIENT_KEY ?? '', response_type: 'code', scope: 'user.info.basic,video.upload', redirect_uri: redirect, state })}`;
  }
  return `https://www.canva.com/api/oauth/authorize?${new URLSearchParams({
    code_challenge: challenge ?? '', code_challenge_method: 's256', scope: 'asset:write design:content:write design:meta:read profile:read',
    response_type: 'code', client_id: env.CANVA_CLIENT_ID ?? '', state, redirect_uri: redirect,
  })}`;
}

const form = (values: Record<string, string>) => new URLSearchParams(values).toString();
const json = (value: unknown) => JSON.stringify(value);
function fail(answer: { status: number; json: () => unknown }, fallback: string): never {
  const data = answer.json() as { error?: { message?: string } | string; error_description?: string; message?: string } | null;
  const message = typeof data?.error === 'object' ? data.error.message : data?.error_description || data?.message || (typeof data?.error === 'string' ? data.error : '');
  throw new Error(message ? `${fallback} (${String(message).slice(0, 160)})` : fallback);
}

// ---------------------------------------------------------------------------------------------------------------
// Meta: one app for Facebook Pages and Instagram professional accounts (linked to a Page).

const GRAPH = 'https://graph.facebook.com/v21.0';

export interface Connected { label: string; settings: Record<string, unknown>; secret: string }

export async function metaConnect(provider: 'instagram' | 'facebook', code: string, env: Env = process.env): Promise<Connected> {
  const short = await safeRequest(`${GRAPH}/oauth/access_token?${form({ client_id: env.META_APP_ID ?? '', client_secret: env.META_APP_SECRET ?? '', redirect_uri: socialRedirect(provider), code })}`);
  const shortToken = (short.json() as { access_token?: string } | null)?.access_token;
  if (short.status !== 200 || !shortToken) fail(short, 'Facebook did not finish the sign-in.');
  const long = await safeRequest(`${GRAPH}/oauth/access_token?${form({ grant_type: 'fb_exchange_token', client_id: env.META_APP_ID ?? '', client_secret: env.META_APP_SECRET ?? '', fb_exchange_token: shortToken })}`);
  const userToken = (long.json() as { access_token?: string } | null)?.access_token ?? shortToken;
  const pages = await safeRequest(`${GRAPH}/me/accounts?${form({ fields: 'id,name,access_token,instagram_business_account{id,username}', limit: '50', access_token: userToken })}`);
  const list = (pages.json() as { data?: Array<{ id: string; name: string; access_token: string; instagram_business_account?: { id: string; username?: string } }> } | null)?.data ?? [];
  if (pages.status !== 200) fail(pages, 'Could not read your Facebook Pages.');
  if (provider === 'facebook') {
    const page = list[0];
    if (!page) throw new Error('No Facebook Page found on this account. Create a Page, then connect again.');
    return { label: page.name, settings: { pageId: page.id, pages: list.map((item) => ({ id: item.id, name: item.name })) }, secret: page.access_token };
  }
  const page = list.find((item) => item.instagram_business_account);
  if (!page?.instagram_business_account) throw new Error('No Instagram professional account is linked to your Facebook Page. Link one in Instagram settings, then connect again.');
  return {
    label: `@${page.instagram_business_account.username ?? 'instagram'}`,
    settings: { igId: page.instagram_business_account.id, pageId: page.id, username: page.instagram_business_account.username ?? '' },
    secret: page.access_token,
  };
}

export async function facebookPublish(settings: Record<string, unknown>, token: string, file: { url: string; kind: 'video' | 'image'; caption: string }): Promise<string> {
  const pageId = String(settings.pageId);
  if (file.kind === 'video') {
    const answer = await safeRequest(`https://graph-video.facebook.com/v21.0/${pageId}/videos`, {
      method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: form({ file_url: file.url, description: file.caption, access_token: token }), timeoutMs: 120_000,
    });
    const id = (answer.json() as { id?: string } | null)?.id;
    if (answer.status !== 200 || !id) fail(answer, 'Facebook did not accept the video.');
    return `https://www.facebook.com/${pageId}/videos/${id}`;
  }
  const answer = await safeRequest(`${GRAPH}/${pageId}/photos`, {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: form({ url: file.url, caption: file.caption, access_token: token }), timeoutMs: 60_000,
  });
  const data = answer.json() as { id?: string; post_id?: string } | null;
  if (answer.status !== 200 || !data?.id) fail(answer, 'Facebook did not accept the picture.');
  return `https://www.facebook.com/${data.post_id ?? data.id}`;
}

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Instagram: create the post (a Reel for videos), wait until Instagram has processed it, then publish it. */
export async function instagramPublish(settings: Record<string, unknown>, token: string, file: { url: string; kind: 'video' | 'image'; caption: string }): Promise<string> {
  const igId = String(settings.igId);
  const create = await safeRequest(`${GRAPH}/${igId}/media`, {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: form(file.kind === 'video'
      ? { media_type: 'REELS', video_url: file.url, caption: file.caption, access_token: token }
      : { image_url: file.url, caption: file.caption, access_token: token }),
    timeoutMs: 60_000,
  });
  const container = (create.json() as { id?: string } | null)?.id;
  if (create.status !== 200 || !container) fail(create, 'Instagram did not accept the file.');
  for (let attempt = 0; attempt < 60; attempt += 1) {
    const status = await safeRequest(`${GRAPH}/${container}?${form({ fields: 'status_code', access_token: token })}`);
    const code = (status.json() as { status_code?: string } | null)?.status_code;
    if (code === 'FINISHED') break;
    if (code === 'ERROR' || code === 'EXPIRED') throw new Error('Instagram could not process this file.');
    if (attempt === 59) throw new Error('Instagram is still processing the file. Try again in a few minutes.');
    await wait(file.kind === 'video' ? 5000 : 1500);
  }
  const publish = await safeRequest(`${GRAPH}/${igId}/media_publish`, {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: form({ creation_id: container, access_token: token }),
  });
  const mediaId = (publish.json() as { id?: string } | null)?.id;
  if (publish.status !== 200 || !mediaId) fail(publish, 'Instagram did not publish the post.');
  const link = await safeRequest(`${GRAPH}/${mediaId}?${form({ fields: 'permalink', access_token: token })}`);
  return (link.json() as { permalink?: string } | null)?.permalink ?? `https://www.instagram.com/${String(settings.username ?? '')}`;
}

// ---------------------------------------------------------------------------------------------------------------
// Tokens that expire (TikTok, Canva): kept as one sealed record and refreshed when needed.

export interface Tokens { access: string; refresh: string; expiresAt: number }
export const packTokens = (tokens: Tokens) => JSON.stringify(tokens);
export function unpackTokens(value: string | null): Tokens | null {
  try { return value ? JSON.parse(value) as Tokens : null; } catch { return null; }
}

// TikTok: sign in, then send videos to the person's TikTok inbox as drafts; they add sound and post in the app.

const TIKTOK = 'https://open.tiktokapis.com/v2';

async function tiktokToken(body: Record<string, string>, env: Env): Promise<Tokens & { openId?: string }> {
  const answer = await safeRequest(`${TIKTOK}/oauth/token/`, {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'Cache-Control': 'no-cache' },
    body: form({ client_key: env.TIKTOK_CLIENT_KEY ?? '', client_secret: env.TIKTOK_CLIENT_SECRET ?? '', ...body }),
  });
  const data = answer.json() as { access_token?: string; refresh_token?: string; expires_in?: number; open_id?: string } | null;
  if (answer.status !== 200 || !data?.access_token) fail(answer, 'TikTok did not finish the sign-in.');
  return { access: data.access_token, refresh: data.refresh_token ?? '', expiresAt: Date.now() + (data.expires_in ?? 3600) * 1000, openId: data.open_id };
}

export async function tiktokConnect(code: string, env: Env = process.env): Promise<Connected> {
  const tokens = await tiktokToken({ code, grant_type: 'authorization_code', redirect_uri: socialRedirect('tiktok') }, env);
  const me = await safeRequest(`${TIKTOK}/user/info/?fields=display_name`, { headers: { Authorization: `Bearer ${tokens.access}` } });
  const name = (me.json() as { data?: { user?: { display_name?: string } } } | null)?.data?.user?.display_name ?? 'TikTok';
  return { label: name, settings: { openId: tokens.openId ?? '' }, secret: packTokens({ access: tokens.access, refresh: tokens.refresh, expiresAt: tokens.expiresAt }) };
}

export async function tiktokFresh(tokens: Tokens, env: Env = process.env): Promise<{ tokens: Tokens; changed: boolean }> {
  if (tokens.expiresAt - Date.now() > 120_000) return { tokens, changed: false };
  const next = await tiktokToken({ grant_type: 'refresh_token', refresh_token: tokens.refresh }, env);
  return { tokens: { access: next.access, refresh: next.refresh || tokens.refresh, expiresAt: next.expiresAt }, changed: true };
}

/** One chunk for files up to 64 MB (TikTok's rule), 10 MB chunks above that with the rest in the last one. */
export function tiktokChunks(size: number): { chunkSize: number; count: number } {
  if (size <= 64 * 1024 * 1024) return { chunkSize: size, count: 1 };
  const chunkSize = 10 * 1024 * 1024;
  return { chunkSize, count: Math.floor(size / chunkSize) };
}

export async function tiktokSendDraft(tokens: Tokens, video: Buffer): Promise<void> {
  const { chunkSize, count } = tiktokChunks(video.length);
  const init = await safeRequest(`${TIKTOK}/post/publish/inbox/video/init/`, {
    method: 'POST', headers: { Authorization: `Bearer ${tokens.access}`, 'Content-Type': 'application/json; charset=UTF-8' },
    body: json({ source_info: { source: 'FILE_UPLOAD', video_size: video.length, chunk_size: chunkSize, total_chunk_count: count } }),
  });
  const uploadUrl = (init.json() as { data?: { upload_url?: string } } | null)?.data?.upload_url;
  if (init.status !== 200 || !uploadUrl) fail(init, 'TikTok did not accept the upload.');
  for (let index = 0; index < count; index += 1) {
    const start = index * chunkSize;
    const end = index === count - 1 ? video.length : start + chunkSize;
    const part = video.subarray(start, end);
    const put = await safeRequest(uploadUrl, {
      method: 'PUT', headers: { 'Content-Type': 'video/mp4', 'Content-Range': `bytes ${start}-${end - 1}/${video.length}` }, body: part, timeoutMs: 300_000,
    });
    if (put.status < 200 || put.status >= 300) throw new Error('TikTok stopped the upload. Try again.');
  }
}

// Canva: put a picture into a new Canva design (videos go to the person's Canva uploads).

const CANVA = 'https://api.canva.com/rest/v1';

async function canvaToken(body: Record<string, string>, env: Env): Promise<Tokens> {
  const answer = await safeRequest(`${CANVA}/oauth/token`, {
    method: 'POST',
    headers: { Authorization: `Basic ${Buffer.from(`${env.CANVA_CLIENT_ID ?? ''}:${env.CANVA_CLIENT_SECRET ?? ''}`).toString('base64')}`, 'Content-Type': 'application/x-www-form-urlencoded' },
    body: form(body),
  });
  const data = answer.json() as { access_token?: string; refresh_token?: string; expires_in?: number } | null;
  if (answer.status !== 200 || !data?.access_token) fail(answer, 'Canva did not finish the sign-in.');
  return { access: data.access_token, refresh: data.refresh_token ?? '', expiresAt: Date.now() + (data.expires_in ?? 3600) * 1000 };
}

export async function canvaConnect(code: string, verifier: string, env: Env = process.env): Promise<Connected> {
  const tokens = await canvaToken({ grant_type: 'authorization_code', code, code_verifier: verifier, redirect_uri: socialRedirect('canva') }, env);
  const me = await safeRequest(`${CANVA}/users/me/profile`, { headers: { Authorization: `Bearer ${tokens.access}` } });
  const name = (me.json() as { profile?: { display_name?: string } } | null)?.profile?.display_name ?? 'Canva';
  return { label: name, settings: {}, secret: packTokens(tokens) };
}

/** Canva refresh tokens work once: the new pair must be saved every time. */
export async function canvaFresh(tokens: Tokens, env: Env = process.env): Promise<{ tokens: Tokens; changed: boolean }> {
  if (tokens.expiresAt - Date.now() > 120_000) return { tokens, changed: false };
  return { tokens: await canvaToken({ grant_type: 'refresh_token', refresh_token: tokens.refresh }, env), changed: true };
}

export async function canvaOpen(tokens: Tokens, file: Buffer, name: string, kind: 'video' | 'image' | 'audio', format: { width: number; height: number }): Promise<string> {
  const upload = await safeRequest(`${CANVA}/asset-uploads`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${tokens.access}`, 'Content-Type': 'application/octet-stream', 'Asset-Upload-Metadata': json({ name_base64: Buffer.from(name.slice(0, 50)).toString('base64') }) },
    body: file, timeoutMs: 300_000,
  });
  let job = (upload.json() as { job?: { id?: string; status?: string; asset?: { id?: string } } } | null)?.job;
  if (upload.status !== 200 || !job?.id) fail(upload, 'Canva did not accept the file.');
  for (let attempt = 0; job?.status !== 'success' && attempt < 60; attempt += 1) {
    if (job?.status === 'failed') throw new Error('Canva could not import this file.');
    await wait(2000);
    const poll = await safeRequest(`${CANVA}/asset-uploads/${job!.id}`, { headers: { Authorization: `Bearer ${tokens.access}` } });
    job = (poll.json() as { job?: typeof job } | null)?.job ?? job;
  }
  const assetId = job?.asset?.id;
  if (!assetId) throw new Error('Canva is still importing the file. Look in your Canva uploads in a minute.');
  if (kind !== 'image') return 'https://www.canva.com/';
  const design = await safeRequest(`${CANVA}/designs`, {
    method: 'POST', headers: { Authorization: `Bearer ${tokens.access}`, 'Content-Type': 'application/json' },
    body: json({ design_type: { type: 'custom', width: format.width, height: format.height }, asset_id: assetId, title: name.slice(0, 250) }),
  });
  const edit = (design.json() as { design?: { urls?: { edit_url?: string } } } | null)?.design?.urls?.edit_url;
  if (design.status !== 200 || !edit) fail(design, 'Canva did not create the design.');
  return edit;
}

/** Canva design size from a card's frame shape ("9:16" → 1080 × 1920). */
export function canvaSize(format: string): { width: number; height: number } {
  const [w, h] = format.split(':').map(Number);
  if (!w || !h) return { width: 1080, height: 1080 };
  return w >= h ? { width: 1920, height: Math.round((1920 * h) / w) } : { width: 1080, height: Math.round((1080 * h) / w) };
}
