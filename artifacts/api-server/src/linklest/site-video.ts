import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { GoogleGenAI } from '@google/genai';
import { chromium, type Browser } from 'playwright';
import { modelFor, tokenCostUsd } from '../config/ai-models.js';
import { signPrivateAssetUrl } from '../lib/asset-access.js';
import { publicSiteUrl } from '../lib/brand.js';
import { saveImageFile } from '../lib/capture.js';
import { ttsCostPerSecondUsd } from '../lib/costs.js';
import { interactionOutput, runInteraction } from '../lib/gemini-rest.js';
import { logger } from '../lib/logger.js';
import { query } from '../lib/pool.js';
import { validateUrl } from '../lib/ssrf.js';
import { buildTtsRequest } from '../lib/voiceover.js';
import { makePromo, type PromoOptions } from '../promo/index.js';
import type { Ratio } from '../promo/types.js';
import type { StoryboardCard, VideoCard, VideoFormat } from './cards.js';
import { featurePrompt, parseFeatures, readGithubRepo } from './code-reader.js';
import { toneStyle } from '../promo/director.js';
import { LOOKS, type Look, type Tone } from '../promo/types.js';
import { loadCodeRead } from './code-store.js';
import { notifyAutomations } from './connectors.js';
import { refundCredits } from './credits.js';
import { appendCard, touchChat, updateCard } from './store.js';

/**
 * A video of a link, made from the real site: the server opens the page, photographs it, Gemini writes and speaks
 * the narration, and the promo engine (src/promo) films it. No video model is used.
 *
 * The click that starts it is charged once in the route (ledger kind "site_video", one row per card). This file
 * only does the work, reports progress on the card, and gives the credits back if no video comes out.
 */

export const CHARGE_KIND = 'site_video';
export const REFUND_KIND = 'site_video_refund';
const JOB_TIMEOUT_MS = 14 * 60_000;
/** A full promo (60 or 90 s) photographs more pages and renders two to three times the frames. */
const LONG_JOB_TIMEOUT_MS = 32 * 60_000;
/** A render that was lost to a restart is started again this many times before the card fails and is refunded. */
export const MAX_ATTEMPTS = 2;

export interface SiteVideoJob { userId: string; messageId: string; chatId: string; card: StoryboardCard }

/** A storyboard about a link is filmed from the real site. One that already has a production job is an older render. */
export function isSiteVideo(card: Pick<StoryboardCard, 'sourceUrl' | 'jobId'>): boolean {
  return Boolean(card.sourceUrl) && !card.jobId;
}

/** The engine films wide or tall. A square request gets the wide film, which crops well in a feed. */
export function ratioFor(format: VideoFormat): Ratio {
  return format === '9:16' ? '9:16' : '16:9';
}

/** The storyboard the person approved, as an outline for the writer. */
export function outlineOf(card: Pick<StoryboardCard, 'title' | 'scenes'>): string {
  const lines = card.scenes.map((scene, index) => {
    const parts = [`${index + 1}. ${scene.visual}`];
    if (scene.onScreen) parts.push(`on screen: "${scene.onScreen}"`);
    if (scene.voice) parts.push(`voice: "${scene.voice}"`);
    return parts.join(' | ');
  });
  return [`Title: ${card.title}`, ...lines].join('\n').slice(0, 1500);
}

type Stage = Parameters<NonNullable<PromoOptions['onProgress']>>[0];

/** Where the bar stands for a step of the engine, in the four stages the card already knows how to label. */
export function progressOf(stage: Stage, done: number, total: number): { stage: 'read' | 'plan' | 'render' | 'finish'; progress: number } {
  const share = total > 0 ? Math.min(1, Math.max(0, done / total)) : 0;
  switch (stage) {
    case 'capture': return { stage: 'read', progress: Math.round(6 + share * 14) };
    case 'write': return { stage: 'plan', progress: Math.round(22 + share * 8) };
    case 'voice': return { stage: 'plan', progress: Math.round(30 + share * 14) };
    case 'render': return { stage: 'render', progress: Math.round(46 + share * 46) };
    case 'sound': return { stage: 'finish', progress: Math.round(93 + share * 3) };
    default: return { stage: 'finish', progress: Math.round(96 + share * 3) };
  }
}

/** Raw 16-bit mono samples (what the voice model returns when it does not send a WAV) with a WAV header. */
export function pcmToWav(pcm: Buffer, sampleRate = 24000): Buffer {
  const header = Buffer.alloc(44);
  header.write('RIFF', 0); header.writeUInt32LE(36 + pcm.length, 4); header.write('WAVE', 8);
  header.write('fmt ', 12); header.writeUInt32LE(16, 16); header.writeUInt16LE(1, 20); header.writeUInt16LE(1, 22);
  header.writeUInt32LE(sampleRate, 24); header.writeUInt32LE(sampleRate * 2, 28); header.writeUInt16LE(2, 32); header.writeUInt16LE(16, 34);
  header.write('data', 36); header.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([header, pcm]);
}

let client: GoogleGenAI | null = null;
function ai(): GoogleGenAI {
  if (!process.env.GEMINI_API_KEY) throw new Error('GEMINI_API_KEY is not configured.');
  client ??= new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
  return client;
}

function within<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const limit = new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error(`${label}_TIMEOUT`)), ms); });
  promise.catch(() => undefined); // if the limit wins, the late failure of the work must not go unhandled
  return Promise.race([promise, limit]).finally(() => clearTimeout(timer));
}

const active = new Set<string>();
let line: Promise<void> = Promise.resolve();

export const jobKey = (messageId: string, cardId: string) => `${messageId}:${cardId}`;
export function siteVideoActive(key: string): boolean { return active.has(key); }

/**
 * Queue a render. Filming is processor work on this server, so jobs run one at a time and a second one waits its
 * turn (its card stays on "Reading the page"). Starting the same card twice does nothing.
 */
export function startSiteVideo(job: SiteVideoJob): void {
  const key = jobKey(job.messageId, job.card.id);
  if (active.has(key)) return;
  active.add(key);
  line = line.then(() => run(job)).catch((error) => { logger.error({ err: error, key }, 'site video job crashed'); }).finally(() => { active.delete(key); });
}

/** What this card was actually charged: 0 for a card that never was (an admin's). */
async function chargedCredits(ref: string): Promise<number> {
  const { rows } = await query<{ units: number }>('SELECT units FROM credit_ledger WHERE kind = $1 AND ref = $2 LIMIT 1', [CHARGE_KIND, ref]);
  return rows[0] ? Math.max(0, -Number(rows[0].units)) : 0;
}

/** Give back exactly what this card was charged, once. A card that was never charged gets nothing. */
export async function refundSiteVideo(userId: string, ref: string): Promise<void> {
  const charged = await chargedCredits(ref);
  if (charged > 0) await refundCredits(userId, charged, REFUND_KIND, ref, 'not made');
}

async function run(job: SiteVideoJob): Promise<void> {
  const { userId, messageId, chatId } = job;
  let card = job.card;
  const ref = jobKey(messageId, card.id);
  const workDir = path.join(os.tmpdir(), 'linklest-site-video', card.id.replace(/[^a-z0-9-]/gi, '').slice(0, 64) || 'job');
  const ratio = ratioFor(card.format);
  const textModel = modelFor('fast');
  const voiceModel = modelFor('tts');
  let costUsd = 0;
  let browser: Browser | null = null;

  // Card updates are written in order, and only when the bar actually moves.
  let saving: Promise<void> = Promise.resolve();
  const show = (next: Partial<StoryboardCard>) => {
    card = { ...card, ...next };
    const snapshot = card;
    saving = saving.then(() => updateCard(messageId, snapshot.id, snapshot)).catch(() => undefined);
  };
  let lastShown = 0;
  const onProgress: PromoOptions['onProgress'] = (stage, done, total) => {
    const next = progressOf(stage, done, total);
    if (next.progress <= (card.progress ?? 0) && next.stage === card.stage) return;
    if (next.stage === card.stage && Date.now() - lastShown < 3000) return;
    lastShown = Date.now();
    show({ stage: next.stage, progress: Math.max(card.progress ?? 0, next.progress) });
  };

  const write = async (prompt: string): Promise<string> => {
    const response = await within(ai().models.generateContent({
      model: textModel,
      contents: [{ role: 'user', parts: [{ text: prompt }] }],
      config: { temperature: 0.5, responseMimeType: 'application/json' },
    }), 75_000, 'SITE_VIDEO_SCRIPT');
    const usage = response.usageMetadata;
    costUsd += tokenCostUsd(textModel, usage?.promptTokenCount ?? Math.ceil(prompt.length / 4), usage?.candidatesTokenCount ?? 0, usage?.thoughtsTokenCount ?? 0);
    return response.text ?? '';
  };

  const speak = async (text: string, sceneId: string, tone?: Tone): Promise<string> => {
    // One retry: a single dropped voice request should not cost the person their video.
    // The narrator speaks in the tone the script was written in (calm, lively, friendly, premium, bold).
    const request = buildTtsRequest(text, undefined, voiceModel);
    const spoken = ((request.input as Array<{ content: Array<{ annotations: Array<{ style: string }> }> }>)[0]).content[0];
    spoken.annotations = [{ ...spoken.annotations[0], style: toneStyle(tone) }];
    const take = async () => interactionOutput(await runInteraction(request, { timeoutMs: 120_000, pollMs: 1_500 }), 'audio');
    const audio = await take().catch(() => null) ?? await take();
    if (!audio?.data) throw new Error('The voice model returned no audio.');
    const bytes = Buffer.from(audio.data, 'base64');
    const wav = bytes.subarray(0, 4).toString('ascii') === 'RIFF' ? bytes : pcmToWav(bytes);
    // 16-bit mono at 24 kHz is 48,000 bytes a second: close enough for the cost line whichever container came back.
    costUsd += (Math.max(0, wav.length - 44) / 48_000) * ttsCostPerSecondUsd(voiceModel) + tokenCostUsd(voiceModel, Math.ceil(text.length / 4), 0);
    const file = path.join(workDir, `tts_${sceneId.replace(/[^a-z0-9]/gi, '')}.wav`);
    await fs.writeFile(file, wav);
    return file;
  };

  try {
    await fs.mkdir(workDir, { recursive: true });
    browser = await chromium.launch({ headless: true, timeout: 30_000, args: ['--no-sandbox', '--disable-dev-shm-usage', '--disable-gpu', '--force-color-profile=srgb'] });
    show({ stage: 'read', progress: 5 });
    // The site's own code, when the person gave it: read for the features and pages a visitor's browser cannot
    // find (what sits behind a sign-in, for one). It only adds to the film: a failure here never stops the video.
    let knowledge: PromoOptions['knowledge'];
    try {
      const read = card.codeId ? await loadCodeRead(userId, card.codeId) : card.codeUrl ? await readGithubRepo(card.codeUrl) : null;
      if (read) {
        const map = parseFeatures(await write(featurePrompt(read)));
        const paths = Array.from(new Set([...map.features.flatMap((feature) => (feature.path ? [feature.path] : [])), ...read.paths])).slice(0, 12);
        knowledge = { summary: map.summary, features: map.features, paths };
        logger.info({ cardId: card.id, code: read.name, features: map.features.length, paths: paths.length }, 'site video: code read');
      }
    } catch (error) { logger.warn({ err: error, cardId: card.id }, 'site video: the code could not be read, the film is made from the site alone'); }
    const result = await within(makePromo({
      url: card.sourceUrl,
      workDir,
      browser,
      ratios: [ratio],
      seconds: card.seconds,
      language: card.language,
      brief: outlineOf(card),
      knowledge,
      look: (LOOKS as readonly string[]).includes(card.look ?? '') ? (card.look as Look) : undefined,
      seed: [...`${card.id}${card.attempts ?? 0}`].reduce((sum, char) => (sum * 31 + char.charCodeAt(0)) % 9973, 7),
      guard: validateUrl,
      write,
      speak: card.voice ? speak : undefined,
      // A storyboard that promises a voiceover is not delivered silent: it fails before rendering and is refunded.
      voiceRequired: card.voice,
      // One scene at a time: the same machine is serving the website while this runs.
      parallel: 1,
      onProgress,
    }), card.seconds > 30 ? LONG_JOB_TIMEOUT_MS : JOB_TIMEOUT_MS, 'SITE_VIDEO');
    const file = result.videos[ratio];
    if (!file) throw new Error('No video file was made.');
    const url = await saveImageFile(chatId, `site-video-${card.id.slice(0, 12)}-${Date.now()}.mp4`, await fs.readFile(file));
    await saving;
    const video: VideoCard = {
      id: `video-${card.id}`, type: 'video', jobId: card.id, url, downloadUrl: url, poster: '',
      format: ratio, seconds: Math.round(result.seconds), title: card.title,
    };
    // The video card first, then "ready": the page stops asking once the storyboard is ready, so it must already be there.
    await appendCard(messageId, video);
    card = { ...card, state: 'ready', progress: 100, stage: 'finish' };
    await updateCard(messageId, card.id, card);
    await touchChat(chatId);
    notifyAutomations(userId, { event: 'video.ready', title: card.title, url: `${publicSiteUrl()}${signPrivateAssetUrl(url, 7 * 24 * 3600)}`, chatUrl: `${publicSiteUrl()}/c/${chatId}` });
    await query(
      'INSERT INTO ai_usage (user_id, chat_id, message_id, action, model, cost_usd, credits_charged) VALUES ($1,$2,$3,$4,$5,$6,$7)',
      [userId, chatId, messageId, 'site_video', result.voiced ? `${textModel}+${voiceModel}` : textModel, costUsd, await chargedCredits(ref).catch(() => 0)],
    ).catch((error) => logger.warn({ error }, 'ai_usage insert failed'));
    logger.info({ messageId, cardId: card.id, seconds: result.seconds, voiced: result.voiced, costUsd, warnings: result.warnings }, 'site video ready');
  } catch (error) {
    logger.error({ err: error, messageId, cardId: card.id, url: card.sourceUrl }, 'site video failed');
    await saving;
    await refundSiteVideo(userId, ref).catch((refundError) => logger.error({ refundError, ref }, 'site video refund failed'));
    card = { ...card, state: 'failed', error: 'failed' };
    await updateCard(messageId, card.id, card).catch(() => undefined);
  } finally {
    await browser?.close().catch(() => undefined);
    await fs.rm(workDir, { recursive: true, force: true }).catch(() => undefined);
  }
}
