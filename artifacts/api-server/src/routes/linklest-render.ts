import { linkKind } from '../linklest/links.js';
import { refreshOwnerSettings } from '../linklest/settings.js';
import { Router, type Request } from 'express';
import { z } from 'zod';
import { requireAuth, signLocalJwt, tryAuth } from '../lib/auth.js';
import { AppError, sendError } from '../lib/errors.js';
import { logger } from '../lib/logger.js';
import { getAssetsByJob, getJob } from '../lib/queries.js';
import { readAssetBuffer } from '../linklest/assets.js';
import { UNITS_PER_INTERNAL, chargeCredits, getVisibleCredits, refundCredits } from '../linklest/credits.js';
import { normalizeMedia, normalizeStoryboard, videoPrice } from '../linklest/tools.js';
import { chatLinkImages, chatPhotos, claimDraftCard, findOwnedMessage, touchChat, updateCard, appendCard } from '../linklest/store.js';
import { readPage, PageReadError } from '../linklest/page-reader.js';
import { readPublicUrl } from '../lib/external-reference.js';
import { PLAN_IDS, PRODUCTS, TOPUP_IDS, checkoutTotalUsd, currentPlanOf, isUpgrade, type PlanId, type TopupId } from './paypal.js';
import type { MediaCard, StoryboardCard, VideoCard } from '../linklest/cards.js';
import { makeImage, makeVoice, type Reference } from '../linklest/media.js';
import { getPricing, siteVideoPrice } from '../linklest/pricing.js';
import { STARTER_CREDITS_DISPLAY } from '../lib/growth-offers.js';
import { signAssetTree, signPrivateAssetUrl } from '../lib/asset-access.js';
import { notifyAutomations } from '../linklest/connectors.js';
import { CHARGE_KIND, MAX_ATTEMPTS, isSiteVideo, jobKey, refundSiteVideo, siteVideoActive, startSiteVideo } from '../linklest/site-video.js';
import { publicSiteUrl } from '../lib/brand.js';
import { query as dbQuery } from '../lib/pool.js';

/**
 * Create a video from a storyboard card. The click comes from the page (never from the AI). The server then drives
 * the existing production pipeline through its own API — read the page (or use the chat's photos, or the idea
 * alone) → plan → render — with that pipeline's credit reservation, refunds on failure and partial-delivery
 * protection unchanged. The card's state lives in the chat message, so the chat shows progress after a refresh,
 * on another device, or after a server restart.
 */
const router = Router();

const NARRATION_LANGUAGES = new Set(['en', 'ar', 'fr', 'es', 'de', 'it', 'tr', 'hi', 'ur', 'pt', 'ru', 'zh', 'ja', 'ko']);
const active = new Set<string>();

interface Caller { userId: string; sessionVersion: number; ip: string }

function internalBase(): string {
  return `http://127.0.0.1:${process.env.PORT ?? '3001'}`;
}

async function call<T>(caller: Caller, method: 'GET' | 'POST', path: string, body?: unknown, form?: FormData): Promise<T> {
  const response = await fetch(`${internalBase()}${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${signLocalJwt(caller.userId, caller.sessionVersion)}`,
      'X-Forwarded-For': caller.ip,
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    },
    body: form ?? (body ? JSON.stringify(body) : undefined),
    signal: AbortSignal.timeout(120_000),
  });
  const payload = (await response.json().catch(() => ({}))) as Record<string, unknown>;
  if (!response.ok) throw new AppError(String(payload.error ?? 'Production step failed.'), response.status, String(payload.code ?? 'PRODUCTION_FAILED'));
  return payload as T;
}

/** The storyboard as the planner's creative brief: our scenes, in order, followed exactly. */
export function briefFor(card: StoryboardCard): string {
  const lines = card.scenes.map((scene, index) => {
    const parts = [`Scene ${index + 1} (${scene.seconds}s): ${scene.visual}`];
    if (scene.onScreen) parts.push(`On-screen text: "${scene.onScreen}"`);
    if (scene.voice) parts.push(`Voiceover: "${scene.voice}"`);
    return parts.join(' · ');
  });
  return [
    `Make "${card.title}" as a ${card.seconds}-second ${card.format} social video. Follow this storyboard in order:`,
    ...lines,
    card.voice ? `Voiceover language: ${card.language}.` : 'No voiceover.',
  ].join('\n').slice(0, 7900);
}

async function save(messageId: string, card: StoryboardCard) {
  await updateCard(messageId, card.id, card);
}

async function waitFor(caller: Caller, jobId: string, done: (job: Awaited<ReturnType<typeof getJob>>) => boolean, timeoutMs: number, onTick?: (job: NonNullable<Awaited<ReturnType<typeof getJob>>>) => Promise<void>) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    const job = await getJob(jobId);
    if (!job) throw new Error('Job disappeared.');
    if (job.status === 'failed' || job.status === 'cancelled') throw new AppError(job.error_message || 'Production stopped.', 409, 'PRODUCTION_FAILED');
    if (done(job)) return job;
    await onTick?.(job);
    await new Promise((resolve) => setTimeout(resolve, 3_000));
  }
  void caller;
  throw new Error('This step took too long.');
}

/** Drive one card from where it is to "rendering". Safe to call again after a restart: every step checks first. */
async function drive(caller: Caller, messageId: string, start: StoryboardCard, files: Array<{ name: string; type: string; url: string }>) {
  const key = `${messageId}:${start.id}`;
  if (active.has(key)) return;
  active.add(key);
  let card = start;
  try {
    const audioMode = card.voice ? 'voice_music' : 'native_audio';
    const mode = card.sourceUrl ? 'video' : 'custom';
    if (!card.jobId) {
      let jobId = '';
      if (card.sourceUrl) {
        const created = await call<{ jobId: string }>(caller, 'POST', '/api/capture', { url: card.sourceUrl, creativeBrief: briefFor(card) });
        jobId = created.jobId;
      } else {
        const form = new FormData();
        form.set('studioKind', 'idea');
        form.set('mode', 'custom');
        form.set('ideaPrompt', briefFor(card));
        form.set('audioMode', audioMode);
        form.set('durationSeconds', String(card.seconds));
        for (const file of files.filter((item) => item.type.startsWith('image/')).slice(0, 3)) {
          const buffer = await readAssetBuffer(file.url);
          if (buffer) form.append('images', new Blob([new Uint8Array(buffer)], { type: file.type }), file.name);
        }
        const created = await call<{ jobId: string }>(caller, 'POST', '/api/uploads', undefined, form);
        jobId = created.jobId;
      }
      card = { ...card, jobId, progress: 8, stage: 'read' };
      await save(messageId, card);
    }

    const jobId = card.jobId!;
    let job = await getJob(jobId);
    if (job && ['queued', 'capturing'].includes(job.status)) {
      job = await waitFor(caller, jobId, (current) => Boolean(current && !['queued', 'capturing'].includes(current.status)), 5 * 60_000, async (current) => {
        const next = Math.min(28, 8 + Math.round((current.progress ?? 0) / 2));
        if (next !== card.progress) { card = { ...card, progress: next, stage: 'read' }; await save(messageId, card); }
      });
    }

    const planned = (current: typeof job) => Boolean(current?.storyboard) && (current?.workflow_state as { stage?: string } | null)?.stage === 'ready_to_render';
    if (job && !planned(job) && !['rendering', 'done'].includes(job.status)) {
      if (job.status !== 'storyboarding') {
        card = { ...card, progress: 30, stage: 'plan' };
        await save(messageId, card);
        await call(caller, 'POST', `/api/jobs/${jobId}/storyboard`, {
          mode,
          vibeBrief: card.title.slice(0, 480) || 'Social video',
          durationSeconds: card.seconds,
          aspectRatio: card.format,
          outputQuality: '1080p',
          audioMode,
          creativeBrief: briefFor(card),
        });
      }
      job = await waitFor(caller, jobId, planned, 6 * 60_000, async () => {
        if ((card.progress ?? 0) < 44) { card = { ...card, progress: (card.progress ?? 30) + 2, stage: 'plan' }; await save(messageId, card); }
      });
    }

    if (job && job.status !== 'rendering' && job.status !== 'done') {
      card = { ...card, progress: 46, stage: 'render' };
      await save(messageId, card);
      await call(caller, 'POST', `/api/jobs/${jobId}/render`, {
        audioMode,
        narrationLanguage: NARRATION_LANGUAGES.has(card.language) ? card.language : 'auto',
      });
    }
  } catch (error) {
    logger.warn({ err: error, messageId, cardId: card.id }, 'linklest render could not start');
    card = { ...card, state: 'failed', error: error instanceof AppError && error.code === 'INSUFFICIENT_CREDITS' ? 'credits' : 'failed' };
    await save(messageId, card).catch(() => {});
  } finally {
    active.delete(key);
  }
}

/** Bring a rendering card up to date from its job (the source of truth), adding the video card when done. */
async function refresh(messageId: string, card: StoryboardCard): Promise<{ card: StoryboardCard; video?: VideoCard }> {
  if (card.state !== 'rendering' || !card.jobId) return { card };
  const job = await getJob(card.jobId);
  if (!job) return { card };
  if (job.status === 'failed' || job.status === 'cancelled') {
    const failed: StoryboardCard = { ...card, state: 'failed', progress: card.progress, error: 'failed' };
    await updateCard(messageId, card.id, failed);
    return { card: failed };
  }
  if (job.status === 'done') {
    const assets = await getAssetsByJob(job.id);
    const asset = [...assets].reverse().find((item) => item.type === 'video');
    const ready: StoryboardCard = { ...card, state: asset ? 'ready' : 'failed', progress: 100, stage: 'finish' };
    await updateCard(messageId, card.id, ready);
    if (!asset) return { card: ready };
    const video: VideoCard = {
      id: `video-${job.id}`,
      type: 'video',
      jobId: job.id,
      url: asset.storage_url,
      downloadUrl: asset.storage_url,
      poster: '',
      format: card.format,
      seconds: card.seconds,
      title: card.title,
    };
    const message = await import('../lib/pool.js').then(({ query }) => query<{ cards: Array<{ id: string }>; chat_id: string }>('SELECT cards, chat_id FROM chat_messages WHERE id = $1', [messageId]));
    const row = message.rows[0];
    if (row && !row.cards.some((existing) => existing.id === video.id)) {
      await appendCard(messageId, video);
      await touchChat(row.chat_id, { thumbnailUrl: `${asset.storage_url}` });
      // Connected automations (Zapier, Make, webhooks) get the finished video once.
      const owner = (job as { user_id?: string | null }).user_id;
      if (owner) notifyAutomations(owner, { event: 'video.ready', title: card.title, url: `${publicSiteUrl()}${signPrivateAssetUrl(asset.storage_url, 7 * 24 * 3600)}`, chatUrl: `${publicSiteUrl()}/c/${row.chat_id}` });
    }
    return { card: ready, video };
  }
  const stage = job.status === 'rendering' ? 'render' : job.status === 'storyboarding' ? 'plan' : 'read';
  const progress = job.status === 'rendering' ? Math.max(card.progress ?? 46, Math.min(99, 46 + Math.round((job.progress ?? 0) * 0.53))) : card.progress;
  const next: StoryboardCard = { ...card, progress, stage };
  if (next.progress !== card.progress || next.stage !== card.stage) await updateCard(messageId, card.id, next);
  return { card: next };
}

const RenderBody = z.object({
  messageId: z.string().uuid(),
  cardId: z.string().min(1).max(80),
  card: z.object({ scenes: z.array(z.object({ visual: z.string().max(400) }).passthrough()).max(8).optional() }).passthrough().optional(),
});

function callerOf(req: Request): Caller {
  return { userId: req.user!.id, sessionVersion: req.user!.sessionVersion, ip: req.ip ?? req.socket.remoteAddress ?? '127.0.0.1' };
}

router.post('/chat/render', requireAuth, async (req, res) => {
  try {
    await refreshOwnerSettings(); // the video model chosen in /admin applies to this render
    const body = RenderBody.parse(req.body);
    const owner = { userId: req.user!.id, guestId: null };
    const message = await findOwnedMessage(owner, body.messageId);
    const stored = (message?.cards ?? []).find((card) => (card as { id?: string }).id === body.cardId) as StoryboardCard | undefined;
    if (!message || !stored || stored.type !== 'storyboard') throw new AppError('This storyboard is not available.', 404, 'NOT_FOUND');
    if (stored.state !== 'draft') {
      res.json({ card: stored, credits: await getVisibleCredits(req.user!.id) });
      return;
    }
    // Only the scene descriptions may be edited from the page; price, length and format stay server-owned.
    const edited = body.card?.scenes?.length === stored.scenes.length
      ? stored.scenes.map((scene, index) => ({ ...scene, visual: String(body.card!.scenes![index].visual ?? scene.visual).trim().slice(0, 300) || scene.visual }))
      : stored.scenes;
    const card: StoryboardCard = { ...normalizeStoryboard({ ...stored, scenes: edited }, stored.id), state: 'rendering', progress: 3, stage: 'read' };
    // A video about a link is filmed from the real site at one fixed price; a video with no link is generated.
    const filmed = isSiteVideo(card);
    card.credits = filmed ? siteVideoPrice(await getPricing(), card.seconds) : videoPrice(card.seconds, card.voice);
    const credits = await getVisibleCredits(req.user!.id);
    if (!req.user!.isAdmin && credits < card.credits) throw new AppError('Not enough credits.', 402, 'INSUFFICIENT_CREDITS');
    if (!(await claimDraftCard(message.id, card.id, card))) {
      // Someone (another tab, a double tap) already started it: show that one, start nothing new.
      const again = await findOwnedMessage(owner, message.id);
      res.json({ card: (again?.cards ?? []).find((item) => (item as { id?: string }).id === card.id) ?? stored, credits });
      return;
    }

    if (filmed) {
      // Charged here, once per card (the ledger refuses a second row), and given back by the job if no video comes out.
      if (!req.user!.isAdmin) {
        const paid = await chargeCredits(req.user!.id, card.credits, CHARGE_KIND, jobKey(message.id, card.id), card.sourceUrl.slice(0, 120));
        if (!paid.ok) {
          await updateCard(message.id, card.id, stored);
          throw new AppError('Not enough credits.', 402, 'INSUFFICIENT_CREDITS');
        }
      }
      startSiteVideo({ userId: req.user!.id, messageId: message.id, chatId: message.chat_id, card });
      res.json({ card, credits: await getVisibleCredits(req.user!.id) });
      return;
    }

    // Photos attached earlier in this chat become the references for a video without a link.
    const { query } = await import('../lib/pool.js');
    const attached = await query<{ attachments: Array<{ name: string; type: string; url: string }> }>(
      "SELECT attachments FROM chat_messages WHERE chat_id = $1 AND role = 'user' AND jsonb_array_length(attachments) > 0 ORDER BY created_at DESC LIMIT 3",
      [message.chat_id],
    );
    const files = attached.rows.flatMap((row) => row.attachments ?? []);
    setImmediate(() => void drive(callerOf(req), message.id, card, files));
    res.json({ card, credits });
  } catch (error) {
    sendError(res, error);
  }
});

// ---------------------------------------------------------------------------------------------------------------
// Images, room redesigns and voiceovers: made when the person presses Create on a media card. Charged first (once,
// ledger-unique per card), refunded automatically if nothing is made.

const MediaBody = z.object({
  messageId: z.string().uuid(),
  cardId: z.string().min(1).max(80),
  card: z.object({ prompt: z.string().max(1000).optional(), style: z.string().max(80).optional() }).optional(),
});

function photoMime(buffer: Buffer): Reference['mimeType'] | null {
  const head = buffer.subarray(0, 12);
  if (head[0] === 0xff && head[1] === 0xd8) return 'image/jpeg';
  if (head.subarray(0, 4).toString('hex') === '89504e47') return 'image/png';
  if (head.subarray(0, 4).toString('ascii') === 'RIFF' && head.subarray(8, 12).toString('ascii') === 'WEBP') return 'image/webp';
  return null;
}

router.post('/chat/media', requireAuth, async (req, res) => {
  try {
    await refreshOwnerSettings();
    const body = MediaBody.parse(req.body);
    const userId = req.user!.id;
    const message = await findOwnedMessage({ userId, guestId: null }, body.messageId);
    const stored = (message?.cards ?? []).find((card) => (card as { id?: string }).id === body.cardId) as MediaCard | undefined;
    if (!message || !stored || stored.type !== 'media') throw new AppError('This card is not available.', 404, 'NOT_FOUND');
    if (stored.state !== 'draft') { res.json(signAssetTree({ card: stored, credits: await getVisibleCredits(userId) })); return; }

    // Only the words and the style may be edited from the page; kind, format and price stay server-owned.
    const pricing = await getPricing();
    const edited = normalizeMedia(stored.kind, {
      ...stored,
      prompt: body.card?.prompt ?? stored.prompt,
      script: body.card?.prompt ?? stored.prompt,
      style: body.card?.style ?? stored.style,
    }, pricing, stored.id);
    // Charged at today's price (a draft made before a price change is never charged the old amount).
    const card: MediaCard = { ...edited, prompt: edited.prompt || stored.prompt, credits: edited.credits, state: 'making' };
    if (!(await claimDraftCard(message.id, card.id, card))) {
      const again = await findOwnedMessage({ userId, guestId: null }, message.id);
      res.json(signAssetTree({ card: (again?.cards ?? []).find((item) => (item as { id?: string }).id === card.id) ?? stored, credits: await getVisibleCredits(userId) }));
      return;
    }
    const ref = `${message.id}:${card.id}`;
    const paid = await chargeCredits(userId, card.credits, 'media', ref, card.kind);
    if (!paid.ok) {
      await updateCard(message.id, card.id, stored);
      throw new AppError('Not enough credits.', 402, 'INSUFFICIENT_CREDITS');
    }

    try {
      const references: Reference[] = [];
      let before = '';
      if (card.kind !== 'voice') {
        for (const photo of await chatPhotos(message.chat_id, card.kind === 'room' ? 1 : 3)) {
          const buffer = await readAssetBuffer(photo.url);
          const mimeType = buffer ? photoMime(buffer) : null;
          if (buffer && mimeType) { references.push({ data: buffer, mimeType }); before ||= photo.url; }
        }
        // No photo attached: an image about a product uses the pictures of the page read in this chat (SSRF-checked).
        // A place read from a map link gives the chat its street photos: a new front is drawn over the first one.
        if ((card.kind === 'image' || card.kind === 'room') && !references.length) {
          for (const url of await chatLinkImages(message.chat_id, card.kind === 'room' ? 1 : 2)) {
            const own = url.startsWith('/api/assets/');
            if (card.kind === 'room' && !own) continue;
            const data = own ? await readAssetBuffer(url) : (await readPublicUrl(url, 8 * 1024 * 1024, /^image\/(jpeg|png|webp)/, { kind: 'image' }).catch(() => null))?.buffer ?? null;
            const mimeType = data ? photoMime(data) : null;
            if (data && mimeType) { references.push({ data, mimeType }); if (own) before ||= url; }
          }
        }
        if (card.kind === 'room' && !references.length) throw new AppError('A photo of the room is needed.', 400, 'PHOTO_NEEDED');
      }
      const made = card.kind === 'voice' ? await makeVoice(message.chat_id, card) : await makeImage(message.chat_id, card, references);
      // A room redesign keeps the person's own photo beside the result, so the card can show the change itself.
      const outputs = card.kind === 'room' && before ? made.outputs.map((item) => ({ ...item, before })) : made.outputs;
      const ready: MediaCard = { ...card, state: 'ready', outputs };
      await updateCard(message.id, card.id, ready);
      const output = made.outputs[0]?.url;
      if (output) notifyAutomations(userId, { event: card.kind === 'voice' ? 'voice.ready' : 'image.ready', title: card.title, url: `${publicSiteUrl()}${signPrivateAssetUrl(output, 7 * 24 * 3600)}`, chatUrl: `${publicSiteUrl()}/c/${message.chat_id}` });
      await touchChat(message.chat_id);
      await dbQuery(
        'INSERT INTO ai_usage (user_id, chat_id, message_id, action, model, cost_usd, credits_charged) VALUES ($1,$2,$3,$4,$5,$6,$7)',
        [userId, message.chat_id, message.id, card.kind, made.model, made.costUsd, card.credits],
      ).catch((error) => logger.warn({ error }, 'ai_usage insert failed'));
      res.json(signAssetTree({ card: ready, credits: await getVisibleCredits(userId) }));
    } catch (error) {
      logger.error({ err: error, messageId: message.id, kind: card.kind }, 'media generation failed');
      await refundCredits(userId, card.credits, 'media_refund', ref, 'not made').catch((refundError) => logger.error({ refundError }, 'media refund failed'));
      const failed: MediaCard = { ...card, state: 'failed', error: error instanceof AppError && error.code === 'PHOTO_NEEDED' ? 'photo' : 'failed' };
      await updateCard(message.id, card.id, failed);
      res.json({ card: failed, credits: await getVisibleCredits(userId) });
    }
  } catch (error) {
    sendError(res, error);
  }
});

/**
 * Where a filmed video stands. The job writes the card itself, so this only reads it — except after a restart: a
 * card still "rendering" with no job behind it is started again (it was charged once and is not charged again), and
 * after the second lost run it fails and the credits go back. `wasActive` is read before the card so a job that
 * finishes in between is never mistaken for a lost one.
 */
async function siteVideoStatus(owner: { userId: string; guestId: null }, messageId: string, cardId: string, wasActive: boolean): Promise<{ card: StoryboardCard; video?: VideoCard }> {
  const message = await findOwnedMessage(owner, messageId);
  const cards = (message?.cards ?? []) as Array<{ id?: string }>;
  let card = cards.find((item) => item.id === cardId) as StoryboardCard | undefined;
  if (!message || !card) throw new AppError('Not found.', 404, 'NOT_FOUND');
  if (card.state === 'rendering' && !wasActive) {
    const attempts = (card.attempts ?? 1) + 1;
    if (attempts > MAX_ATTEMPTS) {
      await refundSiteVideo(owner.userId, jobKey(messageId, cardId)).catch((error) => logger.error({ err: error, messageId, cardId }, 'site video refund failed'));
      card = { ...card, state: 'failed', error: 'failed' };
      await updateCard(messageId, cardId, card);
    } else {
      card = { ...card, attempts, progress: 3, stage: 'read' };
      await updateCard(messageId, cardId, card);
      startSiteVideo({ userId: owner.userId, messageId, chatId: message.chat_id, card });
    }
  }
  const video = card.state === 'ready' ? cards.find((item) => item.id === `video-${cardId}`) as VideoCard | undefined : undefined;
  return { card, video };
}

router.get('/chat/render/:messageId/:cardId', requireAuth, async (req, res) => {
  try {
    const owner = { userId: req.user!.id, guestId: null };
    const message = await findOwnedMessage(owner, String(req.params.messageId));
    const card = (message?.cards ?? []).find((item) => (item as { id?: string }).id === req.params.cardId) as StoryboardCard | undefined;
    if (!message || !card || card.type !== 'storyboard') throw new AppError('Not found.', 404, 'NOT_FOUND');
    if (isSiteVideo(card)) {
      res.json(signAssetTree(await siteVideoStatus(owner, message.id, card.id, siteVideoActive(jobKey(message.id, card.id)))));
      return;
    }
    // After a restart a card can be waiting on a step nobody is driving: pick it up again.
    if (card.state === 'rendering' && !active.has(`${message.id}:${card.id}`)) {
      const job = card.jobId ? await getJob(card.jobId) : null;
      if (!job || ['captured', 'storyboarding'].includes(job.status)) setImmediate(() => void drive(callerOf(req), message.id, card, []));
    }
    const { card: current, video } = await refresh(message.id, card);
    res.json(signAssetTree({ card: current, video }));
  } catch (error) {
    sendError(res, error);
  }
});

// ---------------------------------------------------------------------------------------------------------------
// The catalog: three monthly plans and three top-ups, in visible credits, with the prices PayPal will charge.

export interface CatalogPlan {
  id: PlanId;
  name: string;
  tagline: string;
  /** What the customer pays each month, payment fee included. */
  price: number;
  credits: number;
  popular: boolean;
  /** How many times the credits of a free account (the starter credits): "10× more usage than Free". */
  usageVsFree: number;
  /** This account is on it now. */
  current: boolean;
  /** It can be chosen now: no plan yet, or a bigger plan than the current one. */
  available: boolean;
  points: string[];
}

export interface CatalogTopup { id: TopupId; price: number; credits: number }

const PLAN_COPY: Record<PlanId, { tagline: string; points: string[] }> = {
  lk_plus: { tagline: 'For trying ideas every week', points: ['Videos, images and voiceovers', 'LinkFast and LinkPro AI', 'Projects for each brand', 'Credits renew every month'] },
  lk_pro: { tagline: 'For brands that post often', points: ['Everything in Plus', '2.8× the credits of Plus', 'Lower price per credit', 'Extra credits when you run out'] },
  lk_max: { tagline: 'For agencies and teams', points: ['Everything in Pro', '6× the credits of Plus', 'Lowest price per credit', 'Extra credits when you run out'] },
};

/** The plans and top-ups for this account, straight from the products PayPal charges and grants. */
export function catalog(current: { plan: string; autoRenew: boolean; periodEnd: Date | null } | null) {
  const visible = (internal: number) => internal * UNITS_PER_INTERNAL;
  const renewing = current && current.autoRenew ? current.plan : null;
  const plans: CatalogPlan[] = PLAN_IDS.map((id) => ({
    id,
    name: PRODUCTS[id].name,
    tagline: PLAN_COPY[id].tagline,
    price: checkoutTotalUsd(PRODUCTS[id].amountUsd),
    credits: visible(PRODUCTS[id].credits),
    popular: id === 'lk_pro',
    usageVsFree: Math.round(visible(PRODUCTS[id].credits) / Math.max(1, STARTER_CREDITS_DISPLAY)),
    current: current?.plan === id,
    available: !renewing || (renewing !== id && isUpgrade(renewing, id)),
    points: PLAN_COPY[id].points,
  }));
  const topups: CatalogTopup[] = TOPUP_IDS.map((id) => ({
    id,
    price: checkoutTotalUsd(PRODUCTS[id].amountUsd),
    credits: visible(PRODUCTS[id].credits),
  }));
  const currentProduct = current ? (PRODUCTS as Record<string, { name: string; amountUsd: number; credits: number; mode: string }>)[current.plan] : null;
  return {
    plans,
    topups,
    /** On a plan now. Extra credits can be bought either way; the page leads with them for members and with plans for everyone else. */
    member: Boolean(current),
    currentPlan: current && currentProduct ? {
      id: current.plan,
      name: (PLAN_IDS as readonly string[]).includes(current.plan) ? currentProduct.name : current.plan === 'agency' ? 'Agency' : 'Pro',
      price: checkoutTotalUsd(currentProduct.amountUsd),
      credits: visible(currentProduct.credits),
      autoRenew: current.autoRenew,
      periodEnd: current.periodEnd,
      legacy: !(PLAN_IDS as readonly string[]).includes(current.plan),
    } : null,
  };
}

router.get('/plans', tryAuth, async (req, res) => {
  try {
    res.setHeader('Cache-Control', 'private, no-store');
    const current = req.user ? await currentPlanOf(req.user.id) : null;
    res.json(catalog(current));
  } catch (error) {
    sendError(res, error);
  }
});

// ---------------------------------------------------------------------------------------------------------------
// Link chip in the composer: the page title and picture, read without any AI (and without spending anything).

const previews = new Map<string, number[]>();
router.get('/link-preview', async (req, res) => {
  try {
    const url = typeof req.query.url === 'string' ? req.query.url.slice(0, 2000) : '';
    if (!url) throw new AppError('Missing link.', 400, 'BAD_REQUEST');
    const ip = req.ip ?? 'unknown';
    const now = Date.now();
    const recent = (previews.get(ip) ?? []).filter((at) => now - at < 60_000);
    if (recent.length >= 20) throw new AppError('Too many links.', 429, 'RATE_LIMITED');
    previews.set(ip, [...recent, now]);
    if (previews.size > 5000) previews.clear();
    const read = await readPage(url);
    res.json({ host: read.host, title: read.title, image: read.images[0] ?? '', kind: linkKind(read.url, { kind: read.kind, price: read.price }) });
  } catch (error) {
    if (error instanceof PageReadError) { res.status(422).json({ error: error.message, code: error.code }); return; }
    sendError(res, error);
  }
});

export default router;
