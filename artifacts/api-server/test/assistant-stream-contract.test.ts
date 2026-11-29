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

