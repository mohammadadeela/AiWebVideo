import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';

const read = (relative: string) => readFile(path.resolve(process.cwd(), relative), 'utf8');

test('the assistant streams server-written status lines, then the checked turn', async () => {
  const route = await read('src/routes/assistant.ts');
  assert.match(route, /'Content-Type', 'text\/event-stream; charset=utf-8'/);
  assert.match(route, /'X-Accel-Buffering', 'no'/);
  // limits and validation answer before the stream opens, so they keep real HTTP status codes
  assert.ok(route.indexOf('allowAccount(') < route.indexOf('emit = openTurnStream(res)'));
  assert.ok(route.indexOf('sanitizeMessages(') < route.indexOf('emit = openTurnStream(res)'));
  // status lines come from what the server did, never from model reasoning
  assert.match(route, /emit\?\.\('status_step', \{ text: `Reading \$\{hostLabel\(link\)\}…`/);
  assert.match(route, /emit\('turn', turn\)/);
  assert.match(route, /emit\('error', \{ error: failure\.message, code: failure\.code \}\)/);
  assert.doesNotMatch(route, /thoughtSignature|includeThoughts|thinkingConfig/);
});

test('the composer shows the live lines and falls back to plain JSON from an older server', async () => {
  const client = await read('../aiwebvideo/src/lib/api-client.ts');
  assert.match(client, /\/api\/assistant\/chat\?stream=1/);
  assert.match(client, /Accept: 'text\/event-stream'/);
  assert.match(client, /if \(!res\.ok \|\| !type\.includes\('text\/event-stream'\) \|\| !res\.body\)/);
  const form = await read('../aiwebvideo/src/components/chat/WebsiteBriefForm.tsx');
  assert.match(form, /\(step\) => setThread\(/);
});
