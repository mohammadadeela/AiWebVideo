import { Router, type Response } from 'express';
import { GoogleGenAI } from '@google/genai';
import { tryAuth } from '../lib/auth.js';
import { AppError, sendError } from '../lib/errors.js';
import { logger } from '../lib/logger.js';
import { firstLinkIn, pageFactsBlock, quickPageFacts, readingStep } from '../lib/page-facts.js';
import { customerCreditPayload } from '../lib/customer-credits.js';
import { recordFunnelEvent, visitorId } from '../lib/funnel.js';
import { chargeChatMessage, checkChatAllowance } from '../lib/chat-billing.js';
import { OFFER } from '../lib/offer-config.js';
import { GEMINI_COST_CATALOG } from '../lib/costs.js';

/**
 * Server-sent events for one assistant turn: product-level status lines while the server works ("Reading
 * mystore.com…", "Read mystore.com: Air Runner · $129"), then the finished turn. Never the model's raw reasoning.
 * Events: status_step {text, done}, turn {AssistantTurn}, error {error, code}, done {}.
 */
function openTurnStream(res: Response) {
  res.status(200);
  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-store, no-transform');
  res.setHeader('X-Accel-Buffering', 'no'); // Nginx: pass each event through immediately
  res.removeHeader('Pragma');
  res.flushHeaders?.();
  return (event: 'status_step' | 'turn' | 'error' | 'done', data: unknown) => {
    if (res.writableEnded) return;
    res.write(`event: ${event}\ndata: ${JSON.stringify(customerCreditPayload(data))}\n\n`);
  };
}

const hostLabel = (url: string) => { try { return new URL(url).hostname.replace(/^www\./i, ''); } catch { return ''; } };
import { storyboardModelName } from '../lib/gemini.js';
import {
  ASSISTANT_SCHEMA,
  ASSISTANT_SYSTEM,
  contextBlock,
  createTurnLimiter,
  normalizeAssistantTurn,
  sanitizeContext,
  sanitizeMessages,
} from '../lib/assistant.js';

import { BRAND } from '../lib/brand.js';
const router = Router();

// The assistant costs the site a little on every turn, so it is limited per account (or per address for visitors).
const TEN_MINUTES = 10 * 60 * 1000;
const allowVisitor = createTurnLimiter(10, TEN_MINUTES);
// Visitors get a short taste, then are asked to create a free account (talking is metered per account).
const allowVisitorDaily = createTurnLimiter(OFFER.visitorChatMessagesPerDay, 24 * 60 * 60 * 1000);
const allowAccount = createTurnLimiter(40, TEN_MINUTES);
const TURN_TIMEOUT_MS = 15_000;

let client: GoogleGenAI | null = null;
function assistantClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) throw new AppError('The assistant is not available right now.', 503, 'ASSISTANT_UNAVAILABLE');
  client ??= new GoogleGenAI({ apiKey });
  return client;
}

function assistantModel(): string {
  return process.env.GEMINI_ASSISTANT_MODEL?.trim() || storyboardModelName();
}

/** Whether the page should talk to the assistant at all (it falls back to starting directly when this is off). */
router.get('/status', (_req, res) => {
  res.json({ enabled: process.env.ASSISTANT_ENABLED !== 'false' && Boolean(process.env.GEMINI_API_KEY) });
});

router.post('/chat', tryAuth, async (req, res) => {
  let emit: ReturnType<typeof openTurnStream> | null = null;
  try {
    if (process.env.ASSISTANT_ENABLED === 'false') throw new AppError('The assistant is not available right now.', 503, 'ASSISTANT_UNAVAILABLE');

    const address = req.ip ?? req.socket.remoteAddress ?? 'unknown';
    const allowed = req.user
      ? allowAccount(`user:${req.user.id}`)
      : allowVisitor(`ip:${address}`) && allowVisitorDaily(`ip:${address}`);
    if (!allowed) {
      if (!req.user) throw new AppError(`Create a free account to keep talking to ${BRAND.name}. It takes a few seconds.`, 401, 'ASSISTANT_SIGNUP_REQUIRED');
      throw new AppError('You are sending messages very quickly. Give it a minute and try again.', 429, 'ASSISTANT_RATE_LIMITED');
    }
    // Messages beyond the free daily allowance use credits: check before spending anything on the model.
    if (req.user) {
      const allowance = await checkChatAllowance(req.user.id);
      if (!allowance.allowed) {
        throw new AppError('You have used today\'s free messages and your balance is empty. Add credits to keep talking.', 402, 'ASSISTANT_NO_CREDITS');
      }
    }

    const messages = sanitizeMessages((req.body as { messages?: unknown } | undefined)?.messages);
    if (!messages.length) throw new AppError('Write a message first.', 400, 'ASSISTANT_EMPTY');
    const context = sanitizeContext((req.body as { context?: unknown } | undefined)?.context, Boolean(req.user));

    // Read the link before answering, so the reply names what is really on the page. Map links are places, not pages.
    const newest = messages[messages.length - 1]?.text ?? '';
    const link = context.feature === 'architecture' ? '' : (context.link || firstLinkIn(newest));
    const readable = link && !/(?:^|\.)(?:google\.[a-z.]+\/maps|maps\.app\.goo\.gl|goo\.gl\/maps|openstreetmap\.org|maps\.apple\.com)/i.test(link.replace(/^https?:\/\//, ''));
    // Everything above can still answer with an ordinary error status; from here on a streaming page gets live lines.
    if (req.query.stream === '1' || (req.get('accept') ?? '').includes('text/event-stream')) emit = openTurnStream(res);
    if (readable) emit?.('status_step', { text: `Reading ${hostLabel(link)}…`, done: false });
    const facts = readable ? await quickPageFacts(link) : null;
    if (readable) emit?.('status_step', { text: readingStep(facts, link), done: true });
    emit?.('status_step', { text: 'Working out the plan…', done: false });
    const factsText = pageFactsBlock(facts);

    const contents = messages.map((message, index) => ({
      role: message.role === 'assistant' ? 'model' : 'user',
      // The page state (and what was read from the link) rides along with the newest message only.
      parts: [{ text: index === messages.length - 1 ? `${contextBlock(context)}${factsText ? `\n\n${factsText}` : ''}\n\nMESSAGE\n${message.text}` : message.text }],
    }));

    const model = assistantModel();
    const ai = assistantClient();
    const response = await ai.models.generateContent({
      model,
      contents,
      config: {
        systemInstruction: ASSISTANT_SYSTEM,
        responseMimeType: 'application/json',
        responseSchema: ASSISTANT_SCHEMA as Parameters<typeof ai.models.generateContent>[0]['config'] extends { responseSchema?: infer T } ? T : never,
        temperature: 0.4,
        // Room for the model's own reasoning as well as the short JSON answer.
        maxOutputTokens: 4096,
        abortSignal: AbortSignal.timeout(TURN_TIMEOUT_MS),
      },
    });

    let parsed: unknown = null;
    try {
      parsed = JSON.parse(response.text ?? '');
    } catch {
      throw new AppError('The assistant could not answer just now.', 502, 'ASSISTANT_BAD_ANSWER');
    }
    const turn = normalizeAssistantTurn(parsed, context);
    // The first "thinking" line is written by the server from what it really did, never by the model.
    // A bare word that only looks like a domain ("notes.txt") is not worth a "could not read" line.
    const explicit = Boolean(context.link) || /\bhttps?:\/\//i.test(newest);
    const step = readable && (facts || explicit) ? readingStep(facts, link) : '';
    if (step) turn.thinking = [step, ...turn.thinking.filter((line) => line !== step)].slice(0, 4);
    turn.page = facts ? { host: facts.host, title: facts.title, price: facts.price, photos: facts.photos } : null;
    void recordFunnelEvent('assistant_answered', visitorId(address, req.get('user-agent') ?? ''), req.user?.id ?? null, null);
    // Every turn has a known cost and a log line.
    const usage = response.usageMetadata;
    const inputTokens = Number(usage?.promptTokenCount ?? 0);
    const outputTokens = Number(usage?.candidatesTokenCount ?? 0) + Number((usage as { thoughtsTokenCount?: number } | undefined)?.thoughtsTokenCount ?? 0);
    logger.info({
      model, user: req.user?.id ?? null, inputTokens, outputTokens,
      costUsd: Number((inputTokens * GEMINI_COST_CATALOG.text.inputToken + outputTokens * GEMINI_COST_CATALOG.text.outputToken).toFixed(6)),
    }, '[assistant] turn');
    // Charged only after the answer exists: a failed turn never costs the person anything.
    if (req.user) {
      const charge = await chargeChatMessage(req.user.id).catch((error) => {
        logger.warn({ err: (error as Error)?.message }, '[assistant] chat charge failed');
        return null;
      });
      if (charge) turn.chat = charge;
    }
    if (emit) {
      emit('turn', turn);
      emit('done', {});
      res.end();
      return;
    }
    res.json(turn);
  } catch (error) {
    if (!(error instanceof AppError)) logger.warn({ err: (error as Error)?.message }, '[assistant] turn failed');
    // Whatever went wrong upstream, the page gets one stable answer and quietly starts the request the direct way.
    const failure = error instanceof AppError ? error : new AppError('The assistant could not answer just now.', 503, 'ASSISTANT_UNAVAILABLE');
    if (emit) {
      emit('error', { error: failure.message, code: failure.code });
      res.end();
      return;
    }
    sendError(res, failure);
  }
});

export default router;
