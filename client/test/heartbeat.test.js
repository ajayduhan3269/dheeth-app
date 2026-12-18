import assert from 'node:assert/strict';
import { test } from 'node:test';

// Each test gets a fresh sound module, including its lazily created AudioContext.
async function setup(t) {
  const sources = [];
  const storage = new Map();
  const param = () => ({
    values: [],
    setValueAtTime(value, time) { this.values.push([value, time]); },
    exponentialRampToValueAtTime(value, time) { this.values.push([value, time]); },
  });
  const connect = function (output) { this.output = output; };
  const audio = {
    currentTime: 0,
    state: 'running',
    destination: {},
    async resume() { this.state = 'running'; },
    createGain() { return { gain: param(), connect }; },
    createOscillator() {
      const osc = {
        frequency: param(),
        connect,
        start(time) { this.startTime = time; },
        stop(time = 0) { this.stopTime = time; },
      };
      sources.push(osc);
      return osc;
    },
  };
  function stub(name, value) {
    const original = Object.getOwnPropertyDescriptor(globalThis, name);
    Object.defineProperty(globalThis, name, { configurable: true, value });
    t.after(() => {
      if (original) Object.defineProperty(globalThis, name, original);
      else delete globalThis[name];
    });
  }
  stub('window', { AudioContext: function () { return audio; } });
  stub('localStorage', { getItem: key => storage.get(key), setItem: (key, value) => storage.set(key, value) });
  const { sounds, toggleMute } = await import(`../src/utils/sound.js?test=${encodeURIComponent(t.name)}`);
  return { audio, sources, sounds, toggleMute };
}

test('only the last five whole seconds play, with a softer second thump at 2 and 1', async t => {
  const { sounds, sources } = await setup(t);
  for (const invalid of [undefined, null, 6, 0, -1, 2.5, NaN, '2']) sounds.heartbeat(invalid);
  assert.equal(sources.length, 0);
  for (const second of [5, 4, 3, 2, 1]) {
    sounds.heartbeat(second);
    const beats = sources.splice(0);
    assert.equal(beats.length, second > 2 ? 3 : 6);
    for (const [index, osc] of beats.entries()) {
      const [ratio, volume, duration] = [[1, 0.26, 0.225], [2.04, 0.077, 0.105], [3.13, 0.024, 0.069]][index % 3];
      const start = index < 3 ? 0.005 : 0.005 + 0.14;
      const frequency = (index < 3 ? 139 : 161) * ratio;
      assert.equal(osc.startTime, start);
      assert.equal(osc.stopTime, start + duration + 0.008);
      assert.deepEqual(osc.frequency.values, [[frequency, start], [frequency * 0.57, start + duration * 0.56]]);
      assert.equal(osc.output.output.gain.value, 0.57);
      assert.deepEqual(osc.output.gain.values[1], [volume * (index < 3 ? 1 : 0.59), start + 0.012]);
      osc.onended();
    }
  }
});

test('stopping cancels active and pending thumps without cutting off the answer tap', async t => {
  const { sounds, sources, audio } = await setup(t);
  sounds.heartbeat(2);
  audio.currentTime = 0.04;
  sounds.answerTap();
  sounds.stopHeartbeat();
  sounds.stopHeartbeat();
  assert.equal(sources.length, 7);
  assert.ok(sources.slice(0, 6).every(source => source.stopTime === 0));
  assert.ok(sources[6].stopTime > audio.currentTime);
});

test('global mute silences both beats and prevents new ones until unmuted', async t => {
  const { sounds, sources, toggleMute } = await setup(t);
  sounds.heartbeat(2);
  toggleMute();
  sounds.heartbeat(1);
  assert.equal(sources.length, 6);
  assert.ok(sources.every(source => source.stopTime === 0));
  toggleMute();
  sounds.heartbeat(5);
  assert.equal(sources.length, 9);
});

test('preparing audio unlocks a suspended context silently and respects mute', async t => {
  const { audio, sounds, sources, toggleMute } = await setup(t);
  audio.state = 'suspended';
  toggleMute();
  sounds.prepare();
  assert.equal(audio.state, 'suspended');
  toggleMute();
  sounds.prepare();
  assert.equal(audio.state, 'running');
  assert.equal(sources.length, 0);
});

test('unavailable or blocked audio never queues countdown sounds or throws', async t => {
  const { audio, sounds, sources } = await setup(t);
  const AudioContext = window.AudioContext;
  window.AudioContext = undefined;
  sounds.prepare();
  sounds.heartbeat(5);
  window.AudioContext = AudioContext;
  audio.state = 'suspended';
  audio.resume = async () => { throw new Error('Blocked'); };
  sounds.heartbeat(4);
  audio.state = 'running';
  localStorage.getItem = () => { throw new Error('Storage unavailable'); };
  sounds.prepare();
  sounds.heartbeat(3);
  sounds.stopHeartbeat();
  assert.equal(sources.length, 0);
});
