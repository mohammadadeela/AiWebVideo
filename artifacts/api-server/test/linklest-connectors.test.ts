import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  normalizeShop, normalizeStoreUrl, normalizeWebhook, providerState, readState, safeRequest, seal, signState, unseal,
} from '../src/linklest/connectors.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const read = (file: string) => readFileSync(path.resolve(here, file), 'utf8');

test('connector keys are encrypted at rest and a changed secret does not open', () => {
  const sealed = seal('shpat_1234567890abcdef');
  assert.doesNotMatch(sealed, /shpat_/);
  assert.equal(unseal(sealed), 'shpat_1234567890abcdef');
  const [v, iv, tag, data] = sealed.split('.');
  const flipped = `${v}.${iv}.${tag}.${data.slice(0, -2)}${data.endsWith('AA') ? 'AB' : 'AA'}`;
  assert.equal(unseal(flipped), null);
  assert.equal(unseal('garbage'), null);
  assert.equal(unseal(null), null);
  assert.notEqual(seal('same'), seal('same'), 'a fresh nonce every time');
});

test('the Google round trip state is signed and tied to the person', () => {
  const state = signState({ userId: 'u-1', provider: 'google_drive' });
  assert.deepEqual(readState(state), { userId: 'u-1', provider: 'google_drive' });
  const [body] = state.split('.');
  const forged = Buffer.from(JSON.stringify({ userId: 'u-2', provider: 'google_drive', at: Date.now(), n: 'x' })).toString('base64url');
  assert.equal(readState(`${forged}.${state.split('.')[1]}`), null);
  assert.equal(readState(`${body}.AAAA`), null);
  assert.equal(readState('nonsense'), null);
});

test('store and webhook addresses: https only, standard port, real shop names', () => {
  assert.equal(normalizeShop('My-Store.myshopify.com'), 'my-store.myshopify.com');
  assert.equal(normalizeShop('https://my-store.myshopify.com/admin'), 'my-store.myshopify.com');
  assert.equal(normalizeShop('evil.com'), null);
  assert.equal(normalizeShop('x.myshopify.com.evil.com'), null);
  assert.equal(normalizeStoreUrl('shop.example.com/'), 'https://shop.example.com');
  assert.equal(normalizeStoreUrl('http://shop.example.com'), null);
  assert.equal(normalizeStoreUrl('localhost'), null);
  assert.equal(normalizeWebhook('https://hooks.zapier.com/hooks/catch/1/abc/'), 'https://hooks.zapier.com/hooks/catch/1/abc/');
  assert.equal(normalizeWebhook('http://hooks.zapier.com/x'), null);
  assert.equal(normalizeWebhook('https://example.com:8443/x'), null);
});

test('outgoing app requests never reach private addresses', async () => {
  await assert.rejects(safeRequest('http://example.com/'), /https/);
  await assert.rejects(safeRequest('https://127.0.0.1/'), /public/);
  await assert.rejects(safeRequest('https://169.254.169.254/latest/meta-data'), /public/);
  await assert.rejects(safeRequest('https://[::1]/'), /public/);
  await assert.rejects(safeRequest('https://10.0.0.5/'), /public/);
  await assert.rejects(safeRequest('https://user:pw@example.com/'), /password/);
  await assert.rejects(safeRequest('https://example.com:22/'), /standard/);
});

test('Instagram, Facebook, TikTok and Canva are connectable once their app keys are set, and only then', () => {
  const saved = { ...process.env };
  for (const name of ['META_APP_ID', 'META_APP_SECRET', 'TIKTOK_CLIENT_KEY', 'TIKTOK_CLIENT_SECRET', 'CANVA_CLIENT_ID', 'CANVA_CLIENT_SECRET']) delete process.env[name];
  for (const id of ['instagram', 'facebook', 'tiktok', 'canva'] as const) assert.equal(providerState(id), 'needs_setup');
  Object.assign(process.env, { META_APP_ID: '1', META_APP_SECRET: 's', TIKTOK_CLIENT_KEY: 'k', TIKTOK_CLIENT_SECRET: 's', CANVA_CLIENT_ID: 'c', CANVA_CLIENT_SECRET: 's' });
  for (const id of ['instagram', 'facebook', 'tiktok', 'canva'] as const) assert.equal(providerState(id), 'ready');
  for (const name of ['META_APP_ID', 'META_APP_SECRET', 'TIKTOK_CLIENT_KEY', 'TIKTOK_CLIENT_SECRET', 'CANVA_CLIENT_ID', 'CANVA_CLIENT_SECRET']) { if (saved[name] === undefined) delete process.env[name]; else process.env[name] = saved[name]; }
});

test('the other apps keep their own rules', () => {
  assert.equal(providerState('shopify'), 'ready');
  assert.equal(providerState('zapier'), 'ready');
  const saved = { id: process.env.GOOGLE_OAUTH_CLIENT_ID, secret: process.env.GOOGLE_OAUTH_CLIENT_SECRET };
  delete process.env.GOOGLE_OAUTH_CLIENT_ID; delete process.env.GOOGLE_OAUTH_CLIENT_SECRET;
  assert.equal(providerState('google_drive'), 'needs_setup');
  process.env.GOOGLE_OAUTH_CLIENT_ID = 'client'; process.env.GOOGLE_OAUTH_CLIENT_SECRET = 'secret';
  assert.equal(providerState('youtube'), 'ready');
  if (saved.id) process.env.GOOGLE_OAUTH_CLIENT_ID = saved.id; else delete process.env.GOOGLE_OAUTH_CLIENT_ID;
  if (saved.secret) process.env.GOOGLE_OAUTH_CLIENT_SECRET = saved.secret; else delete process.env.GOOGLE_OAUTH_CLIENT_SECRET;
});

test('connector routes: secrets stay on the server, every call is the owner\'s, results are checked for ownership', () => {
  const routes = read('../src/routes/linklest-connectors.ts');
  assert.match(routes, /SELECT id, provider, label, settings, status, last_error, updated_at FROM connections WHERE user_id = \$1/, 'the list never selects the secret');
  assert.doesNotMatch(routes, /res\.json\([^)]*secret/);
  assert.match(routes, /seal\(secret\)/);
  assert.match(routes, /ownsAsset\(req\.user!\.id, body\.url\)/);
  assert.match(routes, /readResult\(req\.user!\.id, body\.url\)/);
  // One route is open on purpose: the list of apps (name, on or off, picture) that a visitor sees before signing up.
  const open = routes.split('\n').filter((l) => /^router\.(get|post|delete)\(/.test(l) && !/requireAuth/.test(l));
  assert.deepEqual(open, ["router.get('/connectors/catalog', async (_req, res) => {"]);
  const catalog = routes.slice(routes.indexOf("router.get('/connectors/catalog'"), routes.indexOf("router.get('/connectors'", routes.indexOf("router.get('/connectors/catalog'") + 10));
  assert.match(catalog, /connectorCatalog\(\)/);
  assert.doesNotMatch(catalog, /query\(|req\.user|secret|settings/i, 'the open list reads nothing about anyone');
  assert.match(read('../src/routes/index.ts'), /linklestConnectorsRouter/);
  assert.match(read('../db/linklest.sql'), /CREATE TABLE IF NOT EXISTS connections/);
});

test('finished results reach connected automations, and running out opens the window to continue', () => {
  const render = read('../src/routes/linklest-render.ts');
  assert.match(render, /notifyAutomations\(owner, \{ event: 'video\.ready'/);
  assert.match(render, /notifyAutomations\(userId, \{ event: card\.kind === 'voice'/);
  const store = read('../../aiwebvideo/src/app/store.ts');
  assert.match(store, /export function outOfCredits/);
  assert.ok((store.match(/outOfCredits\(/g) ?? []).length >= 5, 'every out-of-credits path opens the window');
});

test('social sign-in: encrypted state with the PKCE secret, exact redirect addresses and the scopes each app needs', async () => {
  const { sealState, openState, pkce, authUrl, tiktokChunks, canvaSize } = await import('../src/linklest/social.js');
  const codes = pkce();
  assert.equal(codes.challenge, createHash('sha256').update(codes.verifier).digest('base64url'));
  const state = sealState({ userId: 'u-1', provider: 'canva', verifier: codes.verifier });
  assert.doesNotMatch(state, new RegExp(codes.verifier), 'the PKCE secret is not readable in the address');
  assert.deepEqual(openState(state), { userId: 'u-1', provider: 'canva', verifier: codes.verifier });
  const middle = Math.floor(state.length / 2);
  assert.equal(openState(`${state.slice(0, middle)}${state[middle] === 'A' ? 'B' : 'A'}${state.slice(middle + 1)}`), null);
  assert.equal(openState('nonsense'), null);
  const env = { META_APP_ID: 'meta-id', TIKTOK_CLIENT_KEY: 'tt-key', CANVA_CLIENT_ID: 'canva-id' };
  const ig = new URL(authUrl('instagram', 's', undefined, env));
  assert.equal(ig.searchParams.get('client_id'), 'meta-id');
  assert.match(ig.searchParams.get('scope') ?? '', /instagram_content_publish/);
  assert.match(ig.searchParams.get('redirect_uri') ?? '', /\/api\/connectors\/oauth\/instagram\/callback$/);
  assert.match(new URL(authUrl('facebook', 's', undefined, env)).searchParams.get('scope') ?? '', /pages_manage_posts/);
  const tt = new URL(authUrl('tiktok', 's', undefined, env));
  assert.equal(tt.searchParams.get('client_key'), 'tt-key');
  assert.match(tt.searchParams.get('scope') ?? '', /video\.upload/);
  const cv = new URL(authUrl('canva', 's', codes.challenge, env));
  assert.equal(cv.searchParams.get('code_challenge'), codes.challenge);
  assert.equal(cv.searchParams.get('code_challenge_method'), 's256');
  assert.deepEqual(tiktokChunks(20 * 1024 * 1024), { chunkSize: 20 * 1024 * 1024, count: 1 });
  assert.deepEqual(tiktokChunks(105 * 1024 * 1024), { chunkSize: 10 * 1024 * 1024, count: 10 });
  assert.deepEqual(canvaSize('9:16'), { width: 1080, height: 1920 });
  assert.deepEqual(canvaSize('16:9'), { width: 1920, height: 1080 });
});

test('publishing checks the file is the person\'s own and keeps rotated tokens', () => {
  const routes = read('../src/routes/linklest-connectors.ts');
  const publish = routes.slice(routes.indexOf("router.post('/connectors/:provider/publish'"));
  assert.match(publish, /ownsAsset\(req\.user!\.id, body\.url\)/);
  assert.match(publish, /if \(fresh\.changed\) await query\('UPDATE connections SET secret/);
  assert.match(routes, /router\.get\('\/connectors\/oauth\/:provider\/callback', requireAuth/);
});
