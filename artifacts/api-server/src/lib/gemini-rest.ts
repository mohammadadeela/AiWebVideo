import https from 'node:https';

/**
 * Minimal Gemini REST client on node:https. Used for the Interactions API (video, speech) so long-running
 * generations are not cut by fetch's default 5-minute header timeout, and so request shapes are under our
 * control rather than tied to one SDK version. The API key travels in a header, never in the URL or logs.
 */

const API_HOST = 'generativelanguage.googleapis.com';

export class GeminiRestError extends Error {
  constructor(message: string, readonly status: number, readonly body: string) {
    super(message);
    this.name = 'GeminiRestError';
  }
}

function apiKey(): string {
  const key = process.env.GEMINI_API_KEY?.trim();
  if (!key) throw new Error('GEMINI_API_KEY environment variable is not set.');
  return key;
}

export interface RestOptions {
  timeoutMs?: number;
  signal?: AbortSignal;
}

function request(method: 'GET' | 'POST', pathname: string, body: unknown, options: RestOptions = {}): Promise<{ status: number; text: string; buffer: Buffer }> {
  const payload = body === undefined ? undefined : Buffer.from(JSON.stringify(body));
  const timeoutMs = options.timeoutMs ?? 120_000;
  return new Promise((resolve, reject) => {
    const req = https.request({
      host: API_HOST,
      path: pathname,
      method,
      headers: {
        'x-goog-api-key': apiKey(),
        ...(payload ? { 'Content-Type': 'application/json', 'Content-Length': String(payload.length) } : {}),
      },
      timeout: timeoutMs,
    }, (res) => {
      const chunks: Buffer[] = [];
      res.on('data', (chunk: Buffer) => chunks.push(chunk));
      res.on('end', () => {
        const buffer = Buffer.concat(chunks);
        resolve({ status: res.statusCode ?? 0, text: buffer.toString('utf8'), buffer });
      });
      res.on('error', reject);
    });
    req.on('timeout', () => req.destroy(new Error(`Gemini request timed out after ${Math.round(timeoutMs / 1000)}s`)));
    req.on('error', reject);
    const onAbort = () => req.destroy(new Error('Request cancelled.'));
    if (options.signal) {
      if (options.signal.aborted) onAbort();
      else options.signal.addEventListener('abort', onAbort, { once: true });
    }
    if (payload) req.write(payload);
    req.end();
  });
}

function errorMessage(status: number, text: string): string {
  try {
    const parsed = JSON.parse(text) as { error?: { message?: string; status?: string } };
    if (parsed.error?.message) return `Gemini ${status}${parsed.error.status ? ` ${parsed.error.status}` : ''}: ${parsed.error.message}`;
  } catch {
    // not JSON
  }
  return `Gemini ${status}: ${text.slice(0, 300)}`;
}

export async function geminiPost<T>(pathname: string, body: unknown, options?: RestOptions): Promise<T> {
  const { status, text } = await request('POST', pathname, body, options);
  if (status < 200 || status >= 300) throw new GeminiRestError(errorMessage(status, text), status, text);
  return JSON.parse(text) as T;
}

export async function geminiGet<T>(pathname: string, options?: RestOptions): Promise<T> {
  const { status, text } = await request('GET', pathname, undefined, options);
  if (status < 200 || status >= 300) throw new GeminiRestError(errorMessage(status, text), status, text);
  return JSON.parse(text) as T;
}

/** Download a Files API uri (or path) as bytes. Safe to repeat: it never creates anything. */
export async function geminiDownload(uri: string, options?: RestOptions): Promise<Buffer> {
  const url = new URL(uri, `https://${API_HOST}/`);
  if (url.hostname !== API_HOST) throw new Error('Refusing to download generated media from an unexpected host.');
  const { status, text, buffer } = await request('GET', `${url.pathname}${url.search || '?alt=media'}`, undefined, options);
  if (status < 200 || status >= 300) throw new GeminiRestError(errorMessage(status, text), status, text);
  return buffer;
}

// ---------------------------------------------------------------------------------------------------------------
// Interactions API shapes (the subset we read)

export interface InteractionContent {
  type: string;
  text?: string;
  data?: string;
  uri?: string;
  mime_type?: string;
}

export interface InteractionStep {
  type: string;
  content?: InteractionContent[];
}

export interface Interaction {
  id: string;
  status?: string;
  model?: string;
  steps?: InteractionStep[];
  usage?: Record<string, unknown>;
  error?: { message?: string };
}

/** The last output part of a given type (video, audio, text) from a raw REST interaction. */
export function interactionOutput(interaction: Interaction, type: string): InteractionContent | null {
  const outputs = (interaction.steps ?? []).filter((step) => step.type === 'model_output');
  for (let i = outputs.length - 1; i >= 0; i--) {
    const parts = outputs[i].content ?? [];
    for (let j = parts.length - 1; j >= 0; j--) {
      if (parts[j].type === type && (parts[j].data || parts[j].uri)) return parts[j];
    }
  }
  return null;
}

const TERMINAL = new Set(['completed', 'failed', 'cancelled', 'expired', 'incomplete']);

/**
 * Create one interaction and wait for it to finish. Background mode is preferred (a short POST, then polling
 * the SAME interaction); if the model refuses background mode, the request is sent once synchronously — that
 * is safe because a rejected request never started a generation.
 */
export async function runInteraction(body: Record<string, unknown>, options: {
  timeoutMs: number;
  pollMs?: number;
  signal?: AbortSignal;
  onWaiting?: (elapsedSeconds: number) => void;
  shouldCancel?: () => Promise<boolean>;
}): Promise<Interaction> {
  const started = Date.now();
  let interaction: Interaction;
  try {
    interaction = await geminiPost<Interaction>('/v1beta/interactions', { ...body, background: true }, { timeoutMs: 120_000, signal: options.signal });
  } catch (error) {
    if (error instanceof GeminiRestError && error.status === 400 && /background/i.test(error.body)) {
      interaction = await geminiPost<Interaction>('/v1beta/interactions', body, { timeoutMs: options.timeoutMs, signal: options.signal });
    } else {
      throw error;
    }
  }

  const pollMs = Math.max(2_000, options.pollMs ?? 5_000);
  while (interaction.status && !TERMINAL.has(interaction.status)) {
    const elapsed = Date.now() - started;
    if (elapsed > options.timeoutMs) throw new Error(`Generation timed out after ${Math.round(elapsed / 1000)}s.`);
    if (options.shouldCancel && await options.shouldCancel()) throw new Error('AI video generation was cancelled by the user.');
    options.onWaiting?.(Math.round(elapsed / 1000));
    await new Promise((resolve) => setTimeout(resolve, pollMs));
    try {
      interaction = await geminiGet<Interaction>(`/v1beta/interactions/${encodeURIComponent(interaction.id)}`, { timeoutMs: 60_000, signal: options.signal });
    } catch (error) {
      // Reading the same interaction again is always safe; only give up on a definite client error.
      if (error instanceof GeminiRestError && error.status >= 400 && error.status < 500 && error.status !== 429) throw error;
    }
  }
  if (interaction.status && interaction.status !== 'completed') {
    throw new Error(`Generation ${interaction.status}${interaction.error?.message ? `: ${interaction.error.message}` : '.'}`);
  }
  return interaction;
}
