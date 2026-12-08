import { test } from 'node:test';
import assert from 'node:assert/strict';
import { modelFor, tokenCostUsd, ttsCostPerSecondUsd } from '../src/config/ai-models.js';
import { STARTER_CREDITS_DISPLAY } from '../src/lib/growth-offers.js';
import { DEFAULT_PRICING, WORST_CREDIT_VALUE_USD, mergePricing } from '../src/linklest/pricing.js';
import { MAX_ATTEMPTS, isSiteVideo, jobKey, outlineOf, pcmToWav, progressOf, ratioFor } from '../src/linklest/site-video.js';
import { normalizeStoryboard, runTool, videoPrice, type ToolContext } from '../src/linklest/tools.js';

const ctx = (): ToolContext => ({ signedIn: true, userId: 'u', plan: 'free', pricing: DEFAULT_PRICING, allowLinkRead: async () => 'ok' as const, status: () => {} });
const scenes = [{ seconds: 5, visual: 'The headline and the main button', onScreen: 'Art for calm rooms', voice: 'Art prints, framed and ready to hang.' }];

test('a storyboard about a link is filmed from the real site; one with a production job is an older render', () => {
  assert.equal(isSiteVideo({ sourceUrl: 'https://shop.example/', jobId: undefined }), true);
  assert.equal(isSiteVideo({ sourceUrl: '', jobId: undefined }), false, 'no link: nothing to film');
  assert.equal(isSiteVideo({ sourceUrl: 'https://shop.example/', jobId: 'job-1' }), false, 'a render that started before this change keeps its own path');
  assert.equal(ratioFor('9:16'), '9:16');
  assert.equal(ratioFor('16:9'), '16:9');
  assert.equal(ratioFor('1:1'), '16:9');
  assert.equal(jobKey('m', 'c'), 'm:c');
  assert.ok(MAX_ATTEMPTS >= 1 && MAX_ATTEMPTS <= 3);
});

test('a link video has one price, set by the server, whatever the model asks for', async () => {
  const withLink = await runTool('build_storyboard', { title: 'Store tour', format: '16:9', seconds: 30, sourceUrl: 'shop.example', credits: 1, scenes }, ctx());
  const card = withLink.card as { credits: number; sourceUrl: string; state: string };
  assert.equal(card.credits, DEFAULT_PRICING.siteVideo);
  assert.equal(card.sourceUrl, 'https://shop.example');
  assert.equal(card.state, 'draft', 'nothing is made or charged until the person presses Create');
  const noLink = await runTool('build_storyboard', { title: 'Idea', format: '9:16', seconds: 15, scenes }, ctx());
  assert.equal((noLink.card as { credits: number }).credits, videoPrice(15, true), 'a video with no link keeps its own price');
  const quote = await runTool('estimate_cost', { kind: 'link_video', seconds: 30 }, ctx());
  assert.equal(quote.response.credits, DEFAULT_PRICING.siteVideo);
  assert.equal(mergePricing({ siteVideo: 400 }).siteVideo, 400, 'the owner can change it in /admin');
  assert.equal(mergePricing({ siteVideo: -5 }).siteVideo, DEFAULT_PRICING.siteVideo);
});

test('the first video is free after sign-up: its price is not above the starter credits', () => {
  assert.ok(DEFAULT_PRICING.siteVideo <= STARTER_CREDITS_DISPLAY, `${DEFAULT_PRICING.siteVideo} vs ${STARTER_CREDITS_DISPLAY}`);
});

test('a filmed video earns at least double its AI cost, at the lowest credit value and after the voice price rises', () => {
  const later = new Date('2027-06-01T00:00:00Z');
  // Generous: a long page list in, a long plan out, and forty seconds of narration.
  const script = tokenCostUsd(modelFor('fast'), 12_000, 3_000, 2_000, later);
  const voice = 40 * ttsCostPerSecondUsd(modelFor('tts'), later) + tokenCostUsd(modelFor('tts'), 300, 0, 0, later);
  const revenue = DEFAULT_PRICING.siteVideo * WORST_CREDIT_VALUE_USD;
  assert.ok(revenue >= 2 * (script + voice), `revenue ${revenue.toFixed(3)} vs cost ${(script + voice).toFixed(3)}`);
});

test('the progress bar only moves forward through the four stages the card can label', () => {
  const steps: Array<[Parameters<typeof progressOf>[0], number, number]> = [
    ['capture', 0, 1], ['capture', 1, 1], ['write', 0, 1], ['write', 1, 1], ['voice', 0, 3], ['voice', 2, 3],
    ['render', 0, 900], ['render', 450, 900], ['render', 900, 900], ['sound', 0, 1], ['sound', 1, 1], ['assemble', 0, 1], ['assemble', 1, 1],
  ];
  let last = 0;
  for (const [stage, done, total] of steps) {
    const at = progressOf(stage, done, total);
    assert.ok(['read', 'plan', 'render', 'finish'].includes(at.stage));
    assert.ok(at.progress >= last && at.progress < 100, `${stage} ${done}/${total} gave ${at.progress} after ${last}`);
    last = at.progress;
  }
  assert.equal(progressOf('render', 5, 0).stage, 'render', 'a total of zero does not divide');
});

test('the approved storyboard reaches the writer as a short outline', () => {
  const card = normalizeStoryboard({ title: 'Store tour', format: '16:9', seconds: 30, sourceUrl: 'https://shop.example', scenes });
  const outline = outlineOf(card);
  assert.match(outline, /^Title: Store tour\n1\. The headline and the main button \| on screen: "Art for calm rooms" \| voice: "Art prints/);
  const long = outlineOf({ title: 'x', scenes: Array.from({ length: 8 }, () => ({ seconds: 3, visual: 'v'.repeat(300), onScreen: '', voice: 'w'.repeat(240) })) });
  assert.ok(long.length <= 1500);
});

test('raw voice samples become a WAV file the mixer can read', () => {
  const wav = pcmToWav(Buffer.alloc(48_000));
  assert.equal(wav.length, 44 + 48_000);
  assert.equal(wav.toString('ascii', 0, 4), 'RIFF');
  assert.equal(wav.toString('ascii', 8, 12), 'WAVE');
  assert.equal(wav.readUInt16LE(22), 1, 'mono');
  assert.equal(wav.readUInt32LE(24), 24_000);
  assert.equal(wav.readUInt32LE(40), 48_000);
});

test('a full promo: 60 and 90 seconds only for a video of a link, priced by its length, never for a generated one', async () => {
  const { normalizeStoryboard } = await import('../src/linklest/tools.js');
  const { siteVideoPrice, DEFAULT_PRICING: pricing, SITE_VIDEO_SECONDS } = await import('../src/linklest/pricing.js');
  assert.deepEqual([...SITE_VIDEO_SECONDS], [8, 15, 30, 60, 90]);
  assert.deepEqual([15, 30, 60, 90].map((seconds) => siteVideoPrice(pricing, seconds)), [pricing.siteVideo, pricing.siteVideo, pricing.siteVideo * 2, pricing.siteVideo * 3]);
  const scenes = Array.from({ length: 14 }, () => ({ seconds: 6, visual: 'A page of the site' }));
  const filmed = normalizeStoryboard({ title: 'Lucerne promo', format: '16:9', seconds: 90, sourceUrl: 'lucerne.example', scenes });
  assert.equal(filmed.seconds, 90);
  assert.equal(filmed.scenes.length, 12, 'a full promo may have more scenes');
  const generated = normalizeStoryboard({ title: 'A calm café', format: '9:16', seconds: 90, scenes });
  assert.equal(generated.seconds, 30, 'without a link the longest is 30 seconds');
  assert.equal(generated.scenes.length, 8);
});

test('cookie and consent banners are cleared before the site is photographed, on desktop and on the phone', async () => {
  const { readFileSync } = await import('node:fs');
  const capture = readFileSync(new URL('../src/promo/capture.ts', import.meta.url).pathname.replace('/dist-test/../', '/'), 'utf8');
  assert.equal((capture.match(/await clearBanners\(/g) ?? []).length, 2);
  assert.match(capture, /#onetrust-banner-sdk[\s\S]*#CybotCookiebotDialog/);
  assert.ok(capture.indexOf('await clearBanners(page);') < capture.indexOf('const desktop = await shoot('), 'before the first photograph');
});

test('a tour shows different screens, and a script is sized to the length that was asked for', async () => {
  const { sameScreen, signatureOf } = await import('../src/promo/capture.js');
  const { WORDS_PER_SECOND } = await import('../src/promo/director.js');
  const box = (text: string) => ({ text });
  const home = signatureOf({ boxes: ['Paste a link. Get a video.', 'TikTok ad', 'Instagram Reel', '3D render', 'Room redesign', 'Log in', 'Sign up free'].map(box) });
  const entry = signatureOf({ boxes: ['Turn any URL into a video', 'TikTok ad', 'Instagram Reel', '3D render', 'Room redesign', 'Log in', 'Sign up free'].map(box) });
  const pricing = signatureOf({ boxes: ['Simple plans', 'Plus', 'Pro', 'Max', 'Get Pro', 'Log in', 'Sign up free'].map(box) });
  assert.equal(sameScreen(home, entry), true, 'the same screen with another headline');
  assert.equal(sameScreen(home, pricing), false);
  assert.equal(sameScreen(signatureOf({ boxes: [box('Hi')] }), home), false, 'too little to judge');
  assert.ok(WORDS_PER_SECOND >= 2.8 && WORDS_PER_SECOND <= 3.3, 'measured against the real narrator');
});
