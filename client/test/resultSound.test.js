import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setup } from './audioFixture.js';

test('five rising ticks lead into the win fanfare when the score settles', async t => {
  const { sounds, sources } = await setup(t);
  const cancel = sounds.matchResult('user');
  const times = sources.slice(0, 6).map(s => Math.round((s.startTime - sources[0].startTime) * 10000) / 10);
  assert.deepEqual(times, [0, 229.5, 442, 612, 722.5, 850]);
  assert.deepEqual(sources.slice(0, 5).map(s => s.frequency.from), [330, 375, 420, 465, 510]);
  assert.deepEqual(sources.slice(5).filter(s => s.type === 'triangle').map(s => s.frequency.from),
    [523.25, 659.25, 784, 1046.5]);
  const victory = sources.splice(0);
  sounds.answerTap();
  cancel();
  cancel();
  assert.ok(victory.every(s => s.stopTime === 0));
  assert.ok(sources[0].stopTime > sources[0].startTime);
});

test('soft defeat and draw cues respect custom and instant reveals, even with stale cleanup', async t => {
  const { sounds, starts, sources } = await setup(t);
  const cancel = sounds.matchResult('opponent', 500);
  assert.deepEqual(starts().slice(5), [514, 684, 874, 874]);
  assert.deepEqual(sources.slice(5).map(s => s.frequency.from), [329.63, 293.66, 246.94, 123.47]);
  const defeat = sources.splice(0);
  sounds.matchResult('draw', 0);
  assert.ok(defeat.every(s => s.stopTime === 0));
  cancel();
  assert.deepEqual(starts(), [14, 164, 164]);
  assert.deepEqual(sources.map(s => s.frequency.from), [392, 523.25, 261.63]);
  assert.ok(sources.every(s => s.stopTime > s.startTime));
});

test('mute cancels scheduled result audio and blocked audio never queues a late result', async t => {
  const { sounds, sources, toggleMute, audio } = await setup(t);
  sounds.matchResult('user');
  toggleMute();
  assert.ok(sources.splice(0).every(s => s.stopTime === 0));
  sounds.matchResult('draw')();
  toggleMute();
  audio.state = 'suspended';
  sounds.matchResult('opponent')();
  assert.equal(sources.length, 0);
});
