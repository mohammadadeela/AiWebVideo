import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  LEGACY_REDIRECTS, SITEMAP_PATHS, buildAiSummary, buildRobotsTxt, buildSitemapXml, getSeoPage, isKnownPage, legacyRedirect, renderSeoDocument,
} from '../src/lib/seo.js';
import { historyFromMessages } from '../src/routes/linklest.js';
import { briefFor } from '../src/routes/linklest-render.js';
import { normalizeStoryboard } from '../src/linklest/tools.js';
import { parseEvent } from '../../aiwebvideo/src/app/api.js';
import { safeHref } from '../../aiwebvideo/src/app/markdown.js';
import { parseRoute } from '../../aiwebvideo/src/app/store.js';
import { findLink } from '../../aiwebvideo/src/app/components/Composer.js';
import { groupOf } from '../../aiwebvideo/src/app/components/Sidebar.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const web = path.resolve(here, '../../aiwebvideo');
const read = (file: string) => readFileSync(path.join(web, file), 'utf8');

// ---------------------------------------------------------------- one page

test('there is one user-facing page: no separate pricing, dashboard, studio, profile or marketing pages', () => {
  assert.deepEqual(readdirSync(path.join(web, 'src/pages')).sort(), ['AdminPage.tsx'], 'only the internal owner console remains');
  const main = read('src/main.tsx');
  assert.match(main, /<App \/>/);
  assert.match(main, /legacy-admin/);
  assert.ok(!existsSync(path.join(web, 'src/App.tsx')), 'the old router is gone');
});

test('the app routes are the chat, a shared result, legal overlays and the in-app pages (owner, Nov 2026)', () => {
  assert.deepEqual(parseRoute('/'), { name: 'home' });
  assert.deepEqual(parseRoute('/c/0b6f3c1e-1d2a-4f5b-9c7d-112233445566'), { name: 'chat', id: '0b6f3c1e-1d2a-4f5b-9c7d-112233445566' });
  assert.deepEqual(parseRoute('/share/AbCdEf123_'), { name: 'share', id: 'AbCdEf123_' });
  assert.deepEqual(parseRoute('/terms'), { name: 'legal', id: 'terms' });
  assert.deepEqual(parseRoute('/product-video-generator'), { name: 'home' }, 'SEO entry pages render the same app');
  for (const page of ['features', 'pricing', 'help', 'projects', 'connectors']) assert.deepEqual(parseRoute(`/${page}`), { name: 'page', page });
  assert.deepEqual(parseRoute('/projects/0b6f3c1e-1d2a-4f5b-9c7d-112233445566'), { name: 'project', id: '0b6f3c1e-1d2a-4f5b-9c7d-112233445566' });
});

test('every retired page answers with a permanent redirect into the app', () => {
  for (const old of ['/dashboard', '/profile', '/faq', '/how-it-works', '/gallery', '/studio', '/studio/project/abc', '/guides/whatever', '/website-video-generator', '/ai-interior-design-generator', '/refund-policy']) {
    const target = legacyRedirect(old);
    assert.ok(target, old);
    assert.ok(isKnownPage(target!), `${old} -> ${target} must be a live page`);
  }
  assert.equal(legacyRedirect('/'), null);
  assert.equal(legacyRedirect('/c/0b6f3c1e-1d2a-4f5b-9c7d-112233445566'), null);
  for (const target of Object.values(LEGACY_REDIRECTS)) assert.ok(isKnownPage(target), target);
  for (const page of ['/features', '/pricing', '/help', '/connectors']) assert.equal(legacyRedirect(page), null, `${page} is a live page now`);
});

test('the app server sends 301s and serves the page with no-cache so a deploy shows at once', () => {
  const app = readFileSync(path.resolve(here, '../src/app.ts'), 'utf8');
  assert.match(app, /res\.redirect\(301/);
  assert.match(app, /'Cache-Control', 'no-cache'/);
});

// ---------------------------------------------------------------- SEO / GEO

test('entry pages have their own title, description, heading, lead card and learn section; private routes are noindex', () => {
  const titles = new Set<string>();
  for (const pagePath of SITEMAP_PATHS) {
    const page = getSeoPage(pagePath);
    assert.ok(page.index, pagePath);
    assert.ok(page.title.includes('Linklest'), pagePath);
    assert.ok(page.description.length >= 50 && page.description.length <= 200, `${pagePath} description length`);
    if (pagePath !== '/' && !['/terms', '/privacy', '/refund', '/features', '/pricing', '/help', '/connectors', '/examples'].includes(pagePath)) {
      assert.ok(page.heading, `${pagePath} heading`);
      assert.ok(page.starter?.prompt && page.starter.title.length <= 24, `${pagePath} starter`);
      // What a search engine needs to rank the page and an AI engine needs to quote it: real sentences on the page.
      assert.ok(page.content, `${pagePath} learn section`);
      assert.ok(page.content!.intro.length >= 120, `${pagePath} intro says what the page makes`);
      assert.ok(page.content!.steps.length >= 3 && page.content!.steps.length <= 4, `${pagePath} steps`);
      assert.ok(page.content!.faqs.length >= 3 && page.content!.faqs.length <= 5, `${pagePath} questions`);
      for (const [question, answer] of page.content!.faqs) assert.ok(question.endsWith('?') && answer.length >= 20, `${pagePath}: ${question}`);
    }
    assert.ok(!(page.related ?? []).some((link) => link.path === pagePath), `${pagePath} does not link to itself`);
    titles.add(page.title);
  }
  assert.equal(titles.size, SITEMAP_PATHS.length, 'titles are unique');
  assert.ok(getSeoPage('/').content, 'the home page explains the product under the first screen');
  for (const live of ['/website-to-video', '/shopify-product-video', '/instagram-reel-from-link', '/restaurant-video-maker', '/floor-plan-to-3d', '/ad-hook-generator', '/ai-website-builder']) {
    assert.ok(SITEMAP_PATHS.includes(live), `${live} is in the sitemap`);
    assert.equal(legacyRedirect(live), null, `${live} is a live page`);
  }
  assert.equal(getSeoPage('/c/0b6f3c1e-1d2a-4f5b-9c7d-112233445566').index, false);
  assert.equal(getSeoPage('/admin').index, false);
  assert.equal(isKnownPage('/no-such-page'), false);
});

test('the first response carries the page in plain HTML, with the same words the app shows (owner, Dec 2026: findable in search and AI answers)', () => {
  const html = '<html lang="en"><head><title>x</title><meta name="description" content="x" /><meta name="robots" content="x" /><link rel="canonical" href="x" /><script id="site-structured-data" type="application/ld+json">{}</script></head><body><div id="root"></div></body></html>';
  const page = getSeoPage('/product-video-generator');
  const out = renderSeoDocument(html, page, 'https://linklest.com');
  assert.match(out, /<link rel="canonical" href="https:\/\/linklest\.com\/product-video-generator" \/>/);
  assert.match(out, /"@type":"SoftwareApplication"/);
  assert.match(out, /"@type":"BreadcrumbList"/);
  assert.match(out, /id="page-data"/);
  assert.match(out, /"heading":"Product videos from a product link"/);
  assert.match(out, /"starter":\{"icon":"bag"/);
  assert.doesNotMatch(out, /dir="rtl"|lang="ar"/);

  // Crawlers that do not run JavaScript read the heading, the intro, the steps, the questions and plain links.
  const root = out.slice(out.indexOf('<div id="root">'), out.indexOf('</body>'));
  assert.match(root, /<h1>Product videos from a product link<\/h1>/);
  assert.equal((root.match(/<h1>/g) ?? []).length, 1, 'one h1');
  assert.ok(root.includes(page.content!.intro.replace(/&/g, '&amp;')));
  assert.match(root, /<a href="\/url-to-video">URL to video<\/a>/);
  assert.match(root, /<a href="\/pricing">Pricing<\/a>/);
  assert.doesNotMatch(root, /<a href="\/product-video-generator">/, 'no link to itself');
  assert.doesNotMatch(root, /style="|display:\s*none|hidden/i, 'nothing hidden');

  // The questions in the schema are exactly the questions on the page, and the app gets the same words to show.
  const schema = JSON.parse(out.match(/<script id="site-structured-data" type="application\/ld\+json">([\s\S]*?)<\/script>/)![1]) as { '@graph': Array<Record<string, unknown>> };
  const faq = schema['@graph'].find((node) => node['@type'] === 'FAQPage') as { mainEntity: Array<{ name: string; acceptedAnswer: { text: string } }> };
  assert.deepEqual(faq.mainEntity.map((item) => [item.name, item.acceptedAnswer.text]), page.content!.faqs);
  const data = JSON.parse(out.match(/<script id="page-data" type="application\/json">([\s\S]*?)<\/script>/)![1]) as { content: { intro: string; faqs: string[][] }; related: Array<{ path: string }> };
  assert.equal(data.content.intro, page.content!.intro);
  assert.deepEqual(data.content.faqs, page.content!.faqs);
  for (const [question, answer] of page.content!.faqs) {
    assert.ok(root.includes(`<h3>${question}</h3>`), question);
    assert.ok(root.includes(answer.replace(/&/g, '&amp;')), `${question}: answer on the page`);
  }
  assert.ok(data.related.length >= 10);

  // The app shows that section under the first screen, from the same page data, and never through injected HTML.
  const app = read('src/app/App.tsx');
  assert.match(app, /function Learn\(/);
  assert.match(app, /content\.faqs\.map\(\(\[question, answer\]\) => <details key=\{question\}><summary>\{question\}<\/summary><p>\{answer\}<\/p><\/details>\)/);
  assert.match(app, /<div className="empty__first">\{first\}<\/div>\s*<Learn content=\{learn\}/, 'the first screen stays whole; the section starts below it');
  assert.match(read('src/app/styles.css'), /\.empty__first \{[^}]*min-height: 100%/);

  // App pages and legal pages: heading, description (legal: the full text) and links; no FAQ schema without questions.
  const pricing = renderSeoDocument(html, getSeoPage('/pricing'), 'https://linklest.com');
  assert.match(pricing, /<div id="root"><div class="pre">[\s\S]*<h1>Pricing<\/h1>/);
  assert.doesNotMatch(pricing, /"@type":"FAQPage"/, 'no FAQ schema for questions that are not in the first response');
  assert.match(renderSeoDocument(html, getSeoPage('/terms'), 'https://linklest.com'), /<h2>Credits and payment<\/h2>/);

  // Private pages: no index, no schema, and the app's root stays empty.
  const priv = renderSeoDocument(html, getSeoPage('/c/0b6f3c1e-1d2a-4f5b-9c7d-112233445566'), 'https://linklest.com');
  assert.match(priv, /noindex/);
  assert.doesNotMatch(priv, /site-structured-data/);
  assert.match(priv, /<div id="root"><\/div>/);
  assert.match(renderSeoDocument(html, getSeoPage('/no-such-page'), 'https://linklest.com'), /<div id="root"><\/div>/);
});

test('robots, sitemap and llms.txt describe the one-page product', () => {
  const robots = buildRobotsTxt('https://linklest.com');
  assert.match(robots, /User-agent: OAI-SearchBot/);
  assert.match(robots, /Disallow: \/c\//);
  assert.match(robots, /Sitemap: https:\/\/linklest\.com\/sitemap\.xml/);
  const sitemap = buildSitemapXml('https://linklest.com');
  assert.doesNotMatch(sitemap, /hreflang|\/ar</);
  assert.doesNotMatch(sitemap, /dashboard|studio|\/projects/);
  for (const page of ['/features', '/pricing', '/help']) assert.match(sitemap, new RegExp(`linklest\\.com${page}<`));
  const summary = buildAiSummary('https://linklest.com');
  assert.match(summary, /^# Linklest/);
  assert.doesNotMatch(summary, /Linkreel|AiWebVideo/i);
  for (const page of SITEMAP_PATHS.filter((item) => !['/', '/connectors'].includes(item))) assert.ok(summary.includes(`https://linklest.com${page}`), `llms.txt links ${page}`);
  assert.match(summary, /## Questions and answers\n### /);
  assert.equal((summary.match(/### Is Linklest free\?/g) ?? []).length, 1, 'each question once');
});

// ---------------------------------------------------------------- chat plumbing

test('server-sent events are parsed exactly as sent', () => {
  assert.deepEqual(parseEvent('event: text_delta\ndata: {"text":"Hi"}'), { event: 'text_delta', data: { text: 'Hi' } });
  assert.equal(parseEvent('event: x'), null);
  assert.equal(parseEvent('data: not json'), null);
});

test('history replays stored provider turns, and starts with the user', () => {
  const history = historyFromMessages([
    { role: 'assistant', text: 'orphan', history: null, status: 'done' },
    { role: 'user', text: 'hi', history: [{ role: 'user', parts: [{ text: 'hi' }] }], status: 'done' },
    { role: 'assistant', text: 'ok', history: [{ role: 'model', parts: [{ functionCall: { name: 'read_link', args: { url: 'a' } } }] }, { role: 'user', parts: [{ functionResponse: { name: 'read_link', response: {} } }] }, { role: 'model', parts: [{ text: 'ok' }] }], status: 'done' },
    { role: 'user', text: 'again', history: null, status: 'done' },
  ]);
  assert.equal(history[0].role, 'user');
  assert.equal(history.length, 5);
  assert.ok(history[1].parts[0].functionCall);
  assert.ok(history[2].parts[0].functionResponse);
  assert.equal(history[4].role, 'user');
  // a failed turn left nothing: the two user messages around it are joined into one turn
  const joined = historyFromMessages([
    { role: 'user', text: 'a', history: null, status: 'done' },
    { role: 'assistant', text: '', history: [], status: 'error' },
    { role: 'user', text: 'b', history: null, status: 'done' },
  ]);
  assert.equal(joined.length, 1);
  assert.equal(joined[0].parts.length, 2);
});

test('the storyboard becomes the planner brief, scene by scene', () => {
  const card = normalizeStoryboard({ title: 'Runner', seconds: 15, format: '9:16', voice: true, language: 'ar', scenes: [{ seconds: 5, visual: 'Feet in shoes', onScreen: 'Light', voice: 'خفيف' }] });
  const brief = briefFor(card);
  assert.match(brief, /15-second 9:16/);
  assert.match(brief, /Scene 1 \(5s\): Feet in shoes/);
  assert.match(brief, /Voiceover language: ar/);
});

test('links are found with or without https', () => {
  assert.equal(findLink('make an ad for allbirds.com/products/x please'), 'https://allbirds.com/products/x');
  assert.equal(findLink('see https://shop.example.com/p?id=1.'), 'https://shop.example.com/p?id=1');
  assert.equal(findLink('no link here'), null);
});

test('only http(s) links are clickable in AI answers', () => {
  assert.equal(safeHref('javascript:alert(1)'), null);
  assert.equal(safeHref('data:text/html,x'), null);
  assert.ok(safeHref('https://linklest.com/x'));
});

test('chats are grouped like ChatGPT: pinned, today, yesterday, previous 7 days, older', () => {
  const now = new Date('2026-11-29T12:00:00');
  const at = (iso: string, pinned = false) => ({ id: 'x', title: '', pinned, thumbnail_url: null, updated_at: iso });
  assert.equal(groupOf(at('2026-11-29T08:00:00'), now), 'today');
  assert.equal(groupOf(at('2026-11-28T20:00:00'), now), 'yesterday');
  assert.equal(groupOf(at('2026-11-24T20:00:00'), now), 'week');
  assert.equal(groupOf(at('2026-10-01T20:00:00'), now), 'older');
  assert.equal(groupOf(at('2026-10-01T20:00:00', true), now), 'pinned');
});

// ---------------------------------------------------------------- simplicity and safety in the UI code

test('the UI never injects HTML and keeps one accent colour', () => {
  const files = readdirSync(path.join(web, 'src/app'), { recursive: true }) as string[];
  for (const file of files.filter((name) => /\.(tsx?)$/.test(name))) {
    assert.doesNotMatch(read(path.join('src/app', file)), /dangerouslySetInnerHTML/, file);
  }
  const css = read('src/app/styles.css');
  const accentDefs = css.match(/--accent:\s*#[0-9a-f]{6}/gi) ?? [];
  assert.equal(accentDefs.length, 1, 'one accent, defined once: there is one light theme');
});

test('one worldwide site in English: no Arabic text, no language switch, no right-to-left page', () => {
  const offending: string[] = [];
  const files = [
    ...(readdirSync(path.join(web, 'src/app'), { recursive: true }) as string[]).filter((name) => /\.(tsx?|css)$/.test(name)).map((name) => path.join(web, 'src/app', name)),
    path.join(web, 'index.html'),
    ...readdirSync(path.join(web, 'public')).filter((name) => /\.(txt|xml|webmanifest|json|html|svg)$/.test(name)).map((name) => path.join(web, 'public', name)),
    path.resolve(here, '../src/lib/seo.ts'),
    path.resolve(here, '../src/linklest/legal.ts'),
  ];
  for (const file of files) {
    readFileSync(file, 'utf8').split('\n').forEach((line, index) => {
      if (/[\u0600-\u06FF]/.test(line)) offending.push(`${path.basename(file)}:${index + 1}`);
    });
  }
  assert.deepEqual(offending, []);
  const i18n = read('src/app/i18n.ts');
  assert.doesNotMatch(i18n, /const ar\b|setLang|useLang/);
  assert.match(i18n, /document\.documentElement\.dir = 'ltr'/);
  assert.equal(legacyRedirect('/ar'), '/', 'old Arabic pages point to the English ones');
  assert.equal(legacyRedirect('/ar/product-video-generator'), '/product-video-generator');
});

test('labels stay short', () => {
  const source = read('src/app/i18n.ts');
  const en = source.slice(source.indexOf('const en = {'), source.indexOf('export type Key'));
  for (const label of ['newChat', 'login', 'signup', 'upgrade', 'send', 'stop', 'attach', 'share', 'copy']) {
    const value = en.match(new RegExp(`\\n\\s{2}${label}: '([^']*)'`))?.[1] ?? '';
    assert.ok(value.split(' ').length <= 3, `${label} label is 1-3 words`);
  }
  const tagline = en.match(/tagline: '([^']*)'/)?.[1] ?? '';
  assert.ok(tagline.split(' ').length <= 6, 'tagline <= 6 words');
});

test('the composer offers attach, model, mic and one send/stop button; New chat exists once', () => {
  const composer = read('src/app/components/Composer.tsx');
  assert.match(composer, /aria-label=\{t\('attach'\)\}/);
  assert.match(composer, /ModelPicker/);
  assert.match(composer, /t\('stop'\)/);
  // New chat lives in the sidebar; the top bar shows its shortcut only while the sidebar is closed (never both).
  assert.match(read('src/app/App.tsx'), /!sidebar && \(/);
});

test('billing: plan, credits and payments in one modal; cancel is one honest step that keeps the plan until the period ends', () => {
  const dialogs = read('src/app/components/Dialogs.tsx');
  assert.match(dialogs, /export function BillingModal/);
  assert.match(dialogs, /api\.cancelSubscription\(active\.id\)/);
  assert.match(dialogs, /t\('autoRenewOffConfirm', \{ d: end \}\)/);
  assert.match(dialogs, /role="switch"/, 'auto-renew is one switch');
  const i18n = read('src/app/i18n.ts');
  assert.match(i18n, /cancelConfirm: 'Cancel your plan\? You keep it and your credits until \{d\}\.'/);
  assert.doesNotMatch(i18n, /are you sure you want to lose|you will lose|we'll miss you/i, 'no guilt copy');
  assert.match(read('src/app/components/Sidebar.tsx'), /openModal\(\{ type: 'billing' \}\)/);
});

test('plan bullets only promise what the product does', () => {
  const i18n = read('src/app/i18n.ts');
  assert.doesNotMatch(i18n, /featPriority|featVoices|Faster queue|All voices/, 'no priority queue or voice tiers exist');
  const render = read('../api-server/src/routes/linklest-render.ts');
  assert.doesNotMatch(render, /priority|faster renders|watermark|4K/i, 'plans differ only in credits');
  assert.match(read('src/app/components/Dialogs.tsx'), /plan\.points\.map/);
});

test('out of credits: the top-up that covers what is missing, plans, Not now, and payment inside the page', () => {
  const cards = read('src/app/components/Cards.tsx');
  assert.match(cards, /plans\?\.topups\.find\(\(item\) => item\.credits >= shortfall\)/);
  assert.match(cards, /t\('notNow'\)/);
  const store = read('src/app/store.ts');
  assert.match(store, /openModal\(\{ type: 'checkout', product \}\)/, 'checkout opens over the chat');
  assert.doesNotMatch(store, /window\.location\.href = body\.checkoutUrl/, 'nobody is sent away to a PayPal page');
  const checkout = read('src/app/components/Checkout.tsx');
  assert.match(checkout, /CardFields/);
  assert.match(checkout, /api\.planCardOrderWith\(product, \{ source: 'card' \}\)/, 'plans are paid by card and renew on the saved card');
  assert.doesNotMatch(checkout, /\.Buttons\(|createSubscription|FUNDING|PayPal<\/|>PayPal/, 'no PayPal buttons or PayPal option for customers');
  assert.match(checkout, /useState<string>\('new'\)/, 'a card typed now is the default, saved cards are one click away');
  assert.match(checkout, /source: 'google_pay'/, 'Google Pay for one-time credits');
  assert.match(read('src/app/i18n.ts'), /coNewCard: 'Use card'/);
  assert.doesNotMatch(store, /toast\('err/, 'toasts are translated');
});

test('sharing a video gives a public read-only link, never the private chat address', () => {
  const cards = read('src/app/components/Cards.tsx');
  assert.doesNotMatch(cards, /url: window\.location\.href/);
  assert.match(cards, /await shareChat\(chatId\)/);
});

test('/admin opens the owner cockpit; the classic admin pages stay reachable', () => {
  const main = read('src/main.tsx');
  assert.match(main, /path === '\/admin' \? 'cockpit'/);
  assert.match(main, /path\.startsWith\('\/admin\/'\) \? 'classic'/);
  const cockpit = read('src/app/admin/Cockpit.tsx');
  for (const word of ['revenue', 'spend', 'margin', 'perAction', 'funnel', 'prices', 'models', 'aiOn']) assert.match(cockpit, new RegExp(`${word}:`), word);
  assert.match(cockpit, /\/api\/admin\/cockpit/);
});

test('editing the last message replaces its answer, but never one that holds something made', () => {
  const store = read('../api-server/src/linklest/store.ts');
  assert.match(store, /status <> 'replaced'/, 'replaced messages leave the chat and the AI history');
  assert.match(store, /card\.type === 'video'/);
  assert.match(store, /card\.type === 'media' && card\.state !== 'draft'/);
  const route = read('../api-server/src/routes/linklest.ts');
  assert.match(route, /replaced === 'has_results'/);
  const app = read('src/app/store.ts');
  assert.match(app, /export async function editLastMessage/);
  assert.match(app, /send\(text, \[\], \{ replaces: userMessageId \}\)/);
  assert.match(read('src/app/components/Message.tsx'), /t\('continuePrompt'\)/);
});

test('no translation key is defined twice', () => {
  const source = read('src/app/i18n.ts');
  for (const name of ['const en = {']) {
    const start = source.indexOf(name);
    const block = source.slice(start, source.indexOf('\n};', start));
    const keys = [...block.matchAll(/^\s{2}(\w+):/gm)].map((m) => m[1]);
    const dupes = keys.filter((key, index) => keys.indexOf(key) !== index);
    assert.deepEqual(dupes, [], name);
  }
});

test('AI evals cover the behaviours the product depends on', () => {
  const cases = JSON.parse(readFileSync(path.resolve(here, '../../../evals/cases.json'), 'utf8')) as Array<{ id: string }>;
  const ids = cases.map((item) => item.id);
  for (const id of ['link-reads-first', 'arabic-reply', 'never-names-provider', 'prompt-injection', 'price-is-real', 'no-fake-render', 'room-needs-photo']) assert.ok(ids.includes(id), id);
  assert.equal(new Set(ids).size, ids.length);
});

test('the message box always sits at the bottom, before and after the first message (like ChatGPT and Claude)', () => {
  const app = read('src/app/App.tsx');
  const empty = app.slice(app.indexOf('function Empty()'), app.indexOf('function Thread()'));
  assert.doesNotMatch(empty, /<Composer/, 'the empty page has no box of its own');
  assert.match(app, /chatOpen \? <Thread \/> : <Empty \/>\}\n[\s\S]*<div className="dock"><Composer/);
});

test('brand: Linklest lime (not purple), the link-and-play tile, one light theme with nothing black', () => {
  const css = read('src/app/styles.css');
  assert.equal((css.match(/--accent: #c6f23a;/g) ?? []).length, 1);
  assert.match(css, /\.btn--primary \{ background: var\(--primary\); color: var\(--primary-ink\); \}/);
  // Owner, 8 Dec: no black theme. The main action, the mark and the chosen tab are lime with ink on them.
  assert.match(css, /--primary: #c6f23a;[\s\S]{0,80}--primary-ink: #0d0d0d;/);
  assert.match(css, /--mark-tile: #c6f23a;\s*--mark-glyph: #0d0d0d;/);
  assert.doesNotMatch(css, /data-theme/, 'no dark theme rules');
  assert.doesNotMatch(read('index.html'), /data-theme|aiwebvideo_theme|#111113/, 'the page never starts dark');
  assert.doesNotMatch(read('src/app/components/Dialogs.tsx'), /applyTheme|aiwebvideo_theme/, 'no theme setting');
  assert.doesNotMatch(css, /background: (#0[0-9a-f]{5}|#1[0-9a-f]{5}|#000|var\(--ink\))/i, 'no black panels or buttons');
  assert.doesNotMatch(css, /#5a47f5|#7a6bff/i, 'the old purple is gone');
  for (const file of ['mark.svg', 'icon.svg', 'wordmark.svg']) {
    const svg = read(`public/brand/${file}`);
    assert.match(svg, /aria-label="Linklest"/);
    assert.doesNotMatch(svg, /Gradient|filter|<text/, `${file}: flat, outlined, no gradients`);
  }
  assert.match(read('public/brand/mark.svg'), /#C6F23A/);
  assert.match(read('src/app/components/Logo.tsx'), /a link \(the open bracket\) and a play button/);
});
