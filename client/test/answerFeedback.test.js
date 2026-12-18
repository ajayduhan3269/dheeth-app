import assert from 'node:assert/strict';
import { test } from 'node:test';
import { optionState, scoreAtTime, scoreTrailPath, TRAIL_MS } from '../src/utils/answerFeedback.js';

test('waiting for confirmation locks only the chosen tile and keeps EMP eliminations', () => {
  assert.equal(optionState('A', 'A', null, null, false), 'locked');
  assert.equal(optionState('B', 'A', null, null, false), 'idle');
  assert.equal(optionState('C', 'A', null, null, true), 'eliminated');
});

test('a miss marks the selected tile immediately but the answer stays hidden until reveal', () => {
  const states = revealed => ['A', 'B', 'C'].map(key => optionState(key, 'A', 'wrong', revealed, false));
  assert.deepEqual(states(null), ['wrong', 'idle', 'idle']);
  assert.deepEqual(states('C'), ['wrong', 'dim', 'correct']);
});

test('confirming a correct choice and revealing it use the same tile state', () => {
  assert.equal(optionState('A', 'A', 'correct', null, false), 'correct');
  assert.equal(optionState('A', 'A', 'correct', 'A', false), 'correct');
});

test('an unanswered timeout shows only the solution, even after reconnect', () => {
  assert.equal(optionState('A', null, 'wrong', 'B', false), 'dim');
  assert.equal(optionState('B', null, 'wrong', 'B', false), 'correct');
});

test('score holds until the trail arrives and lands on the server total including bonuses', () => {
  for (const elapsed of [-20, 0, TRAIL_MS - 1, TRAIL_MS]) {
    assert.equal(scoreAtTime(699, 207, elapsed), 492);
  }
  const middle = scoreAtTime(699, 207, TRAIL_MS + 85);
  assert.ok(middle > 492 && middle < 699);
  assert.equal(scoreAtTime(699, 207, TRAIL_MS + 205), 699);
  assert.equal(scoreAtTime(699, 207, 5000), 699);
});

test('score trail follows the left edge on mobile and the gap above the right tile on desktop', () => {
  const score = { left: 65, bottom: 62, width: 30 };
  const area = { left: 0, top: 0, width: 375 };
  const tile = { left: 16, top: 300, height: 60 };
  const mobile = scoreTrailPath(area, tile, score);
  assert.match(mobile, /^M 19 330 /);
  assert.match(mobile, /80 66$/);
  const desktop = scoreTrailPath({ ...area, width: 1000 }, { ...tile, left: 510 }, score);
  assert.match(desktop, /^M 517 305 l -13 -13 Q 12 292 /);
  assert.match(desktop, /80 66$/);
});
