export async function setup(t) {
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
