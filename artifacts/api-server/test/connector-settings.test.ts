import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  KEY_GROUPS, applyConnectorSettings, connectorCatalog, connectorSetupView, isLogoUrl, normalizeConnectorSettings, patchConnectorSettings,
} from '../src/linklest/connector-settings.js';
import { unseal } from '../src/linklest/connectors.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const empty = { logos: {}, keys: {} };

test('a logo is only ever a picture uploaded through the admin', () => {
  assert.equal(isLogoUrl('/api/assets/marketing/1791044841037-myaom1a6.png'), true);
  assert.equal(isLogoUrl('/api/assets/marketing/logo.webp'), true);
  for (const bad of ['https://evil.example/logo.png', '/api/assets/marketing/../../etc/passwd', '/api/assets/marketing/x.svg', '/api/assets/other/logo.png', 'javascript:alert(1)', '', null, 7]) {
    assert.equal(isLogoUrl(bad), false, String(bad));
  }
  const next = patchConnectorSettings(empty, { logos: { shopify: '/api/assets/marketing/shopify.png', youtube: 'https://evil.example/x.png', zapier: null } });
  assert.deepEqual(next.logos, { shopify: '/api/assets/marketing/shopify.png' });
  assert.deepEqual(patchConnectorSettings(next, { logos: { shopify: null } }).logos, {}, 'null removes a logo');
  assert.deepEqual(normalizeConnectorSettings({ logos: { nope: '/api/assets/marketing/x.png', shopify: '/api/assets/marketing/x.png' } }).logos, { shopify: '/api/assets/marketing/x.png' }, 'unknown apps are dropped');
});

test('app keys are sealed at rest, applied to the environment, and a key of the server itself always wins', () => {
  const saved = patchConnectorSettings(empty, { keys: { google: { id: ' 123.apps.googleusercontent.com ', secret: 'GOCSPX-secret' }, tiktok: { id: 'aw123' } } });
  assert.equal(saved.keys.google?.id, '123.apps.googleusercontent.com');
  assert.notEqual(saved.keys.google?.secret, 'GOCSPX-secret', 'never stored as typed');
  assert.match(saved.keys.google?.secret ?? '', /^v1\./);
  assert.equal(unseal(saved.keys.google?.secret), 'GOCSPX-secret');

  const env: Record<string, string | undefined> = { META_APP_ID: 'from-server', META_APP_SECRET: 'server-secret' };
  const boot = { META_APP_ID: 'from-server', META_APP_SECRET: 'server-secret' };
  const withMeta = patchConnectorSettings(saved, { keys: { meta: { id: 'typed-in-cockpit', secret: 'typed-secret' } } });
  applyConnectorSettings(withMeta, env, boot);
  assert.equal(env.GOOGLE_OAUTH_CLIENT_ID, '123.apps.googleusercontent.com');
  assert.equal(env.GOOGLE_OAUTH_CLIENT_SECRET, 'GOCSPX-secret');
  assert.equal(env.META_APP_ID, 'from-server', 'the server environment is never overwritten');
  assert.equal(env.META_APP_SECRET, 'server-secret');
  assert.equal(env.TIKTOK_CLIENT_KEY, 'aw123');
  assert.equal(env.TIKTOK_CLIENT_SECRET, undefined, 'half a key is not a key');

  // Keeping the secret while changing the id; then removing both.
  const renamed = patchConnectorSettings(withMeta, { keys: { google: { id: '456.apps.googleusercontent.com' } } });
  assert.equal(unseal(renamed.keys.google?.secret), 'GOCSPX-secret', 'an absent secret keeps the stored one');
  const removed = patchConnectorSettings(renamed, { keys: { google: { id: '', secret: '' } } });
  assert.equal(removed.keys.google, undefined);
  applyConnectorSettings(removed, env, boot);
  assert.equal(env.GOOGLE_OAUTH_CLIENT_ID, undefined, 'a removed key leaves the environment');
  assert.equal(env.META_APP_ID, 'from-server');
});

test('the cockpit learns what is set, never a secret; the catalog says what can be connected', () => {
  applyConnectorSettings(patchConnectorSettings(empty, { keys: { canva: { id: 'canva-id', secret: 'canva-secret' } }, logos: { canva: '/api/assets/marketing/canva.png' } }), {}, {});
  const view = connectorSetupView({});
  const canva = view.find((group) => group.id === 'canva')!;
  assert.deepEqual([canva.idSet, canva.secretSet, canva.fromServer, canva.clientId], [true, true, false, 'canva-id']);
  assert.match(canva.callbacks[0], /\/api\/connectors\/oauth\/canva\/callback$/);
  assert.doesNotMatch(JSON.stringify(view), /canva-secret|v1\./, 'no secret, sealed or not, in what the cockpit receives');
  const google = view.find((group) => group.id === 'google')!;
  assert.deepEqual([google.idSet, google.secretSet], [false, false]);
  assert.deepEqual(google.providers, ['google_drive', 'youtube']);
  const catalog = connectorCatalog();
  assert.equal(catalog.find((item) => item.id === 'canva')?.logo, '/api/assets/marketing/canva.png');
  assert.equal(catalog.find((item) => item.id === 'shopify')?.state, 'ready', 'stores and webhooks need no owner setup');
  // Every app that needs keys of the owner's: Google (Drive, YouTube), Meta (Instagram, Facebook), TikTok, Canva, GitHub.
  assert.equal(KEY_GROUPS.flatMap((group) => group.providers).length, 7);
  assert.deepEqual(KEY_GROUPS.find((group) => group.id === 'github')?.callbacks, ['/api/connectors/github/callback']);
  applyConnectorSettings(empty, {}, {});
});

test('routes: owners only for setup, a public catalog, and the audit log never holds a key', () => {
  const admin = readFileSync(path.resolve(here, '../src/routes/linklest-admin.ts'), 'utf8');
  assert.match(admin, /router\.use\(requireAdmin\)/);
  const put = admin.slice(admin.indexOf("router.put('/connectors'"), admin.indexOf("router.put('/pricing'"));
  assert.match(put, /audit\(req\.user!\.id, 'cockpit\.connectors', \{ logos: Object\.keys\(body\.logos \?\? \{\}\), keys: Object\.keys\(body\.keys \?\? \{\}\) \}\)/);
  assert.doesNotMatch(put, /res\.json\(\{[^}]*secret/);
  const routes = readFileSync(path.resolve(here, '../src/routes/linklest-connectors.ts'), 'utf8');
  assert.match(routes, /router\.get\('\/connectors\/catalog', async/);
  assert.match(routes, /router\.use\('\/connectors', async \(_req, _res, next\) => \{\s*await refreshOwnerSettings\(\)/, 'saved keys are in force before any app call');
});
