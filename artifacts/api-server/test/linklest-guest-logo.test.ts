import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DEFAULT_PRICING, mergePricing } from '../src/linklest/pricing.js';
import { GUEST_FULL_MESSAGES } from '../src/linklest/guest.js';
import { logoDensity } from '../src/promo/capture.js';
import { SCENE_PAGE } from '../src/promo/scene-page.js';

const source = (file: string) => readFileSync(new URL(`../src/${file}`, import.meta.url).pathname.replace('/dist-test/../', '/'), 'utf8');

test('a visitor can have a real conversation before signing up, and visitors together can never cost more than the day\'s budget', () => {
  assert.ok(DEFAULT_PRICING.guestMessages >= 10, 'enough to try the product, like the big chat apps');
  assert.ok(DEFAULT_PRICING.guestLinkReads >= 2);
  assert.ok(DEFAULT_PRICING.guestBudgetCents > 0 && DEFAULT_PRICING.guestBudgetCents <= 1000, 'a ceiling for all visitors together, in cents');
  // Worst case for one visitor today: every message at the measured 0.7 cent. It must stay small change.
  assert.ok(DEFAULT_PRICING.guestMessages * 0.7 <= 10, 'one visitor costs at most about ten cents a day');
  assert.ok(GUEST_FULL_MESSAGES >= 3 && GUEST_FULL_MESSAGES < DEFAULT_PRICING.guestMessages, 'the first messages run on the main model, the rest on the lite one');
  assert.equal(mergePricing({ guestBudgetCents: 500 }).guestBudgetCents, 500);
  assert.equal(mergePricing({ guestBudgetCents: -1 }).guestBudgetCents, DEFAULT_PRICING.guestBudgetCents);
  const route = source('routes/linklest.ts');
  assert.match(route, /guestSpendToday\(\)\) >= pricing\.guestBudgetCents \/ 100\) blockedNotice/, 'past the budget a visitor is asked to sign up');
  assert.match(route, /lite = usage\.messages >= GUEST_FULL_MESSAGES/);
  assert.match(route, /claimGuestChats\(guestId, /, 'a visitor\'s chats move to the account');
  const agent = source('linklest/agent.ts');
  assert.match(agent, /input\.lite \? 'fast' :/);
  assert.match(agent, /input\.lite \? 'chat' : AI_ROLE_FALLBACK\[role\]/, 'the main model backs the lite one up');
  // The count is by the visitor's cookie and by their network address, so clearing cookies does not reset it.
  assert.match(route, /guestKeys = owner\.guestId \? \[owner\.guestId, addressKey\(ip\)\]/);
});

test('the logo in a film is taken on a dense screen, so it is sharp at any size, and it is in every scene', () => {
  // A 120-point logo is taken 8 times denser (960 points across) instead of 1.5 (180): never stretched in the film.
  assert.equal(logoDensity(120), 8);
  assert.equal(logoDensity(150), 8);
  assert.equal(logoDensity(300), 4);
  assert.equal(logoDensity(460), 3);
  assert.equal(logoDensity(2000), 2);
  assert.equal(logoDensity(0), 8);
  for (const width of [60, 120, 200, 300, 460]) assert.ok(width * logoDensity(width) >= 480, `${width}: at least 480 points across`);
  const capture = source('promo/capture.ts');
  assert.match(capture, /brand\.logo = sharp \?\? logo\.shot/, 'the first capture is the fallback');
  assert.match(capture, /const icon = await brandIcon\(/, 'no logo on the page: the site\'s own icon stands in');
  assert.match(capture, /\[class\*="brand" i\]/, 'a logo outside a header (a sidebar, for one) is found too');
  assert.match(SCENE_PAGE, /function addMark\(\)/);
  assert.match(SCENE_PAGE, /function addTag\(\) \{\s+addMark\(\);/, 'every scene with a label carries the logo');
  assert.match(source('promo/index.ts'), /logo: site\.brand\.logo \? \{ img: site\.brand\.logo\.file/);
});
