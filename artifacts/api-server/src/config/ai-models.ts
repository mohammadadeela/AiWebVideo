/**
 * Every Gemini model id the product uses, in one place.
 *
 * Order of precedence for each role: admin override (system_settings 'ai_models', switchable without a deploy)
 * → environment variable → default below. Any id on the retired list is ignored wherever it comes from, so an
 * old `.env.local` that still pins a shut-down model can never break production again.
 *
 * Defaults checked against https://ai.google.dev/gemini-api/docs/models and /deprecations on 2026-11-29.
 */

export type AiRole =
  | 'fast'        // titles, routing, suggestions, quick chat
  | 'chat'        // normal answers with thinking, tool use, hooks, scripts
  | 'pro'         // Pro mode: hardest reasoning, best scripts
  | 'planner'     // storyboard + page analysis (structured JSON)
  | 'image'       // volume images (product photos, thumbnails, room redesign drafts)
  | 'imagePro'    // quality images
  | 'tts'         // voiceover
  | 'video'       // video generation and editing
  | 'transcribe'  // mic input
  | 'embedding';  // chat search and memory

export const AI_ROLES: readonly AiRole[] = ['fast', 'chat', 'pro', 'planner', 'image', 'imagePro', 'tts', 'video', 'transcribe', 'embedding'];

export const DEFAULT_AI_MODELS: Record<AiRole, string> = {
  fast: 'gemini-3.5-flash-lite',
  chat: 'gemini-3.8-flash',
  pro: 'gemini-4-argon',
  planner: 'gemini-3.8-flash',
  image: 'gemini-3.1-flash-image',
  imagePro: 'gemini-3-pro-image',
  tts: 'gemini-3.8-flash-tts',
  video: 'gemini-omni-1.1-flash',
  transcribe: 'gemini-3.5-transcribe',
  embedding: 'gemini-embedding-2',
};

/** If a role's model fails or times out, try this role once and tell the user. */
export const AI_ROLE_FALLBACK: Partial<Record<AiRole, AiRole>> = {
  pro: 'chat',
  chat: 'fast',
  imagePro: 'image',
};

/** Environment variables that may pin a role (first non-empty wins). Kept for existing servers. */
const ENV_KEYS: Record<AiRole, string[]> = {
  fast: ['GEMINI_FAST_MODEL'],
  chat: ['GEMINI_CHAT_MODEL', 'GEMINI_ASSISTANT_MODEL'],
  pro: ['GEMINI_PRO_MODEL'],
  planner: ['GEMINI_STORYBOARD_MODEL', 'GEMINI_ANALYSIS_MODEL'],
  image: ['GEMINI_IMAGE_MODEL'],
  imagePro: ['GEMINI_IMAGE_PRO_MODEL'],
  tts: ['GEMINI_TTS_MODEL'],
  video: ['GEMINI_VIDEO_MODEL'],
  transcribe: ['GEMINI_TRANSCRIBE_MODEL'],
  embedding: ['GEMINI_EMBEDDING_MODEL'],
};

/**
 * Shut down or legacy ids that must never be called. Patterns, not exact ids, so dated variants are caught too.
 * Veo 3.1 previews shut down 2026-10-22 (replacement: gemini-omni-1.1-flash); the 3.1 TTS preview is legacy
 * (replacement: gemini-3.8-flash-tts); the rest are listed as "Shut down" on the models page.
 */
const RETIRED_MODEL_PATTERNS: RegExp[] = [
  /^veo-/i,
  /^imagen-/i,
  /^gemini-omni-flash-preview$/i,
  /^gemini-3\.1-flash-tts-preview$/i,
  /^gemini-2\.5-(?:flash|pro)-preview-tts$/i,
  /^gemini-2\.0-/i,
  /^gemini-3-pro-preview$/i,
  /^gemini-3\.1-flash-lite-preview$/i,
  /^gemini-3\.1-flash-image-preview$/i,
  /^gemini-3-pro-image-preview$/i,
  /^gemini-3\.1-flash-live-preview$/i,
];

export function isRetiredModel(id: string | null | undefined): boolean {
  const value = id?.trim();
  if (!value) return false;
  return RETIRED_MODEL_PATTERNS.some((pattern) => pattern.test(value));
}

/** A model id is a short lowercase token; anything else from an override is ignored. */
function usableModelId(id: unknown): string | null {
  if (typeof id !== 'string') return null;
  const value = id.trim();
  if (!/^[a-z0-9][a-z0-9._-]{2,80}$/i.test(value)) return null;
  if (isRetiredModel(value)) return null;
  return value;
}

let adminOverrides: Partial<Record<AiRole, string>> = {};
const warned = new Set<string>();

function warnOnce(key: string, message: string) {
  if (warned.has(key)) return;
  warned.add(key);
  console.warn(message);
}

/** Replace the admin overrides (called by the settings loader and by the admin save handler). */
export function setAdminModelOverrides(value: unknown): void {
  const next: Partial<Record<AiRole, string>> = {};
  if (value && typeof value === 'object') {
    for (const role of AI_ROLES) {
      const raw = (value as Record<string, unknown>)[role];
      const usable = usableModelId(raw);
      if (usable) next[role] = usable;
      else if (typeof raw === 'string' && raw.trim()) warnOnce(`admin:${role}:${raw}`, `[ai-models] ignoring admin model "${raw}" for ${role}: retired or invalid`);
    }
  }
  adminOverrides = next;
}

export function adminModelOverrides(): Partial<Record<AiRole, string>> {
  return { ...adminOverrides };
}

/** The model id to call for a role right now. Always returns a usable, non-retired id. */
export function modelFor(role: AiRole, env: Record<string, string | undefined> = process.env): string {
  const override = adminOverrides[role];
  if (override) return override;
  for (const key of ENV_KEYS[role]) {
    const raw = env[key]?.trim();
    if (!raw) continue;
    const usable = usableModelId(raw);
    if (usable) return usable;
    warnOnce(`env:${key}:${raw}`, `[ai-models] ignoring ${key}="${raw}": this model is retired; using ${DEFAULT_AI_MODELS[role]}`);
  }
  return DEFAULT_AI_MODELS[role];
}

/** Snapshot for admin and /api/health-style diagnostics. Never sent to customers. */
export function currentModelMap(env: Record<string, string | undefined> = process.env): Record<AiRole, string> {
  return Object.fromEntries(AI_ROLES.map((role) => [role, modelFor(role, env)])) as Record<AiRole, string>;
}

/**
 * Gemini API list prices (paid tier, Standard), per 1M tokens in USD, as published on ai.google.dev/gemini-api/docs/pricing
 * (checked 30 Nov 2026). Thinking tokens are billed as output. Some rates change on a known date, so the cost of a call
 * is priced at the moment it happened:
 *   gemini-3.8-flash (and 3.7 / 3.6 Flash): $0.75 / $3.75 through 31 Dec 2026, then $1.50 / $7.50.
 *   gemini-4-argon: $2 / $10 through 30 Nov 2026, then $4 / $20.
 *   gemini-3.5-flash-lite: $0.30 / $2.50.
 *   gemini-3.8-flash-tts: text in $0.50, audio out $9.00 through 31 Dec 2026, then $1.00 / $18.00 (25 audio tokens a second).
 *   gemini-3.1-flash-image: input $0.50; a 2K image is $0.101 (see GEMINI_COST_CATALOG.image).
 * Unknown models fall back to the most expensive Flash row so a cost is never understated.
 */
export interface TokenPrice { match: RegExp; input: number; output: number; until?: string }

export const MODEL_TOKEN_PRICES: TokenPrice[] = [
  { match: /^gemini-4-/, input: 2, output: 10, until: '2026-12-01' },
  { match: /^gemini-4-/, input: 4, output: 20 },
  { match: /flash-tts|-tts\b/, input: 0.5, output: 9, until: '2027-01-01' },
  { match: /flash-tts|-tts\b/, input: 1, output: 18 },
  { match: /flash-image|-image\b/, input: 0.5, output: 60 },
  { match: /flash-lite/, input: 0.3, output: 2.5 },
  { match: /^gemini-3\.[6-8]-flash/, input: 0.75, output: 3.75, until: '2027-01-01' },
  { match: /^gemini-3\.[6-8]-flash/, input: 1.5, output: 7.5 },
  { match: /omni/, input: 1.5, output: 9 },
  { match: /-pro\b|-pro-/, input: 2.5, output: 15 },
  { match: /flash/, input: 1.5, output: 7.5 },
];

/** The price row for a model at a moment (rates with an end date apply before it; the next row after). */
export function tokenPrice(model: string, at: Date = new Date()): { input: number; output: number } {
  const row = MODEL_TOKEN_PRICES.find((entry) => entry.match.test(model) && (!entry.until || at.getTime() < Date.parse(`${entry.until}T00:00:00Z`)));
  return row ? { input: row.input, output: row.output } : { input: 1.5, output: 7.5 };
}

export function tokenCostUsd(model: string, inputTokens: number, outputTokens: number, thinkingTokens = 0, at: Date = new Date()): number {
  const row = tokenPrice(model, at);
  return (Math.max(0, inputTokens) * row.input + Math.max(0, outputTokens + thinkingTokens) * row.output) / 1_000_000;
}

/** Text-to-speech audio: 25 output tokens per second of audio. */
export function ttsCostPerSecondUsd(model: string, at: Date = new Date()): number {
  return (25 * tokenPrice(model, at).output) / 1_000_000;
}
