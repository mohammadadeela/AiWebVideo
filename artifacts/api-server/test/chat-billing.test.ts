import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { chatStep } from '../src/lib/chat-billing.js';
import { OFFER } from '../src/lib/offer-config.js';

test('free messages cost nothing; after them each message uses credits, debited one internal credit per 5', () => {
  // inside the free allowance
  let step = chatStep({ messagesToday: 0, unbilledDisplay: 0, balanceInternal: 0 });
  assert.deepEqual([step.allowed, step.paid, step.debitInternal], [true, false, 0]);
  // the first paid message collects, nothing is debited yet
  step = chatStep({ messagesToday: OFFER.chatFreeMessagesPerDay, unbilledDisplay: 0, balanceInternal: 3 });
  assert.equal(step.paid, true);
  assert.equal(step.unbilledDisplay, OFFER.chatCreditsPerMessage % 5);
  // the fifth paid credit turns into one internal credit
  step = chatStep({ messagesToday: OFFER.chatFreeMessagesPerDay + 4, unbilledDisplay: 5 - OFFER.chatCreditsPerMessage, balanceInternal: 3 });
  assert.equal(step.debitInternal, 1);
  assert.equal(step.unbilledDisplay, 0);
});

test('nobody chats on credit: a paid message needs at least one whole credit in the balance', () => {
  const step = chatStep({ messagesToday: OFFER.chatFreeMessagesPerDay, unbilledDisplay: 0, balanceInternal: 0 });
  assert.equal(step.allowed, false);
});

test('the route checks before the model and charges only after the answer', async () => {
  const route = await readFile(path.resolve(process.cwd(), 'src/routes/assistant.ts'), 'utf8');
  const call = route.indexOf('ai.models.generateContent(');
  assert.ok(route.indexOf('checkChatAllowance(req.user.id)') > 0 && route.indexOf('checkChatAllowance(req.user.id)') < call);
  assert.ok(route.indexOf('chargeChatMessage(req.user.id)') > call);
  assert.match(route, /'ASSISTANT_NO_CREDITS'/);
  assert.match(route, /'ASSISTANT_SIGNUP_REQUIRED'/);
  assert.match(route, /'\[assistant\] turn'/);   // every turn logs its tokens and cost
  const billing = await readFile(path.resolve(process.cwd(), 'src/lib/chat-billing.ts'), 'utf8');
  assert.match(billing, /INSERT INTO credit_transactions/);   // every debit has a journal row
  assert.match(billing, /FOR UPDATE OF c, u/);
});
