import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { findLink, findLinks, ideasFor, linkKind, withoutLink, LINK_IDEAS } from '../src/linklest/links.js';
import { compactHistory, KEEP_RECENT } from '../src/linklest/history.js';
import type { Content } from '../src/linklest/agent.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const source = (file: string) => readFileSync(path.resolve(here, file), 'utf8');

// ---------------------------------------------------------------- links

test('links are found as people type them; e-mails, file names and versions are not links', () => {
  assert.equal(findLink('my shop is allbirds.com/products/tree-runners!'), 'https://allbirds.com/products/tree-runners');
  assert.equal(findLink('متجري www.noon.com/saudi-ar/ شوف'), 'https://www.noon.com/saudi-ar/');
  assert.equal(findLink('(see https://shop.example.com/p?id=1)'), 'https://shop.example.com/p?id=1');
  assert.equal(findLink('write me at sara@example.com'), null);
  assert.equal(findLink('open report.pdf and index.html with Node.js v1.2'), null);
  assert.deepEqual(findLinks('a.com and b.io and a.com'), ['https://a.com', 'https://b.io']);
});

test('the link is taken out of the text exactly as it was typed', () => {
  assert.equal(withoutLink('arabic voice please allbirds.com/p/1', 'https://allbirds.com/p/1'), 'arabic voice please');
  assert.equal(withoutLink('see https://x.com/a?b=1 now', 'https://x.com/a?b=1'), 'see now');
  assert.equal(withoutLink('nothing here', 'https://x.com'), 'nothing here');
});

test('each kind of page gets its own ideas, best first, four at most', () => {
  assert.equal(linkKind('https://www.amazon.com/dp/B0'), 'product');
  assert.equal(linkKind('https://myshop.com/x', { price: '$20' }), 'product');
  assert.equal(linkKind('https://www.bayut.com/property/details-1.html'), 'property');
  assert.equal(linkKind('https://bluebottlecoffee.com'), 'food');
  assert.equal(linkKind('https://medium.com/@a/post'), 'article');
  assert.equal(linkKind('https://youtu.be/abc'), 'video');
  assert.equal(linkKind('https://apps.apple.com/app/x'), 'app');
  assert.equal(linkKind('https://example.com'), 'site');
  assert.equal(ideasFor('https://www.amazon.com/dp/B0')[0], 'tiktok_ad');
  assert.equal(ideasFor('https://www.bayut.com/property/1')[0], 'property_tour');
  for (const ideas of Object.values(LINK_IDEAS)) {
    assert.ok(ideas.length >= 3 && ideas.length <= 4);
    assert.equal(new Set(ideas).size, ideas.length);
  }
});

test('every idea has a label and a prompt with the link', () => {
  const i18n = source('../../aiwebvideo/src/app/i18n.ts');
  const en = i18n.slice(i18n.indexOf('const en = {'), i18n.indexOf('export type Key'));
  for (const idea of new Set(Object.values(LINK_IDEAS).flat())) {
    for (const dict of [en]) {
      assert.match(dict, new RegExp(`\\n  idea_${idea}: '`), idea);
      assert.match(dict, new RegExp(`\\n  ideaP_${idea}: '[^']*\\{url\\}`), `${idea} prompt carries the link`);
    }
  }
});

test('the composer shows the link, its price before sending, a remove button and the ideas', () => {
  const composer = source('../../aiwebvideo/src/app/components/Composer.tsx');
  assert.match(composer, /link-chip__cost/);
  assert.match(composer, /me\.prices\.linkRead/);
  assert.match(composer, /t\('removeLink'\)/);
  assert.match(composer, /className=\{`idea \$\{index === 0 \? 'idea--best'/);
  assert.match(composer, /from '..\/..\/..\/..\/api-server\/src\/linklest\/links'/, 'the browser and the server find links the same way');
});

// ---------------------------------------------------------------- money

test('reading a link costs its price once per message and comes back when the message produced nothing', () => {
  const route = source('../src/routes/linklest.ts');
  assert.match(route, /chargeCredits\(owner\.userId, pricing\.linkRead, 'link_read', userMessage\.id, 'link'\)/);
  assert.match(route, /if \(linkCharged \|\| pricing\.linkRead === 0\) return 'ok'/);
  assert.match(route, /refundCredits\(owner\.userId, linkCharged, 'link_refund', userMessage\.id/);
  assert.match(route, /charged \+= linkCharged/, 'the message records everything it cost');
  assert.match(route, /chargeCredits\(owner\.userId, price, 'chat', userMessage\.id, mode\)/);
  assert.match(route, /free = usage\.messages < pricing\.freeDailyMessages/);
  assert.match(route, /\} else if \(mode === 'fast'\) \{/, 'the free daily allowance is Fast only');
});

test('Pro mode needs an account; the model never gets a spending tool', () => {
  const route = source('../src/routes/linklest.ts');
  assert.match(route, /const mode: ChatMode = owner\.userId \? body\.mode : 'fast'/, 'visitors are always on Fast');
  const tools = source('../src/linklest/tools.ts');
  assert.doesNotMatch(tools, /chargeCredits|refundCredits/);
});

// ---------------------------------------------------------------- long chats stay cheap

const big = 'x'.repeat(5000);
function turn(index: number): Content[] {
  return [
    { role: 'user', parts: [{ text: `message ${index}` }] },
    { role: 'model', parts: [{ functionCall: { name: 'read_link', args: { url: `https://a.com/${index}` } }, thoughtSignature: `sig${index}` }] },
    { role: 'user', parts: [{ functionResponse: { name: 'read_link', response: { ok: true, data: `<<<DATA\n${big}\nDATA>>>` } } }] },
    { role: 'model', parts: [{ text: `answer ${index}` }] },
  ];
}

test('a long chat is compacted: newest turns intact, old tool results shortened, oldest dropped at a clean turn', () => {
  const history = Array.from({ length: 30 }, (_, index) => turn(index)).flat();
  const compact = compactHistory(history);
  const size = JSON.stringify(compact).length;
  assert.ok(size <= 40_000 + 12_000, `stays near the budget (${size})`);
  assert.equal(compact[0].role, 'user');
  assert.ok(typeof compact[0].parts[0].text === 'string' && !compact[0].parts.some((part) => part.functionResponse), 'starts at a plain user message');
  assert.deepEqual(compact.slice(-KEEP_RECENT), history.slice(-KEEP_RECENT), 'the newest turns are untouched');
  // every function call still has its response right after it
  compact.forEach((content, index) => {
    if (content.parts.some((part) => part.functionCall)) assert.ok(compact[index + 1]?.parts.some((part) => part.functionResponse));
  });
  const shortened = compact.slice(0, -KEEP_RECENT).find((content) => content.parts.some((part) => part.functionResponse));
  const response = JSON.stringify(shortened?.parts[0].functionResponse?.response);
  assert.ok(response.length < 700);
  assert.match(response, /<<<DATA/, 'a shortened page is still marked as untrusted data');
});

test('a short chat is sent as it is', () => {
  const history = turn(1);
  assert.deepEqual(compactHistory(history), history);
});

// ---------------------------------------------------------------- offers: no timers, one first-purchase bonus

test('the first-purchase bonus: percent of the purchased credits, bounded, rounded down', async () => {
  const { firstPurchaseBonusCredits, FIRST_PURCHASE_SINCE } = await import('../src/linklest/offers.js');
  assert.equal(firstPurchaseBonusCredits(14, 50), 7);
  assert.equal(firstPurchaseBonusCredits(53, 50), 26);
  assert.equal(firstPurchaseBonusCredits(150, 0), 0);
  assert.equal(firstPurchaseBonusCredits(10, 500), 10, 'never more than +100%');
  assert.equal(firstPurchaseBonusCredits(-5, 50), 0);
  assert.ok(FIRST_PURCHASE_SINCE.getTime() >= Date.parse('2026-11-29'), 'existing customers are not paid retroactively');
});

test('the bonus is granted once per account, only for its first paid purchase, and a refund takes it back', () => {
  const offers = source('../src/linklest/offers.ts');
  assert.match(offers, /pg_advisory_xact_lock/);
  assert.match(offers, /grant_key LIKE 'growth:first-purchase:%'/);
  assert.match(offers, /first\.status !== 'paid'/);
  assert.match(offers, /`growth:first-purchase:\$\{first\.id\}`/);
  const billing = source('../src/lib/billing.ts');
  assert.match(billing, /'growth:first-purchase:' \|\| OLD\.id::text/, 'the refund trigger claws the bonus back');
});

test('no countdowns and no extra offers: plans and top-ups only, with honest wording', async () => {
  const { OFFER } = await import('../src/lib/offer-config.js');
  assert.equal(OFFER.welcomeOfferMinutes, 0);
  const { DEFAULT_PRICING } = await import('../src/linklest/pricing.js');
  assert.equal(DEFAULT_PRICING.firstPurchaseBonus, 0);
  assert.equal(DEFAULT_PRICING.referralReward, 0);
  const { catalog } = await import('../src/routes/linklest-render.js');
  assert.deepEqual(Object.keys(catalog(null)).sort(), ['currentPlan', 'member', 'plans', 'topups']);
  const dialogs = source('../../aiwebvideo/src/app/components/Dialogs.tsx');
  assert.doesNotMatch(dialogs + source('../../aiwebvideo/src/app/i18n.ts') + source('../../aiwebvideo/src/app/components/Checkout.tsx'), /countdown|only \d+ left|hurry|limited time/i);
});

// ---------------------------------------------------------------- spending cap per message

test('no message may cost more than half of what it earns (2x rule); free messages get a small fixed budget', async () => {
  const { turnBudgetUsd, WORST_CREDIT_VALUE_USD, FREE_TURN_BUDGET_USD } = await import('../src/linklest/pricing.js');
  const { PRODUCTS, PURCHASABLE_IDS } = await import('../src/routes/paypal.js');
  assert.equal(turnBudgetUsd(0), FREE_TURN_BUDGET_USD);
  assert.ok(Math.abs(turnBudgetUsd(400) - 400 * WORST_CREDIT_VALUE_USD * 0.5) < 1e-9);
  const cheapest = Math.min(...PURCHASABLE_IDS.map((id) => PRODUCTS[id].amountUsd / (PRODUCTS[id].credits * 50)));
  assert.ok(WORST_CREDIT_VALUE_USD <= cheapest + 1e-9, 'uses the cheapest price a credit is sold for');
  const agent = source('../src/linklest/agent.ts');
  assert.match(agent, /if \(step > 0 && input\.budgetUsd && usage\.costUsd >= input\.budgetUsd\(\)\)/);
  const route = source('../src/routes/linklest.ts');
  assert.match(route, /budgetUsd: \(\) => turnBudgetUsd\(charged \+ linkCharged\)/, 'a link charge made mid-turn raises the budget');
});

test('a storyboard starts rendering once, even with a double tap or two tabs', () => {
  const store = source('../src/linklest/store.ts');
  assert.match(store, /d->>'state' = 'draft'/);
  const render = source('../src/routes/linklest-render.ts');
  assert.match(render, /if \(!\(await claimDraftCard\(message\.id, card\.id, card\)\)\)/);
  assert.ok(render.indexOf('claimDraftCard(message.id') < render.indexOf('setImmediate(() => void drive('), 'claimed before anything starts');
});

// ---------------------------------------------------------------- invite friends

test('invite codes are short, unambiguous and validated', async () => {
  const { newReferralCode, normalizeReferralCode, REFERRAL_CODE } = await import('../src/linklest/offers.js');
  for (let i = 0; i < 50; i++) assert.match(newReferralCode(), REFERRAL_CODE);
  assert.doesNotMatch(newReferralCode(() => 0) + newReferralCode((max) => max - 1), /[01IO]/);
  assert.equal(normalizeReferralCode(' abcd2345 '), 'ABCD2345');
  assert.equal(normalizeReferralCode('ABCD234O'), null, 'O is never in a code');
  assert.equal(normalizeReferralCode("x' OR 1=1 --"), null);
  assert.equal(normalizeReferralCode(42), null);
});

test('only a new, never-paid account can be linked, never to itself; rewards follow the first purchase and its refund', () => {
  const offers = source('../src/linklest/offers.ts');
  assert.match(offers, /r\.id <> u\.id/);
  assert.match(offers, /u\.referred_by IS NULL/);
  assert.match(offers, /u\.created_at > NOW\(\) - INTERVAL '7 days'/);
  assert.match(offers, /NOT EXISTS \(SELECT 1 FROM payments p WHERE p\.user_id = u\.id/);
  assert.match(offers, /`referral:friend:\$\{first\.id\}`/);
  assert.match(offers, /`referral:inviter:\$\{first\.id\}`/);
  assert.match(offers, /grant_key LIKE 'referral:friend:%'/, 'once per friend');
  const billing = source('../src/lib/billing.ts');
  assert.match(billing, /'referral:friend:' \|\| OLD\.id::text/);
  assert.match(billing, /grant_key = 'referral:inviter:' \|\| OLD\.id::text/);
  assert.match(billing, /UPDATE users SET credits_balance = credits_balance - inviter_reward/);
});

test('every shared result carries an invite, and the app remembers it until sign-up', () => {
  const route = source('../src/routes/linklest.ts');
  assert.match(route, /url: `\/share\/\$\{shareId\}\$\{code \? `\?ref=\$\{code\}` : ''\}`/);
  assert.match(route, /settleReferralRewards\(req\.user\.id\)/);
  const app = source('../../aiwebvideo/src/app/App.tsx');
  assert.match(app, /rememberReferral\(ref\)/);
  const store = source('../../aiwebvideo/src/app/store.ts');
  assert.match(store, /if \(me\.user\) void claimStoredReferral\(\)/);
});

// ---------------------------------------------------------------- cockpit

test('the cockpit flags any action that earns less than double its cost, and only admins reach it', async () => {
  const { actionMargin, TARGET_MARGIN } = await import('../src/routes/linklest-admin.js');
  const { WORST_CREDIT_VALUE_USD } = await import('../src/linklest/pricing.js');
  assert.equal(TARGET_MARGIN, 0.5);
  assert.ok(Math.abs((actionMargin(1000, 1000 * WORST_CREDIT_VALUE_USD * 0.5) ?? 0) - 0.5) < 0.001);
  assert.equal(actionMargin(0, 1), null);
  assert.ok((actionMargin(10, 0.03) ?? 1) < TARGET_MARGIN);
  const admin = source('../src/routes/linklest-admin.ts');
  assert.match(admin, /router\.use\(requireAdmin\)/);
  assert.match(admin, /isRetiredModel\(id\)/, 'a retired model (Veo previews) can never be chosen');
  assert.match(admin, /Out of range/);
  const index = source('../src/routes/index.ts');
  assert.ok(index.indexOf("router.use('/admin/cockpit', linklestAdminRouter)") < index.indexOf("router.use('/admin', adminRouter)"));
});

test('owner switches: the AI pause and model choices apply without a deploy', async () => {
  const { mergeFlags } = await import('../src/linklest/settings.js');
  assert.deepEqual(mergeFlags(null), { aiEnabled: true, campaign: '' });
  assert.equal(mergeFlags({ aiEnabled: false }).aiEnabled, false);
  assert.equal(mergeFlags({ aiEnabled: 'no' }).aiEnabled, true, 'only an explicit false pauses');
  assert.match(source('../src/routes/linklest.ts'), /!ownerFlags\.aiEnabled\) && !req\.user\?\.isAdmin/);
  assert.match(source('../src/index.ts'), /await refreshOwnerSettings\(true\)/);
});

// ---------------------------------------------------------------- images, rooms, voiceovers

test('media cards: planned by the AI with a server price, made only on Create, charged once and refunded on failure', async () => {
  const { normalizeMedia, runTool } = await import('../src/linklest/tools.js');
  const { DEFAULT_PRICING } = await import('../src/linklest/pricing.js');
  const image = normalizeMedia('image', { prompt: 'x'.repeat(2000), format: '4:5', credits: 1 }, DEFAULT_PRICING);
  assert.equal(image.credits, DEFAULT_PRICING.image, 'the model cannot set the price');
  assert.equal(image.format, '1:1');
  assert.equal(image.prompt.length, 700);
  assert.equal(image.state, 'draft');
  const voice = normalizeMedia('voice', { script: 'Hello there', style: 'warm' }, DEFAULT_PRICING);
  assert.equal(voice.prompt, 'Hello there');
  assert.equal(voice.credits, DEFAULT_PRICING.voice);
  const ctx = { signedIn: true, userId: 'u', plan: 'free', pricing: DEFAULT_PRICING, allowLinkRead: async () => 'ok' as const, status: () => {} };
  const noPhoto = await runTool('plan_room_redesign', { style: 'warm', prompt: 'new sofa' }, { ...ctx, hasPhotos: false });
  assert.equal(noPhoto.card, undefined);
  assert.match(String(noPhoto.response.error), /Ask the user to attach/);
  const room = await runTool('plan_room_redesign', { style: 'warm', prompt: 'new sofa' }, { ...ctx, hasPhotos: true });
  assert.equal(room.card?.type, 'media');

  const route = source('../src/routes/linklest-render.ts');
  const start = route.indexOf("router.post('/chat/media'");
  const handler = route.slice(start, route.indexOf("router.get('/chat/render/", start));
  assert.ok(handler.indexOf('claimDraftCard(') < handler.indexOf("chargeCredits(userId, card.credits, 'media', ref"), 'claimed, then charged');
  assert.ok(handler.indexOf("chargeCredits(userId, card.credits, 'media', ref") < handler.indexOf('makeImage('), 'charged before making');
  assert.match(handler, /refundCredits\(userId, card\.credits, 'media_refund', ref/);
  assert.match(handler, /credits: edited\.credits/, 'charged at the current server price, never an old stored one');
});

test('images keep the real product; room redesigns keep the room and change only what can move', async () => {
  const { imageInstruction } = await import('../src/linklest/media.js');
  const room = imageInstruction({ kind: 'room', prompt: 'Add plants', style: 'Japandi' }, true);
  assert.match(room, /Style: Japandi/);
  assert.match(room, /Keep exactly: the room shape, walls, windows, doors/);
  const product = imageInstruction({ kind: 'image', prompt: 'Sneaker on wet asphalt', style: '' }, true);
  assert.match(product, /keep the real product, building or layout exactly as shown \(shape, proportions, colors, logo, printed text\)/);
  assert.doesNotMatch(imageInstruction({ kind: 'image', prompt: 'A poster', style: '' }, false), /attached photos/);
});

test('image prices earn at least double the 2K image cost', async () => {
  const { DEFAULT_PRICING, WORST_CREDIT_VALUE_USD } = await import('../src/linklest/pricing.js');
  const { GEMINI_COST_CATALOG } = await import('../src/lib/costs.js');
  const revenue = DEFAULT_PRICING.image * WORST_CREDIT_VALUE_USD;
  assert.ok(revenue >= 2 * GEMINI_COST_CATALOG.image.twoK);
});

test('a product photo from a link uses the page pictures, fetched through the SSRF check', () => {
  const route = source('../src/routes/linklest-render.ts');
  assert.match(route, /for \(const url of await chatLinkImages\(message\.chat_id, card\.kind === 'room' \? 1 : 2\)\)/);
  assert.match(route, /readPublicUrl\(url, 8 \* 1024 \* 1024, \/\^image\\\/\(jpeg\|png\|webp\)\//);
});

// ---------------------------------------------------------------- security headers

test('content security policy: inline code only by exact hash, data scripts ignored, framing never allowed', async () => {
  const { buildCsp, inlineScriptHashes, BASELINE_CSP } = await import('../src/lib/csp.js');
  const html = '<script>boot()</script><script type="application/ld+json">{"a":1}</script><script id="page-data" type="application/json">{}</script><script type="module" src="/assets/app.js"></script>';
  const hashes = inlineScriptHashes(html);
  assert.equal(hashes.length, 1, 'only the executable inline script is allowed');
  assert.match(hashes[0], /^'sha256-[A-Za-z0-9+/=]+'$/);
  const csp = buildCsp(html, { production: true });
  assert.match(csp, /script-src 'self' 'sha256-/);
  assert.doesNotMatch(csp, /script-src[^;]*'unsafe-inline'/);
  assert.doesNotMatch(csp, /unsafe-eval/);
  assert.match(csp, /frame-ancestors 'none'/);
  assert.match(csp, /object-src 'none'/);
  assert.match(csp, /report-uri \/api\/csp-report/);
  assert.match(BASELINE_CSP, /frame-ancestors 'none'/);
  const app = source('../src/app.ts');
  assert.match(app, /microphone=\(self\)/, 'the composer mic must be allowed on our own page');
  assert.match(app, /Content-Security-Policy-Report-Only/);
});

test('DNS pinning: the page reader can never open a socket to a private address, even after a valid lookup', async () => {
  const { publicOnlyLookup, pinnedFetch } = await import('../src/lib/pinned-fetch.js');
  const blocked = await new Promise<string>((resolve) => publicOnlyLookup('localhost', {}, (error) => resolve((error as { code?: string } | null)?.code ?? 'none')));
  assert.equal(blocked, 'EBLOCKED');
  await assert.rejects(pinnedFetch('http://localhost:9/'), /Blocked address|EBLOCKED/);
  const reader = source('../src/lib/external-reference.ts');
  assert.match(reader, /globalThis\.fetch === nativeFetch \? pinnedFetch : globalThis\.fetch/);
});
