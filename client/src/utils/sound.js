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
  if (!muted) stopHeartbeat();
  return !muted;
};

const heartbeatSources = new Set();

function stopHeartbeat() {
  // Stopping the oscillator also cancels a second pulse scheduled in the future.
  for (const source of heartbeatSources) {
    try {
      source.stop();
    } catch {
      // The context may already have been closed.
    }
  }
  heartbeatSources.clear();
}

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
        osc.onended = () => heartbeatSources.delete(osc);
        osc.start(time);
        heartbeatSources.add(osc);
        osc.stop(time + duration + 0.008);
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

    function note(time, fromHz, toHz, duration, volume, type = 'sine') {
      const osc = ac.createOscillator();
      const gain = ac.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(fromHz, time);
      osc.frequency.exponentialRampToValueAtTime(toHz, time + duration * 0.64);
      gain.gain.setValueAtTime(0.0001, time);
      gain.gain.exponentialRampToValueAtTime(volume, time + 0.004);
      gain.gain.exponentialRampToValueAtTime(0.0001, time + duration);
      osc.connect(gain);
      gain.connect(output);
      osc.start(time);
      osc.stop(time + duration + 0.006);
    }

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
