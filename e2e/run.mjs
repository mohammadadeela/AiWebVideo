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

test('empty page: brand, tagline, composer, four idea cards, Log in and Sign up — and nothing else above the fold', async () => {
  const { page, errors } = await open(await site());
  await page.waitForSelector('.empty__title');
  assert.equal(await page.locator('.empty__title').innerText(), 'Paste a link. Get a video.');
  assert.equal(await page.locator('.chip--idea').count(), 4);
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

test('upgrade: real PayPal totals, the first-purchase bonus, and no countdown', async () => {
  const { page } = await open(await site({ signedIn: true }));
  await page.locator('.meter .btn').click();
  await page.waitForSelector('.pack:has-text("$5.99")');
  const text = await page.locator('.modal').innerText();
  assert.match(text, /\$40\.99/);
  assert.match(text, /\$5\.99/);
  assert.match(text, /\+50% credits on your first purchase/);
  assert.doesNotMatch(text, /expires|left only|hurry|countdown/i);
});

test('out of credits: the card names the gap and recommends one pack', async () => {
  const { page } = await open(await site({ signedIn: true, credits: 60 }), '/c/11111111-1111-4111-8111-111111111111');
  await page.locator('.card__foot .btn--primary').first().click();
  await page.waitForSelector('.notice .btn--primary:has-text("credits ·")');
  assert.match(await page.locator('.notice').innerText(), /You need 120 more credits/);
  assert.match(await page.locator('.notice .btn--primary').innerText(), /Get \d+ credits · \$\d+\.\d\d/);
});

test('owner cockpit: admins see money and settings; others are asked to sign in', async () => {
  const owner = await open(await site({ signedIn: true, admin: true }), '/admin');
  await owner.page.waitForSelector('.tile');
  assert.match(await owner.page.locator('.cockpit').innerText(), /Gross margin/);
  const visitor = await open(await site(), '/admin');
  await visitor.page.waitForSelector('.cockpit--center');
});
