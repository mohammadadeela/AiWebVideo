import { signAssetTree } from '../lib/asset-access.js';
import { Router, type Request, type Response } from 'express';
import { connectionOf } from './linklest-connectors.js';
import { unseal } from '../linklest/connectors.js';
import { readGithubRepo, readZip } from '../linklest/code-reader.js';
import { saveCodeRead } from '../linklest/code-store.js';
import { randomInt, randomUUID } from 'node:crypto';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { OWNER_EMAILS, setSessionCookie, tryAuth, requireAuth } from '../lib/auth.js';
import { noteAiFailure, noteAiSuccess } from '../lib/ai-health.js';
import { AppError, sendError } from '../lib/errors.js';
import { logger } from '../lib/logger.js';
import { query } from '../lib/pool.js';
import { ownedProject, projectNote } from './linklest-projects.js';
import { saveImageFile } from '../lib/capture.js';
import { getOperationsSettings } from '../lib/provider-config.js';
import { createLocalUser, getUserByLocalAuth, recordUserSignIn } from '../lib/queries.js';
import { sendAiBillingAlertEmail, sendVerificationCodeEmail, sendWelcomeEmail } from '../lib/mailer.js';
import { STARTER_CREDITS_DISPLAY } from '../lib/growth-offers.js';
import { settleGrowthCredits } from './growth.js';
import { BRAND, publicSiteUrl } from '../lib/brand.js';
import { UNITS_PER_INTERNAL, chargeCredits, getVisibleCredits, refundCredits } from '../linklest/credits.js';
import { PLAN_IDS, PRODUCTS, currentPlanOf } from './paypal.js';
import { getPricing, messagePrice, turnBudgetUsd, type ChatMode, SITE_VIDEO_SECONDS, siteVideoPrice } from '../linklest/pricing.js';
import { accountKey, addressKey, countUsage, ensureGuest, GUEST_FULL_MESSAGES, guestSpendToday, readGuest, usageToday } from '../linklest/guest.js';
import { linkVisitor, noteVisitorCards, noteVisitorMessage } from '../lib/acquisition.js';
import { nameChat, runAgentTurn, titleAndSuggestions, AgentError, type Content, type Part } from '../linklest/agent.js';
import {
  claimGuestChats, createChat, deleteChat, finishMessage, getChat, getSharedChat, insertMessage, listChats, listMessages,
  chatLinkImages, chatPhotos, publicMessage, replaceLastUserMessage, setChatTitle, setFeedback, shareChat, touchChat, updateChat, updateUserMessageHistory, type Owner, type MessageRow,
} from '../linklest/store.js';
import type { ChatCard } from '../linklest/cards.js';
import { videoPrice } from '../linklest/tools.js';
import { planStart } from '../linklest/start.js';
import { accountNote, accountView, addMemory, clearMemories, listMemories, memoryEnabled, removeMemory, saidByUser, setMemoryEnabled } from '../linklest/memory.js';
import renderRouter from './linklest-render.js';
import { compactHistory } from '../linklest/history.js';
import { refreshOwnerSettings } from '../linklest/settings.js';
import { claimReferral, ensureReferralCode, firstPurchaseBonusFor, referralSummary, settleFirstPurchaseBonus, settleReferralRewards } from '../linklest/offers.js';

/**
 * The Linklest API: one conversation endpoint that streams a turn (POST /api/chat), the chat history, the account
 * state the page needs (GET /api/me) and passwordless sign-in by email code. Mounted before the legacy JSON wrapper
 * so credit numbers are never rescaled here.
 */
const router = Router();
router.use(renderRouter);

// ---------------------------------------------------------------------------------------------------------------
// Small in-memory burst limiter (per account or address). Daily allowances live in the database.
const bursts = new Map<string, number[]>();
function allowBurst(key: string, limit: number, windowMs: number): boolean {
  const now = Date.now();
  const recent = (bursts.get(key) ?? []).filter((at) => now - at < windowMs);
  if (recent.length >= limit) { bursts.set(key, recent); return false; }
  recent.push(now);
  bursts.set(key, recent);
  if (bursts.size > 5000) for (const [k, v] of bursts) if (!v.some((at) => now - at < windowMs)) bursts.delete(k);
  return true;
}

function clientIp(req: Request): string {
  return req.ip ?? req.socket.remoteAddress ?? 'unknown';
}

function ownerOf(req: Request, res: Response): Owner {
  if (req.user) return { userId: req.user.id, guestId: null };
  return { userId: null, guestId: ensureGuest(req, res) };
}

// ---------------------------------------------------------------------------------------------------------------
// GET /api/me — who is here, how many credits, what things cost, the free allowance left.

router.get('/me', tryAuth, async (req, res) => {
  try {
    res.setHeader('Cache-Control', 'private, no-store');
    const pricing = await getPricing();
    const prices = {
      fast: pricing.chatFast,
      pro: pricing.chatPro,
      image: pricing.image,
      voice: pricing.voice,
      linkRead: pricing.linkRead,
      freeDaily: pricing.freeDailyMessages,
      siteBuild: pricing.siteBuild,
      siteEdit: pricing.siteEdit,
      video: { 8: videoPrice(8, true), 15: videoPrice(15, true), 30: videoPrice(30, true) },
      // A video of a link is filmed from the real page: one price up to 30 seconds, more for a full promo.
      linkVideo: pricing.siteVideo,
      linkVideoBy: Object.fromEntries(SITE_VIDEO_SECONDS.map((seconds) => [seconds, siteVideoPrice(pricing, seconds)])),
    };
    if (req.user) {
      setSessionCookie(res, req.user.id, req.user.sessionVersion);
      await settleGrowthCredits(req.user.id).catch((error) => logger.warn({ error }, 'starter credits not settled'));
      await settleFirstPurchaseBonus(req.user.id).catch((error) => logger.warn({ error }, 'first purchase bonus not settled'));
      await settleReferralRewards(req.user.id).catch((error) => logger.warn({ error }, 'invite rewards not settled'));
      const guestId = readGuest(req);
      if (guestId) await claimGuestChats(guestId, req.user.id).catch(() => 0);
      linkVisitor(req, { userId: req.user.id });
      const [credits, usage, bonus, plan] = await Promise.all([getVisibleCredits(req.user.id), usageToday([accountKey(req.user.id)]), firstPurchaseBonusFor(req.user.id), currentPlanOf(req.user.id)]);
      const planProduct = plan ? (PRODUCTS as Record<string, { name: string; credits: number }>)[plan.plan] : null;
      res.json({
        user: { id: req.user.id, email: req.user.email, plan: req.user.plan, isAdmin: req.user.isAdmin },
        credits,
        freeMessagesLeft: Math.max(0, pricing.freeDailyMessages - usage.messages),
        starterCredits: STARTER_CREDITS_DISPLAY,
        firstPurchaseBonus: bonus,
        referralReward: pricing.referralReward,
        // The plan this account is on now (renewing, or cancelled but still inside its paid month).
        subscription: plan ? {
          id: plan.plan,
          name: (PLAN_IDS as readonly string[]).includes(plan.plan) ? planProduct?.name ?? 'Plan' : plan.plan === 'agency' ? 'Agency' : 'Pro',
          credits: (planProduct?.credits ?? 0) * UNITS_PER_INTERNAL,
          autoRenew: plan.autoRenew,
          periodEnd: plan.periodEnd,
        } : null,
        prices,
      });
      return;
    }
    const guestId = ensureGuest(req, res);
    linkVisitor(req, { guestId });
    const usage = await usageToday([guestId, addressKey(clientIp(req))]);
    res.json({
      user: null,
      credits: 0,
      guest: {
        // When all visitors together have used the day's budget, the next message asks for a free account.
        messagesLeft: (await guestSpendToday()) >= pricing.guestBudgetCents / 100 ? 0 : Math.max(0, pricing.guestMessages - usage.messages),
        linkReadsLeft: Math.max(0, pricing.guestLinkReads - usage.linkReads),
      },
      starterCredits: STARTER_CREDITS_DISPLAY,
      firstPurchaseBonus: pricing.firstPurchaseBonus,
      prices,
    });
  } catch (error) {
    sendError(res, error);
  }
});

// ---------------------------------------------------------------------------------------------------------------
// Chats

router.get('/chats', tryAuth, async (req, res) => {
  try {
    const owner = req.user ? { userId: req.user.id, guestId: null } : { userId: null, guestId: readGuest(req) };
    if (!owner.userId && !owner.guestId) { res.json({ chats: [] }); return; }
    const search = typeof req.query.q === 'string' ? req.query.q : '';
    res.json({ chats: await listChats(owner, search) });
  } catch (error) {
    sendError(res, error);
  }
});

router.get('/chats/:id', tryAuth, async (req, res) => {
  try {
    const owner = req.user ? { userId: req.user.id, guestId: null } : { userId: null, guestId: readGuest(req) };
    const chat = await getChat(owner, String(req.params.id));
    if (!chat) throw new AppError('Chat not found.', 404, 'NOT_FOUND');
    const messages = await listMessages(chat.id);
    res.json({ chat: { id: chat.id, title: chat.title, pinned: chat.pinned, shareId: chat.share_id, projectId: chat.project_id ?? null }, messages: messages.map(publicMessage) });
  } catch (error) {
    sendError(res, error);
  }
});

router.patch('/chats/:id', tryAuth, async (req, res) => {
  try {
    const body = z.object({ title: z.string().trim().min(1).max(120).optional(), pinned: z.boolean().optional() }).parse(req.body);
    const owner = req.user ? { userId: req.user.id, guestId: null } : { userId: null, guestId: readGuest(req) };
    if (!(await updateChat(owner, String(req.params.id), body))) throw new AppError('Chat not found.', 404, 'NOT_FOUND');
    res.json({ ok: true });
  } catch (error) {
    sendError(res, error);
  }
});

router.delete('/chats/:id', tryAuth, async (req, res) => {
  try {
    const owner = req.user ? { userId: req.user.id, guestId: null } : { userId: null, guestId: readGuest(req) };
    if (!(await deleteChat(owner, String(req.params.id)))) throw new AppError('Chat not found.', 404, 'NOT_FOUND');
    res.json({ ok: true });
  } catch (error) {
    sendError(res, error);
  }
});

router.post('/chats/:id/share', requireAuth, async (req, res) => {
  try {
    const shareId = await shareChat({ userId: req.user!.id, guestId: null }, String(req.params.id));
    if (!shareId) throw new AppError('Chat not found.', 404, 'NOT_FOUND');
    // Every shared result is also an invite: people who sign up from it link to the person who shared.
    const code = await ensureReferralCode(req.user!.id).catch(() => null);
    res.json({ shareId, url: `/share/${shareId}${code ? `?ref=${code}` : ''}` });
  } catch (error) {
    sendError(res, error);
  }
});

// Invite friends: the link to share, and how it is going.
router.get('/referral', requireAuth, async (req, res) => {
  try {
    const pricing = await getPricing();
    const summary = await referralSummary(req.user!.id);
    res.setHeader('Cache-Control', 'private, no-store');
    res.json({ ...summary, link: `${publicSiteUrl()}/?ref=${summary.code}`, reward: pricing.referralReward });
  } catch (error) {
    sendError(res, error);
  }
});

router.post('/referral/claim', requireAuth, async (req, res) => {
  try {
    const { code } = z.object({ code: z.string().max(32) }).parse(req.body);
    res.json({ linked: await claimReferral(req.user!.id, code) });
  } catch (error) {
    sendError(res, error);
  }
});

router.get('/share/:id', async (req, res) => {
  try {
    const shared = await getSharedChat(String(req.params.id));
    if (!shared) throw new AppError('This link is not available.', 404, 'NOT_FOUND');
    res.setHeader('Cache-Control', 'public, max-age=60');
    res.removeHeader('Pragma');
    res.json({ chat: { title: shared.chat.title }, messages: shared.messages.map(publicMessage) });
  } catch (error) {
    sendError(res, error);
  }
});

router.post('/messages/:id/feedback', tryAuth, async (req, res) => {
  try {
    const body = z.object({ value: z.union([z.literal(1), z.literal(-1), z.literal(0)]), reason: z.string().max(500).optional() }).parse(req.body);
    const owner = req.user ? { userId: req.user.id, guestId: null } : { userId: null, guestId: readGuest(req) };
    if (!(await setFeedback(owner, String(req.params.id), body.value, body.reason))) throw new AppError('Message not found.', 404, 'NOT_FOUND');
    res.json({ ok: true });
  } catch (error) {
    sendError(res, error);
  }
});

// ---------------------------------------------------------------------------------------------------------------
// POST /api/chat — one streamed turn (Server-Sent Events).

const Attachment = z.object({
  name: z.string().max(200).default('file'),
  type: z.enum(['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'application/pdf']),
  data: z.string().max(14_000_000),
});
const ChatBody = z.object({
  chatId: z.string().uuid().optional(),
  text: z.string().max(8000).default(''),
  mode: z.enum(['fast', 'pro']).default('fast'),
  attachments: z.array(Attachment).max(4).default([]),
  /** Editing: the id of the chat's last question, replaced by this text. */
  replaces: z.string().uuid().optional(),
  /** A new chat started inside a project (signed in only; ownership checked). */
  projectId: z.string().uuid().optional(),
  /** The person's own code, read a moment ago by POST /code, for a video of their site. */
  code: z.string().uuid().optional(),
});

function openStream(res: Response) {
  res.status(200);
  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-store, no-transform');
  res.setHeader('X-Accel-Buffering', 'no');
  res.removeHeader('Pragma');
  res.flushHeaders?.();
  return (event: string, data: unknown) => {
    if (res.writableEnded || res.destroyed) return;
    res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  };
}

/** Rebuild the Gemini conversation from stored messages (last 24, provider history preferred). */
export function historyFromMessages(messages: Array<Pick<MessageRow, 'role' | 'text' | 'history' | 'status'>>): Content[] {
  const out: Content[] = [];
  for (const message of messages.slice(-24)) {
    const stored = Array.isArray(message.history) ? (message.history as Content[]) : null;
    if (stored?.length) {
      out.push(...stored.filter((content) => content && (content.role === 'user' || content.role === 'model') && Array.isArray(content.parts) && content.parts.length));
    } else if (message.text) {
      out.push({ role: message.role === 'assistant' ? 'model' : 'user', parts: [{ text: message.text }] });
    }
  }
  // Gemini needs the conversation to start with the user; neighbouring turns of the same role are joined.
  while (out.length && out[0].role !== 'user') out.shift();
  const merged: Content[] = [];
  for (const content of out) {
    const last = merged[merged.length - 1];
    if (last && last.role === content.role) last.parts = [...last.parts, ...content.parts];
    else merged.push({ role: content.role, parts: [...content.parts] });
  }
  return merged;
}

router.post('/chat', tryAuth, async (req, res) => {
  let send: ReturnType<typeof openStream> | null = null;
  try {
    const body = ChatBody.parse(req.body);
    const text = body.text.trim();
    if (!text && !body.attachments.length) throw new AppError('Write a message first.', 400, 'EMPTY');
    const operations = await getOperationsSettings();
    if (operations.maintenanceMode && !req.user?.isAdmin) throw new AppError(`${BRAND.name} is being updated. Try again in a few minutes.`, 503, 'MAINTENANCE_MODE');
    const ownerFlags = await refreshOwnerSettings();
    if ((process.env.LINKLEST_AI_ENABLED === 'false' || !ownerFlags.aiEnabled) && !req.user?.isAdmin) throw new AppError('The AI is paused for a moment. Try again shortly.', 503, 'AI_PAUSED');

    const owner = ownerOf(req, res);
    const ip = clientIp(req);
    const burstKey = owner.userId ? `u:${owner.userId}` : `ip:${ip}`;
    if (!allowBurst(burstKey, owner.userId ? 20 : 8, 60_000)) throw new AppError('You are sending messages very quickly. Give it a few seconds.', 429, 'RATE_LIMITED');

    const pricing = await getPricing();
    const mode: ChatMode = owner.userId ? body.mode : 'fast';
    const guestKeys = owner.guestId ? [owner.guestId, addressKey(ip)] : [];

    // Chat and the two message rows come first so the page can show them immediately.
    let chat = body.chatId ? await getChat(owner, body.chatId) : null;
    if (body.chatId && !chat) throw new AppError('Chat not found.', 404, 'NOT_FOUND');
    const isNewChat = !chat;
    if (!chat) {
      chat = await createChat(owner, text.slice(0, 60) || 'New chat');
      if (body.projectId && owner.userId && (await ownedProject(owner.userId, body.projectId))) {
        await query('UPDATE chats SET project_id = $2 WHERE id = $1 AND user_id = $3', [chat.id, body.projectId, owner.userId]);
        chat = { ...chat, project_id: body.projectId };
      }
    }
    if (body.replaces) {
      const replaced = await replaceLastUserMessage(chat.id, body.replaces);
      if (replaced === 'has_results') throw new AppError('This answer has results you made, so it stays. Send a new message instead.', 409, 'HAS_RESULTS');
      if (replaced === 'not_last') throw new AppError('Only the last message can be edited.', 409, 'NOT_LAST');
    }

    // Allowance and price. Visitors: a few free messages, then a sign-up card. Accounts: a daily free allowance in
    // Fast mode, then the fixed price per message, charged once per message and refunded if nothing is produced.
    let charged = 0;
    let free = false;
    let blockedNotice: ChatCard | null = null;
    let lite = false;
    if (!owner.userId) {
      const usage = await usageToday(guestKeys);
      if (usage.messages >= pricing.guestMessages) blockedNotice = { id: randomUUID(), type: 'notice', kind: 'signup', code: 'guest_messages' };
      // All visitors together have a daily budget: past it nobody new costs anything until tomorrow.
      else if ((await guestSpendToday()) >= pricing.guestBudgetCents / 100) blockedNotice = { id: randomUUID(), type: 'notice', kind: 'signup', code: 'guest_budget' };
      lite = usage.messages >= GUEST_FULL_MESSAGES;
    } else if (mode === 'fast') {
      const usage = await usageToday([accountKey(owner.userId)]);
      free = usage.messages < pricing.freeDailyMessages;
    }

    const attachments = await storeAttachments(chat.id, body.attachments);
    const userMessage = await insertMessage({ chatId: chat.id, role: 'user', text, attachments: attachments.map(({ name, type, url }) => ({ name, type, url })), mode });
    const assistant = await insertMessage({ chatId: chat.id, role: 'assistant', mode, status: 'streaming' });

    if (owner.userId && !free && !blockedNotice) {
      const price = messagePrice(pricing, mode);
      const result = await chargeCredits(owner.userId, price, 'chat', userMessage.id, mode);
      if (!result.ok) blockedNotice = { id: randomUUID(), type: 'notice', kind: 'upgrade', code: 'out_of_credits', credits: result.credits, needed: price };
      else charged = price;
    }

    send = openStream(res);
    send('chat', { chatId: chat.id, title: chat.title, userMessageId: userMessage.id, messageId: assistant.id, isNew: isNewChat });

    if (blockedNotice) {
      send('card', blockedNotice);
      await finishMessage(assistant.id, { text: '', thinking: '', thinkingMs: null, cards: [blockedNotice], history: [], model: '', creditsCharged: 0, status: 'done' });
      await touchChat(chat.id);
      send('done', { messageId: assistant.id, status: 'done' });
      res.end();
      return;
    }

    const controller = new AbortController();
    res.on('close', () => { if (!res.writableEnded) controller.abort(); });

    // History, and the new message as Gemini sees it (state line + text + files).
    const previous = (await listMessages(chat.id, 60)).filter((message) => message.id !== userMessage.id && message.id !== assistant.id);
    const history = compactHistory(historyFromMessages(previous));
    const credits = owner.userId ? await getVisibleCredits(owner.userId) : 0;
    const state = owner.userId
      ? `[context: signed in · ${credits} credits · plan ${req.user!.plan} · ${mode} mode]`
      : `[context: visitor, not signed in · free account gives ${STARTER_CREDITS_DISPLAY} credits]`;
    const projectId = chat.project_id ?? null;
    const project = projectId && owner.userId ? await ownedProject(owner.userId, projectId) : null;
    const note = projectNote(project);
    // What the assistant knows about this account (memory, projects, connected apps, recent work): read by the
    // account's own id, put in front of this message only, never stored in the chat and never sent for a visitor.
    const about = owner.userId ? accountNote(await accountView(owner.userId)) : '';
    const userSaid = [...previous.filter((message) => message.role === 'user').map((message) => message.text), text].join('\n').slice(-6000);
    const userParts: Part[] = [{ text: `${state}${note ? `\n${note}` : ''}${about ? `\n${about}` : ''}\n\n${text || '(see attached files)'}` }];
    for (const file of attachments) userParts.push({ inlineData: { mimeType: file.type, data: file.data } });
    const storedUser: Content = { role: 'user', parts: [{ text: text || '(see attached files)' }, ...attachments.map((file) => ({ text: `[attached ${file.type.startsWith('image/') ? 'image' : 'file'}: ${file.name}]` }))] };
    await updateUserMessageHistory(userMessage.id, [storedUser]);

    if (!owner.userId) await countUsage(guestKeys, 'messages');
    else if (free) await countUsage([accountKey(owner.userId)], 'messages');
    if (text) noteVisitorMessage(req, owner, text);

    const started = Date.now();
    let linkCharged = 0;
    let streamedText = '';
    let result: Awaited<ReturnType<typeof runAgentTurn>> | null = null;
    let failure: unknown = null;
    try {
      result = await runAgentTurn({
        history,
        user: { role: 'user', parts: userParts },
        mode,
        lite,
        signal: controller.signal,
        budgetUsd: () => turnBudgetUsd(charged + linkCharged),
        tools: {
          signedIn: Boolean(owner.userId),
          userId: owner.userId,
          plan: req.user?.plan ?? 'free',
          pricing,
          userSaid,
          codeId: owner.userId ? body.code : undefined,
          hasPhotos: attachments.some((file) => file.type.startsWith('image/')) || (await chatPhotos(chat.id, 1)).length > 0
            || (await chatLinkImages(chat.id, 1)).some((url) => url.startsWith('/api/assets/')),
          chatSites: async () => (await query<{ id: string; title: string; kind: string }>('SELECT id, title, kind FROM sites WHERE chat_id = $1 ORDER BY updated_at DESC LIMIT 5', [chat.id]).catch(() => ({ rows: [] as Array<{ id: string; title: string; kind: string }> }))).rows,
          allowLinkRead: async () => {
            if (!owner.userId) {
              const usage = await usageToday(guestKeys);
              if (usage.linkReads >= pricing.guestLinkReads) return 'signup';
              await countUsage(guestKeys, 'link_reads');
              return 'ok';
            }
            // One link price per message, whatever the number of pages it reads; the ledger ref makes it at most once.
            if (linkCharged || pricing.linkRead === 0) return 'ok';
            const paid = await chargeCredits(owner.userId, pricing.linkRead, 'link_read', userMessage.id, 'link');
            if (!paid.ok) return 'upgrade';
            linkCharged = pricing.linkRead;
            return 'ok';
          },
          status: (id, line, done) => send?.('status_step', { id, text: line, done }),
        },
        on: {
          thinking: (delta) => send?.('thinking_delta', { text: delta }),
          thinkingDone: (ms) => send?.('thinking_done', { ms }),
          text: (delta) => { streamedText += delta; send?.('text_delta', { text: delta }); },
          status: (id, line, done) => send?.('status_step', { id, text: line, done }),
          // A card can carry our own stored pictures (the street photos of a place): they open only through a signed link.
          card: (card) => send?.('card', signAssetTree(card)),
          notice: (code) => send?.('status_step', { id: code, text: code, done: true }),
        },
      });
    } catch (error) {
      failure = error;
    }

    const stopped = controller.signal.aborted || Boolean(result?.stopped);
    const produced = Boolean(result?.producedOutput) || Boolean(streamedText);
    // Charged only for what was produced: nothing shown (error or an immediate Stop) gives the credits back.
    if (owner.userId && charged && !produced) {
      await refundCredits(owner.userId, charged, 'chat_refund', userMessage.id, failure ? 'no answer' : 'stopped').catch((error) => logger.error({ error }, 'chat refund failed'));
      charged = 0;
    }
    // A page read with no answer at all (an error, or Stop before anything showed) is given back too.
    if (owner.userId && linkCharged && !produced && !result?.cards.some((card) => card.type === 'link')) {
      await refundCredits(owner.userId, linkCharged, 'link_refund', userMessage.id, 'no answer').catch((error) => logger.error({ error }, 'link refund failed'));
      linkCharged = 0;
    }
    charged += linkCharged;
    const status = failure && !produced ? 'error' : stopped ? 'stopped' : 'done';
    // A message that got no answer because the AI failed does not use up the day's free allowance either, and the
    // owner hears about an empty provider balance (the cockpit shows it; an email goes out at most every six hours).
    if (status === 'error') {
      const usageKeys = !owner.userId ? guestKeys : free ? [accountKey(owner.userId)] : [];
      if (usageKeys.length) await countUsage(usageKeys, 'messages', -1).catch((error) => logger.warn({ error }, 'free message not given back'));
      if (noteAiFailure(failure)) {
        const owners = [...new Set([...OWNER_EMAILS, ...String(process.env.ADMIN_EMAIL ?? '').split(',')].map((item) => item.trim().toLowerCase()).filter(Boolean))];
        for (const to of owners) void sendAiBillingAlertEmail({ to, since: new Date() }).catch((error) => logger.warn({ error }, 'AI billing alert not sent'));
        logger.error({ chatId: chat.id }, 'the AI provider refused the call for billing reasons: every answer fails until the balance is topped up');
      }
    } else if (status === 'done' && produced) {
      noteAiSuccess();
    }
    const cards = result?.cards ?? [];
    noteVisitorCards(req, cards as Array<{ type?: string; kind?: string }>);
    await finishMessage(assistant.id, {
      text: result?.text ?? streamedText,
      thinking: result?.thinking ?? '',
      thinkingMs: result?.thinkingMs ?? null,
      cards,
      history: result?.contents ?? (streamedText ? [{ role: 'model', parts: [{ text: streamedText }] }] : []),
      model: result?.model ?? '',
      creditsCharged: charged,
      status,
    });
    if (result?.budgetReached) logger.info({ chatId: chat.id, costUsd: result.usage.costUsd, charged }, 'chat turn reached its spending cap');
    if (result) {
      await query(
        `INSERT INTO ai_usage (user_id, guest_id, chat_id, message_id, action, model, input_tokens, output_tokens, thinking_tokens, cost_usd, credits_charged, latency_ms)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,
        [owner.userId, owner.guestId, chat.id, assistant.id, `chat_${mode}`, result.model, result.usage.input, result.usage.output, result.usage.thinking, result.usage.costUsd, charged, Date.now() - started],
      ).catch((error) => logger.warn({ error }, 'ai_usage insert failed'));
    }

    if (failure && !produced) {
      const code = failure instanceof AgentError ? failure.code : 'AI_ERROR';
      logger.error({ err: failure, chatId: chat.id }, 'chat turn failed');
      send('error', { code, message: 'ai_failed' });
    }
    send('cost', { charged, free, credits: owner.userId ? await getVisibleCredits(owner.userId) : null });

    if (status === 'done' && result) {
      const extra = await titleAndSuggestions(text, result.text || cards.map((card) => card.type).join(', '), isNewChat);
      if (extra.title && isNewChat) {
        await setChatTitle(chat.id, extra.title);
        send('title', { chatId: chat.id, title: extra.title });
      }
      if (extra.suggestions.length) send('suggestions', { items: extra.suggestions });
      // Memory does not depend on the main model deciding to call a tool: lasting facts the person stated are picked
      // up here too, by the same small call that names the chat. Same rules: their own words, no secrets, their account.
      if (owner.userId && extra.facts.length && (await memoryEnabled(owner.userId))) {
        for (const fact of extra.facts) if (saidByUser(fact, text)) await addMemory(owner.userId, fact).catch(() => undefined);
      }
      if (extra.usage.costUsd) {
        await query('INSERT INTO ai_usage (user_id, guest_id, chat_id, message_id, action, model, input_tokens, output_tokens, thinking_tokens, cost_usd) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)',
          [owner.userId, owner.guestId, chat.id, assistant.id, 'chat_extras', extra.model, extra.usage.input, extra.usage.output, extra.usage.thinking, extra.usage.costUsd]).catch(() => {});
      }
    }
    await touchChat(chat.id);
    send('done', { messageId: assistant.id, status });
    res.end();
  } catch (error) {
    if (send) {
      logger.error({ err: error }, 'chat stream error');
      send('error', { code: error instanceof AppError ? error.code : 'ERROR', message: 'ai_failed' });
      send('done', { messageId: '', status: 'error' });
      res.end();
      return;
    }
    sendError(res, error);
  }
});

interface StoredAttachment { name: string; type: string; data: string; url: string }

// ---------------------------------------------------------------------------------------------------------------
// POST /api/chat/start — the chat box in tool mode (Create image, Redesign a room, Build a website…) gets its card
// drawn at once (linklest/start.ts), in a new chat or in the open one. No AI turn: free and instant. The card is made
// on the usual endpoints (/api/chat/media, /api/sites/run), never here.

const StartBody = z.object({
  tool: z.enum(['image', 'room', 'render', 'voice', 'site']),
  prompt: z.string().max(3000).default(''),
  style: z.string().max(160).default(''),
  format: z.enum(['1:1', '9:16', '16:9']).optional(),
  kind: z.enum(['website', 'app']).optional(),
  title: z.string().max(80).default(''),
  language: z.string().max(10).default(''),
  attachments: z.array(Attachment).max(4).default([]),
  projectId: z.string().uuid().optional(),
  chatId: z.string().uuid().optional(),
});

router.post('/chat/start', requireAuth, async (req, res) => {
  try {
    const body = StartBody.parse(req.body);
    const operations = await getOperationsSettings();
    if (operations.maintenanceMode && !req.user?.isAdmin) throw new AppError(`${BRAND.name} is being updated. Try again in a few minutes.`, 503, 'MAINTENANCE_MODE');
    await refreshOwnerSettings();
    const userId = req.user!.id;
    const owner: Owner = { userId, guestId: null };
    if (!allowBurst(`start:${userId}`, 12, 60_000)) throw new AppError('You are starting things very quickly. Give it a few seconds.', 429, 'RATE_LIMITED');

    const photos = body.attachments.filter((file) => /^image\/(jpeg|png|webp)$/.test(file.type)).length;
    const plan = planStart({ ...body, photos }, await getPricing());
    if (!plan.ok) {
      if (plan.error === 'photo') throw new AppError('Add a photo first.', 400, 'PHOTO_NEEDED');
      throw new AppError('Describe what to make first.', 400, 'EMPTY');
    }

    // In the open chat when there is one (and it is theirs), otherwise a new chat.
    const open = body.chatId ? await getChat(owner, body.chatId) : null;
    if (body.chatId && !open) throw new AppError('That chat was not found.', 404, 'NOT_FOUND');
    // A new chat gets a real name ("Lucerne runner voiceover", not "Voiceover"): one tiny call, with the plain name as the fallback.
    let chat = open ?? await createChat(owner, ((await nameChat(plan.text)) || plan.card.title || plan.text).slice(0, 60));
    if (!open && body.projectId && (await ownedProject(userId, body.projectId))) {
      await query('UPDATE chats SET project_id = $2 WHERE id = $1 AND user_id = $3', [chat.id, body.projectId, userId]);
      chat = { ...chat, project_id: body.projectId };
    }
    const attachments = await storeAttachments(chat.id, body.attachments);
    const userMessage = await insertMessage({ chatId: chat.id, role: 'user', text: plan.text, attachments: attachments.map(({ name, type, url }) => ({ name, type, url })), mode: 'fast' });
    const storedUser: Content = { role: 'user', parts: [{ text: plan.text }, ...attachments.map((file) => ({ text: `[attached ${file.type.startsWith('image/') ? 'image' : 'file'}: ${file.name}]` }))] };
    await updateUserMessageHistory(userMessage.id, [storedUser]);
    const assistant = await insertMessage({ chatId: chat.id, role: 'assistant', mode: 'fast', status: 'streaming' });
    await finishMessage(assistant.id, { text: '', thinking: '', thinkingMs: null, cards: [plan.card], history: [{ role: 'model', parts: [{ text: plan.note }] }], model: '', creditsCharged: 0, status: 'done' });
    await touchChat(chat.id);
    noteVisitorCards(req, [plan.card]);
    linkVisitor(req, { userId });

    const added = new Set([userMessage.id, assistant.id]);
    const messages = (await listMessages(chat.id, 6)).filter((message) => added.has(message.id)).map(publicMessage);
    res.json({ chat: { id: chat.id, title: chat.title }, messages });
  } catch (error) {
    sendError(res, error);
  }
});

// ---------------------------------------------------------------------------------------------------------------
// Memory: the person sees every note the assistant keeps about them, deletes one, clears all, or turns it off.
// Always the signed-in account's own notes (linklest/memory.ts).

router.get('/memory', requireAuth, async (req, res) => {
  try {
    res.setHeader('Cache-Control', 'private, no-store');
    res.json({ enabled: await memoryEnabled(req.user!.id), notes: await listMemories(req.user!.id) });
  } catch (error) { sendError(res, error); }
});

router.put('/memory', requireAuth, async (req, res) => {
  try {
    const body = z.object({ enabled: z.boolean() }).parse(req.body);
    await setMemoryEnabled(req.user!.id, body.enabled);
    res.json({ enabled: body.enabled, notes: await listMemories(req.user!.id) });
  } catch (error) { sendError(res, error); }
});

router.delete('/memory/:id', requireAuth, async (req, res) => {
  try {
    await removeMemory(req.user!.id, String(req.params.id));
    res.json({ enabled: await memoryEnabled(req.user!.id), notes: await listMemories(req.user!.id) });
  } catch (error) { sendError(res, error); }
});

router.delete('/memory', requireAuth, async (req, res) => {
  try {
    await clearMemories(req.user!.id);
    res.json({ enabled: await memoryEnabled(req.user!.id), notes: [] });
  } catch (error) { sendError(res, error); }
});

// ---------------------------------------------------------------------------------------------------------------
// A person's own code, for a video of their site: a public GitHub link, or a zip of the project. It is read once,
// here, and only the chosen, cleaned text is kept (linklest/code-reader.ts). Nothing in it is ever run.

const CodeBody = z.union([
  z.object({ repo: z.string().trim().min(8).max(300) }),
  z.object({ zip: z.string().min(40).max(15_500_000), name: z.string().max(200).default('project.zip') }),
]);

router.post('/code', requireAuth, async (req, res) => {
  try {
    if (!allowBurst(`code:${req.user!.id}`, 10, 10 * 60 * 1000)) throw new AppError('Please wait a minute before adding more code.', 429, 'RATE_LIMITED');
    const body = CodeBody.parse(req.body);
    // Their own GitHub, when connected: a private repository of theirs can then be read, like a public one.
    const permission = 'repo' in body ? unseal((await connectionOf(req.user!.id, 'github'))?.secret ?? null) : null;
    const read = 'repo' in body
      ? await readGithubRepo(body.repo, fetch, permission)
      : readZip(Buffer.from(body.zip.replace(/^data:[^;]+;base64,/, ''), 'base64'), body.name);
    const id = await saveCodeRead(req.user!.id, 'repo' in body ? 'github' : 'zip', read);
    res.json({ id, name: read.name, files: read.files, pages: read.paths.length });
  } catch (error) { sendError(res, error); }
});

async function storeAttachments(chatId: string, files: Array<z.infer<typeof Attachment>>): Promise<StoredAttachment[]> {
  const stored: StoredAttachment[] = [];
  for (const file of files) {
    const base64 = file.data.replace(/^data:[^;]+;base64,/, '');
    const buffer = Buffer.from(base64, 'base64');
    if (!buffer.length || buffer.length > 10 * 1024 * 1024) throw new AppError('A file is too large (10 MB max).', 400, 'FILE_TOO_LARGE');
    const magic = buffer.subarray(0, 4).toString('hex');
    const looksRight = file.type === 'application/pdf' ? buffer.subarray(0, 4).toString('ascii') === '%PDF'
      : file.type === 'image/png' ? magic === '89504e47'
        : file.type === 'image/jpeg' ? magic.startsWith('ffd8')
          : file.type === 'image/gif' ? magic === '47494638'
            : buffer.subarray(8, 12).toString('ascii') === 'WEBP';
    if (!looksRight) throw new AppError('That file type is not supported.', 400, 'FILE_TYPE');
    const extension = file.type === 'application/pdf' ? 'pdf' : file.type.split('/')[1].replace('jpeg', 'jpg');
    const name = `upload-${randomUUID().slice(0, 8)}.${extension}`;
    const url = await saveImageFile(chatId, name, buffer);
    stored.push({ name: file.name.replace(/[^\p{L}\p{N} ._-]/gu, '').slice(0, 80) || name, type: file.type, data: base64, url });
  }
  return stored;
}

// ---------------------------------------------------------------------------------------------------------------
// Passwordless sign-in: email a 6-digit code, then verify it. Creates the account on first use.

const CODE_TTL_MS = 10 * 60 * 1000;

router.post('/auth/code/request', async (req, res) => {
  try {
    const { email } = z.object({ email: z.string().trim().email().max(254) }).parse(req.body);
    const normalized = email.toLowerCase();
    if (!allowBurst(`code-ip:${clientIp(req)}`, 8, 10 * 60 * 1000) || !allowBurst(`code-email:${normalized}`, 3, 10 * 60 * 1000)) {
      throw new AppError('Please wait a minute before asking for another code.', 429, 'RATE_LIMITED');
    }
    const existing = await getUserByLocalAuth(normalized);
    if (!existing) {
      const operations = await getOperationsSettings();
      if (!operations.registrationsEnabled) throw new AppError('New sign-ups are paused for a moment.', 503, 'REGISTRATIONS_PAUSED');
    }
    const code = String(randomInt(0, 1_000_000)).padStart(6, '0');
    const codeHash = await bcrypt.hash(code, 10);
    await query(
      `INSERT INTO email_login_codes (email, code_hash, expires_at, attempts) VALUES ($1, $2, $3, 0)
       ON CONFLICT (email) DO UPDATE SET code_hash = EXCLUDED.code_hash, expires_at = EXCLUDED.expires_at, attempts = 0, created_at = NOW()`,
      [normalized, codeHash, new Date(Date.now() + CODE_TTL_MS)],
    );
    // Answer at once; the email goes out in the background (the pooled SMTP connection usually takes well under a
    // second). The person is already looking at the code box, and "Resend" is there if it never arrives.
    void sendVerificationCodeEmail(normalized, code)
      .then((delivered) => { if (!delivered) logger.error({ email: normalized.replace(/^(.{2}).*@/, '$1***@') }, 'sign-in code email not delivered'); })
      .catch((error) => logger.error({ error }, 'sign-in code email failed'));
    res.json({ sent: true, expiresInSeconds: CODE_TTL_MS / 1000 });
  } catch (error) {
    sendError(res, error);
  }
});

router.post('/auth/code/verify', async (req, res) => {
  try {
    const { email, code } = z.object({ email: z.string().trim().email().max(254), code: z.string().trim().regex(/^\d{6}$/) }).parse(req.body);
    const normalized = email.toLowerCase();
    if (!allowBurst(`verify-ip:${clientIp(req)}`, 30, 10 * 60 * 1000)) throw new AppError('Too many tries. Wait a few minutes.', 429, 'RATE_LIMITED');
    const { rows } = await query<{ code_hash: string; expires_at: Date; attempts: number }>('SELECT code_hash, expires_at, attempts FROM email_login_codes WHERE email = $1', [normalized]);
    const pending = rows[0];
    if (!pending || new Date(pending.expires_at).getTime() < Date.now()) throw new AppError('That code expired. Ask for a new one.', 400, 'CODE_EXPIRED');
    if (pending.attempts >= 5) throw new AppError('Too many wrong codes. Ask for a new one.', 429, 'CODE_LOCKED');
    if (!(await bcrypt.compare(code, pending.code_hash))) {
      await query('UPDATE email_login_codes SET attempts = attempts + 1 WHERE email = $1', [normalized]);
      throw new AppError('That code is not right.', 400, 'CODE_INVALID');
    }
    await query('DELETE FROM email_login_codes WHERE email = $1', [normalized]);

    let user = await getUserByLocalAuth(normalized);
    let created = false;
    if (!user) {
      // A passwordless account: the email itself is the proof. A random hash keeps password sign-in closed.
      user = await createLocalUser(normalized, await bcrypt.hash(randomUUID(), 10), process.env.ADMIN_EMAIL, true);
      created = true;
    }
    if (user.account_status !== 'active') throw new AppError('This account is not available. Contact support.', 403, 'ACCOUNT_SUSPENDED');
    await recordUserSignIn(user.id, 'email', true);
    if (created) void sendWelcomeEmail({ to: user.email });
    setSessionCookie(res, user.id, user.session_version);
    const guestId = readGuest(req);
    if (guestId) await claimGuestChats(guestId, user.id).catch(() => 0);
    res.json({ ok: true, created });
  } catch (error) {
    sendError(res, error);
  }
});

export default router;
