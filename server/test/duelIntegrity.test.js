const assert = require('node:assert/strict');
const { test } = require('node:test');
const Duel = require('../src/models/Duel');
const User = require('../src/models/User');
const Question = require('../src/models/Question');
const Rivalry = require('../src/models/Rivalry');
const { captureRoundScores } = require('../src/services/matchPayload');
const pushService = require('../src/services/pushService');
const { activeMatches } = require('../src/socket/gameplay');
const { setupDuelSockets } = require('../src/socket/duel');
const duelRouter = require('../src/routes/duel');

const duelCode = 'INVITE';
const hostId = 'fixture-duel-host';
const guestId = 'fixture-duel-guest';
const questions = [
  { _id: 'question-1', questionText: 'First prompt', options: { a: 'One', b: 'Two' }, correctOption: 'a', explanation: 'First explanation' },
  { _id: 'question-2', questionText: 'Second prompt', options: { a: 'One', b: 'Two' }, correctOption: 'b', explanation: 'Second explanation' },
];

function createSocket(userId) {
  const handlers = new Map();
  const events = [];
  const rooms = new Set();
  return {
    id: `socket-${userId}`,
    user: { id: userId, username: userId },
    rooms,
    events,
    on: (event, handler) => handlers.set(event, handler),
    emit: (event, payload) => events.push({ event, payload }),
    join: room => rooms.add(room),
    request(event, data) {
      return new Promise(resolve => handlers.get(event)(data, resolve));
    },
  };
}

async function requestMatchPayload(userId) {
  const route = duelRouter.stack.find(layer => layer.route?.path === '/:code/match-payload').route;
  const handle = route.stack.at(-1).handle;
  const response = {
    statusCode: 200,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(body) { this.body = body; },
  };
  await handle({ params: { code: duelCode }, user: { id: userId } }, response);
  return response;
}

function assertQuestionsArePublic(payload) {
  assert.deepEqual(payload.questions.map(question => question.questionText), questions.map(question => question.questionText));
  for (const question of payload.questions) {
    assert.equal(Object.hasOwn(question, 'correctOption'), false);
    assert.equal(Object.hasOwn(question, 'explanation'), false);
  }
}

test('duel entry and authorized resume only expose public questions', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const host = createSocket(hostId);
  const guest = createSocket(guestId);
  const outsider = createSocket('fixture-outsider');
  host.join(`duel:${duelCode}`);
  const sockets = new Map([[host.id, host], [guest.id, guest]]);
  const io = { sockets: { sockets } };
  const originalConnections = global.connectedUsers;
  global.connectedUsers = new Map([[hostId, host.id], [guestId, guest.id]]);
  const duel = {
    code: duelCode, hostId, guestId: null, status: 'pending',
    hostUsername: 'Host',
    config: { subject: 'Surveying', category: 'tech', questionCount: 5, secondsPerQ: 20 },
    save: async () => {},
  };
  t.mock.method(Duel, 'findOne', async () => duel);
  t.mock.method(Duel, 'findOneAndUpdate', async (_filter, update) => Object.assign(duel, update.$set));
  t.mock.method(User, 'findById', async id => ({ _id: id, username: id }));
  t.mock.method(Question, 'aggregate', async () => questions);
  t.mock.method(Rivalry, 'getOrCreateRivalry', async () => ({ players: [hostId, guestId], scoreA: 0, scoreB: 0 }));
  t.mock.method(pushService, 'sendPushToUser', async () => {});
  t.after(() => {
    global.connectedUsers = originalConnections;
    delete activeMatches[duel.roomId];
  });
  for (const socket of [host, guest, outsider]) setupDuelSockets(io, socket);

  const accepted = await guest.request('duel:accept', { code: duelCode });
  assert.deepEqual(accepted, { ok: true, roomId: duel.roomId, waitingForHost: false });
  const match = activeMatches[duel.roomId];
  assert.equal(match.questions[0].correctOption, 'a');
  for (const socket of [host, guest]) {
    assertQuestionsArePublic(socket.events.find(event => event.event === 'match_found').payload);
  }

  match.roundStartScores = captureRoundScores(match);
  match.roundPhase = 'active';
  match.players[hostId].answers[0] = { selectedOption: 'a', isCorrect: true };
  const resume = await requestMatchPayload(guestId);
  assert.equal(resume.statusCode, 200);
  assert.equal(resume.body.matchData.roomId, duel.roomId);
  assertQuestionsArePublic(resume.body.matchData);
  assert.equal(resume.body.matchData.roundReveal, null);
  assert.equal(resume.body.matchData.myAnswer, null);
  assert.equal(Object.hasOwn(resume.body.matchData.players[hostId], 'answers'), false);

  match.roundPhase = 'revealed';
  const revealed = await requestMatchPayload(guestId);
  assertQuestionsArePublic(revealed.body.matchData);
  assert.equal(revealed.body.matchData.roundReveal.questionIndex, 0);
  assert.equal(revealed.body.matchData.roundReveal.explanation, questions[0].explanation);

  const rejected = await requestMatchPayload(outsider.user.id);
  assert.equal(rejected.statusCode, 403);

  const refused = await outsider.request('duel:join_live_match', { code: duelCode, roomId: duel.roomId });
  assert.equal(refused.ok, false);
  assert.equal(outsider.rooms.has(duel.roomId), false);
  const wrongRoom = await guest.request('duel:join_live_match', { code: duelCode, roomId: 'historical-room' });
  assert.equal(wrongRoom.ok, false);
  const resumed = await guest.request('duel:join_live_match', { code: duelCode, roomId: duel.roomId });
  assert.deepEqual(resumed, { ok: true, roomId: duel.roomId, waitingForHost: false });
});
