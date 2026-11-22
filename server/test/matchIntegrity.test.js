const assert = require('node:assert/strict');
const { test } = require('node:test');
const Duel = require('../src/models/Duel');
const MistakeNotebook = require('../src/models/MistakeNotebook');
const Question = require('../src/models/Question');
const QuestionAttempt = require('../src/models/QuestionAttempt');
const Rivalry = require('../src/models/Rivalry');
const User = require('../src/models/User');
const { botEngine } = require('../src/services/botEngine');
const { botEmoteEngine } = require('../src/services/botEmoteEngine');
const { activeMatches, initializeMatch, setupGameplaySockets, startQuestionTimer } = require('../src/socket/gameplay');
const { handleMatchmaking } = require('../src/socket/matchmaking');

const SUBJECT = 'Surveying';
const questions = Array.from({ length: 5 }, (_, index) => ({
  _id: 'question-' + index,
  subject: SUBJECT,
  category: 'tech',
  questionText: 'Question ' + (index + 1),
  options: { a: 'Option A', b: 'Option B', c: 'Option C', d: 'Option D' },
  correctOption: 'b',
  explanation: 'Explanation ' + (index + 1),
  hasDiagram: index === 0,
  diagramUrl: index === 0 ? '/diagrams/first.svg' : null,
}));

// The event double copies outgoing payloads at emit time, as Socket.IO does.
function createArena(t) {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 100_000 });
  t.mock.method(User, 'findById', async () => null);
  t.mock.method(Question, 'distinct', async () => [SUBJECT]);
  t.mock.method(Question, 'aggregate', async pipeline => (
    questions.slice(0, pipeline.find(stage => stage.$sample).$sample.size)
  ));
  t.mock.method(QuestionAttempt, 'create', async () => {});
  t.mock.method(MistakeNotebook, 'findOneAndUpdate', async () => {});
  t.mock.method(Duel, 'updateOne', async () => {});
  t.mock.method(Rivalry, 'getOrCreateRivalry', async (first, second) => ({
    players: [first, second], async save() {},
  }));
  t.mock.method(botEmoteEngine, 'evaluateEvent', () => null);

  const sockets = new Map();
  const io = {
    sockets: { sockets },
    to: roomId => ({
      emit(event, payload) {
        for (const socket of sockets.values()) {
          if (socket.id === roomId || socket.rooms.has(roomId)) socket.emit(event, payload);
        }
      },
    }),
  };

  t.after(() => {
    for (const socket of sockets.values()) socket.send('cancel_search');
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
      on(event, handler) {
        const listeners = handlers.get(event) || [];
        handlers.set(event, [...listeners, handler]);
      },
      emit: (event, payload) => events.push({ event, payload: structuredClone(payload) }),
      send: (event, ...args) => Promise.all((handlers.get(event) || []).map(handler => handler(...args))),
      join(roomId) { socket.rooms.add(roomId); },
      leave(roomId) { socket.rooms.delete(roomId); },
      messages: event => events.filter(message => message.event === event).map(message => message.payload),
      latest: event => socket.messages(event).at(-1),
    };
    sockets.set(socket.id, socket);
    handleMatchmaking(io, socket);
    setupGameplaySockets(io, socket);
    return socket;
  }

  function startMatch(roomId, first, second, questionCount) {
    const player = socket => ({ socketId: socket.id, userId: socket.user.id, username: socket.user.username });
    first.join(roomId);
    second?.join(roomId);
    const opponent = second ? player(second) : { socketId: 'bot_socket_id', userId: 'bot', username: 'Bot' };
    initializeMatch(roomId, SUBJECT, questions.slice(0, questionCount), player(first), opponent, !second, { secondsPerQ: 5 });
  }

  return { io, connect, startMatch };
}

const nextTurn = () => new Promise(resolve => setImmediate(resolve));

async function withReply(socket, event, ...args) {
  let reply;
  await socket.send(event, ...args, value => { reply = structuredClone(value); });
  return reply;
}

const submit = (socket, roomId, questionIndex, selectedOption) => (
  withReply(socket, 'submit_answer', { roomId, questionIndex, selectedOption })
);

function assertNoSolutions(payload) {
  assert.doesNotMatch(JSON.stringify(payload), /"(?:correctOption|explanation)"/);
}

test('Quick Match and sync keep the other player’s answer hidden until reveal', async t => {
  const { connect } = createArena(t);
  const first = connect('queue-first');
  const second = connect('queue-second');

  await first.send('quick_match', { mode: 'tech', requestId: 'first' });
  await nextTurn();
  await second.send('join_queue', { subject: SUBJECT, mode: 'tech', requestId: 'second' });
  await nextTurn();

  const entry = first.latest('match_found');
  const roomId = entry.roomId;
  assert.equal(second.latest('match_found').roomId, roomId);
  assert.equal(entry.questions.length, 5);
  assert.equal(entry.questions[0].diagramUrl, questions[0].diagramUrl);
  assert.deepEqual(entry.questions[0].options, questions[0].options);
  assertNoSolutions(entry);
  assertNoSolutions(second.latest('match_found'));
  assert.equal(activeMatches[roomId].questions[0].correctOption, 'b');

  const intro = await withReply(second, 'match:sync');
  assert.equal(intro.ok, true);
  assert.equal(intro.matchPhase, 'intro');
  assertNoSolutions(intro);
  t.mock.timers.tick(3500);

  assert.equal((await submit(first, roomId, 0, 'b')).ok, true);
  const answer = first.latest('answer_result');
  assert.equal(answer.isCorrect, true);
  assertNoSolutions(answer);
  const firstState = await withReply(first, 'match:sync');
  assert.equal(firstState.matchPhase, 'active');
  assert.equal(firstState.myAnswer.selectedOption, 'b');
  assertNoSolutions(firstState);
  const privateScore = first.latest('score_update');
  assertNoSolutions(privateScore);
  assert.ok(privateScore.players[first.user.id].score > 0);
  assert.doesNotMatch(JSON.stringify(privateScore), /"(?:answers|selectedOption)"/);

  const secondState = await withReply(second, 'match:sync');
  assert.equal(secondState.myAnswer, null);
  assert.equal(secondState.roundReveal, null);
  assertNoSolutions(secondState);
  assert.doesNotMatch(JSON.stringify(secondState), /"(?:answers|selectedOption)"/);
  assert.equal(secondState.players[first.user.id].score, 0);
  assert.deepEqual(second.messages('score_update'), []);
  assert.deepEqual(second.messages('reveal_answers'), []);

  assert.equal((await submit(second, roomId, 0, 'a')).ok, true);
  const reveal = second.latest('reveal_answers');
  assert.equal(reveal.questionIndex, 0);
  assert.equal(reveal.correctOption, questions[0].correctOption);
  assert.equal(reveal.explanation, questions[0].explanation);
  assert.equal(reveal.answers[first.user.id], 'b');
  assert.equal(reveal.answers[second.user.id], 'a');
  assert.ok(reveal.players[first.user.id].score > 0);
  assert.equal(second.messages('reveal_answers').length, 1);
  const revealedState = await withReply(second, 'match:sync');
  assert.equal(revealedState.matchPhase, 'revealed');
  assert.equal(revealedState.roundReveal.correctOption, questions[0].correctOption);
  assertNoSolutions(revealedState.questions);
});

test('server rejects invalid or late submissions and records one score per round', async t => {
  const { io, connect, startMatch } = createArena(t);
  const first = connect('round-first');
  const second = connect('round-second');
  const roomId = 'round-check';
  startMatch(roomId, first, second, 2);

  assert.equal((await submit(first, roomId, 0, 'b')).ok, false);
  startQuestionTimer(io, roomId);
  assert.equal((await submit(first, roomId, undefined, 'b')).ok, false);
  assert.equal((await submit(first, roomId, 1, 'b')).ok, false);
  assert.equal((await submit(first, roomId, 0, 'z')).ok, false);
  assert.equal(QuestionAttempt.create.mock.callCount(), 0);

  assert.equal((await submit(first, roomId, 0, 'b')).ok, true);
  const player = activeMatches[roomId].players[first.user.id];
  const initialScore = player.score;
  assert.ok(initialScore > 0);
  assert.equal((await submit(first, roomId, 0, 'b')).ok, false);
  assert.equal(player.score, initialScore);
  assert.equal(QuestionAttempt.create.mock.callCount(), 1);

  // Move the clock to the deadline while the timer callback is still pending.
  const deadline = activeMatches[roomId].questionEndsAt;
  t.mock.timers.setTime(deadline);
  assert.equal((await submit(second, roomId, 0, 'b')).ok, false);
  assert.equal(activeMatches[roomId].players[second.user.id].score, 0);
  t.mock.timers.tick(1);
  const reveal = second.latest('reveal_answers');
  assert.equal(second.latest('time_up').questionIndex, 0);
  assert.equal(reveal.questionIndex, 0);
  assert.equal(reveal.correctOption, questions[0].correctOption);
  assert.equal(reveal.answers[second.user.id], null);
  assert.equal(QuestionAttempt.create.mock.callCount(), 2);

  t.mock.timers.tick(3000);
  assert.equal(second.latest('timer_sync').questionIndex, 1);
  assert.equal((await submit(second, roomId, 0, 'b')).ok, false);
  assert.equal((await submit(second, roomId, 1, 'b')).ok, true);
});

test('results retain explanations and a retried rematch still hides answers', async t => {
  const { io, connect, startMatch } = createArena(t);
  const first = connect('rematch-first');
  const second = connect('rematch-second');
  const roomId = 'finished-match';
  startMatch(roomId, first, second, 1);
  startQuestionTimer(io, roomId);
  assert.equal((await submit(first, roomId, 0, 'b')).ok, true);
  assert.equal((await submit(second, roomId, 0, 'a')).ok, true);
  t.mock.timers.tick(3000);
  await nextTurn();

  const [review] = second.latest('match_over').questionsReview;
  assert.equal(review.userSelectedOption, 'a');
  assert.equal(review.correctOption, questions[0].correctOption);
  assert.equal(review.explanation, questions[0].explanation);

  const spectator = connect('rematch-spectator');
  await spectator.send('request_rematch', { roomId });
  assert.deepEqual(first.messages('rematch_status'), []);

  Question.aggregate.mock.mockImplementationOnce(async () => [], Question.aggregate.mock.callCount());
  Question.aggregate.mock.mockImplementationOnce(async () => [], Question.aggregate.mock.callCount() + 1);
  t.mock.method(console, 'error', () => {});
  await first.send('request_rematch', { roomId });
  await second.send('request_rematch', { roomId });
  for (const socket of [first, second]) {
    assert.match(socket.latest('rematch_failed').message, /try again/i);
    assert.equal(socket.latest('rematch_accepted'), undefined);
  }

  await first.send('request_rematch', { roomId });
  await second.send('request_rematch', { roomId });
  for (const socket of [first, second]) {
    const rematch = socket.latest('rematch_accepted');
    assert.notEqual(rematch.roomId, roomId);
    assert.equal(rematch.questions.length, 1);
    assertNoSolutions(rematch);
  }
});

test('bot answers stay private during live play and bot rematch entry is sanitized', async t => {
  const { io, connect, startMatch } = createArena(t);
  t.mock.method(botEngine, 'determineBotAction', () => ({
    selectedOption: 'b', isCorrect: true, thinkingTime: 150, emote: null,
  }));
  const learner = connect('bot-match-learner');
  const roomId = 'bot-match';
  startMatch(roomId, learner, null, 1);
  startQuestionTimer(io, roomId);

  t.mock.timers.tick(150);
  const state = await withReply(learner, 'match:sync');
  assert.equal(state.matchPhase, 'active');
  assert.equal(state.roundReveal, null);
  assertNoSolutions(state);
  assert.deepEqual(learner.messages('score_update'), []);
  assert.doesNotMatch(JSON.stringify(state.players.bot), /"(?:answers|selectedOption)"/);
  assert.equal(state.players.bot.score, 0);

  assert.equal((await submit(learner, roomId, 0, 'a')).ok, true);
  assert.equal(learner.latest('reveal_answers').correctOption, questions[0].correctOption);
  t.mock.timers.tick(3000);
  await nextTurn();
  assert.equal(learner.latest('match_over').questionsReview[0].explanation, questions[0].explanation);

  await learner.send('request_rematch', { roomId });
  t.mock.timers.tick(3500);
  await nextTurn();
  const rematch = learner.latest('rematch_accepted');
  assert.equal(rematch.isBotMatch, true);
  assertNoSolutions(rematch);
});
