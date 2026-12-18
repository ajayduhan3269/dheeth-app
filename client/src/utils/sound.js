import { COUNTDOWN_MS, IMPACT_MS } from './matchIntro.js';

// Tiny WebAudio sound engine - synthesized tones, no audio files needed.
let ctx = null;

const getCtx = () => {
  if (!ctx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    ctx = new AC();
  }
  if (ctx.state === 'suspended') ctx.resume().catch(() => {});
  return ctx;
};

export const isMuted = () => localStorage.getItem('dheeth_mute') === 'true';

export const toggleMute = () => {
  const muted = isMuted();
  localStorage.setItem('dheeth_mute', String(!muted));
  if (!muted) {
    stopHeartbeat();
    stopMatchIntro();
    stopSources(resultSources);
  }
  return !muted;
};

const heartbeatSources = new Set();
const introSources = new Set();
let resultSources = new Set();

function scheduleSource(source, start, end, sources) {
  if (sources) source.onended = () => sources.delete(source);
  source.start(start);
  sources?.add(source);
  source.stop(end);
}

function stopSources(sources) {
  // Calling stop again cancels both active and future starts for this cue.
  for (const source of sources) {
    try {
      source.stop();
    } catch {
      // The context may already have been closed.
    }
  }
  sources.clear();
}

const stopHeartbeat = () => stopSources(heartbeatSources);
const stopMatchIntro = () => stopSources(introSources);

function heartbeat(second) {
  stopHeartbeat();
  if (!Number.isInteger(second) || second < 1 || second > 5) return;
  try {
    if (isMuted()) return;
    const ac = getCtx();
    // Never queue missed beats for playback after a mobile browser unlocks audio.
    if (!ac || ac.state !== 'running') return;
    const output = ac.createGain();
    output.gain.value = 0.57;
    output.connect(ac.destination);
    const start = ac.currentTime + 0.005;

    function thump(time, frequency, amount) {
      for (const [ratio, volume, duration] of [[1, 0.26, 0.225], [2.04, 0.077, 0.105], [3.13, 0.024, 0.069]]) {
        const osc = ac.createOscillator();
        const envelope = ac.createGain();
        osc.frequency.setValueAtTime(frequency * ratio, time);
        osc.frequency.exponentialRampToValueAtTime(frequency * ratio * 0.57, time + duration * 0.56);
        envelope.gain.setValueAtTime(0.0001, time);
        envelope.gain.exponentialRampToValueAtTime(volume * amount, time + 0.012);
        envelope.gain.exponentialRampToValueAtTime(0.0001, time + duration);
        osc.connect(envelope);
        envelope.connect(output);
        scheduleSource(osc, time, time + duration + 0.008, heartbeatSources);
      }
    }

    thump(start, 139, 1);
    if (second <= 2) thump(start + 0.14, 161, 0.59);
  } catch {
    stopHeartbeat();
  }
}

const tone = (freq, duration, { type = 'triangle', delay = 0, volume = 0.12 } = {}) => {
  try {
    if (isMuted()) return;
    const ac = getCtx();
    if (!ac) return;
    const osc = ac.createOscillator();
    const gain = ac.createGain();
    osc.type = type;
    osc.frequency.value = freq;
    const t = ac.currentTime + delay;
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(volume, t + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + duration);
    osc.connect(gain);
    gain.connect(ac.destination);
    osc.start(t);
    osc.stop(t + duration + 0.05);
  } catch {
    // Audio unavailable - fail silently
  }
};

function makeNote(ac, output, sources, { attack = 0.004, glide = 0.64 } = {}) {
  return (time, fromHz, toHz, duration, volume, type = 'sine') => {
    const osc = ac.createOscillator();
    const gain = ac.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(fromHz, time);
    osc.frequency.exponentialRampToValueAtTime(toHz, time + duration * glide);
    gain.gain.setValueAtTime(0.0001, time);
    gain.gain.exponentialRampToValueAtTime(volume, time + attack);
    gain.gain.exponentialRampToValueAtTime(0.0001, time + duration);
    osc.connect(gain);
    gain.connect(output);
    scheduleSource(osc, time, time + duration + 0.006, sources);
  };
}

function matchIntro(elapsedMs = 0) {
  stopMatchIntro();
  const goMs = COUNTDOWN_MS[3];
  if (!Number.isFinite(elapsedMs) || elapsedMs < 0 || elapsedMs > goMs) return false;
  try {
    if (isMuted()) return false;
    const ac = getCtx();
    // A gesture can retry with the current elapsed time once audio is unlocked.
    if (!ac || ac.state !== 'running') return false;
    const output = ac.createGain();
    output.gain.value = 0.56;
    output.connect(ac.destination);
    const start = ac.currentTime + 0.008;
    const at = ms => start + (ms - elapsedMs) / 1000;
    const note = makeNote(ac, output, introSources);

    function sweep(time, duration, pan, volume) {
      const noise = ac.createBuffer(1, Math.ceil(ac.sampleRate * duration), ac.sampleRate);
      const samples = noise.getChannelData(0);
      for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1;
      const source = ac.createBufferSource();
      const filter = ac.createBiquadFilter();
      const gain = ac.createGain();
      source.buffer = noise;
      filter.type = 'bandpass';
      filter.Q.value = 0.82;
      filter.frequency.setValueAtTime(pan ? 420 : 3300, time);
      filter.frequency.exponentialRampToValueAtTime(pan ? 2600 : 700, time + duration * 0.88);
      gain.gain.setValueAtTime(0.0001, time);
      gain.gain.linearRampToValueAtTime(volume, time + duration * (pan ? 0.72 : 0.06));
      gain.gain.exponentialRampToValueAtTime(0.0001, time + duration);
      source.connect(filter);
      filter.connect(gain);
      if (pan && ac.createStereoPanner) {
        const stereo = ac.createStereoPanner();
        stereo.pan.setValueAtTime(pan, time);
        stereo.pan.linearRampToValueAtTime(0, time + duration);
        gain.connect(stereo);
        stereo.connect(output);
      } else {
        gain.connect(output);
      }
      scheduleSource(source, time, time + duration, introSources);
    }

    function pluck(time, hz, volume) {
      note(time, hz, hz, 0.21, volume);
      note(time, hz * 2.002, hz * 2.002, 0.11, volume * 0.27);
      note(time, hz * 3.01, hz * 3.01, 0.066, volume * 0.085);
    }

    // Allow a few frames of startup lag, keeping both sweeps clear of impact.
    if (elapsedMs <= 80) {
      sweep(start, 0.36 - elapsedMs / 1000, -0.86, 0.117);
      sweep(start + 0.044, 0.342 - elapsedMs / 1000, 0.86, 0.111);
    }
    if (elapsedMs <= IMPACT_MS) {
      const impact = at(IMPACT_MS);
      note(impact, 177, 69, 0.25, 0.23);
      sweep(impact, 0.068, 0, 0.103);
      note(impact + 0.003, 988, 985, 0.138, 0.046);
      note(impact + 0.005, 1481, 1483, 0.12, 0.021);
    }
    [329.63, 392, 493.88].forEach((hz, i) => {
      if (elapsedMs <= COUNTDOWN_MS[i]) pluck(at(COUNTDOWN_MS[i]), hz, 0.132);
    });
    const go = at(goMs);
    pluck(go, 659.25, 0.155);
    pluck(go + 0.055, 987.77, 0.094);
    note(go, 158, 97, 0.16, 0.128);
    return true;
  } catch {
    stopMatchIntro();
    return false;
  }
}

function matchResult(winner, durationMs = 850) {
  stopSources(resultSources);
  // An old screen's cleanup must never cancel a later result.
  const sources = new Set();
  resultSources = sources;
  const cancel = () => stopSources(sources);
  try {
    if (isMuted() || !Number.isFinite(durationMs) || durationMs < 0) return cancel;
    if (!['user', 'opponent', 'draw'].includes(winner)) return cancel;
    const ac = getCtx();
    if (!ac || ac.state !== 'running') return cancel;
    const output = ac.createGain();
    output.gain.value = 0.65;
    output.connect(ac.destination);
    const note = makeNote(ac, output, sources, { attack: 0.009, glide: 0.72 });
    const start = ac.currentTime + 0.014;
    const duration = durationMs / 1000;
    const reveal = start + duration;

    // Skip the five rising ticks when scores are shown immediately.
    if (duration > 0) {
      [0, 0.27, 0.52, 0.72, 0.85].forEach((fraction, i) => {
        const hz = 330 + i * 45;
        note(start + fraction * duration, hz, hz, 0.088, 0.055, 'triangle');
      });
    }

    if (winner === 'user') {
      note(reveal, 156, 56, 0.43, 0.3);
      [523.25, 659.25, 784, 1046.5].forEach((hz, i) => {
        const at = reveal + i * 0.095;
        note(at, hz, hz, i === 3 ? 0.94 : 0.5, 0.165, 'triangle');
        note(at, hz * 2, hz * 2, 0.31, 0.041);
      });
      [261.63, 392, 659.25].forEach(hz => note(reveal + 0.285, hz, hz, 0.84, 0.087));
      note(reveal + 0.45, 1568, 1568, 0.62, 0.052);
    } else if (winner === 'opponent') {
      note(reveal, 329.63, 329.63, 0.6, 0.15);
      note(reveal + 0.17, 293.66, 293.66, 0.58, 0.14);
      note(reveal + 0.36, 246.94, 246.94, 0.83, 0.13);
      note(reveal + 0.36, 123.47, 123.47, 0.68, 0.095);
    } else {
      note(reveal, 392, 392, 0.48, 0.14);
      note(reveal + 0.15, 523.25, 523.25, 0.66, 0.14);
      note(reveal + 0.15, 261.63, 261.63, 0.67, 0.105);
    }
  } catch {
    cancel();
  }
  return cancel;
}

// The tap is immediate. The result can arrive later over the socket.
function playAnswerCue(cue) {
  try {
    if (isMuted()) return;
    const ac = getCtx();
    if (!ac) return;
    const output = ac.createGain();
    output.gain.value = 0.56;
    output.connect(ac.destination);
    const start = ac.currentTime + 0.008;

    const note = makeNote(ac, output);

    function pluck(time, hz, volume) {
      note(time, hz, hz, 0.42, volume);
      note(time, hz * 2.002, hz * 2.002, 0.18, volume * 0.34);
      note(time, hz * 3.01, hz * 3.01, 0.09, volume * 0.12);
      note(time + 0.108, hz, hz, 0.24, volume * 0.1);
    }

    if (cue === 'tap') {
      note(start, 420, 224, 0.062, 0.056, 'triangle');
    } else if (cue === 'correct') {
      pluck(start, 329.63, 0.165);
      pluck(start + 0.083, 493.88, 0.186);
      note(start, 157, 92, 0.13, 0.086);
      note(start + 0.352, 987.77, 987.77, 0.17, 0.044);
    } else if (cue === 'wrong') {
      note(start, 258, 148, 0.103, 0.127, 'triangle');
      note(start, 196, 183, 0.168, 0.12);
      note(start + 0.071, 165, 148, 0.19, 0.088);
    }
  } catch {
    // Audio must never block an answer.
  }
}

let strikeNoise = null;

function tripleStrike() {
  try {
    if (isMuted()) return;
    const ac = getCtx();
    if (!ac) return;
    if (!strikeNoise) {
      strikeNoise = ac.createBuffer(1, Math.round(ac.sampleRate * 1.3), ac.sampleRate);
      const data = strikeNoise.getChannelData(0);
      for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    }

    const bus = ac.createGain();
    bus.gain.value = 0.53;
    bus.connect(ac.destination);
    const start = ac.currentTime + 0.01;
    const impact = start + 0.33;

    function envelope(source, time, duration, volume, attack) {
      const gain = ac.createGain();
      gain.gain.setValueAtTime(0.0001, time);
      gain.gain.exponentialRampToValueAtTime(volume, time + attack);
      gain.gain.exponentialRampToValueAtTime(0.0001, time + duration);
      source.connect(gain);
      gain.connect(bus);
    }

    function note(time, fromHz, toHz, volume, duration) {
      const osc = ac.createOscillator();
      osc.frequency.setValueAtTime(fromHz, time);
      osc.frequency.exponentialRampToValueAtTime(toHz, time + duration * 0.52);
      envelope(osc, time, duration, volume, 0.004);
      osc.start(time);
      osc.stop(time + duration + 0.01);
    }

    function air(time, fromHz, toHz, volume, duration, attack = 0.002) {
      const source = ac.createBufferSource();
      source.buffer = strikeNoise;
      const filter = ac.createBiquadFilter();
      filter.type = 'bandpass';
      filter.Q.value = 0.7;
      filter.frequency.setValueAtTime(fromHz, time);
      filter.frequency.exponentialRampToValueAtTime(toHz, time + duration * 0.68);
      source.connect(filter);
      envelope(filter, time, duration, volume, attack);
      source.start(time, Math.random() * 0.08);
      source.stop(time + duration + 0.01);
    }

    // Rising charge, three short cracks, then a rumble under the ringing notes.
    note(start + 0.1, 329.63, 329.63, 0.115, 0.31);
    note(start + 0.218, 494, 494, 0.092, 0.25);
    air(start + 0.109, 530, 4300, 0.092, 0.22, 0.15);
    air(impact, 4200, 1900, 0.25, 0.094);
    air(impact + 0.014, 1700, 600, 0.37, 0.148);
    air(impact + 0.046, 3100, 930, 0.14, 0.11);
    note(impact, 214, 67, 0.27, 0.39);
    air(impact + 0.018, 350, 91, 0.77, 0.92, 0.017);
    air(impact + 0.125, 210, 82, 0.47, 1.02, 0.058);
    air(impact + 0.207, 460, 125, 0.21, 0.68, 0.02);
    note(impact + 0.012, 659.25, 659.25, 0.156, 0.55);
    note(impact + 0.014, 1319, 1319, 0.04, 0.21);
    note(impact + 0.084, 329.63, 329.63, 0.068, 0.59);
    note(impact + 0.145, 659.25, 659.25, 0.026, 0.47);
  } catch {
    // Audio unavailable - fail silently
  }
}

export const sounds = {
  // Prime Web Audio from a user gesture without playing a cue.
  prepare: () => {
    try {
      if (!isMuted()) getCtx();
    } catch {
      // Audio may be unavailable.
    }
  },
  heartbeat,
  stopHeartbeat,
  matchIntro,
  stopMatchIntro,
  matchResult,
  tripleStrike,
  // Playing the tap unlocks the context for the later socket reply on mobile.
  answerTap: () => playAnswerCue('tap'),
  answerCorrect: () => playAnswerCue('correct'),
  answerWrong: () => playAnswerCue('wrong'),
  // Rising victory arpeggio
  win: () => {
    tone(523.25, 0.15);
    tone(659.25, 0.15, { delay: 0.12 });
    tone(783.99, 0.3, { delay: 0.24 });
  },
  // Grand capture fanfare
  capture: () => {
    tone(392, 0.12);
    tone(523.25, 0.12, { delay: 0.1 });
    tone(659.25, 0.12, { delay: 0.2 });
    tone(1046.5, 0.4, { delay: 0.3 });
  },
  // Bright coin clink
  coin: () => {
    tone(987.77, 0.08, { type: 'square', volume: 0.06 });
    tone(1318.5, 0.18, { type: 'square', delay: 0.08, volume: 0.06 });
  },
  // Low defeat / damage rumble
  damage: () => {
    tone(196, 0.25, { type: 'sawtooth', volume: 0.1 });
    tone(147, 0.35, { type: 'sawtooth', delay: 0.15, volume: 0.1 });
  },
  // Soft UI click
  click: () => tone(880, 0.05, { type: 'square', volume: 0.05 }),
  // Correct answer chime (bright and rewarding)
  correct: () => {
    tone(659.25, 0.1);
    tone(880, 0.22, { delay: 0.08 });
  },
  // Wrong answer buzz
  wrong: () => {
    tone(220, 0.2, { type: 'sawtooth', volume: 0.08 });
    tone(185, 0.3, { type: 'sawtooth', delay: 0.1, volume: 0.08 });
  },
  // Thunder crack for answer streaks
  streak: () => {
    tone(1567.98, 0.08, { type: 'square', volume: 0.08 });
    tone(1046.5, 0.1, { type: 'sawtooth', delay: 0.06, volume: 0.1 });
    tone(98, 0.5, { type: 'sawtooth', delay: 0.1, volume: 0.12 });
    tone(65.4, 0.7, { type: 'sawtooth', delay: 0.22, volume: 0.1 });
  },
  // Dramatic siege war drums
  siege: () => {
    tone(110, 0.15, { type: 'sawtooth', volume: 0.14 });
    tone(82.4, 0.2, { type: 'sawtooth', delay: 0.12, volume: 0.12 });
    tone(110, 0.12, { type: 'sawtooth', delay: 0.28, volume: 0.14 });
    tone(65.4, 0.35, { type: 'sawtooth', delay: 0.38, volume: 0.1 });
  },
  // Maintenance wrench clink
  maintain: () => {
    tone(740, 0.06, { type: 'square', volume: 0.06 });
    tone(880, 0.06, { type: 'square', delay: 0.08, volume: 0.06 });
    tone(1175, 0.12, { type: 'triangle', delay: 0.16, volume: 0.08 });
  },
};
