import { query } from '../lib/pool.js';
import { setAdminModelOverrides } from '../config/ai-models.js';
import { applyConnectorSettings, normalizeConnectorSettings } from './connector-settings.js';

/**
 * Owner settings that change without a deploy (system_settings): model overrides per role, feature switches and the
 * connected apps (logos and app keys). Read at most every 30 s, so a change in /admin reaches every message within
 * half a minute.
 */
export interface FeatureFlags {
  /** Kill switch: false pauses all AI answers (people see a short "paused" line, nothing is charged). */
  aiEnabled: boolean;
  /** Seasonal campaign banner text (empty = off). Off by default, never a countdown. */
  campaign: string;
}

export const DEFAULT_FLAGS: FeatureFlags = { aiEnabled: true, campaign: '' };

export function mergeFlags(value: unknown): FeatureFlags {
  const raw = (value && typeof value === 'object' ? value : {}) as Record<string, unknown>;
  return {
    aiEnabled: raw.aiEnabled === false ? false : DEFAULT_FLAGS.aiEnabled,
    campaign: typeof raw.campaign === 'string' ? raw.campaign.trim().slice(0, 80) : DEFAULT_FLAGS.campaign,
  };
}

let loadedAt = 0;
let flags: FeatureFlags = { ...DEFAULT_FLAGS };

export async function refreshOwnerSettings(force = false): Promise<FeatureFlags> {
  if (!force && Date.now() - loadedAt < 30_000) return flags;
  try {
    const { rows } = await query<{ key: string; value: unknown }>("SELECT key, value FROM system_settings WHERE key IN ('ai_models','feature_flags','connectors')");
    const byKey = new Map(rows.map((row) => [row.key, row.value]));
    setAdminModelOverrides(byKey.get('ai_models') ?? {});
    flags = mergeFlags(byKey.get('feature_flags'));
    applyConnectorSettings(normalizeConnectorSettings(byKey.get('connectors')));
  } catch {
    // Keep the last known settings if the database is briefly unavailable.
  }
  loadedAt = Date.now();
  return flags;
}
