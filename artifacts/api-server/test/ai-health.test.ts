import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ALERT_EVERY_MS, FAILING_AFTER, aiHealth, noteAiFailure, noteAiSuccess, resetAiHealth } from '../src/lib/ai-health.js';

const here = path.dirname(fileURLToPath(import.meta.url));

// The exact answer Google gave on the live site in autumn 2026, while every visitor saw "could not answer".
const depleted = new Error('{"error":{"code":402,"message":"Your prepayment credits are depleted. Please go to AI Studio to manage your project and billing.","status":"RESOURCE_EXHAUSTED"}}');

test('an empty provider balance is named at once and the owner is told once, not on every failed message', () => {
  resetAiHealth();
  const start = new Date('2026-12-08T10:00:00Z');
  assert.equal(aiHealth().state, 'ok');
  assert.equal(noteAiFailure(depleted, start), true, 'the first billing failure alerts the owner');
  assert.equal(aiHealth().state, 'billing');
  assert.equal(aiHealth().failingSince, start.toISOString());
  assert.equal(noteAiFailure(depleted, new Date(start.getTime() + 60_000)), false, 'no second alert a minute later');
  assert.equal(noteAiFailure(depleted, new Date(start.getTime() + ALERT_EVERY_MS + 1)), true, 'a reminder after six hours');
  assert.equal(aiHealth().consecutiveFailures, 3);
  assert.equal(aiHealth().failingSince, start.toISOString(), 'the start of the outage does not move');
});

test('one good answer clears the state', () => {
  resetAiHealth();
  noteAiFailure(depleted, new Date('2026-12-08T10:00:00Z'));
  noteAiSuccess(new Date('2026-12-08T10:05:00Z'));
  const health = aiHealth();
  assert.equal(health.state, 'ok');
  assert.equal(health.failingSince, null);
  assert.equal(health.consecutiveFailures, 0);
  assert.equal(health.lastOkAt, '2026-12-08T10:05:00.000Z');
});

test('other failures never email the owner; a run of them shows as failing', () => {
  resetAiHealth();
  const timeout = new Error('The model did not answer in time');
  for (let index = 0; index < FAILING_AFTER - 1; index += 1) {
    assert.equal(noteAiFailure(timeout), false);
    assert.equal(aiHealth().state, 'ok', 'one or two failures are not an outage');
  }
  assert.equal(noteAiFailure(timeout), false);
  assert.equal(aiHealth().state, 'failing');
});

test('a failed answer gives the free message back, and the cockpit shows the state', () => {
  const route = readFileSync(path.resolve(here, '../src/routes/linklest.ts'), 'utf8');
  assert.match(route, /if \(status === 'error'\) \{[\s\S]{0,400}countUsage\(usageKeys, 'messages', -1\)/, 'the free allowance is not used up by a failure');
  assert.match(route, /if \(noteAiFailure\(failure\)\) \{[\s\S]{0,400}sendAiBillingAlertEmail/);
  assert.match(route, /status === 'done' && produced\) \{\s*noteAiSuccess\(\);/);
  const admin = readFileSync(path.resolve(here, '../src/routes/linklest-admin.ts'), 'utf8');
  assert.match(admin, /health,\n/);
  const cockpit = readFileSync(path.resolve(here, '../../aiwebvideo/src/app/admin/Cockpit.tsx'), 'utf8');
  assert.match(cockpit, /data\?\.health && data\.health\.state !== 'ok'/);
  assert.match(cockpit, /className="cockpit__alert" role="alert"/);
});
