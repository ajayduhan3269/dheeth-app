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
const { activeMatches, hasActiveMatch, initializeMatch, setupGameplaySockets, startQuestionTimer } = require('../src/socket/gameplay');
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
  solutionDiagramUrls: ['/diagrams/solution.svg'],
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

  function connect(id, userId = id) {
    const handlers = new Map();
    const events = [];
    const socket = {
      id,
      user: { id: userId, username: userId },
      connected: true,
      rooms: new Set(),
      on(event, handler) {
        const listeners = handlers.get(event) || [];
        handlers.set(event, [...listeners, handler]);
      },
      emit: (event, payload) => events.push({ event, payload: structuredClone(payload) }),
      send: (event, ...args) => Promise.all((handlers.get(event) || []).map(handler => handler(...args))),
      disconnect() {
        socket.connected = false;
        socket.rooms.clear();
        sockets.delete(id);
        return socket.send('disconnect');
      },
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

  function startMatch(roomId, first, second, questionCount, secondsPerQ = 5) {
    const player = socket => ({ socketId: socket.id, userId: socket.user.id, username: socket.user.username });
    first.join(roomId);
    second?.join(roomId);
    const opponent = second ? player(second) : { socketId: 'bot_socket_id', userId: 'bot', username: 'Bot' };
    initializeMatch(roomId, SUBJECT, questions.slice(0, questionCount), player(first), opponent, !second, { secondsPerQ });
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
  assert.doesNotMatch(JSON.stringify(payload), /"(?:correctOption|explanation|solutionDiagramUrls)"/);
}

async function reachMatchResults(t, roomId, isBot = false) {
  const { io, connect, startMatch } = createArena(t);
  const first = connect(roomId + '-first');
  const second = isBot ? null : connect(roomId + '-second');
  if (isBot) {
    t.mock.method(botEngine, 'determineBotAction', () => ({
      selectedOption: 'b', isCorrect: true, thinkingTime: 150, emote: null,
    }));
  }
  startMatch(roomId, first, second, 1, 60);
  startQuestionTimer(io, roomId);
  if (second) await submit(second, roomId, 0, 'a');
  else t.mock.timers.tick(150);
  await submit(first, roomId, 0, 'b');
  t.mock.timers.tick(3000);
  await nextTurn();
  assert.ok(first.latest('match_over'));
  return { first, second, connect, startMatch };
}

// The arena's only published subject is Surveying, so it is always featured.
async function civilBattle(t, name, { time = '21:15:00', friend = false, bot = false } = {}) {
  const { connect } = createArena(t);
  t.mock.timers.setTime(Date.parse('2026-12-22T' + time + '+05:30'));
  const first = connect(name + '-first');
  const second = connect(name + '-second');
  const users = new Map([first, second].map(socket => [socket.user.id, {
    _id: socket.user.id, examTrack: 'civil_eng', coins: 0,
    $inc(path, amount) { this[path] += amount; },
    async save() {},
  }]));
  User.findById.mock.mockImplementation(async id => users.get(id));
  t.mock.method(User, 'updateOne', async (filter, update) => {
    const user = users.get(filter._id);
    const [marker] = Object.keys(update.$set);
    if (user[marker] === update.$set[marker]) return { modifiedCount: 0 };
    Object.assign(user, update.$set);
    user.coins += update.$inc.coins;
    return { modifiedCount: 1 };
  });

  if (friend) {
    const previous = global.connectedUsers;
    global.connectedUsers = new Map([[first.user.id, first.id]]);
    t.after(() => { global.connectedUsers = previous; });
    await second.send('accept_match_request', { senderId: first.user.id, mode: 'tech', subject: SUBJECT });
  } else {
    await first.send('quick_match', { mode: 'tech', requestId: 'quick' });
    await nextTurn();
    if (bot) {
      t.mock.method(botEngine, 'determineBotAction', () => ({
        selectedOption: 'a', isCorrect: false, thinkingTime: 150, emote: null,
      }));
      t.mock.timers.tick(5000);
    } else {
      await second.send('join_queue', { mode: 'tech', requestId: 'exact', subject: SUBJECT });
    }
  }
  await nextTurn();
  const entry = first.latest('match_found');
  if (!bot) assert.equal(entry.roomId, second.latest('match_found').roomId);
  assert.equal(entry.subject, SUBJECT);
  assert.equal(entry.isBotMatch, bot);
  assert.equal(entry.questions.length, 5);
  return { first, second, users, roomId: entry.roomId };
}

async function playCivilRounds(t, roomId, first, second, count = 5) {
  t.mock.timers.tick(3500);
  for (let i = 0; i < count; i++) {
    assert.equal((await submit(first, roomId, i, 'b')).ok, true);
    if (second) assert.equal((await submit(second, roomId, i, i < 3 ? 'b' : 'a')).ok, true);
    else t.mock.timers.tick(150);
    t.mock.timers.tick(3000);
  }
  await nextTurn();
}

test('a featured match starting at 21:59:59 IST pays the hour winner and shows only personal bonuses', async t => {
  const { first, second, users, roomId } = await civilBattle(t, 'civil-end', { time: '21:59:59' });
  assert.equal(User.updateOne.mock.callCount(), 0);
  await playCivilRounds(t, roomId, first, second);
  assert.ok(Date.now() > Date.parse('2026-12-22T22:00:00+05:30'));
  const winner = first.latest('match_over');
  const loser = second.latest('match_over');
  assert.equal(winner.winner, 'user');
  assert.equal(loser.userStats.correctAnswers, 3);
  assert.deepEqual(winner.userStats.civilBonus, { daily: 25, hour: 40 });
  assert.deepEqual(loser.userStats.civilBonus, { daily: 25, hour: 0 });
  assert.equal(winner.botStats.civilBonus, undefined);
  assert.equal(loser.botStats.civilBonus, undefined);
  assert.equal(users.get(first.user.id).coins, 40 + 25 + 40);
  assert.equal(users.get(second.user.id).coins, 10 + 25);
  assert.equal(User.updateOne.mock.callCount(), 3);
});

test('a summary includes only the Civil coins newly credited to that player', async t => {
  const { first, second, users, roomId } = await civilBattle(t, 'civil-repeat');
  for (const user of users.values()) user.civilDailyClaimed = '2026-12-22';
  await playCivilRounds(t, roomId, first, second);
  assert.deepEqual(first.latest('match_over').userStats.civilBonus, { daily: 0, hour: 40 });
  assert.equal(second.latest('match_over').userStats.civilBonus, undefined);
  assert.equal(users.get(first.user.id).coins, 40 + 40);
  assert.equal(users.get(second.user.id).coins, 10);
});

test('a featured Quick Match bot win earns the daily bonus only', async t => {
  const { first, roomId } = await civilBattle(t, 'civil-bot', { bot: true });
  await playCivilRounds(t, roomId, first, null);
  assert.equal(first.latest('match_over').winner, 'user');
  assert.deepEqual(first.latest('match_over').userStats.civilBonus, { daily: 25, hour: 0 });
  assert.equal(User.updateOne.mock.callCount(), 1);
});

test('a featured-subject rematch cannot earn a new hour bonus even when the winner changes', async t => {
  const { first, second, roomId } = await civilBattle(t, 'civil-rematch');
  await playCivilRounds(t, roomId, first, second);
  const claims = User.updateOne.mock.callCount();
  assert.equal(claims, 3);
  await first.send('request_rematch', { roomId });
  await second.send('request_rematch', { roomId });
  const rematchId = first.latest('rematch_accepted').roomId;
  await playCivilRounds(t, rematchId, second, first);
  assert.equal(second.latest('match_over').winner, 'user');
  for (const player of [first, second]) {
    assert.equal(player.latest('match_over').roundNumber, 2);
    assert.equal(player.latest('match_over').userStats.civilBonus, undefined);
  }
  assert.equal(User.updateOne.mock.callCount(), claims);
});

test('a private friend challenge on the featured subject cannot claim Civil rewards', async t => {
  const { first, second, roomId } = await civilBattle(t, 'civil-private', { friend: true });
  await playCivilRounds(t, roomId, first, second);
  for (const player of [first, second]) {
    assert.equal(player.latest('match_over').userStats.civilBonus, undefined);
  }
  assert.equal(User.updateOne.mock.callCount(), 0);
});

test('a forfeit after three correct answers cannot claim either Civil reward', async t => {
  const { first, second, roomId } = await civilBattle(t, 'civil-forfeit');
  await playCivilRounds(t, roomId, first, second, 3);
  assert.equal(activeMatches[roomId].players[first.user.id].correctAnswers, 3);
  await second.disconnect();
  t.mock.timers.tick(30_001);
  await nextTurn();
  assert.match(first.latest('opponent_disconnected').message, /forfeit/i);
  assert.equal(first.latest('match_over'), undefined);
  assert.equal(User.updateOne.mock.callCount(), 0);
});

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
  assert.equal(second.latest('match_found').introEndsAt, entry.introEndsAt);
  assert.equal(entry.introEndsAt - entry.serverNow, 3500);
  assert.equal(entry.secondsPerQ, 60);
  assert.equal(entry.questions.length, 5);
  assert.equal(entry.questions[0].diagramUrl, questions[0].diagramUrl);
  assert.deepEqual(entry.questions[0].options, questions[0].options);
  assertNoSolutions(entry);
  assertNoSolutions(second.latest('match_found'));
  assert.equal(activeMatches[roomId].questions[0].correctOption, 'b');

  t.mock.timers.tick(1900);
  const intro = await withReply(second, 'match:sync');
  assert.equal(intro.ok, true);
  assert.equal(intro.matchPhase, 'intro');
  assert.equal(intro.introEndsAt, entry.introEndsAt);
  assert.equal(intro.introEndsAt - intro.serverNow, 1600);
  assertNoSolutions(intro);
  t.mock.timers.tick(1599);
  assert.equal(first.latest('timer_sync'), undefined);
  t.mock.timers.tick(1);
  assert.equal(first.latest('timer_sync').questionEndsAt, entry.introEndsAt + entry.secondsPerQ * 1000);

  t.mock.timers.tick(1375);
  assert.equal((await submit(first, roomId, 0, 'b')).ok, true);
  const answer = first.latest('answer_result');
  assert.equal(answer.isCorrect, true);
  assertNoSolutions(answer);
  t.mock.timers.tick(700);
  const firstState = await withReply(first, 'match:sync');
  assert.equal(firstState.matchPhase, 'active');
  assert.equal(firstState.introEndsAt, 0);
  assert.equal(firstState.questionEndsAt - firstState.serverNow, firstState.secondsPerQ * 1000 - 2075);
  assert.equal(firstState.myAnswer.selectedOption, 'b');
  assert.equal(firstState.myAnswer.timeSpentMs, 1375);
  assertNoSolutions(firstState);
  const privateScore = first.latest('score_update');
  assertNoSolutions(privateScore);
  assert.ok(privateScore.players[first.user.id].score > 0);
  assert.doesNotMatch(JSON.stringify(privateScore), /"(?:answers|selectedOption)"/);

  const secondState = await withReply(second, 'match:sync');
  assert.equal(secondState.myAnswer, null);
  assert.equal(secondState.roundReveal, null);
  assertNoSolutions(secondState);
  assert.doesNotMatch(JSON.stringify(secondState), /"(?:answers|selectedOption|timeSpentMs)"/);
  assert.equal(secondState.players[first.user.id].score, 0);
  assert.deepEqual(second.messages('score_update'), []);
  assert.deepEqual(second.messages('reveal_answers'), []);

  assert.equal((await submit(second, roomId, 0, 'a')).ok, true);
  const reveal = second.latest('reveal_answers');
  assert.equal(reveal.questionIndex, 0);
  assert.equal(reveal.correctOption, questions[0].correctOption);
  assert.equal(reveal.explanation, questions[0].explanation);
  assert.deepEqual(reveal.solutionDiagramUrls, questions[0].solutionDiagramUrls);
  assert.equal(reveal.answers[first.user.id], 'b');
  assert.equal(reveal.answers[second.user.id], 'a');
  assert.ok(reveal.players[first.user.id].score > 0);
  assert.equal(second.messages('reveal_answers').length, 1);
  const revealedState = await withReply(second, 'match:sync');
  assert.equal(revealedState.matchPhase, 'revealed');
  assert.equal(revealedState.myAnswer.timeSpentMs, 2075);
  assert.doesNotMatch(JSON.stringify(revealedState.roundReveal), /"timeSpentMs"/);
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

// Each pair is the two players' response times in ms. A null means time ran out.
async function timedResults(t, roomId, rounds) {
  const { io, connect, startMatch } = createArena(t);
  const players = [connect(roomId + '-first'), connect(roomId + '-second')];
  startMatch(roomId, players[0], players[1], rounds.length, 5);
  startQuestionTimer(io, roomId);
  for (const [index, times] of rounds.entries()) {
    const order = [0, 1].sort((a, b) => (times[a] ?? 5000) - (times[b] ?? 5000));
    let elapsed = 0;
    for (const player of order) {
      const time = times[player] ?? 5000;
      t.mock.timers.tick(time - elapsed);
      elapsed = time;
      if (times[player] !== null) assert.equal((await submit(players[player], roomId, index, 'b')).ok, true);
    }
    t.mock.timers.tick(3000);
  }
  await nextTurn();
  return players.map(player => player.latest('match_over'));
}

test('both perspectives show actual round scores and the last change in lead even when both were correct', async t => {
  const [first, second] = await timedResults(t, 'late-lead', [
    [1000, 3000], [4000, 1000], [null, 1000], [1000, null], [1000, 4400],
  ]);
  assert.equal(first.winner, 'user');
  assert.equal(second.winner, 'opponent');
  const expected = [[125, 117], [108, 125], [0, 135], [125, 0], [188, 158]];
  assert.deepEqual(first.questionsReview.map(q => [q.userPoints, q.opponentPoints]), expected);
  assert.deepEqual(second.questionsReview.map(q => [q.opponentPoints, q.userPoints]), expected);
  assert.equal(first.questionsReview[2].userSelectedOption, null);
  for (const result of [first, second]) {
    assert.deepEqual(result.questionsReview.map(q => q.isSwingQuestion), [false, false, false, false, true]);
    assert.equal(result.questionsReview.reduce((sum, q) => sum + q.userPoints, 0), result.userStats.score);
  }
});

test('a player leading from the start gets a highlight for their largest solo gain', async t => {
  const [result] = await timedResults(t, 'solo-points', [[null, 4000], [null, 500]]);
  assert.equal(result.winner, 'opponent');
  assert.deepEqual(result.questionsReview.map(q => q.isSwingQuestion), [false, true]);
});

test('an uninterrupted speed lead with identical accuracy needs no swing question', async t => {
  const [result] = await timedResults(t, 'speed-lead', [[500, 4000], [500, 4000]]);
  assert.equal(result.winner, 'user');
  assert.equal(result.questionsReview.some(q => q.isSwingQuestion), false);
});

test('a points tiebreak ignores earlier lead changes and picks the largest solo gain', async t => {
  const [result] = await timedResults(t, 'speed-tiebreak', [
    [100, null], [null, 1000], [null, null], [1000, 3000], [2600, 1000],
  ]);
  assert.equal(result.userStats.score, result.botStats.score);
  assert.equal(result.winner, 'user');
  assert.deepEqual(result.questionsReview.map(q => q.isSwingQuestion), [true, false, false, false, false]);
});

test('a draw has no swing question even if each player answered one question alone', async t => {
  const [result] = await timedResults(t, 'tied-result', [[1000, null], [null, 1000], [null, null]]);
  assert.equal(result.winner, 'draw');
  assert.equal(result.questionsReview.some(q => q.isSwingQuestion), false);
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
  assert.deepEqual(review.solutionDiagramUrls, questions[0].solutionDiagramUrls);
  assert.equal(review.hasDiagram, true);
  assert.equal(review.diagramUrl, questions[0].diagramUrl);
  assert.equal(review.userPoints, 0);
  assert.equal(review.opponentPoints, first.latest('answer_result').scoreGained);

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

  const nextId = first.latest('rematch_accepted').roomId;
  t.mock.timers.tick(3500);
  await submit(first, nextId, 0, 'a');
  await submit(second, nextId, 0, 'b');
  t.mock.timers.tick(3000);
  await nextTurn();
  const nextResult = second.latest('match_over');
  assert.equal(nextResult.roundNumber, 2);
  assert.equal(nextResult.questionsReview[0].explanation, questions[0].explanation);
  assert.equal(nextResult.questionsReview[0].diagramUrl, questions[0].diagramUrl);
  assert.equal(nextResult.questionsReview[0].userPoints, 188);
  assert.equal(nextResult.questionsReview[0].opponentPoints, 0);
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
  const [review] = learner.latest('match_over').questionsReview;
  assert.equal(review.explanation, questions[0].explanation);
  assert.equal(review.diagramUrl, questions[0].diagramUrl);
  assert.equal(review.userPoints, 0);
  assert.equal(review.opponentPoints, 188);
  assert.equal(review.isSwingQuestion, true);

  await learner.send('request_rematch', { roomId });
  t.mock.timers.tick(3500);
  await nextTurn();
  const rematch = learner.latest('rematch_accepted');
  assert.equal(rematch.isBotMatch, true);
  assert.equal(rematch.introEndsAt - rematch.serverNow, 3500);
  assertNoSolutions(rematch);
});

test('cancelling during question selection stops the old launch and preserves a newer request', async t => {
  const roomId = 'cancel-human';
  const { first, second } = await reachMatchResults(t, roomId);
  let finishLoading;
  Question.aggregate.mock.mockImplementationOnce(() => new Promise(resolve => { finishLoading = resolve; }));

  await first.send('request_rematch', { roomId, requestId: 'first-1' });
  const oldLaunch = second.send('request_rematch', { roomId, requestId: 'second-1' });
  await nextTurn();
  assert.equal(typeof finishLoading, 'function');
  await first.send('cancel_rematch', { roomId, requestId: 'first-1' });
  assert.equal(second.latest('rematch_failed').reason, 'cancelled');
  await first.send('request_rematch', { roomId, requestId: 'first-2' });
  await first.send('cancel_rematch', { roomId, requestId: 'first-1' });
  finishLoading(questions.slice(0, 1));
  await oldLaunch;
  assert.equal(first.latest('rematch_accepted'), undefined);
  assert.equal(second.latest('rematch_accepted'), undefined);
  assert.deepEqual(Object.keys(activeMatches), []);

  await second.send('request_rematch', { roomId, requestId: 'second-2' });
  const accepted = first.latest('rematch_accepted');
  assert.equal(accepted.sourceRoomId, roomId);
  assert.equal(accepted.introEndsAt - accepted.serverNow, 3500);
  assert.equal(accepted.introEndsAt, second.latest('rematch_accepted').introEndsAt);
  assert.equal(accepted.requestId, 'first-2');
  assert.equal(second.latest('rematch_accepted').requestId, 'second-2');
  assert.equal(second.latest('rematch_accepted').roomId, accepted.roomId);
  t.mock.timers.tick(3500);
  await first.send('cancel_rematch', { roomId, requestId: 'first-2' });
  assert.equal(activeMatches[accepted.roomId].roundPhase, 'active');
});

test('a cancelled bot rematch cannot launch from its timer or from an in-flight lookup', async t => {
  const roomId = 'cancel-bot';
  const { first } = await reachMatchResults(t, roomId, true);
  await first.send('request_rematch', { roomId, requestId: 'before-timer' });
  await first.send('cancel_rematch', { roomId, requestId: 'before-timer' });
  t.mock.timers.tick(3500);
  await nextTurn();
  assert.equal(Question.aggregate.mock.callCount(), 0);

  let finishLoading;
  Question.aggregate.mock.mockImplementationOnce(() => new Promise(resolve => { finishLoading = resolve; }));
  await first.send('request_rematch', { roomId, requestId: 'during-lookup' });
  t.mock.timers.tick(3500);
  await nextTurn();
  assert.equal(typeof finishLoading, 'function');
  await first.send('cancel_rematch', { roomId, requestId: 'during-lookup' });
  finishLoading(questions.slice(0, 1));
  await nextTurn();
  assert.equal(first.latest('rematch_accepted'), undefined);
  assert.deepEqual(Object.keys(activeMatches), []);
});

test('an unanswered invitation expires after 30 seconds and both players must request again', async t => {
  const roomId = 'expire-human';
  const { first, second } = await reachMatchResults(t, roomId);
  await first.send('request_rematch', { roomId, requestId: 'expired-request' });
  t.mock.timers.tick(29_999);
  assert.equal(first.latest('rematch_failed'), undefined);
  t.mock.timers.tick(1);
  assert.equal(first.latest('rematch_failed').sourceRoomId, roomId);
  assert.equal(first.latest('rematch_failed').requestId, 'expired-request');
  assert.equal(first.latest('rematch_failed').reason, 'expired');
  assert.equal(second.latest('rematch_failed').reason, 'expired');

  await second.send('request_rematch', { roomId, requestId: 'fresh-second' });
  assert.equal(second.latest('rematch_accepted'), undefined);
  await first.send('request_rematch', { roomId, requestId: 'fresh-first' });
  assert.equal(first.latest('rematch_accepted').requestId, 'fresh-first');
  assert.equal(second.latest('rematch_accepted').requestId, 'fresh-second');
});

test('a cancel crossing acceptance releases the players before the new round starts', async t => {
  const roomId = 'cancel-in-intro';
  const { first, second } = await reachMatchResults(t, roomId);
  await first.send('request_rematch', { roomId, requestId: 'first-intro' });
  await second.send('request_rematch', { roomId, requestId: 'second-intro' });
  const newRoomId = first.latest('rematch_accepted').roomId;
  await first.send('cancel_rematch', { roomId, requestId: 'outdated' });
  assert.ok(activeMatches[newRoomId]);
  const syncCount = second.messages('timer_sync').length;

  await first.send('cancel_rematch', { roomId, requestId: 'first-intro' });
  assert.equal(activeMatches[newRoomId], undefined);
  for (const player of [first, second]) {
    assert.equal(hasActiveMatch(player.user.id), false);
    assert.equal(player.rooms.has(newRoomId), false);
    assert.equal(player.latest('match_abandoned').roomId, newRoomId);
  }
  t.mock.timers.tick(3500);
  await nextTurn();
  assert.equal(second.messages('timer_sync').length, syncCount);
});

test('an untagged cancel withdraws legacy consent but cannot withdraw a newer tagged request', async t => {
  const roomId = 'legacy-cancel';
  const { first, second } = await reachMatchResults(t, roomId);
  await first.send('request_rematch', { roomId });
  await first.send('cancel_rematch', { roomId });
  assert.equal(second.latest('rematch_failed').reason, 'cancelled');
  await first.send('request_rematch', { roomId, requestId: 'new-consent' });
  await first.send('cancel_rematch', { roomId });
  await second.send('request_rematch', { roomId, requestId: 'opponent' });
  assert.equal(first.latest('rematch_accepted').requestId, 'new-consent');
});

for (const leaveIntro of [false, true]) {
  const action = leaveIntro ? 'can cancel with the original consent' : 'stays connected beyond the disconnect grace period';
  test('a replacement socket in the accepted intro ' + action, async t => {
    const roomId = 'handoff-' + leaveIntro;
    const { first, second, connect } = await reachMatchResults(t, roomId);
    await first.send('request_rematch', { roomId, requestId: 'handoff-consent' });
    await second.send('request_rematch', { roomId, requestId: 'opponent' });
    const rematchId = first.latest('rematch_accepted').roomId;
    const replacement = connect('new-' + first.id, first.user.id);
    const sync = await withReply(replacement, 'match:sync');
    assert.equal(sync.matchId, rematchId);
    assert.equal(sync.sourceRoomId, roomId);
    assert.equal(sync.matchPhase, 'intro');
    assert.equal(first.connected, false);
    assert.equal(second.latest('match_abandoned'), undefined);
    if (leaveIntro) {
      await replacement.send('cancel_rematch', { roomId, requestId: 'handoff-consent' });
      assert.equal(replacement.latest('rematch_failed').requestId, 'handoff-consent');
      assert.equal(second.latest('match_abandoned').roomId, rematchId);
      assert.equal(activeMatches[rematchId], undefined);
    } else {
      t.mock.timers.tick(3500);
      t.mock.timers.tick(30_001);
      assert.equal((await withReply(replacement, 'match:sync')).matchPhase, 'active');
      assert.equal(second.latest('opponent_disconnected'), undefined);
      assert.equal((await submit(replacement, rematchId, 0, 'b')).ok, true);
    }
  });
}

test('abandoning a rematch intro preserves a participant’s connection to a different duel', async t => {
  const roomId = 'overlapping-results';
  const { first, second, startMatch, connect } = await reachMatchResults(t, roomId);
  await first.send('request_rematch', { roomId, requestId: 'first-intro' });
  await second.send('request_rematch', { roomId, requestId: 'second-intro' });
  const rematchId = first.latest('rematch_accepted').roomId;
  const otherRoom = 'new-duel-during-intro';
  startMatch(otherRoom, second, connect('other-duel-opponent'), 1);
  assert.equal((await withReply(second, 'match:sync')).matchId, otherRoom);
  await first.send('cancel_rematch', { roomId, requestId: 'first-intro' });
  assert.equal(activeMatches[rematchId], undefined);
  assert.equal(hasActiveMatch(first.user.id), false);
  assert.equal((await withReply(second, 'match:sync')).matchId, otherRoom);
});

for (const leaveEvent of ['leave_rematch', 'disconnect']) {
  test(leaveEvent + ' closes the results room even if the departing player never requested a rematch', async t => {
    const roomId = 'leave-results-' + leaveEvent;
    const { first, second } = await reachMatchResults(t, roomId);
    await first.send('request_rematch', { roomId, requestId: 'waiting-player' });
    await second.send(leaveEvent, { roomId });
    const closed = first.latest('rematch_failed');
    assert.equal(closed.sourceRoomId, roomId);
    assert.equal(closed.closed, true);
    const failureCount = first.messages('rematch_failed').length;

    await first.send('request_rematch', { roomId, requestId: 'late-request' });
    assert.equal(first.messages('rematch_failed').length, failureCount + 1);
    assert.equal(first.latest('rematch_failed').requestId, 'late-request');
    assert.equal(first.latest('rematch_failed').closed, true);
    assert.equal(first.latest('rematch_accepted'), undefined);
  });
}
