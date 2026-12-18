import assert from 'node:assert/strict';
import { test } from 'node:test';
import { clockOffset, countdownFrame, restoredTimeLeft, roundDuration } from '../src/utils/roundTimer.js';

const clock = { deadline: 20000, duration: 20 };

test('clock differences do not prematurely expire a round or grant extra time', () => {
  const serverNow = 12000;
  for (const skew of [-60000, 0, 60000]) {
    const local = serverNow + skew;
    const offset = clockOffset(serverNow, local - 90, local + 90);
    const frame = countdownFrame({ ...clock, deadline: clock.deadline + offset }, local + 90);
    assert.equal(frame.seconds, 8);
    assert.equal(frame.portion, 7910 / 20000);
  }
  assert.equal(clockOffset(undefined, 500, 600), 0);
});

test('the ring counts down continuously, switching color at exactly 10s and 5s', () => {
  for (const [now, seconds, phase] of [
    [0, 20, 'calm'], [9999, 11, 'calm'], [10000, 10, 'warn'], [14999, 6, 'warn'],
    [15000, 5, 'urgent'], [18000, 2, 'urgent'], [19999, 1, 'urgent'], [20000, 0, 'empty'],
  ]) {
    const frame = countdownFrame(clock, now);
    assert.equal(frame.seconds, seconds);
    assert.equal(frame.phase, phase);
    assert.equal(frame.portion, (20000 - now) / 20000);
  }
});

test('short duels and longer matches use the actual round length and absolute deadline', () => {
  assert.equal(roundDuration('60'), 60);
  for (const invalid of [0, -1, undefined, Infinity, 'bad']) {
    assert.equal(roundDuration(invalid), 20);
    assert.equal(roundDuration(invalid, 60), 60);
  }
  const long = { deadline: 60000, duration: 60 };
  assert.equal(countdownFrame(long, 30000).portion, 0.5);
  assert.equal(countdownFrame(long, 30000).phase, 'calm');
  assert.equal(countdownFrame({ deadline: 10000, duration: 10 }, 5000).phase, 'urgent');
  assert.equal(countdownFrame({ ...long, deadline: 0 }, 45000).seconds, 60);
  assert.equal(countdownFrame(long, -500).portion, 1);
  assert.equal(countdownFrame(long, 71000).portion, 0);
});

test('a tap freezes the exact arc through reveal, while a rejected answer resumes at real time', () => {
  const locked = { ...clock, locked: true, lockedMs: 2430 };
  const tap = countdownFrame(locked, 17570);
  assert.equal(tap.seconds, 3);
  assert.equal(tap.phase, 'locked');
  assert.equal(tap.portion, 2430 / 20000);
  assert.deepEqual(countdownFrame({ ...locked, revealed: true }, 20500), tap);
  assert.equal(countdownFrame({ ...locked, locked: false }, 19000).seconds, 1);
  assert.equal(countdownFrame({ ...clock, revealed: true }, 19999).phase, 'empty');
});

test('rejoining uses the submitted answer time, with a lock alone if the timestamp is absent', () => {
  const lockedMs = restoredTimeLeft({ secondsPerQ: 60, myAnswer: { timeSpentMs: 37150 } });
  assert.equal(lockedMs, 22850);
  assert.equal(restoredTimeLeft({ myAnswer: { timeSpentMs: 0 } }), 20000);
  assert.equal(restoredTimeLeft({ myAnswer: null }), null);
  const legacy = countdownFrame({ ...clock, locked: true, lockedMs: null }, 5000);
  assert.equal(legacy.phase, 'locked');
  assert.equal(legacy.seconds, null);
  assert.equal(legacy.portion, 0);
});

test('reduced motion steps at the next whole second without accumulating drift', () => {
  const frame = countdownFrame(clock, 15234, true);
  assert.equal(frame.seconds, 5);
  assert.equal(frame.portion, 0.25);
  assert.equal(frame.nextTickMs, 766);
  assert.equal(countdownFrame(clock, 15234 + frame.nextTickMs, true).seconds, 4);
});
