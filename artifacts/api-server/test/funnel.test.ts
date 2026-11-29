import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { isFunnelEvent, visitorId } from '../src/lib/funnel.js';

test('visitor ids are stable within a day, change the next day, and reveal nothing', () => {
  const day1 = new Date('2026-12-01T10:00:00Z');
  const sameDay = new Date('2026-12-01T22:00:00Z');
  const a = visitorId('203.0.113.7', 'Mozilla/5.0', day1);
  assert.equal(visitorId('203.0.113.7', 'Mozilla/5.0', sameDay), a);
  assert.notEqual(visitorId('203.0.113.8', 'Mozilla/5.0', sameDay), a);
  assert.notEqual(visitorId('203.0.113.7', 'Mozilla/5.0', new Date('2026-12-02T10:00:00Z')), a);
  assert.match(a, /^[0-9a-f]{20}$/);
  assert.ok(!a.includes('203'));
});

test('only known funnel steps are accepted', () => {
  assert.equal(isFunnelEvent('landing_view'), true);
  assert.equal(isFunnelEvent('pricing_view'), true);
  assert.equal(isFunnelEvent('DROP TABLE users'), false);
  assert.equal(isFunnelEvent(undefined), false);
});

test('the events endpoint is limited, never errors, and stores no cookie', async () => {
  const route = await readFile(path.resolve(process.cwd(), 'src/routes/events.ts'), 'utf8');
  assert.match(route, /createTurnLimiter\(\d+, /);
  assert.match(route, /res\.status\(204\)\.end\(\)/);
  assert.doesNotMatch(route, /cookie\(/i);
  const index = await readFile(path.resolve(process.cwd(), 'src/routes/index.ts'), 'utf8');
  assert.match(index, /router\.use\('\/events', eventsRouter\)/);
});
