const assert = require('node:assert/strict');
const { test } = require('node:test');
const Duel = require('../src/models/Duel');
const MistakeNotebook = require('../src/models/MistakeNotebook');
const QuestionAttempt = require('../src/models/QuestionAttempt');
const Rivalry = require('../src/models/Rivalry');
const User = require('../src/models/User');
const { botEmoteEngine } = require('../src/services/botEmoteEngine');
const { evaluatePowerupGrants, applyEmp } = require('../src/services/powerupEngine');
const { activeMatches, initializeMatch, setupGameplaySockets, startQuestionTimer } = require('../src/socket/gameplay');

const questions = Array.from({ length: 5 }, (_, index) => ({
  _id: `pu-q-${index}`,
  subject: 'Building Materials',
  category: 'tech',
  questionText: `Question ${index + 1}`,
  options: { a: 'A', b: 'B', c: 'C', d: 'D' },
  correctOption: 'b',
  explanation: `Exp ${index + 1}`,
}));

function makeArena(t) {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 200_000 });
  t.mock.method(User, 'findById', async () => null);
  t.mock.method(QuestionAttempt, 'create', async () => {});
  t.mock.method(MistakeNotebook, 'findOneAndUpdate', async () => {});
  t.mock.method(Duel, 'updateOne', async () => {});
  t.mock.method(Rivalry, 'getOrCreateRivalry', async (p1, p2) => ({
    players: [p1, p2],
    async save() {},
  }));
  t.mock.method(botEmoteEngine, 'evaluateEvent', () => null);

  const sockets = new Map();
  const io = {
    sockets: { sockets },
    to: roomId => ({
      emit(event, payload) {
        for (const s of sockets.values()) {
          if (s.id === roomId || s.rooms.has(roomId)) s.emit(event, payload);
        }
      },
    }),
  };

  t.after(() => {
    for (const roomId of Object.keys(activeMatches)) delete activeMatches[roomId];
  });

  function connect(id) {
    const handlers = new Map();
    const events = [];
    const socket = {
      id,
      user: { id, username: id },
      connected: true,
      rooms: new Set(),
      on(ev, fn) {
        handlers.set(ev, [...(handlers.get(ev) || []), fn]);
      },
      emit(ev, payload) {
        events.push({ ev, payload: structuredClone(payload) });
      },
      send(ev, ...args) {
        return Promise.all((handlers.get(ev) || []).map(fn => fn(...args)));
      },
      disconnect() {
        socket.connected = false;
        socket.rooms.clear();
        sockets.delete(id);
        return socket.send('disconnect');
      },
      join(roomId) { socket.rooms.add(roomId); },
      leave(roomId) { socket.rooms.delete(roomId); },
      messages: ev => events.filter(e => e.ev === ev).map(e => e.payload),
    };
    sockets.set(id, socket);
    setupGameplaySockets(io, socket);
    return socket;
  }

  function withReply(socket, ev, ...args) {
    return new Promise(resolve => {
      socket.send(ev, ...args, value => resolve(structuredClone(value)));
    });
  }

  return { io, connect, withReply };
}

test('applyEmp eliminates two distinct wrong options deterministically and fairly', () => {
  const counts = { a: 0, c: 0, d: 0 };
  for (let i = 0; i < 600; i++) {
    const eliminated = applyEmp(questions[0], `secret-${i}`, i % 5);
    assert.equal(eliminated.length, 2);
    assert.equal(new Set(eliminated).size, 2);
    assert.ok(!eliminated.includes('b'));
    assert.deepEqual(eliminated, applyEmp(questions[0], `secret-${i}`, i % 5));
    for (const key of eliminated) counts[key] += 1;
  }
  // Each of the 3 wrong options should be picked roughly 400 times (wide sanity bounds).
  for (const key of ['a', 'c', 'd']) {
    assert.ok(counts[key] > 320 && counts[key] < 480, `unexpected bias for ${key}: ${counts[key]}`);
  }
});

test('evaluatePowerupGrants expires on expiresAfterRound, ignores bots, and checks explicit rounds', () => {
  const match = {
    players: {
      human: {
        userId: 'human',
        grossBaseScore: 0,
        answers: [
          { isCorrect: false, isTimeout: false, timeSpentMs: 3000 },
          { isCorrect: false, isTimeout: false, timeSpentMs: 3000 },
        ],
        powerupState: { slot: null, underdogGrants: 0, wrongStreakGrants: 0 },
      },
      bot: {
        userId: 'bot',
        grossBaseScore: 240,
        answers: [
          { isCorrect: true, isTimeout: false, timeSpentMs: 3000 },
          { isCorrect: true, isTimeout: false, timeSpentMs: 3000 },
        ],
        powerupState: { slot: null, underdogGrants: 0, wrongStreakGrants: 0 },
      },
    },
  };

  // End of Q2 -> earns EMP expiring after Q4
  const q2Updates = evaluatePowerupGrants(match, 2);
  assert.equal(q2Updates.length, 1);
  assert.equal(q2Updates[0].userId, 'human');
  assert.equal(q2Updates[0].reason, 'UNDERDOG_DEFICIT');
  assert.equal(q2Updates[0].slot.expiresAfterRound, 4);
  assert.match(q2Updates[0].slot.instanceId, /^pu_[0-9a-f-]{36}$/);

  // End of Q3 -> still active for Q4
  assert.deepEqual(evaluatePowerupGrants(match, 3), []);
  assert.equal(match.players.human.powerupState.slot.status, 'READY');

  // End of Q4 -> expires before Q5 begins (not kept through Q5)
  const q4Updates = evaluatePowerupGrants(match, 4);
  assert.equal(q4Updates[0].reason, 'EXPIRED');
  assert.equal(q4Updates[0].userId, 'human');

  // Bot never receives power-ups even if trailing heavily
  match.players.human.grossBaseScore = 400;
  match.players.bot.grossBaseScore = 0;
  const botCheck = evaluatePowerupGrants(match, 4);
  assert.ok(!botCheck.some(u => u.userId === 'bot'));
});

test('WRONG_STREAK trigger skips sparse holes and ignores timeouts/sub-2s guesses', () => {
  const match = {
    players: {
      p1: {
        userId: 'p1',
        grossBaseScore: 100,
        answers: [
          { isCorrect: false, isTimeout: false, timeSpentMs: 1500 }, // too fast
          { isCorrect: false, isTimeout: false, timeSpentMs: 3000 },
        ],
        powerupState: { slot: null, underdogGrants: 0, wrongStreakGrants: 0 },
      },
      p2: {
        userId: 'p2',
        grossBaseScore: 100,
        answers: [
          { isCorrect: true, isTimeout: false, timeSpentMs: 3000 },
          { isCorrect: true, isTimeout: false, timeSpentMs: 3000 },
        ],
        powerupState: { slot: null, underdogGrants: 0, wrongStreakGrants: 0 },
      },
    },
  };
  assert.deepEqual(evaluatePowerupGrants(match, 2), []);

  // Q3 is a valid wrong answer following Q2's valid wrong answer -> grants WRONG_STREAK
  match.players.p1.answers[2] = { isCorrect: false, isTimeout: false, timeSpentMs: 2500 };
  const updates = evaluatePowerupGrants(match, 3);
  assert.equal(updates.length, 1);
  assert.equal(updates[0].reason, 'WRONG_STREAK');
});

test('powerup:activate validates questionIndex, persists through match:sync, blocks eliminated answers, and skips final-round grant', async (t) => {
  const { io, connect, withReply } = makeArena(t);
  const p1 = connect('p1');
  const p2 = connect('p2');
  const roomId = 'room-pu-1';
  p1.join(roomId);
  p2.join(roomId);

  initializeMatch(
    roomId,
    'Building Materials',
    questions,
    { socketId: p1.id, userId: 'p1', username: 'p1' },
    { socketId: p2.id, userId: 'p2', username: 'p2' },
    false,
    { secondsPerQ: 20 }
  );
  const match = activeMatches[roomId];
  assert.ok(match.powerupSecret && match.powerupSecret !== roomId);

  // Move to Q5 (final question) with prior round answers, a ready EMP slot, and huge deficit
  match.currentQuestionIndex = 4;
  match.players.p1.answers = Array.from({ length: 4 }, () => ({
    selectedOption: 'a',
    isCorrect: false,
    timeSpentMs: 3000,
    isTimeout: false,
    points: 0,
  }));
  match.players.p2.answers = Array.from({ length: 4 }, () => ({
    selectedOption: 'b',
    isCorrect: true,
    timeSpentMs: 3000,
    isTimeout: false,
    points: 100,
  }));
  match.players.p1.powerupState.slot = {
    instanceId: 'pu-ready-1',
    type: 'EMP',
    source: 'UNDERDOG_DEFICIT',
    earnedRound: 3,
    expiresAfterRound: 5,
    status: 'READY',
  };
  match.players.p2.grossBaseScore = 400;
  startQuestionTimer(io, roomId);

  // Wrong questionIndex is rejected without consuming the slot
  const stale = await withReply(p1, 'powerup:activate', {
    roomId,
    powerupInstanceId: 'pu-ready-1',
    questionIndex: 3,
  });
  assert.equal(stale.ok, false);
  assert.equal(match.players.p1.powerupState.slot.status, 'READY');

  // Matching questionIndex consumes and returns eliminated options
  const ok = await withReply(p1, 'powerup:activate', {
    roomId,
    powerupInstanceId: 'pu-ready-1',
    questionIndex: 4,
  });
  assert.equal(ok.ok, true);
  assert.equal(ok.questionIndex, 4);
  assert.equal(ok.eliminatedOptionIds.length, 2);
  assert.ok(!ok.eliminatedOptionIds.includes('b'));

  // Reconnect via match:sync restores eliminated options for p1 only (and never leaks secret)
  const syncP1 = await withReply(p1, 'match:sync');
  const syncP2 = await withReply(p2, 'match:sync');
  assert.deepEqual(syncP1.myEliminatedOptions, ok.eliminatedOptionIds);
  assert.deepEqual(syncP2.myEliminatedOptions, []);
  assert.equal(syncP1.powerupSecret, undefined);

  // Submitting an eliminated option is rejected
  const badSubmit = await withReply(p1, 'submit_answer', {
    roomId,
    questionIndex: 4,
    selectedOption: ok.eliminatedOptionIds[0],
  });
  assert.equal(badSubmit.ok, false);

  // Completing final Q5 does NOT emit a spurious powerup grant
  const chargesBeforeEnd = p1.messages('powerup:charge_update').length;
  await withReply(p1, 'submit_answer', { roomId, questionIndex: 4, selectedOption: 'b' });
  await withReply(p2, 'submit_answer', { roomId, questionIndex: 4, selectedOption: 'b' });
  t.mock.timers.tick(3000);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(p1.messages('match_over').length, 1);
  assert.equal(p1.messages('powerup:charge_update').length, chargesBeforeEnd);
});
