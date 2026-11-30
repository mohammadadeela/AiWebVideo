import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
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

test('platforms that must approve the app first are not pretended to be connectable', () => {
  for (const id of ['instagram', 'facebook', 'tiktok', 'canva'] as const) assert.equal(providerState(id), 'needs_approval');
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
  for (const line of routes.split('\n').filter((l) => /^router\.(get|post|delete)\(/.test(l))) assert.match(line, /requireAuth/, line);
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
