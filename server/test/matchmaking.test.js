const assert = require('node:assert/strict');
const { test } = require('node:test');
const Question = require('../src/models/Question');
const User = require('../src/models/User');
const { activeMatches } = require('../src/socket/gameplay');
const { handleMatchmaking } = require('../src/socket/matchmaking');
const { publicMatchState } = require('../src/services/matchPayload');
const { getCivilEvent } = require('../src/services/civilEvent');

const nextTurn = () => new Promise(resolve => setImmediate(resolve));
const questions = Array.from({ length: 5 }, (_, i) => ({ _id: i + 1, questionText: 'Question ' + i }));

function setup(t) {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1700000000000 });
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

test('Civil Quick Match takes a waiting Speed Duel even when a random pick would miss it', async t => {
  const connect = setup(t);
  const a = connect('civil-speed');
  const b = connect('civil-quick');
  const subject = 'Construction Planning and Management';
  const { readCivilFile } = require('../scripts/civilSeeds');
  const file = 'construction_planning_and_management_questions.json';
  const pool = readCivilFile(file, require('../data/seeds/' + file));
  t.mock.method(Math, 'random', () => 0.25);
  Question.distinct.mock.mockImplementation(async (field, filter) => {
    assert.deepEqual(filter, { category: 'tech' });
    return ['Surveying', subject];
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
  assert.equal(b.match()?.isBotMatch, false);
  assert.equal(a.match().roomId, b.match().roomId);
  assert.equal(b.match().subject, subject);
  assert.equal(a.match().questions[0].questionText, pool[0].questionText);
});

test('a waiting Civil Quick Match accepts a different subject right before the bot deadline', async t => {
  const connect = setup(t);
  const quick = connect('civil-waiting');
  const steel = connect('civil-steel');
  const subject = 'Design of Steel Structures';
  Question.distinct.mock.mockImplementation(async () => ['Soil Mechanics', subject]);
  t.mock.method(Math, 'random', () => 0.25);

  quick.send('quick_match', { mode: 'tech', requestId: 'quick' });
  await nextTurn();
  assert.deepEqual(quick.phases(), ['searching']);
  assert.equal(quick.events.find(e => e.event === 'matchmaking_status').payload.subject, undefined);
  assert.ok(!quick.events.some(e => e.event === 'quick_match_redirect'));
  t.mock.timers.tick(4999);
  steel.send('join_queue', { mode: 'tech', subject, requestId: 'steel' });
  await nextTurn();
  t.mock.timers.tick(1);
  await nextTurn();

  assert.deepEqual(quick.phases(), ['searching', 'starting_match']);
  assert.equal(quick.match().isBotMatch, false);
  assert.equal(quick.match().roomId, steel.match().roomId);
  assert.equal(quick.match().subject, subject);
  assert.deepEqual(quick.events.find(e => e.event === 'quick_match_redirect').payload, { mode: 'tech', subject });
  assert.equal(Question.aggregate.mock.calls[0].arguments[0][0].$match.subject, subject);
});

test('Civil Quick Match respects category, availability, and waiting order across distinct subjects', async t => {
  const connect = setup(t);
  const gs = connect('same-name-gs');
  const missing = connect('unavailable');
  const soil = connect('first-in-line');
  const survey = connect('second-in-line');
  const quick = connect('any-civil');
  Question.distinct.mock.mockImplementation(async () => ['Surveying', 'Soil Mechanics']);
  gs.send('join_queue', { mode: 'gs', subject: 'Surveying' });
  missing.send('join_queue', { mode: 'tech', subject: 'Unavailable' });
  soil.send('join_queue', { mode: 'tech', subject: 'Soil Mechanics' });
  survey.send('join_queue', { mode: 'tech', subject: 'Surveying' });
  await nextTurn();
  quick.send('quick_match', { mode: 'tech' });
  await nextTurn();

  assert.equal(quick.match().subject, 'Soil Mechanics');
  assert.equal(quick.match().roomId, soil.match().roomId);
  for (const other of [gs, missing, survey]) assert.deepEqual(other.phases(), ['searching']);
});

test('a cancelled or disconnected Civil Quick Match cannot claim a new player or trigger a bot', async t => {
  const connect = setup(t);
  const cancelled = connect('quick-cancel');
  const gone = connect('quick-disconnect');
  const exact = connect('survey-after-cancellation');
  cancelled.send('quick_match', { requestId: 'q' });
  await nextTurn();
  cancelled.send('cancel_search', { requestId: 'q' });
  gone.send('quick_match', {});
  await nextTurn();
  gone.send('disconnect');
  exact.send('join_queue', { subject: 'Surveying' });
  await nextTurn();
  t.mock.timers.tick(5000);
  await nextTurn();
  assert.equal(exact.match().isBotMatch, true);
  assert.equal(cancelled.match(), undefined);
  assert.equal(gone.match(), undefined);
  assert.equal(Question.aggregate.mock.callCount(), 1);
});

test('an empty Civil bank never redirects Quick Match to another category', async t => {
  const quick = setup(t)('empty-civil');
  User.findById.mock.mockImplementation(async () => ({ examTrack: 'civil_eng' }));
  Question.distinct.mock.mockImplementation(async (_, filter) => filter?.category === 'tech' ? [] : ['Polity']);
  quick.send('quick_match', { mode: 'tech', requestId: 'empty' });
  await nextTurn();
  t.mock.timers.tick(5000);
  await nextTurn();
  assert.deepEqual(quick.phases(), ['failed']);
  assert.ok(!quick.events.some(e => e.event === 'quick_match_redirect'));
  assert.equal(quick.match(), undefined);
});

test('two Civil Quick Matches share one live subject even with different random picks', async t => {
  const connect = setup(t);
  const a = connect('civil-any-a');
  const b = connect('civil-any-b');
  const subjects = ['Soil Mechanics', 'Surveying'];
  Question.distinct.mock.mockImplementation(async () => subjects);
  const random = t.mock.method(Math, 'random', () => 0.25);

  a.send('quick_match', { mode: 'tech', requestId: 'a' });
  await nextTurn();
  random.mock.mockImplementation(() => 0.75);
  b.send('quick_match', { mode: 'tech', requestId: 'b' });
  await nextTurn();

  assert.equal(a.match()?.isBotMatch, false);
  assert.equal(a.match().roomId, b.match().roomId);
  assert.ok(subjects.includes(a.match().subject));
  assert.equal(a.match().subject, b.match().subject);
});

test('an unmatched Civil Quick Match starts one bot on an available subject after five seconds', async t => {
  const quick = setup(t)('civil-bot');
  const subjects = ['Soil Mechanics', 'Surveying'];
  Question.distinct.mock.mockImplementation(async () => subjects);
  t.mock.method(Math, 'random', () => 0.75);

  quick.send('quick_match', { mode: 'tech', requestId: 'civil' });
  await nextTurn();
  t.mock.timers.tick(4999);
  await nextTurn();
  assert.deepEqual(quick.phases(), ['searching']);
  assert.equal(quick.match(), undefined);
  t.mock.timers.tick(1);
  await nextTurn();

  assert.deepEqual(quick.phases(), ['searching', 'starting_bot']);
  assert.equal(quick.events.filter(entry => entry.event === 'match_found').length, 1);
  assert.equal(quick.match().isBotMatch, true);
  assert.equal(quick.match().mode, 'tech');
  assert.ok(subjects.includes(quick.match().subject));
  assert.equal(quick.match().questions.length, 5);
});

const steel = 'Design of Steel Structures';
const structures = { groupId: 'structures' };
const exactSteel = { subject: steel };
const anyCivil = {};

async function assertCivilPair(connect, first, second, subject) {
  const a = connect('civil-a');
  const b = connect('civil-b');
  for (const [socket, intent] of [[a, first], [b, second]]) {
    const event = intent.groupId || intent.favourites ? 'civil:search' : intent.subject ? 'join_queue' : 'quick_match';
    socket.send(event, { mode: 'tech', ...intent, requestId: socket.id });
    await nextTurn();
  }
  assert.equal(a.match()?.isBotMatch, false);
  assert.equal(a.match().roomId, b.match().roomId);
  assert.equal(a.match().subject, subject);
  assert.equal(b.match().subject, subject);
}

for (const [label, first, second] of [
  ['Structures then Steel', structures, exactSteel],
  ['Steel then Structures', exactSteel, structures],
  ['Structures then any Civil', structures, anyCivil],
  ['any Civil then Structures', anyCivil, structures],
  ['two Structures searches', structures, structures]
]) {
  test('Civil group pairing selects a shared playable subject for ' + label, async t => {
    const connect = setup(t);
    Question.distinct.mock.mockImplementation(async () => ['Soil Mechanics', steel]);
    t.mock.method(Math, 'random', () => 0.25);
    await assertCivilPair(connect, first, second, steel);
  });
}

test('Structures skips an exact Soil search and disjoint groups get their own bots at five seconds', async t => {
  const connect = setup(t);
  const exact = connect('outside-group');
  const group = connect('structures-bot');
  const soil = connect('soil-bot');
  Question.distinct.mock.mockImplementation(async () => ['Soil Mechanics', steel]);
  t.mock.method(Math, 'random', () => 0.25);
  exact.send('join_queue', { mode: 'tech', subject: 'Soil Mechanics', requestId: 'exact' });
  await nextTurn();
  group.send('quick_match', { mode: 'tech', groupId: 'structures', requestId: 'structures' });
  await nextTurn();
  assert.deepEqual(exact.phases(), ['searching']);
  exact.send('cancel_search', { requestId: 'exact' });
  soil.send('quick_match', { mode: 'tech', groupId: 'soil', requestId: 'soil' });
  await nextTurn();
  t.mock.timers.tick(4999);
  for (const socket of [group, soil]) assert.deepEqual(socket.phases(), ['searching']);
  t.mock.timers.tick(1);
  await nextTurn();
  assert.equal(group.match()?.isBotMatch, true);
  assert.equal(group.match().subject, steel);
  assert.equal(soil.match()?.isBotMatch, true);
  assert.equal(soil.match().subject, 'Soil Mechanics');
});

test('invalid, non-Civil and unavailable groups cannot fall back to unrestricted Quick Match', async t => {
  const connect = setup(t);
  // setup exposes only Surveying, so even a valid Structures group is unavailable.
  for (const [mode, groupId] of [['tech', 'missing'], ['tech', ''], ['gs', 'structures'], ['tech', 'structures']]) {
    const socket = connect(mode + '-' + groupId);
    let reply;
    socket.send('quick_match', { mode, groupId, requestId: socket.id }, result => { reply = result; });
    await nextTurn();
    assert.ok(reply?.ok === false || socket.phases().includes('failed'), socket.id);
    assert.ok(!socket.phases().includes('searching'));
    assert.ok(!socket.events.some(e => e.event === 'quick_match_redirect'));
  }
  t.mock.timers.tick(5000);
  await nextTurn();
  assert.equal(Question.aggregate.mock.callCount(), 0);
});

const soil = 'Soil Mechanics';
const lastStatus = socket => socket.events.findLast(e => e.event === 'matchmaking_status').payload;

const favourites = { favourites: true };
for (const [label, first, second] of [
  ['an exact Steel duel', exactSteel, favourites],
  ['the Structures group', favourites, structures],
  ['any Civil', anyCivil, favourites],
  ['another favourites list', favourites, favourites],
]) {
  test('Civil favourites share the playable intersection with ' + label, async t => {
    const connect = setup(t);
    User.findById.mock.mockImplementation(async id => ({
      examTrack: 'civil_eng', civilFavourites: id === 'civil-a' ? [soil, steel] : [steel, 'Airport Engineering'],
    }));
    Question.distinct.mock.mockImplementation(async () => ['Structural Analysis', soil, steel]);
    t.mock.method(Math, 'random', () => 0.1);
    await assertCivilPair(connect, first, second, steel);
  });
}

test('a removed favourite cannot pair disjoint lists or supply either five-second bot', async t => {
  const connect = setup(t);
  const a = connect('fav-steel');
  const b = connect('fav-soil');
  User.findById.mock.mockImplementation(async id => ({
    examTrack: 'civil_eng', civilFavourites: ['Airport Engineering', id === a.id ? steel : soil],
  }));
  Question.distinct.mock.mockImplementation(async () => ['Surveying', soil, steel]);
  t.mock.method(Math, 'random', () => 0.1);
  for (const socket of [a, b]) {
    socket.send('quick_match', { mode: 'tech', favourites: true, requestId: socket.id });
    await nextTurn();
    assert.deepEqual(socket.phases(), ['searching']);
  }
  t.mock.timers.tick(4999);
  for (const socket of [a, b]) assert.deepEqual(socket.phases(), ['searching']);
  t.mock.timers.tick(1);
  await nextTurn();
  for (const [socket, subject] of [[a, steel], [b, soil]]) {
    assert.equal(socket.match()?.isBotMatch, true);
    assert.equal(socket.match().subject, subject);
  }
});

test('missing, unavailable and invalid favourite requests cannot widen the search', async t => {
  const connect = setup(t);
  // Only Surveying is available. The server owns the list, even when the client sends subjects.
  const stored = {
    empty: [], unavailable: [steel], missing: undefined,
    oversized: ['Surveying', steel, soil, 'Structural Analysis', 'Fluid Mechanics', 'Airport Engineering'],
  };
  User.findById.mock.mockImplementation(async id => ({
    examTrack: 'civil_eng', civilFavourites: Object.hasOwn(stored, id) ? stored[id] : ['Surveying'],
  }));
  for (const [id, extra] of Object.entries({
    empty: {}, unavailable: {}, missing: {}, oversized: {}, nonCivil: { mode: 'gs' },
    group: { groupId: 'soil' }, subject: { subject: 'Surveying' }, exact: { subject: 'Surveying' },
    string: { favourites: 'true' }, list: { favourites: ['Surveying'] },
  })) {
    const socket = connect(id);
    let reply;
    socket.send(id === 'exact' ? 'join_queue' : 'quick_match',
      { mode: 'tech', favourites: true, requestId: id, ...extra }, result => { reply = result; });
    await nextTurn();
    assert.ok(reply?.ok === false || socket.phases().includes('failed'), id);
    assert.ok(!socket.phases().includes('searching'), id);
    assert.ok(!socket.events.some(e => e.event === 'quick_match_redirect'), id);
  }
  t.mock.timers.tick(5000);
  await nextTurn();
  assert.equal(Question.aggregate.mock.callCount(), 0);
});

test('an SSC account cannot use saved Civil favourites even when the bank still contains them', async t => {
  const socket = setup(t)('ssc-favourites');
  User.findById.mock.mockImplementation(async () => ({ examTrack: 'ssc_allied', civilFavourites: ['Surveying'] }));
  socket.send('quick_match', { mode: 'tech', favourites: true, requestId: socket.id });
  await nextTurn();
  assert.deepEqual(socket.phases(), ['failed']);
  assert.equal(socket.match(), undefined);
});

test('featured Civil battles reject stale dates, different subjects and incompatible search types', async t => {
  const connect = setup(t);
  const bank = [steel, soil];
  Question.distinct.mock.mockImplementation(async () => bank);
  User.findById.mock.mockImplementation(async () => ({ examTrack: 'civil_eng' }));
  const { day, subject } = getCivilEvent(bank);
  const yesterday = getCivilEvent(bank, Date.now() - 86_400_000).day;
  for (const [id, extra] of Object.entries({
    stale: { featuredDay: yesterday }, wrong: { subject: bank.find(item => item !== subject) },
    gs: { mode: 'gs' }, quick: {}, live: { waitingId: 'another-player' },
  })) {
    const socket = connect(id);
    let reply;
    socket.send(id === 'quick' ? 'quick_match' : 'join_queue',
      { mode: 'tech', subject, featuredDay: day, requestId: id, ...extra }, result => { reply = result; });
    await nextTurn();
    assert.ok(reply?.ok === false || socket.phases().includes('failed'), id);
    assert.ok(!socket.phases().includes('searching'), id);
  }
  t.mock.timers.tick(5000);
  await nextTurn();
  assert.equal(Question.aggregate.mock.callCount(), 0);
});

test('the scoped Civil socket event cannot fall back to an unrestricted match', async t => {
  const socket = setup(t)('scoped');
  for (const options of [null, {}, { mode: 'tech' }, { mode: 'gs', groupId: 'soil' },
    { mode: 'tech', favourites: true, waitingId: 'live' }, { mode: 'tech', featuredDay: '2026-12-23' }]) {
    let reply;
    socket.send('civil:search', options, result => { reply = result; });
    assert.equal(reply?.ok, false);
  }
  await nextTurn();
  assert.deepEqual(socket.phases(), []);
});

test('a featured Civil search ignores alternative offers and pairs on the daily subject', async t => {
  const connect = setup(t);
  const bank = [steel, soil];
  Question.distinct.mock.mockImplementation(async () => bank);
  User.findById.mock.mockImplementation(async () => ({ examTrack: 'civil_eng' }));
  const event = getCivilEvent(bank);
  const outside = connect('outside-event');
  const daily = connect('daily');
  const exact = connect('daily-exact');
  outside.send('join_queue', { mode: 'tech', subject: bank.find(item => item !== event.subject) });
  await nextTurn();
  daily.send('civil:search', {
    mode: 'tech', requestId: daily.id, subject: event.subject, featuredDay: event.day, allowAlternatives: true,
  });
  await nextTurn();
  assert.deepEqual(daily.phases(), ['searching']);
  assert.ok(!lastStatus(daily).offer);
  assert.equal(lastStatus(daily).remainingMs, 5000);
  exact.send('join_queue', { mode: 'tech', subject: event.subject });
  await nextTurn();
  assert.equal(daily.match().roomId, exact.match().roomId);
  assert.equal(daily.match().subject, event.subject);
  assert.deepEqual(activeMatches[daily.match().roomId].players[daily.id].civilEvent, event);
  assert.deepEqual(outside.phases(), ['searching']);
});

test('a Daily search crossing IST midnight never starts a stale bot match', async t => {
  const daily = setup(t)('daily-midnight-bot');
  t.mock.timers.setTime(Date.parse('2026-12-23T23:59:58+05:30'));
  const { day, subject } = getCivilEvent(['Surveying']);
  daily.send('join_queue', { mode: 'tech', subject, featuredDay: day, requestId: daily.id });
  await nextTurn();
  t.mock.timers.tick(5000);
  await nextTurn();
  assert.equal(daily.match(), undefined);
  assert.equal(lastStatus(daily).phase, 'failed');
  assert.match(lastStatus(daily).message, /changed/);
});

test('midnight during question loading restores the flexible opponent’s choices and deadline', async t => {
  const connect = setup(t);
  t.mock.timers.setTime(Date.parse('2026-12-23T23:59:58+05:30'));
  const bank = ['Surveying', 'Soil Mechanics'];
  Question.distinct.mock.mockImplementation(async () => bank);
  const { day, subject } = getCivilEvent(bank);
  const otherSubject = bank.find(name => name !== subject);
  const quick = connect('quick-before-midnight');
  const daily = connect('daily-before-midnight');
  const next = connect('exact-after-midnight');
  quick.send('quick_match', { mode: 'tech', requestId: quick.id });
  await nextTurn();
  let release;
  Question.aggregate.mock.mockImplementationOnce(() => new Promise(resolve => { release = resolve; }));
  daily.send('join_queue', { mode: 'tech', subject, featuredDay: day, requestId: daily.id });
  await nextTurn();
  t.mock.timers.tick(2100);
  release([...questions]);
  await nextTurn();
  assert.equal(lastStatus(daily).phase, 'failed');
  assert.equal(lastStatus(quick).remainingMs, 2900);
  assert.equal(lastStatus(quick).subject, undefined);
  next.send('join_queue', { mode: 'tech', subject: otherSubject, requestId: next.id });
  await nextTurn();
  assert.equal(quick.match().roomId, next.match().roomId);
  assert.equal(quick.match().subject, otherSubject);
  assert.equal(quick.match().originalSubject, undefined);
});

test('matching with a Map search preserves only the Daily entrant’s reward eligibility', async t => {
  const connect = setup(t);
  const map = connect('map-opponent');
  const daily = connect('daily-vs-map');
  const event = getCivilEvent(['Surveying']);
  map.send('join_queue', { mode: 'tech', subject: event.subject, targetState: 'UP', requestId: map.id });
  await nextTurn();
  daily.send('join_queue', { mode: 'tech', subject: event.subject, featuredDay: event.day, requestId: daily.id });
  await nextTurn();
  const players = activeMatches[map.match().roomId].players;
  assert.deepEqual(players[daily.id].civilEvent, event);
  assert.equal(players[map.id].civilEvent, undefined);
  assert.equal(publicMatchState(activeMatches[map.match().roomId], map.id).players[daily.id].civilEvent, undefined);
});

test('a short question bank cannot launch an unwinnable Daily bonus challenge', async t => {
  const daily = setup(t)('daily-short');
  const { day, subject } = getCivilEvent(['Surveying']);
  Question.aggregate.mock.mockImplementation(async () => [questions[0]]);
  daily.send('join_queue', { mode: 'tech', subject, featuredDay: day, requestId: daily.id });
  await nextTurn();
  t.mock.timers.tick(5000);
  await nextTurn();
  assert.equal(daily.match(), undefined);
  assert.equal(lastStatus(daily).phase, 'failed');
  assert.match(lastStatus(daily).message, /five questions/);
});

function civilLobby(t) {
  const connect = setup(t);
  const bank = [soil, steel, 'Structural Analysis', 'Strength of Materials', 'Fluid Mechanics'];
  Question.distinct.mock.mockImplementation(async () => bank);
  let counter = 0;
  return async function enter(subject, allowAlternatives = false) {
    const socket = connect('civil-' + ++counter);
    socket.send('join_queue', { mode: 'tech', requestId: socket.id, subject, allowAlternatives });
    await nextTurn();
    return socket;
  };
}

function respond(socket, action, offerId = lastStatus(socket).offer.id, requestId = socket.id) {
  return new Promise(resolve => {
    socket.send('civil:respond', { requestId, offerId, action }, reply => resolve(reply.ok));
  });
}

test('only the new opt-in gets one offer, preferring the oldest published subject in its group', async t => {
  const enter = civilLobby(t);
  const outside = await enter(soil);
  await enter('Design of Masonry Structures'); // Unpublished.
  const analysis = await enter('Structural Analysis');
  const strength = await enter('Strength of Materials');
  t.mock.timers.tick(1500);
  const player = await enter(steel, true);

  for (const other of [outside, analysis, strength]) assert.ok(!lastStatus(other).offer);
  assert.deepEqual(player.phases(), ['searching']);
  const { subject, offer } = lastStatus(player);
  assert.equal(subject, steel);
  assert.ok(offer?.id);
  assert.equal(offer.subject, 'Structural Analysis');
  assert.equal(offer.remainingMs, 3500);
  assert.equal(await respond(player, 'accept'), true);
  await nextTurn();
  assert.equal(player.match().roomId, analysis.match().roomId);
  assert.equal(player.match().subject, offer.subject);
  assert.equal(player.match().originalSubject, steel);
  assert.equal(analysis.match().originalSubject, undefined);
  const room = activeMatches[player.match().roomId];
  assert.equal(publicMatchState(room, player.id).originalSubject, steel);
  assert.doesNotMatch(JSON.stringify(publicMatchState(room, analysis.id)), /originalSubject/);
  assert.equal(Question.aggregate.mock.calls[0].arguments[0][0].$match.subject, offer.subject);
});

test('no alternative appears when the other search has less than 3500ms left', async t => {
  const enter = civilLobby(t);
  await enter(soil);
  t.mock.timers.tick(1501);
  const player = await enter(steel, true);
  assert.deepEqual(player.phases(), ['searching']);
  assert.ok(!lastStatus(player).offer);
});

test('opting out suppresses suggestions and keeps the original five-second timer', async t => {
  const enter = civilLobby(t);
  await enter(soil, true);
  const player = await enter(steel);
  assert.ok(!lastStatus(player).offer);
  assert.equal(lastStatus(player).remainingMs, 5000);
  t.mock.timers.tick(5000);
  await nextTurn();
  assert.equal(player.match().isBotMatch, true);
  assert.equal(player.match().subject, steel);
});

test('a committed offer cannot also start a bot, even if both original timers elapse during loading', async t => {
  const enter = civilLobby(t);
  const target = await enter(soil, true);
  const player = await enter(steel, true);
  const offerId = lastStatus(player).offer.id;
  let finish;
  Question.aggregate.mock.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  assert.equal(await respond(player, 'accept', offerId), true);
  assert.equal(await respond(player, 'bot', offerId), false);
  t.mock.timers.tick(9200);
  assert.equal(Question.aggregate.mock.callCount(), 1);
  player.send('disconnect');
  finish([...questions]);
  await nextTurn();
  assert.equal(player.match(), undefined);
  assert.equal(target.match().isBotMatch, true);
  assert.equal(target.match().subject, soil);
  assert.equal(target.events.filter(e => e.event === 'match_found').length, 1);
});

for (const outcome of ['decline', 'cancel', 'expiry', 'another Soil match']) {
  test('an offer ends on ' + outcome + ' without changing the Steel search or its deadline', async t => {
    const enter = civilLobby(t);
    const target = await enter(soil, true);
    // Declining one offer must not trigger a second one from another eligible player.
    const backup = outcome === 'decline' && await enter('Fluid Mechanics');
    t.mock.timers.tick(1000);
    const player = await enter(steel, true);
    const offer = lastStatus(player).offer;
    assert.equal(offer?.subject, soil);
    const elapsed = outcome === 'expiry' ? offer.remainingMs : 1000;
    t.mock.timers.tick(elapsed);
    if (outcome === 'decline') assert.equal(await respond(player, 'decline'), true);
    if (outcome === 'cancel') target.send('cancel_search', { requestId: target.id });
    if (outcome === 'another Soil match') {
      const exact = await enter(soil);
      assert.equal(target.match().roomId, exact.match().roomId);
      // Keep the unrelated Soil match in its intro while advancing the Steel clock.
      clearTimeout(activeMatches[target.match().roomId].timerTimeout);
    }
    await nextTurn();
    assert.equal(lastStatus(player).phase, 'searching');
    assert.equal(lastStatus(player).subject, steel);
    assert.equal(lastStatus(player).remainingMs, 9000 - elapsed);
    assert.ok(!lastStatus(player).offer);
    if (backup) backup.send('cancel_search', { requestId: backup.id });
    assert.equal(await respond(player, 'accept', offer.id), false);
    t.mock.timers.tick(8999 - elapsed);
    await nextTurn();
    assert.equal(player.match(), undefined);
    t.mock.timers.tick(1);
    await nextTurn();
    assert.equal(player.match().subject, steel);
    assert.equal(player.match().isBotMatch, true);
  });
}

test('a live Steel opponent can still match while the Soil offer is visible', async t => {
  const enter = civilLobby(t);
  const target = await enter(soil);
  const player = await enter(steel, true);
  const offer = lastStatus(player).offer;
  assert.equal(offer?.subject, soil);
  const exact = await enter(steel);
  assert.equal(player.match().roomId, exact.match().roomId);
  assert.equal(player.match().subject, steel);
  assert.equal(await respond(player, 'accept', offer.id), false);
  assert.equal(target.match(), undefined);
});

test('only the current request can select an immediate bot in the original subject', async t => {
  const enter = civilLobby(t);
  const target = await enter(soil);
  const player = await enter(steel, true);
  const first = lastStatus(player).offer;
  assert.ok(first?.id);
  player.send('join_queue', { mode: 'tech', requestId: 'retry', subject: steel, allowAlternatives: true });
  await nextTurn();
  const second = lastStatus(player).offer;
  assert.ok(second?.id);
  assert.notEqual(second.id, first.id);
  assert.equal(await respond(player, 'bot', second.id, player.id), false);
  assert.equal(await respond(player, 'accept', first.id, 'retry'), false);
  assert.equal(await respond(player, 'bot', second.id, 'retry'), true);
  await nextTurn();
  assert.equal(player.match().subject, steel);
  assert.equal(player.match().isBotMatch, true);
  assert.equal(target.match(), undefined);
});

test('two simultaneous accepts reserve a Soil player only once', async t => {
  const enter = civilLobby(t);
  const target = await enter(soil);
  const first = await enter(steel, true);
  const second = await enter('Fluid Mechanics', true);
  const offers = [lastStatus(first).offer, lastStatus(second).offer];
  assert.deepEqual(offers.map(offer => offer?.subject), [soil, soil]);
  const replies = await Promise.all([respond(first, 'accept', offers[0].id), respond(second, 'accept', offers[1].id)]);
  await nextTurn();
  assert.deepEqual(replies, [true, false]);
  assert.equal(target.match().roomId, first.match().roomId);
  assert.equal(first.match().subject, soil);
  assert.equal(second.match(), undefined);
  assert.equal(lastStatus(second).phase, 'searching');
  assert.ok(!lastStatus(second).offer);
  assert.equal(Question.aggregate.mock.callCount(), 1);
});

test('cancellation while an accepted Soil match loads resumes the original Steel deadline', async t => {
  const enter = civilLobby(t);
  const target = await enter(soil);
  const player = await enter(steel, true);
  let finish;
  Question.aggregate.mock.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  const reply = respond(player, 'accept');
  await nextTurn();
  assert.equal(lastStatus(player).phase, 'starting_match');
  t.mock.timers.tick(2200);
  target.send('cancel_search', { requestId: target.id });
  finish([...questions]);
  await reply;
  await nextTurn();
  assert.equal(lastStatus(player).phase, 'searching');
  assert.equal(lastStatus(player).subject, steel);
  assert.ok(!lastStatus(player).offer);
  t.mock.timers.tick(6799);
  await nextTurn();
  assert.equal(player.match(), undefined);
  t.mock.timers.tick(1);
  await nextTurn();
  assert.equal(player.match().isBotMatch, true);
  assert.equal(player.match().subject, steel);
  assert.equal(target.match(), undefined);
});

test('if the offered question bank disappears, only its player fails and Steel keeps its deadline', async t => {
  const enter = civilLobby(t);
  const host = await enter(soil);
  const guest = await enter(steel, true);
  Question.aggregate.mock.mockImplementation(async ([{ $match }]) => $match.subject === soil ? [] : [...questions]);
  t.mock.timers.tick(1000);
  assert.equal(await respond(guest, 'accept'), true);
  await nextTurn();
  assert.equal(lastStatus(host).phase, 'failed');
  assert.equal(lastStatus(guest).phase, 'searching');
  assert.equal(lastStatus(guest).remainingMs, 8000);
  assert.equal(lastStatus(guest).subject, steel);
  t.mock.timers.tick(8000);
  await nextTurn();
  assert.equal(guest.match().subject, steel);
  assert.equal(guest.match().isBotMatch, true);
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
