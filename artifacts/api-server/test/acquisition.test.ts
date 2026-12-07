import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { biggestLeak, classifyTouch, featureOfCards, featureOfLanding, featureOfPrompt, summarizeAcquisition, visitorOf, type ProfileRow } from '../src/lib/acquisition.js';

const touch = (referrer: string | null, query = '') => classifyTouch({ referrer, ownHost: 'www.linklest.com', params: new URLSearchParams(query) });

test('every arrival gets exactly one channel, named by where it came from', () => {
  assert.deepEqual([touch('https://www.google.com/').channel, touch('https://www.google.com/').source], ['organic_search', 'google']);
  assert.equal(touch('https://www.google.co.uk/search?q=x').source, 'google');
  assert.equal(touch('https://www.bing.com/search?q=link+to+video').source, 'bing');
  assert.equal(touch('https://duckduckgo.com/?q=url+to+video').channel, 'organic_search');
  assert.deepEqual([touch('https://chatgpt.com/').channel, touch('https://chatgpt.com/').source], ['ai_engine', 'chatgpt']);
  assert.equal(touch(null, 'utm_source=chatgpt.com').channel, 'ai_engine', 'ChatGPT tags its links instead of sending an address');
  assert.equal(touch('https://www.perplexity.ai/search/abc').source, 'perplexity');
  assert.deepEqual([touch('https://gemini.google.com/app').channel, touch('https://gemini.google.com/app').source], ['ai_engine', 'gemini'], 'Gemini is an assistant, not Google search');
  assert.deepEqual([touch('https://l.facebook.com/l.php').channel, touch('https://l.facebook.com/l.php').source], ['social', 'facebook']);
  assert.equal(touch('https://www.tiktok.com/@someone').source, 'tiktok');
  assert.equal(touch('https://t.co/abc').source, 'x');
  assert.equal(touch(null, 'utm_source=ig&utm_medium=social').source, 'instagram');
  assert.deepEqual([touch('android-app://com.google.android.googlequicksearchbox/').channel, touch('android-app://com.zhiliaoapp.musically/').source], ['organic_search', 'tiktok']);
  assert.deepEqual([touch('https://blog.example.org/best-ai-tools').channel, touch('https://blog.example.org/best-ai-tools').source], ['referral', 'blog.example.org']);
  assert.equal(touch(null, 'utm_source=producthunt').source, 'producthunt');
  assert.equal(touch(null, 'utm_medium=email&utm_source=newsletter').channel, 'email');
  assert.equal(touch(null, 'ref=AB12CD').channel, 'invite');
  assert.equal(touch(null, 'utm_medium=share&utm_campaign=video').channel, 'share');
  assert.equal(touch(null).channel, 'direct');
  assert.equal(touch('https://linklest.com/pricing').channel, 'direct', 'moving between our own pages is not a new source');
  assert.equal(touch('not a url').channel, 'direct');
});

test('paid traffic is told apart from free traffic, and no click id value is ever kept', () => {
  const ad = touch('https://www.google.com/', 'gclid=SECRET123&utm_campaign=shoes');
  assert.deepEqual([ad.channel, ad.source, ad.clickId, ad.utm.campaign], ['paid', 'google', 'gclid', 'shoes']);
  assert.ok(!JSON.stringify(ad).includes('SECRET123'));
  assert.equal(touch(null, 'utm_source=tiktok&utm_medium=cpc').channel, 'paid');
  assert.equal(touch(null, 'utm_source=tiktok&utm_medium=cpc').source, 'tiktok');
  assert.equal(touch(null, 'ttclid=abc').source, 'tiktok');
  const post = touch('https://m.facebook.com/', 'fbclid=XYZ');
  assert.deepEqual([post.channel, post.source, post.clickId], ['social', 'facebook', 'fbclid'], 'Facebook adds fbclid to every link, so it does not mean an ad');
});

test('the sending address is kept without its query, and search words only when the engine still sends them', () => {
  const bing = touch('https://www.bing.com/search?q=make+video+from+website&form=QBLH');
  assert.equal(bing.referrer, 'bing.com/search');
  assert.equal(bing.searchQuery, 'make video from website');
  assert.equal(touch('https://www.google.com/').searchQuery, null, 'Google sends no words');
  assert.equal(touch('https://blog.example.org/post?q=private&token=1').searchQuery, null, 'a q on an ordinary site is not a search');
  assert.equal(touch('https://blog.example.org/post?token=1').referrer, 'blog.example.org/post');
});

test('what a visitor came for: the tool the AI really used wins over words, words over the landing page', () => {
  assert.equal(featureOfLanding('/url-to-video'), 'video');
  assert.equal(featureOfLanding('/room-redesign-ai/'), 'interior');
  assert.equal(featureOfLanding('/'), null);
  assert.equal(featureOfPrompt('make a video of my website https://shop.example'), 'video');
  assert.equal(featureOfPrompt('Make a TikTok ad for this product'), 'product');
  assert.equal(featureOfPrompt('build me a landing page for my bakery'), 'sites');
  assert.equal(featureOfPrompt('redesign my living room'), 'interior');
  assert.equal(featureOfPrompt('اعملي فيديو لمنتج من متجري'), 'product');
  assert.equal(featureOfPrompt('hello'), null);
  assert.deepEqual(featureOfCards([{ type: 'link' }, { type: 'storyboard' }]), { tool: 'video', feature: 'video' });
  assert.deepEqual(featureOfCards([{ type: 'media', kind: 'room' }]), { tool: 'room', feature: 'interior' });
  assert.deepEqual(featureOfCards([{ type: 'site' }]), { tool: 'site', feature: 'sites' });
  assert.deepEqual(featureOfCards([{ type: 'link' }]), { tool: 'read_link', feature: null });
  assert.equal(featureOfCards([{ type: 'notice' }]), null);
});

test('only a well-formed visitor cookie is trusted', () => {
  assert.equal(visitorOf({ cookies: { lk_v: 'AbCdEfGhIjKlMnOpQrStUv' } }), 'AbCdEfGhIjKlMnOpQrStUv');
  assert.equal(visitorOf({ cookies: { lk_v: "x'; DROP TABLE users;--" } }), null);
  assert.equal(visitorOf({ cookies: {} }), null);
});

const row = (over: Partial<ProfileRow>): ProfileRow => ({
  visitor: 'visitor000000000001', first_seen: '2026-12-01T10:00:00Z', last_seen: '2026-12-01T10:05:00Z', channel: 'direct', source: null, referrer: null, landing: '/',
  utm_campaign: null, search_query: null, language: 'en', device: 'mobile', country: 'US', user_id: null, first_prompt: null, intent: null,
  messaged_at: null, read_link_at: null, planned_at: null, email: null, signed_up: false, paid_usd: 0, ...over,
});

test('the report groups people by channel and feature, and counts a paying person once', () => {
  const report = summarizeAcquisition([
    row({ visitor: 'a000000000000001', channel: 'organic_search', source: 'google', landing: '/url-to-video' }),
    row({ visitor: 'b000000000000002', channel: 'organic_search', source: 'google', landing: '/url-to-video', messaged_at: '2026-12-01T10:01:00Z', first_prompt: 'video of my site', intent: 'video' }),
    row({ visitor: 'c000000000000003', channel: 'social', source: 'tiktok', messaged_at: 'x', read_link_at: 'x', planned_at: 'x', intent: 'product', signed_up: true, user_id: 'u1', email: 'a@b.co', paid_usd: '9.99', first_seen: '2026-12-02T10:00:00Z' }),
    // The same person on a second device: a visitor, but the payment is not counted twice.
    row({ visitor: 'd000000000000004', channel: 'direct', user_id: 'u1', email: 'a@b.co', paid_usd: '9.99', first_seen: '2026-12-03T10:00:00Z', last_seen: '2026-12-03T10:00:00Z' }),
    row({ visitor: 'e000000000000005', channel: 'ai_engine', source: 'chatgpt', search_query: null, utm_campaign: 'launch' }),
  ], 7);
  assert.deepEqual(report.total, { visitors: 5, messaged: 2, readLink: 1, planned: 1, signedUp: 1, paid: 1, revenueUsd: 9.99 });
  const search = report.channels.find((item) => item.name === 'organic_search');
  assert.deepEqual([search?.visitors, search?.messaged, search?.paid], [2, 1, 0]);
  const social = report.channels.find((item) => item.name === 'social');
  assert.deepEqual([social?.signedUp, social?.paid, social?.revenueUsd], [1, 1, 9.99], 'the money belongs to the channel that first brought the person');
  assert.equal(report.channels.find((item) => item.name === 'direct')?.paid, 0);
  assert.equal(report.features.find((item) => item.name === 'video')?.visitors, 2, 'a landing page counts until the visitor says otherwise');
  assert.equal(report.features.find((item) => item.name === 'product')?.paid, 1);
  assert.equal(report.sources[0].name, 'google');
  assert.equal(report.campaigns[0].name, 'launch');
  assert.equal(report.visitors[0].id, 'd0000000', 'newest first, and only a short id leaves the server');
  assert.equal(report.visitors.find((item) => item.id === 'c0000000')?.step, 'paid');
  assert.equal(report.visitors.find((item) => item.id === 'b0000000')?.step, 'messaged');
  assert.equal(report.visitors.find((item) => item.id === 'a0000000')?.feature, 'video');
  const ad = summarizeAcquisition([row({ landing: '/product-video-generator', intent: 'video' })], 7);
  assert.equal(ad.features[0].name, 'product', 'a product-ad landing page stays more exact than the video tool');
});

test('one sentence says where the most people are lost, and says nothing on thin data', () => {
  assert.equal(biggestLeak({ visitors: 200, messaged: 17, readLink: 9, planned: 6, signedUp: 3, paid: 0, revenueUsd: 0 }), '183 of 200 visitors never sent a message.');
  assert.equal(biggestLeak({ visitors: 40, messaged: 38, readLink: 30, planned: 30, signedUp: 2, paid: 1, revenueUsd: 9 }), '28 of 30 people who saw a result card never created an account.');
  assert.equal(biggestLeak({ visitors: 4, messaged: 0, readLink: 0, planned: 0, signedUp: 0, paid: 0, revenueUsd: 0 }), null);
});

test('the table is added without touching existing data, and earlier visitors are carried over', () => {
  const sql = readFileSync(new URL('../db/linklest.sql', import.meta.url), 'utf8');
  assert.match(sql, /CREATE TABLE IF NOT EXISTS visitor_profiles/);
  assert.match(sql, /INSERT INTO visitor_profiles[\s\S]+FROM site_visits[\s\S]+ON CONFLICT \(visitor\) DO NOTHING/);
  assert.ok(!/DROP TABLE|TRUNCATE/i.test(sql.slice(sql.indexOf('visitor_profiles'))), 'migrations only add');
});
