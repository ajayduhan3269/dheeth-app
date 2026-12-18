import assert from 'node:assert/strict';
import { test } from 'node:test';

async function setup(t) {
  const sources = [];
  const pans = [];
  const storage = new Map();
  const param = () => ({
    setValueAtTime(value) { this.from = value; },
    exponentialRampToValueAtTime(value) { this.to = value; },
    linearRampToValueAtTime(value) { this.to = value; },
  });
  function connect(output) { this.output = output; }
  function source(extra) {
    const node = {
      ...extra, connect,
      start(time) { this.startTime = time; },
      stop(time = 0) { this.stopTime = time; },
    };
    sources.push(node);
    return node;
  }
  const audio = {
    currentTime: 10, state: 'running', sampleRate: 44100, destination: {},
    async resume() {},
    createBuffer(channels, length) { return { getChannelData: () => new Float32Array(length) }; },
    createBufferSource() { return source({}); },
    createOscillator() { return source({ frequency: param() }); },
    createBiquadFilter() { return { frequency: param(), Q: param(), connect }; },
    createGain() { return { gain: param(), connect }; },
    createStereoPanner() {
      const pan = param();
      pans.push(pan);
      return { pan, connect };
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
  const starts = () => sources.map(s => Math.round((s.startTime - audio.currentTime) * 1000));
  return { audio, sources, pans, starts, sounds, toggleMute };
}

test('two stereo sweeps meet at the VS hit and all plucks clear before the first question', async t => {
  const { sounds, sources, starts, pans, audio } = await setup(t);
  assert.equal(sounds.matchIntro(), true);
  assert.deepEqual(pans.map(p => [p.from, p.to]), [[-0.86, 0], [0.86, 0]]);
  assert.deepEqual(sources.filter(s => s.buffer).map(s => [s.output.frequency.from, s.output.frequency.to]),
    [[420, 2600], [420, 2600], [3300, 700]]);
  const times = starts().map(ms => ms - 8); // Web Audio scheduling lead
  assert.deepEqual(times.slice(0, 6), [0, 44, 410, 410, 413, 415]);
  for (const [ms, hz] of [[660, 329.63], [1500, 392], [2340, 493.88], [3180, 659.25], [3235, 987.77]]) {
    assert.equal(sources[times.indexOf(ms)].frequency.from, hz);
  }
  assert.ok(sources.every(s => s.stopTime < audio.currentTime + 3.5));
});

test('brief startup delays preserve sweep timing, late joins only hear upcoming cues', async t => {
  const { sounds, audio, sources, starts } = await setup(t);
  audio.createStereoPanner = undefined;
  assert.equal(sounds.matchIntro(40), true);
  assert.deepEqual(starts().slice(0, 3), [8, 52, 378]);
  const original = sources.splice(0);
  assert.equal(sounds.matchIntro(1700), true);
  assert.ok(original.every(s => s.stopTime === 0));
  assert.deepEqual([...new Set(starts())], [648, 1488, 1543]);
  assert.equal(sources[0].frequency.from, 493.88);
  assert.equal(sounds.matchIntro(3230), false);
  assert.ok(sources.every(s => s.stopTime === 0));
});

test('cutting to the game cancels all pending cues and leaves answer and timer sounds alone', async t => {
  const { sounds, sources } = await setup(t);
  sounds.matchIntro();
  const intro = sources.splice(0);
  intro.shift().onended();
  sounds.answerTap();
  sounds.heartbeat(2);
  sounds.stopMatchIntro();
  sounds.stopMatchIntro();
  assert.ok(intro.every(s => s.stopTime === 0));
  assert.equal(sources.length, 7);
  assert.ok(sources.every(s => s.stopTime > s.startTime));
});

test('global mute immediately cancels the intro and prevents a restart', async t => {
  const { sounds, toggleMute, sources } = await setup(t);
  sounds.matchIntro();
  toggleMute();
  assert.ok(sources.every(s => s.stopTime === 0));
  assert.equal(sounds.matchIntro(), false);
  toggleMute();
  assert.equal(sounds.matchIntro(3100), true);
});

test('blocked audio, invalid timing and partial scheduling failures leave no stale notes', async t => {
  const { sounds, audio, sources } = await setup(t);
  for (const bad of [NaN, Infinity, -5, '0', 3500]) assert.equal(sounds.matchIntro(bad), false);
  audio.state = 'suspended';
  assert.equal(sounds.matchIntro(), false);
  assert.equal(sources.length, 0);
  audio.state = 'running';
  audio.createOscillator = () => { throw new Error('Audio interrupted'); };
  assert.equal(sounds.matchIntro(), false);
  assert.equal(sources.length, 2);
  assert.ok(sources.every(s => s.stopTime === 0));
});
