import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import https from 'node:https';
import { isIP } from 'node:net';
import { isPublicAddress } from '../lib/ssrf.js';
import { query } from '../lib/pool.js';
import { logger } from '../lib/logger.js';
import { publicOnlyLookup } from '../lib/pinned-fetch.js';
import { publicSiteUrl } from '../lib/brand.js';

/**
 * Connected apps. Three kinds:
 *   - Stores (Shopify, WooCommerce): the person pastes their store address and an access key; Linklest lists their
 *     products so they can pick one in the chat instead of copying links.
 *   - Automations (Zapier, Make, any webhook): every finished video, image or voiceover is sent to their address.
 *   - Google (Drive, YouTube): sign in with Google; results are saved to Drive or uploaded to YouTube on request.
 *     Works once the owner adds a Google OAuth client (GOOGLE_OAUTH_CLIENT_ID / GOOGLE_OAUTH_CLIENT_SECRET).
 * Instagram, Facebook, TikTok and Canva (social.ts) work once the owner adds each platform's app keys.
 * Every outgoing request goes only to public addresses (no internal network), with a short timeout.
 */

export type ProviderId = 'shopify' | 'woocommerce' | 'zapier' | 'make' | 'webhook' | 'google_drive' | 'youtube' | 'instagram' | 'facebook' | 'tiktok' | 'canva' | 'github';
export const PROVIDERS: ProviderId[] = ['shopify', 'woocommerce', 'zapier', 'make', 'webhook', 'google_drive', 'youtube', 'instagram', 'facebook', 'tiktok', 'canva', 'github'];
/** Instagram, Facebook, TikTok and Canva work once the owner adds each platform's app keys (social.ts). */
export const SOCIAL_PROVIDERS: ProviderId[] = ['instagram', 'facebook', 'tiktok', 'canva'];

export function socialConfigured(provider: ProviderId, env: Record<string, string | undefined> = process.env): boolean {
  const has = (...names: string[]) => names.every((name) => Boolean(env[name]?.trim()));
  if (provider === 'instagram' || provider === 'facebook') return has('META_APP_ID', 'META_APP_SECRET');
  if (provider === 'tiktok') return has('TIKTOK_CLIENT_KEY', 'TIKTOK_CLIENT_SECRET');
  if (provider === 'canva') return has('CANVA_CLIENT_ID', 'CANVA_CLIENT_SECRET');
  return false;
}
const WEBHOOKS: ProviderId[] = ['zapier', 'make', 'webhook'];

export function googleConfigured(env: Record<string, string | undefined> = process.env): boolean {
  return Boolean(env.GOOGLE_OAUTH_CLIENT_ID?.trim() && env.GOOGLE_OAUTH_CLIENT_SECRET?.trim());
}

/** GitHub works once the owner adds a GitHub OAuth app (GITHUB_OAUTH_CLIENT_ID / GITHUB_OAUTH_CLIENT_SECRET). */
export function githubConfigured(env: Record<string, string | undefined> = process.env): boolean {
  return Boolean(env.GITHUB_OAUTH_CLIENT_ID?.trim() && env.GITHUB_OAUTH_CLIENT_SECRET?.trim());
}

/** Whether a provider can be connected on this server right now. */
export function providerState(provider: ProviderId): 'ready' | 'needs_setup' {
  if (SOCIAL_PROVIDERS.includes(provider)) return socialConfigured(provider) ? 'ready' : 'needs_setup';
  if ((provider === 'google_drive' || provider === 'youtube') && !googleConfigured()) return 'needs_setup';
  if (provider === 'github' && !githubConfigured()) return 'needs_setup';
  return 'ready';
}

// ---------------------------------------------------------------------------------------------------------------
// Secrets at rest

function key(): Buffer {
  const base = process.env.CONNECTOR_SECRET || process.env.SESSION_SECRET || 'development-only-secret';
  return createHash('sha256').update(`linklest-connectors:${base}`).digest();
}

export function seal(value: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key(), iv);
  const data = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()]);
  return ['v1', iv.toString('base64url'), cipher.getAuthTag().toString('base64url'), data.toString('base64url')].join('.');
}

export function unseal(value: string | null | undefined): string | null {
  if (!value) return null;
  const [version, iv, tag, data] = value.split('.');
  if (version !== 'v1' || !iv || !tag || !data) return null;
  try {
    const decipher = createDecipheriv('aes-256-gcm', key(), Buffer.from(iv, 'base64url'));
    decipher.setAuthTag(Buffer.from(tag, 'base64url'));
    return Buffer.concat([decipher.update(Buffer.from(data, 'base64url')), decipher.final()]).toString('utf8');
  } catch { return null; }
}

/** Signed, short-lived state for the Google sign-in round trip (who started it, which app). */
export function signState(payload: { userId: string; provider: ProviderId }): string {
  const body = Buffer.from(JSON.stringify({ ...payload, at: Date.now(), n: randomBytes(6).toString('base64url') })).toString('base64url');
  const sig = createHmac('sha256', key()).update(body).digest('base64url');
  return `${body}.${sig}`;
}

export function readState(state: string): { userId: string; provider: ProviderId } | null {
  const [body, sig] = String(state).split('.');
  if (!body || !sig) return null;
  const expected = createHmac('sha256', key()).update(body).digest();
  const given = Buffer.from(sig, 'base64url');
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as { userId: string; provider: ProviderId; at: number };
    if (Date.now() - parsed.at > 15 * 60_000) return null;
    return { userId: parsed.userId, provider: parsed.provider };
  } catch { return null; }
}

// ---------------------------------------------------------------------------------------------------------------
// Outgoing requests: public addresses only, https only, 15 s, 5 MB answers at most

export interface Answer { status: number; text: string; json: () => unknown; headers: Record<string, string | string[] | undefined> }

export function safeRequest(url: string, init: { method?: string; headers?: Record<string, string>; body?: string | Buffer; timeoutMs?: number } = {}): Promise<Answer> {
  const target = new URL(url);
  if (target.protocol !== 'https:') return Promise.reject(new Error('Only https addresses are allowed.'));
  if (target.port && target.port !== '443') return Promise.reject(new Error('Only standard web addresses are allowed.'));
  // A written-out IP address skips the name lookup, so it is checked here (the lookup checks every name).
  const host = target.hostname.replace(/^\[|\]$/g, '');
  if (isIP(host) && !isPublicAddress(host)) return Promise.reject(new Error('Only public addresses are allowed.'));
  if (target.username || target.password) return Promise.reject(new Error('Addresses with a password are not allowed.'));
  return new Promise((resolve, reject) => {
    const request = https.request(target, {
      method: init.method ?? 'GET',
      headers: { 'User-Agent': 'Linklest/1.0 (+https://linklest.com)', ...(init.body ? { 'Content-Length': String(Buffer.byteLength(init.body)) } : {}), ...init.headers },
      lookup: publicOnlyLookup,
      timeout: init.timeoutMs ?? 15_000,
    }, (incoming) => {
      const chunks: Buffer[] = [];
      let size = 0;
      incoming.on('data', (chunk: Buffer) => {
        size += chunk.length;
        if (size > 5 * 1024 * 1024) { incoming.destroy(); reject(new Error('Answer too large.')); return; }
        chunks.push(chunk);
      });
      incoming.on('end', () => {
        const text = Buffer.concat(chunks).toString('utf8');
        resolve({ status: incoming.statusCode ?? 0, text, headers: incoming.headers, json: () => { try { return JSON.parse(text); } catch { return null; } } });
      });
      incoming.on('error', reject);
    });
    request.on('timeout', () => request.destroy(new Error('The app did not answer in time.')));
    request.on('error', reject);
    if (init.body) request.write(init.body);
    request.end();
  });
}

// ---------------------------------------------------------------------------------------------------------------
// Stores

export interface StoreProduct { id: string; title: string; url: string; image: string | null; price: string | null }

export function normalizeShop(input: string): string | null {
  const value = input.trim().toLowerCase().replace(/^https?:\/\//, '').replace(/\/.*$/, '');
  return /^[a-z0-9][a-z0-9-]{1,60}\.myshopify\.com$/.test(value) ? value : null;
}

export function normalizeStoreUrl(input: string): string | null {
  try {
    const url = new URL(/^https?:\/\//i.test(input.trim()) ? input.trim() : `https://${input.trim()}`);
    if (url.protocol !== 'https:' || !url.hostname.includes('.')) return null;
    return `https://${url.hostname}${url.pathname.replace(/\/+$/, '')}`;
  } catch { return null; }
}

const SHOPIFY_API = '2026-07';

export async function shopifyVerify(shop: string, token: string): Promise<{ name: string; domain: string }> {
  const answer = await safeRequest(`https://${shop}/admin/api/${SHOPIFY_API}/shop.json`, { headers: { 'X-Shopify-Access-Token': token, Accept: 'application/json' } });
  if (answer.status === 401 || answer.status === 403) throw new Error('Shopify refused the access token. Check it has read_products access.');
  if (answer.status !== 200) throw new Error(`Shopify answered ${answer.status}. Check the store address.`);
  const data = answer.json() as { shop?: { name?: string; domain?: string } } | null;
  return { name: String(data?.shop?.name ?? shop), domain: String(data?.shop?.domain ?? shop) };
}

export async function shopifyProducts(shop: string, domain: string, token: string): Promise<StoreProduct[]> {
  const answer = await safeRequest(`https://${shop}/admin/api/${SHOPIFY_API}/products.json?limit=50&status=active&fields=id,title,handle,images,variants`, { headers: { 'X-Shopify-Access-Token': token, Accept: 'application/json' } });
  if (answer.status !== 200) throw new Error(`Shopify answered ${answer.status}.`);
  const data = answer.json() as { products?: Array<{ id: number; title: string; handle: string; images?: Array<{ src: string }>; variants?: Array<{ price?: string }> }> } | null;
  return (data?.products ?? []).map((product) => ({
    id: String(product.id),
    title: String(product.title ?? '').slice(0, 140),
    url: `https://${domain}/products/${product.handle}`,
    image: product.images?.[0]?.src ?? null,
    price: product.variants?.[0]?.price ?? null,
  }));
}

function wooAuth(keyPair: { key: string; secret: string }): string {
  return `Basic ${Buffer.from(`${keyPair.key}:${keyPair.secret}`).toString('base64')}`;
}

export async function wooVerify(url: string, keyPair: { key: string; secret: string }): Promise<{ name: string }> {
  const answer = await safeRequest(`${url}/wp-json/wc/v3/products?per_page=1`, { headers: { Authorization: wooAuth(keyPair), Accept: 'application/json' } });
  if (answer.status === 401 || answer.status === 403) throw new Error('WooCommerce refused the keys. Create Read keys in WooCommerce → Settings → Advanced → REST API.');
  if (answer.status !== 200) throw new Error(`The store answered ${answer.status}. Check the address.`);
  return { name: new URL(url).hostname };
}

export async function wooProducts(url: string, keyPair: { key: string; secret: string }): Promise<StoreProduct[]> {
  const answer = await safeRequest(`${url}/wp-json/wc/v3/products?per_page=50&status=publish`, { headers: { Authorization: wooAuth(keyPair), Accept: 'application/json' } });
  if (answer.status !== 200) throw new Error(`The store answered ${answer.status}.`);
  const data = answer.json() as Array<{ id: number; name: string; permalink: string; images?: Array<{ src: string }>; price?: string }> | null;
  return (Array.isArray(data) ? data : []).map((product) => ({
    id: String(product.id),
    title: String(product.name ?? '').slice(0, 140),
    url: String(product.permalink ?? ''),
    image: product.images?.[0]?.src ?? null,
    price: product.price ?? null,
  })).filter((product) => product.url.startsWith('https://'));
}

// ---------------------------------------------------------------------------------------------------------------
// Automations: send finished results to Zapier, Make or any webhook

export function normalizeWebhook(input: string): string | null {
  try {
    const url = new URL(input.trim());
    return url.protocol === 'https:' && (!url.port || url.port === '443') ? url.toString() : null;
  } catch { return null; }
}

export interface ResultEvent { event: 'video.ready' | 'image.ready' | 'voice.ready' | 'test'; title: string; url: string | null; chatUrl: string | null; createdAt: string }

export async function sendWebhook(url: string, event: ResultEvent): Promise<void> {
  const answer = await safeRequest(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ source: 'linklest', ...event }), timeoutMs: 10_000 });
  if (answer.status < 200 || answer.status >= 300) throw new Error(`The address answered ${answer.status}.`);
}

/** Tell every automation this person connected that a result is ready. Fire-and-forget; never blocks the result. */
export function notifyAutomations(userId: string, event: Omit<ResultEvent, 'createdAt'>): void {
  void (async () => {
    const { rows } = await query<{ id: string; provider: ProviderId; secret: string | null }>(
      "SELECT id, provider, secret FROM connections WHERE user_id = $1 AND provider = ANY($2) AND status = 'connected'",
      [userId, WEBHOOKS],
    );
    for (const row of rows) {
      const url = unseal(row.secret);
      if (!url) continue;
      try {
        await sendWebhook(url, { ...event, createdAt: new Date().toISOString() });
        await query('UPDATE connections SET last_error = NULL, updated_at = NOW() WHERE id = $1', [row.id]);
      } catch (error) {
        await query('UPDATE connections SET last_error = $2, updated_at = NOW() WHERE id = $1', [row.id, String((error as Error).message).slice(0, 300)]);
      }
    }
  })().catch((error) => logger.warn({ error }, 'automation notify failed'));
}

// ---------------------------------------------------------------------------------------------------------------
// Google: Drive and YouTube

const GOOGLE_SCOPES: Record<'google_drive' | 'youtube', string> = {
  google_drive: 'https://www.googleapis.com/auth/drive.file',
  youtube: 'https://www.googleapis.com/auth/youtube.upload',
};

export function googleRedirectUri(): string {
  return `${publicSiteUrl()}/api/connectors/google/callback`;
}

export function googleAuthUrl(provider: 'google_drive' | 'youtube', state: string): string {
  const params = new URLSearchParams({
    client_id: process.env.GOOGLE_OAUTH_CLIENT_ID ?? '',
    redirect_uri: googleRedirectUri(),
    response_type: 'code',
    scope: `openid email ${GOOGLE_SCOPES[provider]}`,
    access_type: 'offline',
    prompt: 'consent',
    include_granted_scopes: 'true',
    state,
  });
  return `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`;
}

/**
 * Signing in with GitHub, so a person can make a video of a site whose code is private: Linklest reads the files it
 * already reads from a public repository, with their own permission, and nothing else. The token is sealed like
 * every other secret here, and the person can disconnect at any time.
 */
export function githubRedirectUri(): string {
  return `${publicSiteUrl()}/api/connectors/github/callback`;
}

export function githubAuthUrl(state: string): string {
  const params = new URLSearchParams({
    client_id: process.env.GITHUB_OAUTH_CLIENT_ID ?? '',
    redirect_uri: githubRedirectUri(),
    // "repo" is what GitHub gives for reading a private repository; a public-only account can allow less.
    scope: 'repo read:user',
    state,
    allow_signup: 'false',
  });
  return `https://github.com/login/oauth/authorize?${params.toString()}`;
}

export async function githubExchange(code: string): Promise<{ token: string; login: string | null }> {
  const body = new URLSearchParams({
    code, client_id: process.env.GITHUB_OAUTH_CLIENT_ID ?? '', client_secret: process.env.GITHUB_OAUTH_CLIENT_SECRET ?? '', redirect_uri: githubRedirectUri(),
  }).toString();
  const answer = await safeRequest('https://github.com/login/oauth/access_token', {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' }, body,
  });
  const data = answer.json() as { access_token?: string } | null;
  if (answer.status !== 200 || !data?.access_token) throw new Error('GitHub did not finish the connection.');
  const who = await safeRequest('https://api.github.com/user', {
    headers: { Authorization: `Bearer ${data.access_token}`, Accept: 'application/vnd.github+json', 'User-Agent': 'Linklest' },
  }).catch(() => null);
  const login = (who?.json() as { login?: string } | null)?.login ?? null;
  return { token: data.access_token, login: typeof login === 'string' ? login.slice(0, 60) : null };
}

export async function googleExchange(code: string): Promise<{ refreshToken: string; email: string | null }> {
  const body = new URLSearchParams({
    code, client_id: process.env.GOOGLE_OAUTH_CLIENT_ID ?? '', client_secret: process.env.GOOGLE_OAUTH_CLIENT_SECRET ?? '',
    redirect_uri: googleRedirectUri(), grant_type: 'authorization_code',
  }).toString();
  const answer = await safeRequest('https://oauth2.googleapis.com/token', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body });
  const data = answer.json() as { refresh_token?: string; id_token?: string } | null;
  if (answer.status !== 200 || !data?.refresh_token) throw new Error('Google did not finish the connection.');
  let email: string | null = null;
  try { email = JSON.parse(Buffer.from(String(data.id_token ?? '').split('.')[1] ?? '', 'base64url').toString('utf8')).email ?? null; } catch { email = null; }
  return { refreshToken: data.refresh_token, email };
}

async function googleAccessToken(refreshToken: string): Promise<string> {
  const body = new URLSearchParams({
    refresh_token: refreshToken, client_id: process.env.GOOGLE_OAUTH_CLIENT_ID ?? '', client_secret: process.env.GOOGLE_OAUTH_CLIENT_SECRET ?? '', grant_type: 'refresh_token',
  }).toString();
  const answer = await safeRequest('https://oauth2.googleapis.com/token', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body });
  const data = answer.json() as { access_token?: string } | null;
  if (answer.status !== 200 || !data?.access_token) throw new Error('The Google connection expired. Connect it again.');
  return data.access_token;
}

function multipart(metadata: unknown, file: Buffer, mimeType: string): { body: Buffer; boundary: string } {
  const boundary = `linklest-${randomBytes(12).toString('hex')}`;
  const head = Buffer.from(`--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(metadata)}\r\n--${boundary}\r\nContent-Type: ${mimeType}\r\n\r\n`);
  const tail = Buffer.from(`\r\n--${boundary}--`);
  return { body: Buffer.concat([head, file, tail]), boundary };
}

/** Save a file to a "Linklest" folder in the person's Google Drive (drive.file: Linklest only sees what it created). */
export async function driveSave(refreshToken: string, folderId: string | null, file: Buffer, name: string, mimeType: string): Promise<{ link: string; folderId: string }> {
  const token = await googleAccessToken(refreshToken);
  let folder = folderId;
  if (!folder) {
    const created = await safeRequest('https://www.googleapis.com/drive/v3/files?fields=id', {
      method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Linklest', mimeType: 'application/vnd.google-apps.folder' }),
    });
    folder = (created.json() as { id?: string } | null)?.id ?? null;
    if (!folder) throw new Error('Could not create the Linklest folder in Drive.');
  }
  const { body, boundary } = multipart({ name, parents: [folder] }, file, mimeType);
  const answer = await safeRequest('https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,webViewLink', {
    method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': `multipart/related; boundary=${boundary}` }, body, timeoutMs: 120_000,
  });
  const data = answer.json() as { id?: string; webViewLink?: string } | null;
  if (answer.status !== 200 || !data?.id) throw new Error('Google Drive did not accept the file.');
  return { link: data.webViewLink ?? `https://drive.google.com/file/d/${data.id}/view`, folderId: folder };
}

/** Upload a video to the person's YouTube channel (private by default, so they publish it themselves). */
export async function youtubeUpload(refreshToken: string, file: Buffer, title: string, description: string): Promise<{ link: string }> {
  const token = await googleAccessToken(refreshToken);
  const { body, boundary } = multipart({
    snippet: { title: title.slice(0, 100) || 'Linklest video', description: description.slice(0, 4900), categoryId: '22' },
    status: { privacyStatus: 'private', selfDeclaredMadeForKids: false },
  }, file, 'video/mp4');
  const answer = await safeRequest('https://www.googleapis.com/upload/youtube/v3/videos?uploadType=multipart&part=snippet,status', {
    method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': `multipart/related; boundary=${boundary}` }, body, timeoutMs: 300_000,
  });
  const data = answer.json() as { id?: string } | null;
  if (answer.status !== 200 || !data?.id) throw new Error('YouTube did not accept the video.');
  return { link: `https://youtu.be/${data.id}` };
}
