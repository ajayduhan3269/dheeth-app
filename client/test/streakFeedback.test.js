import assert from 'node:assert/strict';
import { test } from 'node:test';
import { shouldCelebrateStreak } from '../src/utils/streakFeedback.js';

test('only every third consecutive correct answer triggers a celebration', () => {
  for (let current = 1; current <= 10; current++) {
    assert.equal(shouldCelebrateStreak(current - 1, current), [3, 6, 9].includes(current));
  }
});

test('repeated, skipped and stale counts do not replay a milestone', () => {
  assert.equal(shouldCelebrateStreak(3, 3), false);
  assert.equal(shouldCelebrateStreak(0, 3), false);
  assert.equal(shouldCelebrateStreak(4, 6), false);
  assert.equal(shouldCelebrateStreak(4, 3), false);
});

test('a timeout after two correct answers requires three fresh answers', () => {
  const counts = [0, 1, 2, 0, 1, 2, 3];
  const effects = counts.slice(1).map((current, index) => shouldCelebrateStreak(counts[index], current));
  assert.deepEqual(effects, [false, false, false, false, false, true]);
});

test('invalid counts cannot trigger a celebration', () => {
  for (const invalid of [undefined, null, NaN, Infinity, '3', 3.5, -3, 0, Number.MAX_SAFE_INTEGER + 5]) {
    assert.equal(shouldCelebrateStreak(invalid - 1, invalid), false);
  }
  assert.equal(shouldCelebrateStreak('2', 3), false);
});
