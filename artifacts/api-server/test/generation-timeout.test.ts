import { test } from 'node:test';
import assert from 'node:assert/strict';
import { totalGenerationTimeoutMs } from '../src/lib/video.js';

/**
 * Regression coverage for long productions: the total deadline grows with the number of
 * provider clips and is larger when clips run one after another.
 */

test('a small job keeps at least the default 24-minute floor', () => {
  const ms = totalGenerationTimeoutMs(1);
  assert.ok(ms >= 24 * 60_000, `expected at least 24 minutes, got ${ms / 60_000} min`);
});

test('a larger job gets a proportionally larger timeout than a smaller one', () => {
  const small = totalGenerationTimeoutMs(2);
  const large = totalGenerationTimeoutMs(8);
  assert.ok(large > small, `expected an 8-operation job (${large / 60_000}min) to get more time than a 2-operation job (${small / 60_000}min)`);
});

test('timeout never shrinks below the default floor regardless of operation count', () => {
  for (const count of [0, 1, 2, 3, 4, 5, 6, 7, 8, 20]) {
    const ms = totalGenerationTimeoutMs(count);
    assert.ok(ms >= 24 * 60_000, `operationCount=${count} produced ${ms / 60_000}min, below the 24-minute floor`);
  }
});

test('sequential clip work receives more time than the same count treated as concurrent', () => {
  const concurrentBudget = totalGenerationTimeoutMs(18, 3);
  const sequentialBudget = totalGenerationTimeoutMs(18, 1);
  assert.ok(sequentialBudget > concurrentBudget);
});
