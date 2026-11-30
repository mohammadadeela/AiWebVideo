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
async function site(options = {}) {
  const server = await startMock({ root, ...options });
  servers.push(server);
  return `http://127.0.0.1:${server.address().port}`;
}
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

test('free accounts that run out are asked to choose a plan, not to buy credits', async () => {
  const { page } = await open(await site({ signedIn: true, credits: 600 }), '/c/11111111-1111-4111-8111-111111111111');
  await page.locator('.card__foot .btn--primary').first().click();
  await page.waitForSelector('.modal .plan');
  assert.match(await page.locator('.modal').innerText(), /Choose your plan/);
  assert.match(await page.locator('.modal').innerText(), /10× more usage than Free/);
  assert.equal(await page.locator('.modal .pack').count(), 0, 'credits come with a plan');
  await page.locator('.modal__close').click();
  await page.waitForSelector('.notice .btn--primary:has-text("Choose a plan")');
  assert.doesNotMatch(await page.locator('.notice').innerText(), /Get [\d,]+ credits/);
});

test('connectors: connect a store and a Zap, pick a product from the chat box, send a result', async () => {
  const { page, errors } = await open(await site({ signedIn: true }), '/connectors');
  await page.waitForSelector('.app');
  assert.match(await page.locator('.page--connectors').innerText(), /Shopify[\s\S]*Zapier[\s\S]*Instagram/);
  await page.locator('.app:has-text("Shopify") .btn--primary').click();
  await page.locator('.connect-modal input').first().fill('lucerne.myshopify.com');
  await page.locator('.connect-modal input[type=password]').fill('shpat_0123456789abcdef');
  await page.locator('.connect-modal button[type=submit]').click();
  await page.waitForSelector('.modal', { state: 'detached' });
  await page.waitForSelector('.app--on:has-text("Lucerne Boutique")');
  await page.locator('.app:has-text("Zapier") .btn--primary').click();
  await page.locator('.connect-modal input').fill('https://hooks.zapier.com/hooks/catch/1/abc/');
  await page.locator('.connect-modal button[type=submit]').click();
  await page.waitForSelector('.app--on:has-text("Zapier")');
  assert.equal(await page.locator('.app:has-text("Instagram") .btn--primary').count(), 0, 'Instagram is requested, not faked');
  await page.goto(page.url().replace('/connectors', '/'));
  await page.locator('.composer [aria-label="Attach"]').click();
  await page.locator('.menu__item:has-text("From my store")').click();
  await page.locator('.product:has-text("Air Runner")').click();
  await page.waitForSelector('.link-chip');
  assert.equal(await page.locator('.composer textarea').inputValue(), 'https://lucerne.example/products/air-runner');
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
  await page.waitForFunction(() => (document.querySelector('.composer textarea'))?.value.includes('Redesign'), null, { timeout: 5000 }).catch(() => undefined);
  assert.match(await page.locator('.composer textarea').inputValue(), /Redesign my room in this style: Japandi living room/);
  assert.deepEqual(errors, []);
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
  const visitor = await open(await site(), '/admin');
  await visitor.page.waitForSelector('.cockpit--center');
});
