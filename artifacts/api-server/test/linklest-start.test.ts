import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { planStart, titleFrom } from '../src/linklest/start.js';
import { DEFAULT_PRICING } from '../src/linklest/pricing.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const base = { prompt: '', style: '', title: '', language: '', photos: 0 };

test('a page tool draws the same card the AI would have planned, at the server price', () => {
  const image = planStart({ ...base, tool: 'image', prompt: 'A red shoe on wet asphalt', style: 'Cinematic', format: '9:16' }, DEFAULT_PRICING);
  assert.ok(image.ok);
  assert.equal(image.card.type, 'media');
  assert.deepEqual([image.card.type === 'media' && image.card.kind, image.card.credits, image.card.state], ['image', DEFAULT_PRICING.image, 'draft']);
  assert.equal(image.card.type === 'media' && image.card.format, '9:16');
  assert.equal(image.card.type === 'media' && image.card.prompt, 'A red shoe on wet asphalt. Style: Cinematic.');
  assert.equal(image.text, 'Create an image: A red shoe on wet asphalt (Cinematic)');

  const voice = planStart({ ...base, tool: 'voice', prompt: 'Light as air, made from trees.', style: 'warm and upbeat', language: 'en' }, DEFAULT_PRICING);
  assert.ok(voice.ok);
  assert.deepEqual([voice.card.type === 'media' && voice.card.kind, voice.card.credits], ['voice', DEFAULT_PRICING.voice]);
  assert.equal(voice.card.type === 'media' && voice.card.prompt, 'Light as air, made from trees.', 'the script is the person\'s own words');

  const site = planStart({ ...base, tool: 'site', kind: 'app', prompt: 'A booking app for my barber shop in Jerusalem, with services, prices and WhatsApp' }, DEFAULT_PRICING);
  assert.ok(site.ok);
  assert.equal(site.card.type, 'site');
  assert.deepEqual([site.card.type === 'site' && site.card.kind, site.card.credits, site.card.state], ['app', DEFAULT_PRICING.siteBuild, 'draft']);
  assert.equal(site.card.title, 'Booking app for my barber shop');
  assert.match(site.text, /^Build an app: A booking app/);
});

test('a room and a drawing need their photo; everything needs its words', () => {
  assert.deepEqual(planStart({ ...base, tool: 'room', style: 'Japandi' }, DEFAULT_PRICING), { ok: false, error: 'photo' });
  assert.deepEqual(planStart({ ...base, tool: 'render', style: 'Top view' }, DEFAULT_PRICING), { ok: false, error: 'photo' });
  for (const tool of ['image', 'voice', 'site'] as const) assert.deepEqual(planStart({ ...base, tool, prompt: '   ' }, DEFAULT_PRICING), { ok: false, error: 'prompt' });

  const room = planStart({ ...base, tool: 'room', style: 'Japandi', photos: 1 }, DEFAULT_PRICING);
  assert.ok(room.ok);
  assert.deepEqual([room.card.type === 'media' && room.card.kind, room.card.type === 'media' && room.card.style, room.card.credits], ['room', 'Japandi', DEFAULT_PRICING.image]);

  const render = planStart({ ...base, tool: 'render', style: 'Top view, soft daylight', prompt: 'white walls, oak floor', photos: 1 }, DEFAULT_PRICING);
  assert.ok(render.ok);
  assert.equal(render.card.type === 'media' && render.card.kind, 'image');
  assert.match(render.card.type === 'media' ? render.card.prompt : '', /Follow the drawing as the exact layout.*Top view, soft daylight\. white walls, oak floor\./);
});

test('names come from the first words; long text is bounded', () => {
  assert.equal(titleFrom('', 'Website'), 'Website');
  assert.equal(titleFrom('A portfolio, with 3D.', 'Website'), 'Portfolio, with 3D');
  // A name is the first clause, without a leading article, and never stops on a word that needs another after it.
  assert.equal(titleFrom('A real, slightly dated living room as a phone photo: beige walls, an old sofa', 'Image'), 'Real, slightly dated living room');
  assert.equal(titleFrom('Meet the Lucerne runner. Light on your feet.', 'Voiceover'), 'Meet the Lucerne runner');
  assert.equal(titleFrom('متجر أحذية نسائية في القدس مع سلة ودفع', 'Website'), 'متجر أحذية نسائية في القدس مع');
  const long = planStart({ ...base, tool: 'image', prompt: 'x '.repeat(4000) }, DEFAULT_PRICING);
  assert.ok(long.ok && long.card.type === 'media' && long.card.prompt.length <= 700);
});

test('the start route needs an account, draws the card without an AI turn and charges nothing', () => {
  const route = readFileSync(path.resolve(here, '../src/routes/linklest.ts'), 'utf8');
  const start = route.slice(route.indexOf("router.post('/chat/start'"), route.indexOf('async function storeAttachments'));
  assert.match(start, /router\.post\('\/chat\/start', requireAuth,/);
  assert.doesNotMatch(start, /runAgentTurn|chargeCredits|countUsage/, 'no AI call, no charge, no free message used');
  assert.match(start, /planStart\(\{ \.\.\.body, photos \}, await getPricing\(\)\)/, 'the price comes from the server');
  assert.match(start, /creditsCharged: 0/);
  assert.match(start, /allowBurst\(`start:\$\{userId\}`/);
  assert.match(start, /body\.chatId \? await getChat\(owner, body\.chatId\) : null/, 'an open chat is continued only when it is theirs');
  assert.match(start, /if \(body\.chatId && !open\) throw new AppError/);
});
