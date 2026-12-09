// End-to-end UI tests: the built page (artifacts/aiwebvideo/dist/public) in a real Chromium, against a scripted
// API (mock-api.mjs). Run after `pnpm build`:  node e2e/run.mjs
// Browsers: `pnpm --filter @workspace/api-server exec playwright install --with-deps chromium` (CI does this).
import { test, after, before } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { startMock } from './mock-api.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = process.env.E2E_ROOT || path.resolve(here, '../artifacts/aiwebvideo/dist/public');
const require = createRequire(process.env.E2E_PLAYWRIGHT || path.resolve(here, '../artifacts/api-server/package.json'));
const { chromium } = require('playwright');

let browser;
const servers = [];
let lastServer;
async function site(options = {}) {
  const server = await startMock({ root, ...options });
  servers.push(server);
  lastServer = server;
  return `http://127.0.0.1:${server.address().port}`;
}
// A real picture for the photo fields.
const PHOTO = path.resolve(here, '../artifacts/aiwebvideo/public/icon-192.png');
async function open(base, route = '/', { width = 1280, height = 860, lang } = {}) {
  const context = await browser.newContext({ viewport: { width, height } });
  if (lang) await context.addInitScript((value) => { try { localStorage.setItem('aiwebvideo_lang', value); } catch {} }, lang);
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => { if (message.type() === 'error' && !/favicon|404/.test(message.text())) errors.push(message.text()); });
  await page.goto(base + route);
  await page.waitForSelector('#root > *');
  return { page, errors, context };
}

before(async () => { browser = await chromium.launch(); });
after(async () => { await browser?.close(); for (const server of servers) server.close(); });

test('empty page: brand, tagline, composer, four starter cards, Log in and Sign up — and nothing else above the fold', async () => {
  const { page, errors } = await open(await site());
  await page.waitForSelector('.empty__title');
  assert.equal(await page.locator('.empty__title').innerText(), 'Paste a link. Get a video.');
  assert.equal(await page.locator('.starter').count(), 4);
  assert.ok(await page.getByRole('button', { name: 'Log in' }).isVisible());
  assert.ok(await page.getByRole('button', { name: 'Sign up free' }).isVisible());
  const words = (await page.locator('.empty__title').innerText()).split(/\s+/).length;
  assert.ok(words <= 12);
  assert.deepEqual(errors, []);
});

test('a pasted link shows the page, the price before sending, and ideas; one idea click streams thinking, steps and cards', async () => {
  const { page, errors } = await open(await site());
  await page.locator('.composer textarea').fill('allbirds.com/products/mens-tree-runners arabic voice please');
  await page.waitForSelector('.link-chip__title:has-text("Tree Runners")');
  assert.equal(await page.locator('.link-chip__cost').innerText(), 'Free');
  assert.ok(await page.locator('.idea').count() >= 3);
  await page.locator('.idea--best').click();
  await page.waitForSelector('.think');
  await page.waitForSelector('.card:has-text("Men\'s Tree Runners")');
  await page.waitForSelector('text=Your feet called', { timeout: 15_000 });
  assert.match(page.url(), /\/c\/[0-9a-f-]{36}$/);
  const sent = await page.locator('.msg--user .bubble').first().innerText();
  assert.match(sent, /allbirds\.com/);
  assert.match(sent, /arabic voice please/, 'extra words typed with the link are kept');
  assert.deepEqual(errors, []);
});

test('one worldwide site in English: left-to-right, no Arabic text, even for a visitor who once chose Arabic', async () => {
  const { page } = await open(await site(), '/', { lang: 'ar' });
  await page.waitForSelector('.empty__title');
  assert.equal(await page.evaluate(() => document.documentElement.dir), 'ltr');
  assert.equal(await page.evaluate(() => document.documentElement.lang), 'en');
  assert.doesNotMatch(await page.locator('body').innerText(), /[\u0600-\u06FF]/);
});

test('phones: nothing wider than the screen at 320 and 390 px', async () => {
  const base = await site();
  for (const width of [320, 390]) {
    const { page, context } = await open(base, '/', { width, height: 740 });
    await page.waitForSelector('.empty__title');
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    assert.ok(overflow <= 0, `${width}px overflows by ${overflow}px`);
    await context.close();
  }
});

test('plans: three monthly plans with real PayPal totals, no video counts, no countdown; checkout opens complete', async () => {
  const { page, errors } = await open(await site({ signedIn: true }));
  await page.locator('.meter .btn').click();
  await page.waitForSelector('.plan:has-text("$24.99")');
  const text = await page.locator('.modal').innerText();
  assert.match(text, /\$9\.99/);
  assert.match(text, /\$49\.99/);
  assert.match(text, /Most popular/);
  assert.match(text, /7,000 credits/);
  assert.doesNotMatch(text, /videos?\b.*≈|≈ \d+ videos?|messages ·|expires|left only|hurry|countdown|first purchase/i);
  assert.doesNotMatch(text, /Add credits now/, 'free accounts are not offered top-ups');
  await page.locator('.plan--popular .btn').click();
  // The window appears only when the payment fields are in place.
  await page.waitForSelector('.modal-backdrop:not(.modal-backdrop--preparing) .co');
  assert.equal(await page.locator('[data-fake-field="1234 1234 1234 1234"]').count(), 1, 'card number field is ready when the window shows');
  assert.match(await page.locator('.co__summary').innerText(), /7,000/);
  assert.match(await page.locator('.co__buy').innerText(), /Subscribe · \$24\.99\/mo/);
  assert.match(page.url(), /^http:\/\/127\.0\.0\.1/, 'still on the site, never sent to a PayPal page');
  await page.locator('.co__buy').click();
  await page.waitForSelector('.co__done');
  await page.waitForSelector('.thanks');
  assert.deepEqual(errors, []);
});

test('members: the current plan shows, bigger plans say Upgrade, and out of credits offers the covering top-up', async () => {
  const { page } = await open(await site({ signedIn: true, credits: 600, pro: true }), '/c/11111111-1111-4111-8111-111111111111');
  assert.match(await page.locator('.meter').innerText(), /Plus/i);
  await page.locator('.card__foot .btn--primary').first().click();
  // Running out opens the window by itself: add credits first, bigger plans below.
  await page.waitForSelector('.modal .pack');
  assert.match(await page.locator('.modal').innerText(), /Need more credits\?[\s\S]*You need 1,200 more credits/);
  assert.match(await page.locator('.modal').innerText(), /more usage than Free/);
  await page.locator('.modal__close').click();
  await page.waitForSelector('.notice .btn--primary:has-text("credits ·")');
  assert.match(await page.locator('.notice').innerText(), /You need 1,200 more credits/);
  assert.match(await page.locator('.notice .btn--primary').innerText(), /Get 2,000 credits · \$9\.99/);
  assert.match(await page.locator('.notice').innerText(), /Upgrade plan/);
  await page.locator('.notice .btn--primary').click();
  await page.waitForSelector('.modal-backdrop:not(.modal-backdrop--preparing) .co');
  assert.match(await page.locator('.co').innerText(), /VISA|Visa/, 'the saved card is offered');
  assert.equal((await page.locator('.co__savedcard.is-on').innerText()).trim(), 'Use card', 'a new card is the default');
  assert.doesNotMatch(await page.locator('.co').innerText(), /PayPal/, 'no PayPal option for customers');
  assert.match(await page.locator('.co__buy').innerText(), /Pay \$9\.99/);
  await page.locator('.checkout__back, .modal__close').first().click().catch(() => undefined);
  await page.goto(page.url());
  await page.locator('.meter .btn').click();
  await page.waitForSelector('.plan-banner');
  assert.match(await page.locator('.plan-banner').innerText(), /You are on Plus/);
  assert.match(await page.locator('.plan--popular .btn').innerText(), /Upgrade to Pro/);
});

test('free accounts that run out see the plans first and can also buy credits once', async () => {
  const { page } = await open(await site({ signedIn: true, credits: 600 }), '/c/11111111-1111-4111-8111-111111111111');
  await page.locator('.card__foot .btn--primary').first().click();
  await page.waitForSelector('.modal .plan');
  assert.match(await page.locator('.modal').innerText(), /Choose your plan[\s\S]*10× more usage than Free[\s\S]*Or buy credits once[\s\S]*Plans give more credits for the same money/);
  assert.equal(await page.locator('.modal .pack').count(), 3, 'one-time credits are offered under the plans');
  await page.locator('.modal__close').click();
  await page.waitForSelector('.notice .btn--primary:has-text("Choose a plan")');
  assert.match(await page.locator('.notice .notice__buy').innerText(), /Buy 2,000 credits · \$9\.99/, 'the pack that covers what is missing');
  await page.locator('.notice .notice__buy').click();
  await page.waitForSelector('.modal-backdrop:not(.modal-backdrop--preparing) .co');
  assert.match(await page.locator('.co__buy').innerText(), /Pay \$9\.99/);
});

test('credits running low: a line above the chat box says so before anything fails, with credits and plans one press away', async () => {
  // Plenty of credits: nothing is shown.
  const plenty = await open(await site({ signedIn: true }));
  await plenty.page.waitForSelector('.composer');
  assert.equal(await plenty.page.locator('.creditsbar').count(), 0);
  // A free account that can no longer afford a video: plans first, buying credits second.
  const low = await open(await site({ signedIn: true, credits: 170 }));
  await low.page.waitForSelector('.creditsbar');
  assert.match(await low.page.locator('.creditsbar').innerText(), /170 credits left\.\s*A video is 250\./);
  assert.deepEqual(await low.page.locator('.creditsbar__btn').allInnerTexts(), ['See plans', 'Buy credits']);
  assert.match(await low.page.locator('.creditsbar__btn--main').innerText(), /See plans/);
  await low.page.locator('.creditsbar__btn:has-text("Buy credits")').click();
  await low.page.waitForSelector('.modal .pack');
  assert.match(await low.page.locator('.modal').innerText(), /Need more credits\?[\s\S]*Add credits now[\s\S]*Choose a plan/);
  await low.page.locator('.modal__close').click();
  // A tool that costs more than the balance starts nothing: the window opens and the box keeps what was typed.
  await pickTool(low.page, 'Website');
  await low.page.locator('.composer textarea').fill('A site for my shoe shop');
  assert.match(await low.page.locator('.composer__hint').innerText(), /You have 170 credits and this needs 800\./);
  await low.page.locator('.send--tool').click();
  await low.page.waitForSelector('.modal .plan');
  assert.match(await low.page.locator('.modal').innerText(), /You need 630 more credits/);
  assert.equal(lastServer.lastStart, undefined, 'nothing was started');
  await low.page.locator('.modal__close').click();
  assert.equal(await low.page.locator('.composer textarea').inputValue(), 'A site for my shoe shop');
  // It can be hidden.
  await low.page.locator('.creditsbar__x').click();
  assert.equal(await low.page.locator('.creditsbar').count(), 0);
  assert.deepEqual(low.errors, []);
  // A member: buying credits first, a bigger plan second. Out of credits says so.
  const member = await open(await site({ signedIn: true, credits: 0, pro: true }));
  await member.page.waitForSelector('.creditsbar--out');
  assert.match(await member.page.locator('.creditsbar').innerText(), /You are out of credits\./);
  assert.deepEqual(await member.page.locator('.creditsbar__btn').allInnerTexts(), ['Buy credits', 'Upgrade plan']);
  assert.match(await member.page.locator('.creditsbar__btn--main').innerText(), /Buy credits/);
  await member.page.locator('.creditsbar__btn:has-text("Upgrade plan")').click();
  await member.page.waitForSelector('.modal .plan--popular');
  assert.match(await member.page.locator('.plan--popular .btn').innerText(), /Upgrade to Pro/);
});

test('connectors: connect a store and a Zap, pick a product from the chat box, send a result', async () => {
  const { page, errors } = await open(await site({ signedIn: true }), '/connectors');
  await page.waitForSelector('.app--card');
  assert.match(await page.locator('.page--connectors').innerText(), /Shopify[\s\S]*Zapier[\s\S]*Instagram/, 'apps that can be connected come before the ones not switched on');
  // Every app opens its own window: what it does, what it can see, then how to connect.
  await page.locator('.app--card:has-text("Shopify")').click();
  await page.waitForSelector('.connect-modal');
  assert.match(await page.locator('.connect-modal').innerText(), /With it you can[\s\S]*Pick any product[\s\S]*What Linklest can see[\s\S]*cannot see orders or customers/i);
  await page.locator('.connect-modal input').first().fill('lucerne.myshopify.com');
  await page.locator('.connect-modal input[type=password]').fill('shpat_0123456789abcdef');
  await page.locator('.connect-modal button[type=submit]').click();
  await page.waitForSelector('.modal', { state: 'detached' });
  await page.waitForSelector('.app--on:has-text("Lucerne Boutique")');
  await page.locator('.app--card:has-text("Zapier")').click();
  await page.locator('.connect-modal input').fill('https://hooks.zapier.com/hooks/catch/1/abc/');
  await page.locator('.connect-modal button[type=submit]').click();
  await page.waitForSelector('.app--on:has-text("Zapier")');
  assert.match(await page.locator('.files-tab:has-text("Connected")').innerText(), /Connected · 2/);
  // An app that is not switched on says so; it can be asked for, never faked.
  assert.equal(await page.locator('.app--card:has-text("Instagram") .app__cta--quiet').count(), 1, 'no Connect button on an app that is not switched on');
  await page.locator('.app--card:has-text("Instagram")').click();
  assert.match(await page.locator('.connect-modal').innerText(), /not switched on yet/);
  assert.equal(await page.locator('.connect-modal button:has-text("Continue with")').count(), 0);
  await page.locator('.connect-modal .modal__close').click();
  // A connected app's window offers its own actions.
  await page.locator('.app--card:has-text("Shopify")').click();
  assert.ok(await page.locator('.connect-modal button:has-text("Disconnect")').isVisible());
  await page.locator('.connect-modal .modal__close').click();
  // Search and groups.
  await page.locator('.cx-search input').fill('drive');
  assert.equal(await page.locator('.app--card').count(), 1);
  await page.locator('.cx-search input').fill('');
  await page.locator('.files-tab:has-text("Your store and your code")').click();
  assert.equal(await page.locator('.app--card').count(), 3, 'two stores and GitHub');
  await page.goto(page.url().replace('/connectors', '/'));
  await page.locator('.composer [aria-label="Attach"]').click();
  await page.locator('.menu__item:has-text("From my store")').click();
  await page.locator('.product:has-text("Air Runner")').click();
  // A picked product sets the chat box to the product tool with that product's page in it: one press away from an ad.
  await page.waitForSelector('.composer--tool[data-tool=product]');
  await page.waitForFunction(() => (document.querySelector('.composer textarea')?.value ?? '') !== '', null, { timeout: 5000 }).catch(() => undefined);
  assert.equal(await page.locator('.composer textarea').inputValue(), 'https://lucerne.example/products/air-runner');
  assert.match(await page.locator('.send--tool').innerText(), /Plan my ad/);
  assert.equal(await page.locator('.send--tool').isDisabled(), false);
  assert.deepEqual(errors, []);
});

test('connectors for a visitor: the real list without an account, the owner\'s pictures, and Connect asks to sign up', async () => {
  const { page, errors } = await open(await site({ logos: true }), '/connectors');
  await page.waitForSelector('.app--card');
  assert.equal(await page.locator('.app--card').count(), 12);
  await page.waitForSelector('.app--card:has-text("Shopify") img.plogo--img');
  assert.equal(await page.locator('.app--card:has-text("Zapier") img.plogo--img').count(), 0, 'no picture uploaded: a neutral letter tile');
  assert.equal(await page.locator('.app--card:has-text("TikTok") .pill:has-text("Coming soon")').count(), 1, 'a visitor also sees what is not switched on');
  await page.locator('.app--card:has-text("Google Drive")').click();
  await page.waitForSelector('.connect-modal');
  assert.match(await page.locator('.connect-modal').innerText(), /Sees only the files it creates/);
  await page.locator('.connect-modal .btn--primary').click();
  await page.waitForSelector('.modal input[type=email]');
  assert.match(await page.locator('.modal__title').innerText(), /Create a free account/);
  assert.deepEqual(errors, []);
});

test('finished videos offer Send to the connected apps', async () => {
  const { page } = await open(await site({ signedIn: true, connected: 'zapier,google_drive' }), '/c/11111111-1111-4111-8111-111111111111');
  const card = page.locator('.video-card').first();
  await card.waitFor();
  await card.locator('.sendto .btn').click();
  assert.match(await page.locator('.sendto .menu').innerText(), /Save to Google Drive[\s\S]*Zapier/);
});

test('My files: an earlier upload goes back into the chat box', async () => {
  const { page, errors } = await open(await site({ signedIn: true }));
  await page.locator('.composer [aria-label="Attach"]').click();
  await page.locator('.menu__item:has-text("My files")').click();
  await page.waitForSelector('.file-tile');
  assert.match(await page.locator('.files-modal').innerText(), /Uploaded[\s\S]*Made with Linklest/);
  await page.locator('.file-tile').first().click();
  await page.locator('.files-foot .btn--primary').click();
  await page.waitForSelector('.modal', { state: 'detached' });
  await page.waitForSelector('.composer__file');
  assert.equal(await page.locator('.composer__file').count(), 1);
  assert.deepEqual(errors, []);
});

test('Examples: a gallery in the sidebar; open one and start your own from it', async () => {
  const { page, errors } = await open(await site({ signedIn: true }), '/');
  await page.locator('.nav-item:has-text("Examples")').click();
  await page.waitForSelector('button.ex-tile');
  assert.equal(await page.locator('button.ex-tile').count(), 3, 'items without a picture are left out');
  await page.locator('.files-tab:has-text("Interior")').click();
  assert.equal(await page.locator('button.ex-tile').count(), 1);
  await page.locator('button.ex-tile').first().click();
  await page.waitForSelector('.ex-view');
  await page.locator('.ex-view .btn--primary').click();
  await page.waitForSelector('.ex-view', { state: 'detached' });
  await page.waitForSelector('.composer--tool[data-tool=room]');
  await page.waitForFunction(() => /Like this: Japandi living room/.test(document.querySelector('.composer textarea')?.value ?? ''), null, { timeout: 5000 }).catch(() => undefined);
  assert.match(await page.locator('.composer textarea').inputValue(), /Like this: Japandi living room/, 'the example comes along as the description');
  assert.equal(await page.locator('.send--tool').isDisabled(), true, 'the room tool waits for a photo');
  assert.match(await page.locator('.composer__hint').innerText(), /Add a photo of the room/);
  assert.deepEqual(errors, []);
});

// Tools are picked in the chat box (the sidebar has no Create buttons).
const pickTool = async (page, name) => {
  await page.locator('.toolpick__btn').click();
  await page.locator('.toolpick__item').filter({ has: page.locator('.toolpick__text > span', { hasText: new RegExp(`^${name}$`) }) }).click();
};
const pickOption = async (page, key, label) => {
  await page.locator(`[data-option=${key}]`).click();
  await page.locator(`.menu--up .menu__item:has-text("${label}")`).click();
};

test('tools: picking Image, Video or Website sets the chat box itself; no window, no page, nothing typed for you', async () => {
  const { page, errors } = await open(await site({ signedIn: true }));
  // The sidebar does not repeat the tools: they are picked in the box.
  for (const label of ['Create image', 'Create video', 'Build a website']) assert.equal(await page.locator(`.nav-item:has-text("${label}")`).count(), 0, `${label} is not in the sidebar`);
  assert.deepEqual((await page.locator('.sidebar__nav .nav-item').allInnerTexts()).map((text) => text.trim()).filter(Boolean), ['New chat', 'Examples', 'Projects', 'Connectors', 'Features']);
  // Image: the chat box becomes the image tool, with its choices as small menus and its price on the button.
  await pickTool(page, 'Image');
  await page.waitForSelector('.composer--tool[data-tool=image]');
  assert.equal(await page.locator('.modal').count(), 0, 'no window opens');
  assert.equal(new URL(page.url()).pathname, '/', 'and no page');
  assert.equal(await page.locator('.composer textarea').inputValue(), '', 'nothing is written into the box');
  assert.equal(await page.locator('.composer textarea').getAttribute('placeholder'), 'Describe the image…');
  assert.equal((await page.locator('.toolpick__btn').innerText()).trim(), 'Image');
  assert.equal(await page.locator('.send--tool').isDisabled(), true, 'nothing to make yet');
  assert.match(await page.locator('.composer__hint').innerText(), /Say what you want/);
  await page.locator('.composer textarea').fill('A white sneaker on wet asphalt at golden hour');
  await pickOption(page, 'shape', 'Vertical');
  await pickOption(page, 'look', 'Cinematic');
  assert.match(await page.locator('.send--tool').innerText(), /Create image\s*80 credits/);
  assert.match(await page.locator('.composer__hint').innerText(), /80 credits when it starts/);
  await page.locator('.send--tool').click();
  await page.waitForURL(/\/c\/66666666-/);
  assert.deepEqual([lastServer.lastStart.tool, lastServer.lastStart.format, lastServer.lastStart.prompt], ['image', '9:16', 'A white sneaker on wet asphalt at golden hour']);
  assert.match(lastServer.lastStart.style, /cinematic/);
  await page.waitForSelector('.media img, .card img', { timeout: 8000 });
  assert.equal(await page.locator('.composer textarea').inputValue(), '');
  assert.equal(await page.locator('.composer--tool').count(), 0, 'afterwards the box is a plain message again');
  assert.equal(await page.locator('.msg__actions [aria-label="Regenerate"], .msg__actions [aria-label="Try again"]').count(), 0, 'a card drawn without the AI has no "try again" that would send it to the AI');

  // Create video: the format, the length and the sound are in the box. Described in words it is generated and each
  // length shows its price; with a link it is filmed from the real site at one price, whatever the length.
  await page.locator('.nav-item:has-text("New chat")').click();
  await pickTool(page, 'Video');
  await page.waitForSelector('.composer--tool[data-tool=video]');
  assert.equal(new URL(page.url()).pathname, '/', 'a fresh chat');
  await page.locator('.composer textarea').fill('A calm morning in our new café');
  await page.locator('[data-option=seconds]').click();
  assert.match(await page.locator('.menu--up .menu__item:has-text("30 s")').innerText(), /3,300 credits/, 'each length shows its price');
  await page.keyboard.press('Escape');
  assert.match(await page.locator('.composer__hint').innerText(), /1,800 credits, only when you press Create/);
  await page.locator('.composer textarea').fill('allbirds.com/products/mens-tree-runners the summer offer');
  await page.waitForSelector('.link-chip__title:has-text("Tree Runners")');
  assert.equal(await page.locator('.ideas').count(), 0, 'the tool says what to make, so the link offers no other ideas');
  await pickOption(page, 'goal', 'Instagram Reel');
  await page.locator('[data-option=seconds]').click();
  assert.doesNotMatch(await page.locator('.menu--up .menu__item:has-text("30 s")').innerText(), /credits/, 'a filmed video has one price');
  await page.locator('.menu--up .menu__item:has-text("30 s")').click();
  assert.match(await page.locator('[data-option=seconds]').innerText(), /30 s/);
  assert.match(await page.locator('.composer__hint').innerText(), /250 credits, only when you press Create/, 'the price of a video filmed from the link');
  // A full promo: longer, touring the site, at its own price.
  await page.locator('[data-option=seconds]').click();
  assert.match(await page.locator('.menu--up .menu__item:has-text("90 s")').innerText(), /full promo · 750 credits/);
  await page.locator('.menu--up .menu__item:has-text("60 s")').click();
  assert.match(await page.locator('.composer__hint').innerText(), /500 credits, only when you press Create/);
  await pickOption(page, 'seconds', '30 s');
  await page.locator('.composer textarea').press('Enter');
  await page.waitForSelector('.think');
  assert.equal(lastServer.lastChat.text, 'Make a 30-second Instagram Reel (9:16, with voiceover) from this link: https://allbirds.com/products/mens-tree-runners\nFocus on: the summer offer');
  await page.waitForSelector('text=Your feet called', { timeout: 15_000 });

  // Build a website: website or app, the type and the look are choices; the words say whose it is.
  await page.locator('.nav-item:has-text("New chat")').click();
  await pickTool(page, 'Website');
  await page.waitForSelector('.composer--tool[data-tool=site]');
  await pickOption(page, 'kind', 'Mobile app');
  await pickOption(page, 'type', 'Booking');
  assert.equal(await page.locator('.composer textarea').getAttribute('placeholder'), 'Describe the app…');
  await page.locator('.composer textarea').fill('For my barber shop in Jerusalem');
  assert.match(await page.locator('.send--tool').innerText(), /Build app\s*800 credits/);
  await page.locator('.send--tool').click();
  await page.waitForSelector('.site--building, .site-live, .site', { timeout: 8000 });
  assert.deepEqual([lastServer.lastStart.tool, lastServer.lastStart.kind], ['site', 'app']);
  assert.match(lastServer.lastStart.prompt, /^A booking site or app.*For my barber shop in Jerusalem$/);
  assert.deepEqual(errors, []);
});

test('tools: starter cards, categories and "Try it" set the chat box with their choices; a room needs its photo', async () => {
  const { page, errors } = await open(await site({ signedIn: true }));
  await page.locator('.starter:has-text("TikTok ad")').click();
  await page.waitForSelector('.composer--tool[data-tool=video]');
  assert.match(await page.locator('[data-option=goal]').innerText(), /TikTok/);
  assert.match(await page.locator('[data-option=seconds]').innerText(), /15 s/);
  assert.equal(await page.locator('.composer textarea').inputValue(), '', 'the card did not write into the box');
  assert.equal(await page.locator('.modal').count(), 0);
  // A category sets the box to its tool; its cards make the finer choices.
  await page.locator('.tab:has-text("Interior design")').click();
  await page.waitForSelector('.composer--tool[data-tool=room]');
  await page.locator('.starter:has-text("Japandi living room")').click();
  assert.match(await page.locator('[data-option=style]').innerText(), /Japandi/);
  assert.equal(await page.locator('.send--tool').isDisabled(), true);
  assert.match(await page.locator('.composer__hint').innerText(), /Add a photo of the room/);
  assert.equal(await page.locator('.composer__hint-btn').count(), 1, 'the missing photo is one press away');
  await page.locator('.composer input[type=file]').setInputFiles(PHOTO);
  await page.waitForSelector('.composer__file img');
  assert.match(await page.locator('.send--tool').innerText(), /Redesign\s*80 credits/);
  await page.locator('.send--tool').click();
  await page.waitForURL(/\/c\/66666666-/);
  assert.deepEqual([lastServer.lastStart.tool, lastServer.lastStart.style, lastServer.lastStart.attachments.length], ['room', 'Japandi', 1]);
  // A redesign shows the room before and after under one handle, by pointer or by keyboard.
  await page.waitForSelector('.compare');
  assert.deepEqual(await page.locator('.compare__tag').allInnerTexts(), ['Before', 'After']);
  await page.locator('.compare__handle').focus();
  await page.keyboard.press('ArrowLeft');
  assert.equal(await page.locator('.compare__handle').getAttribute('aria-valuenow'), '45');
  const box = await page.locator('.compare').boundingBox();
  await page.mouse.click(box.x + box.width * 0.8, box.y + box.height / 2);
  assert.ok(Number(await page.locator('.compare__handle').getAttribute('aria-valuenow')) >= 75, 'a press moves the handle there');

  // Inside a chat: Tools in the box lists everything; what is made lands in the same chat.
  await page.locator('.chat-item:has-text("Sneaker TikTok ad")').click();
  await page.waitForSelector('.thread .msg, .thread__inner > *');
  await page.locator('.composer textarea').fill('A flat-lay of the shoe box');
  await page.locator('.toolpick__btn').click();
  assert.equal(await page.locator('.toolpick__item').count(), 8, 'every tool is one press away');
  await page.keyboard.press('Escape');
  await pickTool(page, 'Image');
  await page.waitForSelector('.composer--tool[data-tool=image]');
  assert.equal(await page.locator('.composer textarea').inputValue(), 'A flat-lay of the shoe box', 'picking a tool keeps what was typed');
  await page.locator('.send--tool').click();
  await page.waitForSelector('.composer--tool', { state: 'detached' });
  assert.equal(lastServer.lastStart.chatId, '11111111-1111-4111-8111-111111111111', 'it continues the open chat');
  assert.match(new URL(page.url()).pathname, /\/c\/11111111-/);
  assert.ok(await page.locator('text=Your feet called').count() > 0, 'the earlier messages are still there');

  // The x on the tool goes back to a plain message.
  await pickTool(page, 'Voice & copy');
  await page.locator('.toolpick__x').click();
  assert.equal(await page.locator('.composer--tool').count(), 0);
  assert.equal(await page.locator('.model__btn').count(), 1);

  // Features page: "Try it" sets a fresh chat to that feature's tool.
  await page.locator('.nav-item:has-text("Features")').click();
  await page.locator('#fx-architecture .btn--primary').click();
  await page.waitForSelector('.composer--tool[data-tool=render]');
  assert.equal(new URL(page.url()).pathname, '/');
  assert.match(await page.locator('.composer__hint').innerText(), /Add your floor plan or sketch/);
  assert.deepEqual(errors, []);
});

test('tools: a visitor can set everything; creating asks for a free account and then goes on by itself', async () => {
  const { page, errors } = await open(await site());
  await pickTool(page, 'Image');
  await page.waitForSelector('.composer--tool[data-tool=image]');
  await page.locator('.composer textarea').fill('A poster for a summer sale');
  assert.match(await page.locator('.composer__hint').innerText(), /free account is needed/i);
  await page.locator('.send--tool').click();
  await page.waitForSelector('.modal input[type=email]');
  assert.match(await page.locator('.modal__title').innerText(), /Create a free account/);
  assert.equal(lastServer.lastStart, undefined, 'nothing was started without an account');
  // Closing the window by hand drops it: signing in later from somewhere else must not start anything.
  await page.locator('.modal .modal__close').click();
  await page.waitForSelector('.modal', { state: 'detached' });
  assert.equal(await page.locator('.composer textarea').inputValue(), 'A poster for a summer sale', 'the box keeps everything');
  // Pressing the button again and signing up carries on.
  await page.locator('.send--tool').click();
  await page.locator('.modal input[type=email]').fill('someone@example.com');
  await page.locator('.modal button[type=submit]').click();
  await page.waitForSelector('.field--code');
  await page.locator('.field--code').fill('123456');
  await page.waitForSelector('.modal', { state: 'detached', timeout: 3000 });
  await page.waitForURL(/\/c\/66666666-/);
  assert.equal(lastServer.lastStart.prompt, 'A poster for a summer sale');
  await page.waitForFunction(() => document.querySelector('.composer textarea')?.value === '');
  await page.waitForSelector('.media img, .card img', { timeout: 8000 });
  assert.deepEqual(errors, []);
});

test('tools on a phone: the choices take their own line, menus stay on screen, nothing is wider than the screen', async () => {
  for (const width of [390, 320]) {
    const { page, errors } = await open(await site({ signedIn: true }), '/', { width, height: 760 });
    await page.locator('.starter').first().click();
    await page.waitForSelector('.composer--tool');
    await page.waitForTimeout(600);
    const box = await page.locator('.composer').boundingBox();
    assert.ok(box.x >= 0 && box.x + box.width <= width, `the box fits at ${width}`);
    for (const pill of await page.locator('.composer .pillbtn').all()) {
      const at = await pill.boundingBox();
      assert.ok(at.x >= 0 && at.x + at.width <= width, `a choice is off screen at ${width}`);
    }
    const send = await page.locator('.send--tool').boundingBox();
    assert.ok(send.x + send.width <= width && send.y + send.height <= 760, 'the button is on screen');
    await page.locator('.composer .optmenu .pillbtn').last().click();
    const menu = await page.locator('.menu--up').boundingBox();
    assert.ok(menu.x >= 0 && menu.x + menu.width <= width && menu.y >= 0, `the menu stays on screen at ${width}`);
    await page.keyboard.press('Escape');
    await page.locator('.toolpick__btn').click();
    const tools = await page.locator('.menu--up').boundingBox();
    assert.ok(tools.x >= 0 && tools.x + tools.width <= width && tools.y >= 0, `the tools menu stays on screen at ${width}`);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true, 'no sideways scrolling');
    assert.deepEqual(errors, []);
  }
});

test('websites: a plan with its price, a live build you can watch, then preview, code and versions', async () => {
  const { page, errors } = await open(await site({ signedIn: true }), '/c/11111111-1111-4111-8111-111111111111');
  const draft = page.locator('.site--draft').first();
  await draft.waitFor();
  assert.match(await draft.innerText(), /Lucerne Shoes[\s\S]*Cart and checkout[\s\S]*Build · 800 credits/);
  const ready = page.locator('.site--ready').first();
  await ready.locator('.site-frame iframe').waitFor();
  assert.equal(await ready.locator('.site-frame iframe').getAttribute('sandbox'), 'allow-scripts allow-forms allow-popups allow-modals allow-downloads', 'the preview never shares Linklest\'s origin');
  await ready.locator('.site-devices button[title="Phone"]').click();
  assert.equal(await ready.locator('.site-frame--phone').count(), 1);
  await ready.locator('.site-tabs button:has-text("Code")').click();
  await ready.locator('.site-code pre').waitFor();
  assert.match(await ready.locator('.site-code__files').innerText(), /index\.html[\s\S]*app\.js[\s\S]*styles\.css/);
  assert.match(await ready.locator('.site-versions').innerText(), /Version 2[\s\S]*Version 1/);
  await draft.locator('.card__foot .btn--primary').click();
  await page.waitForSelector('.site--building .site-files li');
  await page.waitForSelector('.site--building iframe[srcdoc]');
  await page.waitForSelector('.site-ready', { timeout: 8000 });
  assert.deepEqual(errors, []);
});

test('video of a link: the site\'s own code can be added (GitHub link or zip) and goes with the request', async () => {
  const { page, errors } = await open(await site({ signedIn: true }));
  await pickTool(page, 'Video');
  assert.equal(await page.locator('[data-option=code]').count(), 0, 'code is for a video of a link: not offered before there is one');
  await page.locator('.composer textarea').fill('allbirds.com/products/mens-tree-runners');
  await page.waitForSelector('[data-option=code]');
  assert.match(await page.locator('[data-option=code]').innerText(), /Add code/);
  // The style of the film is the person's to choose; Auto fits the site.
  assert.match(await page.locator('[data-option=look]').innerText(), /Auto style/);
  await page.locator('[data-option=code]').click();
  assert.match(await page.locator('.codemenu__panel').innerText(), /never run, never shared/);
  // A private repository: the reason is shown where the person is, and nothing is attached.
  await page.locator('.codemenu__row input').fill('github.com/acme/private-shop');
  await page.locator('.codemenu__row button').click();
  await page.waitForSelector('.codemenu__error');
  assert.match(await page.locator('.codemenu__error').innerText(), /private[\s\S]*upload a \.zip/i);
  await page.locator('.codemenu__row input').fill('github.com/acme/shop');
  await page.locator('.codemenu__row button').click();
  await page.waitForFunction(() => /acme\/shop/.test(document.querySelector('[data-option=code]')?.textContent ?? ''));
  assert.deepEqual(lastServer.lastCode, { repo: 'github.com/acme/shop' });
  await page.locator('.composer textarea').press('Enter');
  await page.waitForSelector('.think');
  assert.equal(lastServer.lastChat.code, '11111111-1111-4111-8111-111111111111', 'the read goes with this request');
  assert.match(lastServer.lastChat.text, /from this link: https:\/\/allbirds\.com/);
  assert.doesNotMatch(lastServer.lastChat.text, /look:/, 'on Auto the film chooses its own style');
  // The chat list is names only: no picture that can fail to load.
  assert.equal(await page.locator('.chat-item img').count(), 0);
  assert.deepEqual(errors, []);
});

test('memory: the person sees what is kept about them, forgets one note or all, and can turn it off', async () => {
  const { page, errors } = await open(await site({ signedIn: true }));
  await page.locator('.account').click();
  await page.locator('.menu__item:has-text("Settings")').click();
  await page.locator('.settings__tab:has-text("Memory")').click();
  await page.waitForSelector('.memory__list li');
  assert.equal(await page.locator('.memory__list li').count(), 2);
  assert.match(await page.locator('.memory').innerText(), /Only you and your own chats can see it[\s\S]*Lucerne Boutique[\s\S]*Passwords, card numbers and codes are never kept/);
  await page.locator('.memory__list li:has-text("vertical videos") .link').click();
  await page.waitForFunction(() => document.querySelectorAll('.memory__list li').length === 1);
  await page.locator('.memory__switch input').click();
  await page.waitForFunction(() => document.querySelector('.memory__switch input')?.checked === false);
  await page.locator('.memory .btn:has-text("Forget everything")').click();
  await page.waitForSelector('.memory__empty');
  assert.deepEqual(errors, []);
  // A visitor finds the prices from the top bar (the sidebar no longer lists Pricing).
  const visitor = await open(await site());
  await visitor.page.locator('.topbar__pricing').click();
  await visitor.page.waitForSelector('.page--pricing');
});

test('a visitor can talk without an account: few messages left are announced, and at none the box asks to sign up and keeps the words', async () => {
  // Two left: nothing is said before the visitor starts talking; after a message the bar counts down and says the chat is kept.
  let visit = await open(await site({ guestLeft: 2 }));
  assert.equal(await visit.page.locator('[data-guest-left]').count(), 0);
  await visit.page.locator('.composer textarea').fill('hi there');
  await visit.page.locator('.composer textarea').press('Enter');
  await visit.page.waitForSelector('[data-guest-left]');
  assert.match(await visit.page.locator('[data-guest-left]').innerText(), /free messages? left today\.[\s\S]*This chat stays with you/);
  assert.equal(lastServer.lastChat.text, 'hi there', 'the message went out: a visitor needs no account to talk');
  // None left: the bar says so, and sending opens the sign-up window without losing what was typed or calling the AI.
  visit = await open(await site({ guestLeft: 0 }));
  await visit.page.waitForSelector('[data-guest-left="0"]');
  assert.match(await visit.page.locator('[data-guest-left]').innerText(), /used today’s free messages/);
  await visit.page.locator('.composer textarea').fill('one more question about my shop');
  await visit.page.locator('.composer textarea').press('Enter');
  await visit.page.waitForSelector('.modal');
  assert.equal(await visit.page.locator('.composer textarea').inputValue(), 'one more question about my shop');
  assert.equal(lastServer.lastChat, undefined, 'nothing was sent');
  assert.deepEqual(visit.errors, []);
});

test('a map link becomes a place with its street photos and what to make from them; a shop that cannot be read asks for photos', async () => {
  const { page, errors } = await open(await site({ signedIn: true }));
  await page.locator('.composer textarea').fill('https://www.google.com/maps?q=W644+PG6+Lucerne+Boutique,+Ramallah');
  await page.locator('.composer textarea').press('Enter');
  await page.waitForSelector('.place');
  assert.equal(await page.locator('.place .link-card__title').innerText(), 'Lucerne Boutique, Ramallah');
  assert.equal(await page.locator('.place__photos img').count(), 3);
  assert.match(await page.locator('.place__credit').innerText(), /Mapillary, photo by someone, June 2021/, 'whose photo it is and how old always shows');
  assert.match(await page.locator('.step').first().innerText(), /Found Lucerne Boutique, Ramallah/);
  // The first photo is the large one; none is squeezed or cut off the card.
  const sizes = await page.locator('.place__photos a').evaluateAll((items) => items.map((item) => { const box = item.getBoundingClientRect(); return [Math.round(box.width), Math.round(box.height)]; }));
  assert.ok(sizes[0][0] > sizes[1][0] * 1.5 && sizes.every(([w, h]) => w > 100 && h > 80), JSON.stringify(sizes));
  await page.waitForSelector('.place .card__foot .btn--primary');
  await page.locator('.place .card__foot .btn--primary').click();
  await page.waitForFunction(() => document.querySelectorAll('.msg--user').length === 2);
  assert.match(lastServer.lastChat.text, /^Redesign the front of Lucerne Boutique, Ramallah from the street photo/);

  // No street photo: nothing is invented, the person's own photo is asked for with one button that opens the picker.
  const bare = await open(await site({ signedIn: true, noPhotos: true }));
  await bare.page.locator('.composer textarea').fill('https://www.google.com/maps?q=Somewhere+far');
  await bare.page.locator('.composer textarea').press('Enter');
  await bare.page.waitForSelector('.place .card__foot .btn--primary');
  assert.equal(await bare.page.locator('.place__photos').count(), 0);
  assert.match(await bare.page.locator('.place__credit').innerText(), /No street photo exists for this place yet/);
  const [picker] = await Promise.all([bare.page.waitForEvent('filechooser'), bare.page.locator('.place .card__foot .btn--primary').click()]);
  assert.ok(picker);

  const shop = await open(await site({ signedIn: true }));
  await shop.page.locator('.composer textarea').fill('make an ad for https://closed-shop.example/item/9');
  await shop.page.locator('.composer textarea').press('Enter');
  await shop.page.waitForSelector('.notice .btn--primary');
  assert.match(await shop.page.locator('.notice').innerText(), /does not let its pages be read[\s\S]*Add photos/);
  assert.match(await shop.page.locator('.step--warn').innerText(), /closed-shop\.example/);
  const [chooser] = await Promise.all([shop.page.waitForEvent('filechooser'), shop.page.locator('.notice .btn--primary').click()]);
  assert.ok(chooser);
  assert.deepEqual([...errors, ...bare.errors, ...shop.errors], []);
});

test('typing on a phone: every letter stays in its box, nothing jumps, and no box is small enough to zoom the page', async () => {
  const phone = { width: 390, height: 780 };
  const { page, errors } = await open(await site(), '/', phone);
  await page.getByRole('button', { name: 'Log in' }).first().click();
  await page.waitForSelector('.modal input[type=email]');
  const box = page.locator('.modal input[type=email]');
  await box.click();
  // A window that sets up its focus again on every keystroke throws the cursor out of the box: on a phone the
  // keyboard drops and the page jumps after each letter. Nothing may leave the box while a person types.
  await page.evaluate(() => {
    window.__lost = 0;
    window.__moved = 0;
    const el = document.querySelector('.modal input[type=email]');
    const top = el.getBoundingClientRect().top;
    el.addEventListener('blur', () => { window.__lost += 1; });
    window.__check = () => { window.__moved = Math.max(window.__moved, Math.abs(el.getBoundingClientRect().top - top)); };
  });
  for (const letter of 'me@shop.co') { await page.keyboard.type(letter); await page.evaluate(() => window.__check()); }
  assert.equal(await page.evaluate(() => window.__lost), 0, 'the cursor never left the box');
  assert.ok(await page.evaluate(() => window.__moved) < 2, 'the box never moved under the finger');
  assert.equal(await box.inputValue(), 'me@shop.co');
  assert.equal(await page.evaluate(() => document.activeElement === document.querySelector('.modal input[type=email]')), true);
  // A phone capitalizes and "corrects" the first word unless told not to: an address must arrive as typed.
  assert.equal(await box.getAttribute('autocapitalize'), 'none');
  assert.equal(await box.getAttribute('autocorrect'), 'off');

  // The code box too, and then every box the app shows on a phone: under 16px the browser zooms the page in and stays.
  await page.locator('.modal button[type=submit]').click();
  await page.waitForSelector('.field--code');
  await page.locator('.field--code').click();
  await page.evaluate(() => { window.__lost2 = 0; document.querySelector('.field--code').addEventListener('blur', () => { window.__lost2 += 1; }); });
  for (const digit of '12345') await page.keyboard.type(digit);
  assert.equal(await page.evaluate(() => window.__lost2), 0, 'the cursor stays in the code box');
  assert.equal(await page.locator('.field--code').inputValue(), '12345');
  const small = await page.evaluate(() => [...document.querySelectorAll('input:not([type=file]):not([type=checkbox]):not([type=radio]), textarea, select')]
    .filter((el) => el.offsetParent !== null && parseFloat(getComputedStyle(el).fontSize) < 16)
    .map((el) => (el.className || el.type) + ' ' + getComputedStyle(el).fontSize));
  assert.deepEqual(small, [], 'no box on a phone is small enough to make the browser zoom');
  assert.deepEqual(errors, []);
});

test('signing in closes the window at once and removes the sign-up card', async () => {
  const { page } = await open(await site());
  await page.getByRole('button', { name: 'Log in' }).click();
  await page.locator('.modal input[type=email]').fill('someone@example.com');
  await page.locator('.modal button[type=submit]').click();
  await page.waitForSelector('.field--code', { timeout: 1000 });
  await page.locator('.field--code').fill('123456');
  await page.waitForSelector('.modal', { state: 'detached', timeout: 3000 });
});

test('owner cockpit: admins see money and settings; others are asked to sign in', async () => {
  const owner = await open(await site({ signedIn: true, admin: true }), '/admin');
  await owner.page.waitForSelector('.tile');
  assert.match(await owner.page.locator('.cockpit').innerText(), /Profit/);
  await owner.page.getByRole('button', { name: 'Money' }).click();
  assert.match(await owner.page.locator('.cockpit').innerText(), /PayPal fees/);
  await owner.page.getByRole('button', { name: 'Visitors' }).click();
  assert.match(await owner.page.locator('.cockpit').innerText(), /New visitors/);
  await owner.page.getByRole('button', { name: 'Users', exact: true }).click();
  await owner.page.waitForSelector('text=sara@example.com');
  // Connected apps: the owner adds each app's picture and switches the sign-in apps on, with no server change.
  await owner.page.getByRole('button', { name: 'Connected apps' }).click();
  await owner.page.waitForSelector('.apps-admin__row');
  assert.equal(await owner.page.locator('.apps-admin__row').count(), 12);
  await owner.page.locator('.apps-admin__row:has-text("Shopify") input[type=file]').setInputFiles(PHOTO);
  await owner.page.waitForSelector('.apps-admin__row:has-text("Shopify") img.apps-admin__logo');
  assert.deepEqual(lastServer.lastApps.logos, { shopify: '/icon-192.png' });
  const meta = owner.page.locator('.apps-keys__group:has-text("Meta")');
  assert.match(await meta.innerText(), /Not set[\s\S]*Instagram, Facebook Page[\s\S]*oauth\/instagram\/callback/);
  assert.equal(await meta.locator('.btn--primary').isDisabled(), true, 'nothing to save yet');
  await meta.locator('input').first().fill('1234567890');
  await meta.locator('input[type=password]').fill('app-secret-value');
  await meta.locator('.btn--primary').click();
  await owner.page.waitForSelector('.apps-keys__group:has-text("Meta") .pill--on');
  assert.equal(await meta.locator('input[type=password]').inputValue(), '', 'a saved secret is never shown again');
  assert.equal(await owner.page.locator('.apps-admin__row:has-text("Instagram") small').first().innerText(), 'Can be connected');
  // Each company's own brand page is one press away; a webhook is not a company and has none.
  assert.equal(await owner.page.locator('.apps-admin__row:has-text("Instagram") small a').getAttribute('href'), 'https://about.meta.com/brand/resources/instagram');
  assert.equal(await owner.page.locator('.apps-admin__row small a').count(), 10);
  assert.deepEqual(owner.errors, []);
  const visitor = await open(await site(), '/admin');
  await visitor.page.waitForSelector('.cockpit--center');
});
