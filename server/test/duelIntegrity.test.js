const assert = require('node:assert/strict');
const { test } = require('node:test');
const Duel = require('../src/models/Duel');
const User = require('../src/models/User');
const Question = require('../src/models/Question');
const Rivalry = require('../src/models/Rivalry');
const pushService = require('../src/services/pushService');
const { activeMatches, setupGameplaySockets } = require('../src/socket/gameplay');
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
    request(event, ...args) {
      return new Promise(resolve => handlers.get(event)(...args, resolve));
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

function prepareDuel(t, hostInLobby) {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 100_000 });
  const host = createSocket(hostId);
  const guest = createSocket(guestId);
  const outsider = createSocket('fixture-outsider');
  if (hostInLobby) host.join(`duel:${duelCode}`);
  const sockets = new Map([[host.id, host], [guest.id, guest]]);
  const io = {
    sockets: { sockets },
    to: room => ({
      emit(event, payload) {
        for (const socket of sockets.values()) {
          if (socket.rooms.has(room)) socket.emit(event, payload);
        }
      }
    })
  };
  const originalConnections = global.connectedUsers;
  global.connectedUsers = new Map([[hostId, host.id], [guestId, guest.id]]);
  const duel = {
    code: duelCode, hostId, guestId: null, status: 'pending',
    hostUsername: 'Host',
    config: { subject: 'Surveying', category: 'tech', questionCount: 5, secondsPerQ: 20 },
    save: async () => {},
  };
  t.mock.method(Duel, 'findOne', async () => duel);
  t.mock.method(Duel, 'updateOne', async () => {});
  t.mock.method(Duel, 'findOneAndUpdate', async (_filter, update) => Object.assign(duel, update.$set));
  t.mock.method(User, 'findById', async id => ({ _id: id, username: id }));
  t.mock.method(Question, 'aggregate', async () => questions);
  t.mock.method(Rivalry, 'getOrCreateRivalry', async () => ({ players: [hostId, guestId], scoreA: 0, scoreB: 0 }));
  t.mock.method(pushService, 'sendPushToUser', async () => {});
  t.after(() => {
    global.connectedUsers = originalConnections;
    delete activeMatches[duel.roomId];
  });
  for (const socket of [host, guest, outsider]) {
    setupDuelSockets(io, socket);
    setupGameplaySockets(io, socket);
  }
  return { host, guest, outsider, duel };
}

test('a Civil friend duel selects the requested subject and hides solution diagrams', async t => {
  const { guest, duel } = prepareDuel(t, true);
  const { readCivilFile } = require('../scripts/civilSeeds');
  const file = 'design_of_steel_structures_questions.json';
  const pool = readCivilFile(file, require('../data/seeds/' + file));
  duel.config.subject = 'Design of Steel Structures';
  Question.aggregate.mock.mockImplementation(async ([{ $match }]) => {
    assert.deepEqual($match, { category: 'tech', subject: duel.config.subject });
    return pool.filter(q => q.solutionDiagramUrls).slice(0, 5);
  });
  const accepted = await guest.request('duel:accept', { code: duelCode });
  assert.ok(accepted.ok);
  const payload = guest.events.find(event => event.event === 'match_found').payload;
  assert.equal(payload.subject, duel.config.subject);
  assert.equal(payload.questions.length, 5);
  assert.doesNotMatch(JSON.stringify(payload.questions), /solutionDiagramUrls|correctOption|explanation/);
});

test('duel entry and authorized resume only expose public questions', async t => {
  const { host, guest, outsider, duel } = prepareDuel(t, true);
  const accepted = await guest.request('duel:accept', { code: duelCode });
  assert.deepEqual(accepted, { ok: true, roomId: duel.roomId, waitingForHost: false });
  const match = activeMatches[duel.roomId];
  assert.equal(match.questions[0].correctOption, 'a');
  for (const socket of [host, guest]) {
    const entry = socket.events.find(event => event.event === 'match_found').payload;
    assertQuestionsArePublic(entry);
    assert.equal(entry.rivalry.hostId, hostId);
    assert.equal(entry.introEndsAt, match.introEndsAt);
    assert.equal(entry.introEndsAt - entry.serverNow, 3500);
  }

  t.mock.timers.tick(3500);
  match.players[hostId].answers[0] = { selectedOption: 'a', isCorrect: true };
  const resume = await requestMatchPayload(guestId);
  assert.equal(resume.statusCode, 200);
  assert.equal(resume.body.matchData.roomId, duel.roomId);
  assert.equal(resume.body.matchData.rivalry.hostId, hostId);
  assert.equal(resume.body.matchData.introEndsAt, 0);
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

for (const entry of ['duel:join_live_match', 'match:sync']) {
  test(`standby waits for the host and starts one shared intro via ${entry}`, async t => {
    const { host, guest } = prepareDuel(t, false);
    const accepted = await guest.request('duel:accept', { code: duelCode });
    assert.equal(accepted.waitingForHost, true);
    assert.equal(guest.events.find(e => e.event === 'match_found').payload.introEndsAt, 0);
    t.mock.timers.tick(12_000);
    assert.equal((await guest.request('match:sync')).introEndsAt, 0);
    assert.equal(guest.events.some(e => e.event === 'timer_sync'), false);

    const args = entry === 'match:sync' ? [] : [{ code: duelCode }];
    const joined = await host.request(entry, ...args);
    assert.equal(joined.waitingForHost, false);
    const ready = guest.events.find(e => e.event === 'duel:both_connected').payload;
    assert.equal(ready.introEndsAt - ready.serverNow, 3500);
    assert.equal(ready.secondsPerQ, 20);

    t.mock.timers.tick(2200);
    const resume = (await requestMatchPayload(hostId)).body.matchData;
    assert.equal(resume.introEndsAt, ready.introEndsAt);
    assert.equal(resume.introEndsAt - resume.serverNow, 1300);
    assert.equal((await host.request('match:sync')).introEndsAt, ready.introEndsAt);
    t.mock.timers.tick(1300);
    const timers = guest.events.filter(e => e.event === 'timer_sync');
    assert.equal(timers.length, 1);
    assert.equal(timers[0].payload.questionEndsAt, ready.introEndsAt + 20000);
    assert.equal((await guest.request('match:sync')).introEndsAt, 0);
  });
}
