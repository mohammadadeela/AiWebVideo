import { seal, unseal, providerState, PROVIDERS, type ProviderId } from './connectors.js';
import { publicSiteUrl } from '../lib/brand.js';

/**
 * What the owner sets for connected apps from the cockpit, without touching the server:
 *   - the picture shown for each app (the app's own official logo, uploaded by the owner), and
 *   - the app keys of Google, Meta, TikTok and Canva, which turn "Coming soon" into a working Connect button.
 *
 * Keys are stored sealed (the same encryption as people's own tokens) under system_settings 'connectors' and copied
 * into process.env, where the connect code already reads them. A key set in the server's own environment always wins
 * and is never overwritten. Secrets are never sent back to a browser: the cockpit only learns whether one is set.
 */

export type KeyGroupId = 'google' | 'meta' | 'tiktok' | 'canva' | 'github';

export interface KeyGroup {
  id: KeyGroupId;
  name: string;
  /** Environment names of the public id and the secret. */
  idName: string;
  secretName: string;
  /** What the provider calls the two values, so the owner finds them. */
  idLabel: string;
  secretLabel: string;
  providers: ProviderId[];
  /** Where the owner creates the app. */
  console: string;
  /** Paths the provider must be allowed to send people back to. */
  callbacks: string[];
}

export const KEY_GROUPS: KeyGroup[] = [
  { id: 'google', name: 'Google', idName: 'GOOGLE_OAUTH_CLIENT_ID', secretName: 'GOOGLE_OAUTH_CLIENT_SECRET', idLabel: 'Client ID', secretLabel: 'Client secret', providers: ['google_drive', 'youtube'], console: 'https://console.cloud.google.com/apis/credentials', callbacks: ['/api/connectors/google/callback'] },
  { id: 'meta', name: 'Meta', idName: 'META_APP_ID', secretName: 'META_APP_SECRET', idLabel: 'App ID', secretLabel: 'App secret', providers: ['instagram', 'facebook'], console: 'https://developers.facebook.com/apps', callbacks: ['/api/connectors/oauth/instagram/callback', '/api/connectors/oauth/facebook/callback'] },
  { id: 'tiktok', name: 'TikTok', idName: 'TIKTOK_CLIENT_KEY', secretName: 'TIKTOK_CLIENT_SECRET', idLabel: 'Client key', secretLabel: 'Client secret', providers: ['tiktok'], console: 'https://developers.tiktok.com/apps', callbacks: ['/api/connectors/oauth/tiktok/callback'] },
  { id: 'github', name: 'GitHub', idName: 'GITHUB_OAUTH_CLIENT_ID', secretName: 'GITHUB_OAUTH_CLIENT_SECRET', idLabel: 'Client ID', secretLabel: 'Client secret', providers: ['github'], console: 'https://github.com/settings/developers', callbacks: ['/api/connectors/github/callback'] },
  { id: 'canva', name: 'Canva', idName: 'CANVA_CLIENT_ID', secretName: 'CANVA_CLIENT_SECRET', idLabel: 'Client ID', secretLabel: 'Client secret', providers: ['canva'], console: 'https://www.canva.com/developers/integrations', callbacks: ['/api/connectors/oauth/canva/callback'] },
];

export interface ConnectorSettings {
  /** provider → picture address (only files uploaded through the admin). */
  logos: Partial<Record<ProviderId, string>>;
  /** group → the app id and the sealed secret. */
  keys: Partial<Record<KeyGroupId, { id: string; secret: string }>>;
}

/** Only pictures uploaded through the admin (our own asset folder) can be a logo: never an outside address. */
export function isLogoUrl(value: unknown): value is string {
  return typeof value === 'string' && /^\/api\/assets\/marketing\/[A-Za-z0-9][A-Za-z0-9._-]{0,119}\.(png|jpg|webp)$/.test(value);
}

export function normalizeConnectorSettings(raw: unknown): ConnectorSettings {
  const value = (raw && typeof raw === 'object' ? raw : {}) as { logos?: unknown; keys?: unknown };
  const logosIn = (value.logos && typeof value.logos === 'object' ? value.logos : {}) as Record<string, unknown>;
  const keysIn = (value.keys && typeof value.keys === 'object' ? value.keys : {}) as Record<string, unknown>;
  const logos: ConnectorSettings['logos'] = {};
  for (const provider of PROVIDERS) if (isLogoUrl(logosIn[provider])) logos[provider] = logosIn[provider] as string;
  const keys: ConnectorSettings['keys'] = {};
  for (const group of KEY_GROUPS) {
    const item = (keysIn[group.id] && typeof keysIn[group.id] === 'object' ? keysIn[group.id] : {}) as { id?: unknown; secret?: unknown };
    const id = typeof item.id === 'string' ? item.id.trim().slice(0, 200) : '';
    const secret = typeof item.secret === 'string' ? item.secret.slice(0, 1200) : '';
    if (id || secret) keys[group.id] = { id, secret };
  }
  return { logos, keys };
}

/** A change sent by the cockpit: a logo address or null to remove it; an id or a secret, '' to remove, absent to keep. */
export interface ConnectorSettingsPatch {
  logos?: Partial<Record<ProviderId, string | null>>;
  keys?: Partial<Record<KeyGroupId, { id?: string; secret?: string }>>;
}

export function patchConnectorSettings(current: ConnectorSettings, patch: ConnectorSettingsPatch): ConnectorSettings {
  const logos = { ...current.logos };
  for (const [provider, url] of Object.entries(patch.logos ?? {}) as Array<[ProviderId, string | null]>) {
    if (!PROVIDERS.includes(provider)) continue;
    if (url === null || url === '') delete logos[provider];
    else if (isLogoUrl(url)) logos[provider] = url;
  }
  const keys = { ...current.keys };
  for (const group of KEY_GROUPS) {
    const change = patch.keys?.[group.id];
    if (!change) continue;
    const before = keys[group.id] ?? { id: '', secret: '' };
    const id = typeof change.id === 'string' ? change.id.trim().slice(0, 200) : before.id;
    // A new secret is sealed here; an empty one removes it; an absent one keeps what is stored.
    const secret = typeof change.secret === 'string' ? (change.secret.trim() ? seal(change.secret.trim().slice(0, 400)) : '') : before.secret;
    if (id || secret) keys[group.id] = { id, secret };
    else delete keys[group.id];
  }
  return normalizeConnectorSettings({ logos, keys });
}

/** The environment as the server was started with: what the host configured, before any stored key was applied. */
const bootEnv: Record<string, string> = {};
for (const group of KEY_GROUPS) {
  for (const name of [group.idName, group.secretName]) if (process.env[name]?.trim()) bootEnv[name] = process.env[name] as string;
}

let current: ConnectorSettings = { logos: {}, keys: {} };

/** Make stored keys usable by the connect code (it reads process.env at the time of each call). */
export function applyConnectorSettings(settings: ConnectorSettings, env: Record<string, string | undefined> = process.env, boot: Record<string, string> = bootEnv): void {
  current = settings;
  for (const group of KEY_GROUPS) {
    const stored = settings.keys[group.id];
    const secret = stored?.secret ? unseal(stored.secret) : null;
    for (const [name, value] of [[group.idName, stored?.id ?? ''], [group.secretName, secret ?? '']] as Array<[string, string]>) {
      if (boot[name]) { env[name] = boot[name]; continue; }
      if (value) env[name] = value;
      else delete env[name];
    }
  }
}

export function connectorSettings(): ConnectorSettings {
  return current;
}

/** What anyone may know about the apps: which can be connected right now, and their pictures. */
export function connectorCatalog(): Array<{ id: ProviderId; state: 'ready' | 'needs_setup'; logo: string | null }> {
  return PROVIDERS.map((id) => ({ id, state: providerState(id), logo: current.logos[id] ?? null }));
}

/** What the owner sees: per group, what is set and where it came from. Never a secret. */
export function connectorSetupView(boot: Record<string, string> = bootEnv) {
  const base = publicSiteUrl();
  return KEY_GROUPS.map((group) => {
    const stored = current.keys[group.id];
    const fromServer = Boolean(boot[group.idName] && boot[group.secretName]);
    return {
      id: group.id,
      name: group.name,
      idLabel: group.idLabel,
      secretLabel: group.secretLabel,
      providers: group.providers,
      console: group.console,
      callbacks: group.callbacks.map((path) => `${base}${path}`),
      clientId: fromServer ? '' : stored?.id ?? '',
      idSet: Boolean(boot[group.idName] || stored?.id),
      secretSet: Boolean(boot[group.secretName] || stored?.secret),
      fromServer,
      ready: group.providers.every((provider) => providerState(provider) === 'ready'),
    };
  });
}
