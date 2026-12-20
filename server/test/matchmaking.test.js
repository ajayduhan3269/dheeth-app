const assert = require('node:assert/strict');
const { test } = require('node:test');
const Question = require('../src/models/Question');
const User = require('../src/models/User');
const { activeMatches } = require('../src/socket/gameplay');
const { handleMatchmaking } = require('../src/socket/matchmaking');

const nextTurn = () => new Promise(resolve => setImmediate(resolve));
const questions = Array.from({ length: 5 }, (_, i) => ({ _id: i + 1, questionText: 'Question ' + i }));

function setup(t) {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  t.mock.method(User, 'findById', async () => ({}));
  t.mock.method(Question, 'distinct', async () => ['Surveying']);
  t.mock.method(Question, 'aggregate', async () => [...questions]);
  const sockets = [];
  const io = {};
  t.after(() => {
    sockets.forEach(socket => socket.send('disconnect'));
    for (const key of Object.keys(activeMatches)) delete activeMatches[key];
  });

  return function connect(id) {
    const handlers = new Map();
    const events = [];
    const socket = {
      id, user: { id, username: id }, connected: true, events,
      on: (event, listener) => handlers.set(event, listener),
      emit: (event, payload) => events.push({ event, payload }),
      join() {},
      send: (event, ...args) => handlers.get(event)(...args),
      phases: () => events.filter(entry => entry.event === 'matchmaking_status').map(entry => entry.payload.phase),
      match: () => events.find(entry => entry.event === 'match_found')?.payload
    };
    sockets.push(socket);
    handleMatchmaking(io, socket);
    return socket;
  };
}

test('Quick Match selects a subject and starts a bot at five seconds', async t => {
  const socket = setup(t)('quick-match-user');
  let reply;
  socket.send('quick_match', { mode: 'gs', requestId: 'quick' }, result => { reply = result; });
  assert.deepEqual(reply, { ok: true });
  await nextTurn();
  assert.deepEqual(socket.phases(), ['searching']);
  assert.equal(socket.events.find(entry => entry.event === 'matchmaking_status').payload.subject, 'Surveying');

  t.mock.timers.tick(4999);
  assert.equal(socket.match(), undefined);
  t.mock.timers.tick(1);
  assert.deepEqual(socket.phases(), ['searching', 'starting_bot']);
  await nextTurn();
  const match = socket.match();
  assert.equal(match.mode, 'gs');
  assert.equal(match.isBotMatch, true);
  assert.equal(match.introEndsAt - match.serverNow, 3500);
  assert.equal(match.secondsPerQ, activeMatches[match.roomId].secondsPerQ);
  assert.equal(activeMatches[match.roomId].players.bot.archetype, match.opponent.archetype);
});

test('Speed Duel and Civil Quick Match can pair on a new technical subject', async t => {
  const connect = setup(t);
  const a = connect('civil-speed');
  const b = connect('civil-quick');
  const subject = 'Construction Planning and Management';
  const { readCivilFile } = require('../scripts/civilSeeds');
  const file = 'construction_planning_and_management_questions.json';
  const pool = readCivilFile(file, require('../data/seeds/' + file));
  Question.distinct.mock.mockImplementation(async (field, filter) => {
    assert.deepEqual(filter, { category: 'tech' });
    return [subject];
  });
  Question.aggregate.mock.mockImplementation(async ([{ $match }, { $sample }]) => {
    assert.equal($match.category, 'tech');
    assert.equal($match.subject, subject);
    return pool.slice(0, $sample.size);
  });
  a.send('join_queue', { subject, mode: 'tech', requestId: 'speed' });
  await nextTurn();
  b.send('quick_match', { mode: 'tech', requestId: 'quick' });
  await nextTurn();
  assert.equal(a.match().roomId, b.match().roomId);
  assert.equal(b.match().subject, subject);
  assert.equal(a.match().questions[0].questionText, pool[0].questionText);
});

test('cancel during subject selection stops the search before it enters the queue', async t => {
  const socket = setup(t)('cancel-during-lookup');
  let select;
  Question.distinct.mock.mockImplementation(() => new Promise(resolve => { select = resolve; }));
  socket.send('quick_match', { requestId: 'lookup' });
  await nextTurn();
  socket.send('cancel_search', { requestId: 'lookup' });
  select(['Surveying']);
  await nextTurn();
  t.mock.timers.tick(5000);
  assert.deepEqual(socket.phases(), []);
  assert.equal(socket.match(), undefined);
});

test('cancel during bot preparation prevents a late match and a stale cancel cannot stop a retry', async t => {
  const socket = setup(t)('cancel-bot-user');
  let finish;
  Question.aggregate.mock.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  socket.send('join_queue', { subject: 'Surveying', requestId: 'old' });
  await nextTurn();
  t.mock.timers.tick(5000);
  assert.deepEqual(socket.phases(), ['searching', 'starting_bot']);

  socket.send('cancel_search', { requestId: 'old' });
  socket.send('join_queue', { subject: 'Geotechnical', requestId: 'new' });
  socket.send('cancel_search', { requestId: 'old' });
  finish([...questions]);
  await nextTurn();
  assert.equal(socket.match(), undefined);
  t.mock.timers.tick(5000);
  await nextTurn();
  assert.equal(socket.match().subject, 'Geotechnical');
});

test('two players can pair before the bot, and cancellation during pairing gives the other a retry', async t => {
  const connect = setup(t);
  const a = connect('pair-one');
  const b = connect('pair-two');
  let finish;
  Question.aggregate.mock.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  a.send('join_queue', { subject: 'Surveying', requestId: 'a' });
  await nextTurn();
  b.send('join_queue', { subject: 'Surveying', requestId: 'b' });
  await nextTurn();
  assert.deepEqual(a.phases(), ['searching', 'starting_match']);
  assert.deepEqual(b.phases(), ['starting_match']);
  a.send('cancel_search', { requestId: 'a' });
  finish([...questions]);
  await nextTurn();
  assert.deepEqual(b.phases(), ['starting_match', 'failed']);
  assert.equal(a.match(), undefined);
  assert.equal(b.match(), undefined);

  b.send('join_queue', { subject: 'Surveying', requestId: 'b2' });
  await nextTurn();
  a.send('join_queue', { subject: 'Surveying', requestId: 'a2' });
  await nextTurn();
  assert.equal(a.match().roomId, b.match().roomId);
  assert.equal(a.match().isBotMatch, false);
});
