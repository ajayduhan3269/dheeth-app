import assert from 'node:assert/strict';
import { test } from 'node:test';
import { INTRO_MS, introCue, introDeadline, rivalryWins } from '../src/utils/matchIntro.js';
import { clockOffset } from '../src/utils/roundTimer.js';

test('the countdown and GO fit inside the existing 3.5 second entry', () => {
  assert.equal(INTRO_MS, 3500);
  for (const [time, cue] of [
    [0, 'Get ready'], [659, 'Get ready'], [660, '3'], [1499, '3'],
    [1500, '2'], [2339, '2'], [2340, '1'], [3179, '1'], [3180, 'GO!'], [3500, 'GO!'],
  ]) assert.equal(introCue(time), cue);
});

test('a late join goes directly to the current beat on a phone with clock skew', () => {
  const data = { serverNow: 80000, introEndsAt: 81600 };
  for (const skew of [-60000, 0, 60000]) {
    const local = data.serverNow + skew;
    const deadline = introDeadline(data, local);
    assert.equal(deadline - local, 1600);
    assert.equal(introCue(INTRO_MS + local - deadline), '2');
    const offset = clockOffset(data.serverNow, local - 120, local + 120);
    assert.equal(introDeadline(data, local + 120, offset), deadline);
  }
});

test('an old server gets a local fallback and a late sync never adds another countdown', () => {
  assert.equal(introDeadline({}, 500), 4000);
  assert.equal(introDeadline({ serverNow: 800, introEndsAt: 8800 }, 500), 4000);
  const expired = introDeadline({ introEndsAt: 2000, serverNow: 2200 }, 3000);
  assert.equal(introCue(3000 + INTRO_MS - expired), 'GO!');
});

test('rivalry wins follow the correct avatar for host, guest and viewer-first rematches', () => {
  const duel = { hostId: 'host', scoreHost: 2, scoreGuest: 1 };
  assert.deepEqual(rivalryWins(duel, 'host'), { mine: 2, theirs: 1 });
  assert.deepEqual(rivalryWins(duel, 'guest'), { mine: 1, theirs: 2 });
  assert.deepEqual(rivalryWins({ scoreHost: 1, scoreGuest: 2 }, 'guest'), { mine: 1, theirs: 2 });
  assert.equal(rivalryWins(null, 'host'), null);
});
