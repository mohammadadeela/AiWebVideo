import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PageReadError, readOpenData, readPage } from '../src/linklest/page-reader.js';
import { WALL } from '../src/linklest/page-browser.js';
import { VOICE_MASTER } from '../src/linklest/media.js';

const blocked = (async () => { throw Object.assign(new Error('The shop refused the request.'), { code: 'PRODUCT_BLOCKED' }); }) as never;
const PRODUCT = `<html lang="en"><head><title>Tree Runner | Shop</title>
<meta property="og:title" content="Men's Tree Runner"><meta property="og:image" content="https://cdn.shop.example/hero.jpg">
<script type="application/ld+json">{"@context":"https://schema.org","@type":"Product","name":"Men's Tree Runner","image":["https://cdn.shop.example/a.jpg"],"brand":{"@type":"Brand","name":"Shop"},"offers":{"@type":"Offer","price":"98.00","priceCurrency":"USD"}}</script>
</head><body><main><h1>Men's Tree Runner</h1><p>Light, breathable and made from eucalyptus tree fibre for everyday wear.</p></main></body></html>`;

test('a shop that turns a plain request away is read once in a real browser, and its real pictures come along', async () => {
  const asked: string[] = [];
  const read = await readPage('https://blocked-shop.example/products/tree-runner', {
    plain: blocked,
    browser: async (url) => { asked.push(url); return { html: PRODUCT, url: 'https://blocked-shop.example/products/tree-runner', images: ['https://cdn.shop.example/on-screen.jpg', 'https://cdn.shop.example/a.jpg'] }; },
  });
  assert.deepEqual(asked, ['https://blocked-shop.example/products/tree-runner']);
  assert.equal(read.kind, 'product');
  assert.match(read.title, /Tree Runner/);
  assert.match(read.price, /98/);
  assert.ok(read.images.includes('https://cdn.shop.example/a.jpg') && read.images.includes('https://cdn.shop.example/on-screen.jpg'), 'the page data first, then what was on screen, without repeats');
  assert.equal(new Set(read.images).size, read.images.length);
  // The second read of the same page comes from memory: the browser is not opened again.
  await readPage('https://blocked-shop.example/products/tree-runner', { plain: blocked, browser: async () => { throw new Error('opened twice'); } });
});

test('when the browser cannot read it either, the person is told why; an unsafe address never reaches the browser', async () => {
  await assert.rejects(readPage('https://walled-shop.example/p/1', { plain: blocked, browser: async () => null }), (error: unknown) => error instanceof PageReadError && error.code === 'BLOCKED');
  await assert.rejects(readPage('https://empty-shop.example/p/1', { plain: blocked, browser: async () => ({ html: '<html><body></body></html>', url: 'https://empty-shop.example/p/1', images: [] }) }), PageReadError);
  let opened = 0;
  const unsafe = (async () => { throw new Error('SSRF: private address'); }) as never;
  await assert.rejects(readPage('https://intranet-thing.example/x', { plain: unsafe, browser: async () => { opened += 1; return null; } }), (error: unknown) => error instanceof PageReadError && error.code === 'INVALID');
  assert.equal(opened, 0);
  // Without a browser the read fails as before.
  await assert.rejects(readPage('https://no-browser.example/p', { plain: blocked }), PageReadError);
});

test('a "checking your browser" screen is not a page, the model never draws a product it could not read, and a voice leaves mastered', () => {
  for (const title of ['Just a moment...', 'Attention Required! | Cloudflare', 'Access Denied', 'Pardon Our Interruption', 'Verify you are human']) assert.match(title, WALL, title);
  for (const title of ["Men's Tree Runner | Allbirds", 'Lucerne Boutique', 'Checkout made simple']) assert.doesNotMatch(title, WALL, title);
  const tools = readFileSync(new URL('../src/linklest/tools.ts', import.meta.url).pathname.replace('/dist-test/../', '/'), 'utf8');
  assert.match(tools, /Do not plan, draw or film this product or place from memory/);
  assert.match(tools, /readPage\(url, \{ browser: renderedPage \}\)/);
  assert.match(VOICE_MASTER, /loudnorm=I=-16:TP=-1\.5/);
  const media = readFileSync(new URL('../src/linklest/media.ts', import.meta.url).pathname.replace('/dist-test/../', '/'), 'utf8');
  assert.match(media, /'-af', VOICE_MASTER/);
});

test('a shop or a video that will not show its page is read through the door it opens for data', async () => {
  const asked: string[] = [];
  const doors: Record<string, unknown> = {
    'https://shop.example/products/tree-runner.js': { title: "Men's Tree Runner", vendor: 'Shop', price: 9800, description: '<p>Light and <b>breathable</b>.</p>', featured_image: '//cdn.shop.example/a.jpg', images: ['//cdn.shop.example/a.jpg', 'https://cdn.shop.example/b.jpg'] },
    'https://wooshop.example/wp-json/wc/store/v1/products?slug=oak-frame': [{ name: 'Oak frame', short_description: '<p>Solid oak, fitted by hand.</p>', prices: { price: '4500', currency_minor_unit: 2, currency_code: 'EUR' }, images: [{ src: 'https://wooshop.example/oak.jpg' }] }],
    'https://www.youtube.com/oembed?format=json&url=https%3A%2F%2Fwww.youtube.com%2Fwatch%3Fv%3Dabc123': { title: 'How we make our sneakers', author_name: 'Shop Films', thumbnail_url: 'https://i.ytimg.com/vi/abc123/hqdefault.jpg' },
  };
  const plain = (async (url: string) => {
    asked.push(url);
    if (!(url in doors)) throw Object.assign(new Error('refused'), { code: 'PRODUCT_BLOCKED' });
    return { url, mime: 'application/json', buffer: Buffer.from(JSON.stringify(doors[url])) };
  }) as never;

  const shopify = await readOpenData('https://shop.example/products/tree-runner?variant=1', plain);
  assert.deepEqual([shopify?.kind, shopify?.title, shopify?.price, shopify?.brand], ['product', "Men's Tree Runner", '98.00', 'Shop']);
  assert.match(shopify?.description ?? '', /^Light and\s+breathable/, 'markup is taken out of the description');
  assert.deepEqual(shopify?.images, ['https://cdn.shop.example/a.jpg', 'https://cdn.shop.example/b.jpg'], 'the real pictures, once each');
  const woo = await readOpenData('https://wooshop.example/product/oak-frame/', plain);
  assert.deepEqual([woo?.kind, woo?.title, woo?.price, woo?.images[0]], ['product', 'Oak frame', '45.00 EUR', 'https://wooshop.example/oak.jpg']);
  const video = await readOpenData('https://www.youtube.com/watch?v=abc123', plain);
  assert.deepEqual([video?.kind, video?.title, video?.brand, video?.images[0]], ['page', 'How we make our sneakers', 'Shop Films', 'https://i.ytimg.com/vi/abc123/hqdefault.jpg']);
  assert.equal(await readOpenData('https://closed.example/products/x', plain), null);
  assert.equal(await readOpenData('https://closed.example/about', plain), null, 'no door to try: nothing is asked');

  // In the reader: the page is refused, the data door answers, and the browser is never needed.
  const read = await readPage('https://shop.example/products/tree-runner', { plain, browser: async () => { throw new Error('the browser was not needed'); } });
  assert.equal(read.title, "Men's Tree Runner");
  assert.ok(asked.every((url) => /^https:\/\/(shop\.example|wooshop\.example|www\.youtube\.com|closed\.example)\//.test(url)), 'only the site itself is asked');
});
