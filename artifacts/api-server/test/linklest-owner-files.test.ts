import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isAdminEmail } from '../src/lib/auth.js';
import { libraryFrom } from '../src/routes/linklest-projects.js';
import { SHOWCASE } from '../src/linklest/showcase.js';
import { buildCsp } from '../src/lib/csp.js';

test('the owner is always an admin; ADMIN_EMAIL can add more, nobody else is', () => {
  assert.equal(isAdminEmail('mohammad.adeela@gmail.com', ''), true);
  assert.equal(isAdminEmail('Mohammad.Adeela@Gmail.com ', undefined), true);
  assert.equal(isAdminEmail('partner@linklest.com', 'partner@linklest.com, other@x.com'), true);
  assert.equal(isAdminEmail('other@x.com', 'partner@linklest.com, other@x.com'), true);
  assert.equal(isAdminEmail('someone@gmail.com', 'partner@linklest.com'), false);
  assert.equal(isAdminEmail('', 'partner@linklest.com'), false);
});

test('My files lists the person\'s uploads and the images made for them, newest first, once each', () => {
  const rows = [
    { role: 'assistant', attachments: [], cards: [{ type: 'media', state: 'ready', title: 'Hero shot', outputs: [{ type: 'image', url: '/api/assets/11111111-1111-4111-8111-111111111111/image-1.png?expires=1&sig=x' }] }, { type: 'media', state: 'draft', outputs: [] }], chat_id: 'c1', title: 'Sneakers', created_at: '2026-11-30T10:00:00Z' },
    { role: 'user', attachments: [{ name: 'shoe.jpg', type: 'image/jpeg', url: '/api/assets/11111111-1111-4111-8111-111111111111/upload-a.jpg' }, { name: 'shoe.jpg', type: 'image/jpeg', url: '/api/assets/11111111-1111-4111-8111-111111111111/upload-a.jpg' }], cards: [], chat_id: 'c1', title: 'Sneakers', created_at: '2026-11-30T09:00:00Z' },
    { role: 'user', attachments: [{ name: 'evil', type: 'image/png', url: 'https://elsewhere.example/x.png' }], cards: [], chat_id: 'c2', title: '', created_at: '2026-11-29T09:00:00Z' },
  ];
  const files = libraryFrom(rows);
  assert.deepEqual(files.map((file) => [file.kind, file.name, file.url]), [
    ['made', 'Hero shot.png', '/api/assets/11111111-1111-4111-8111-111111111111/image-1.png'],
    ['upload', 'shoe.jpg', '/api/assets/11111111-1111-4111-8111-111111111111/upload-a.jpg'],
  ]);
});

test('the Features page pictures are real model output: each "after" is made from its "before", never text in them', () => {
  const ids = SHOWCASE.map((item) => item.id);
  assert.equal(new Set(ids).size, ids.length);
  for (const [index, item] of SHOWCASE.entries()) {
    if (item.from) assert.ok(ids.indexOf(item.from) > -1 && ids.indexOf(item.from) < index, `${item.id} is made after ${item.from}`);
    if (!item.room) assert.match(item.prompt, /No text/i, item.id);
    assert.match(item.format, /^\d+:\d+$/);
  }
  for (const id of ['video-frame', 'product-photo', 'product-ad', 'room-before', 'room-after', 'floor-plan', 'plan-render', 'estate-front']) assert.ok(ids.includes(id), id);
});

test('Google Pay may load in the checkout', () => {
  const csp = buildCsp('<html></html>', { production: true });
  for (const directive of ['script-src', 'frame-src', 'connect-src']) assert.match(csp, new RegExp(`${directive}[^;]*https://pay\\.google\\.com`));
});
