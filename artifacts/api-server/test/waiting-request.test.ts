import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import {
  HANDOFF_AUTOSTART_MAX_AGE_MS,
  HANDOFF_MAX_AGE_MS,
  isHandoffFresh,
} from '../../aiwebvideo/src/lib/publicCreatorHandoff.js';

const fe = (file: string) => readFile(path.resolve(process.cwd(), '../aiwebvideo/src', file), 'utf8');

test('a waiting request starts by itself only while fresh; older ones are shown again and started by hand', () => {
  const now = 1_000_000_000_000;
  assert.equal(isHandoffFresh({ savedAt: now - 5 * 60 * 1000 }, now), true);
  assert.equal(isHandoffFresh({ savedAt: now - HANDOFF_AUTOSTART_MAX_AGE_MS }, now), true);
  assert.equal(isHandoffFresh({ savedAt: now - HANDOFF_AUTOSTART_MAX_AGE_MS - 1 }, now), false);
  assert.equal(isHandoffFresh(null, now), false);
  assert.ok(HANDOFF_MAX_AGE_MS >= 24 * 60 * 60 * 1000, 'a slow e-mail verification must not lose the request');
  assert.ok(HANDOFF_AUTOSTART_MAX_AGE_MS < HANDOFF_MAX_AGE_MS);
});

