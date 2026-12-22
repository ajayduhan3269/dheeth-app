const assert = require('node:assert/strict');
const { once } = require('node:events');
const { createServer } = require('node:http');
const { test } = require('node:test');
const { Server } = require('socket.io');
const { io: connect } = require('socket.io-client');
const User = require('../src/models/User');
const Question = require('../src/models/Question');
const { activeMatches } = require('../src/socket/gameplay');
const { handleMatchmaking } = require('../src/socket/matchmaking');

const soil = 'Soil Mechanics';
const steel = 'Design of Steel Structures';
const next = async (socket, event) => (await once(socket, event, { signal: AbortSignal.timeout(2000) }))[0];

async function lobby(t) {
  t.mock.method(User, 'findById', async () => ({ examTrack: 'civil_eng' }));
  t.mock.method(Question, 'distinct', async () => [soil, steel, 'Surveying', 'Structural Analysis']);
  t.mock.method(Question, 'aggregate', async ([{ $match }]) =>
    Array.from({ length: 5 }, (_, i) => ({ _id: i, questionText: $match.subject + ' ' + i })));

  const http = createServer();
  const io = new Server(http, { transports: ['websocket'] });
  const clients = [];
  io.on('connection', socket => {
    const id = socket.handshake.auth.id;
    socket.user = { id, username: 'private-' + id };
    handleMatchmaking(io, socket);
    // A round trip lets assertions observe all earlier events without sleeping.
    socket.on('test:flush', done => done());
  });
  t.after(async () => {
    for (const client of clients) client.close();
    await new Promise(resolve => io.close(resolve));
    for (const match of Object.values(activeMatches)) {
      clearTimeout(match.timerTimeout);
      clearTimeout(match.botAnswerTimeout);
      delete activeMatches[match.roomId];
    }
  });
  http.listen(0, '127.0.0.1');
  await once(http, 'listening');

  return async id => {
    const client = connect('http://127.0.0.1:' + http.address().port, {
      auth: { id }, transports: ['websocket'], forceNew: true, reconnection: false,
    });
    clients.push(client);
    await next(client, 'connect');
    return client;
  };
}

function watch(client) {
  const snapshot = next(client, 'civil:waiting');
  client.emit('civil:watch', true);
  return snapshot;
}

function search(client, options) {
  const status = next(client, 'matchmaking_status');
  const event = options.waitingId || options.groupId ? 'civil:search' : options.subject ? 'join_queue' : 'quick_match';
  client.emit(event, {
    mode: 'tech', requestId: client.id, ...options,
  });
  return status;
}

test('Civil subscribers see anonymous rows with stable IDs, excluding all tabs of their own account', async t => {
  const open = await lobby(t);
  const player = await open('soil-player');
  const viewer = await open('observer');
  const snapshots = [];
  player.on('civil:waiting', rows => snapshots.push(rows));
  assert.deepEqual(await watch(player), []);
  assert.deepEqual(await watch(viewer), []);

  const [rows, status] = await Promise.all([
    next(viewer, 'civil:waiting'),
    search(player, { subject: soil, requestId: 'private-request' }),
  ]);
  assert.equal(status.phase, 'searching');
  assert.equal(rows.length, 1);
  const [row] = rows;
  assert.deepEqual(Object.keys(row).sort(), ['remainingMs', 'subject', 'waitingId']);
  assert.equal(row.subject, soil);
  assert.ok(Number.isFinite(row.remainingMs) && row.remainingMs > 0);
  assert.ok(typeof row.waitingId === 'string' && row.waitingId.length);
  assert.ok(!row.waitingId.includes(player.id));
  assert.doesNotMatch(row.waitingId, /soil-player|private-request/);
  assert.deepEqual(await watch(await open('soil-player')), []);
  assert.deepEqual(snapshots.flat(), []);

  const other = await open('later-viewer');
  const current = await watch(other);
  assert.equal(current[0].waitingId, row.waitingId);
  other.emit('civil:watch', false);
  await other.timeout(2000).emitWithAck('test:flush');
  const afterUnsubscribe = [];
  other.on('civil:waiting', rows => afterUnsubscribe.push(rows));

  const empty = next(viewer, 'civil:waiting');
  player.emit('cancel_search', { requestId: 'private-request' });
  assert.deepEqual(await empty, []);
  const [replacement] = await Promise.all([next(viewer, 'civil:waiting'), search(player, { subject: soil })]);
  assert.notEqual(replacement[0].waitingId, row.waitingId);
  const gone = next(viewer, 'civil:waiting');
  player.disconnect();
  assert.deepEqual(await gone, []);
  await other.timeout(2000).emitWithAck('test:flush');
  assert.deepEqual(afterUnsubscribe, []);
});

test('Civil strip excludes broad, GS, map and unpublished searches', async t => {
  const open = await lobby(t);
  const viewer = await open('observer');
  const snapshots = [];
  viewer.on('civil:waiting', rows => snapshots.push(rows));
  await watch(viewer);
  const quick = await open('any-civil');
  assert.equal((await search(quick, {})).phase, 'searching');
  quick.emit('cancel_search', { requestId: quick.id });
  await quick.timeout(2000).emitWithAck('test:flush');

  for (const [id, options] of [
    ['group', { groupId: 'structures' }],
    ['gs', { mode: 'gs', subject: soil }],
    ['map', { subject: 'Surveying', targetState: 'UP' }],
    ['unknown', { subject: 'Unpublished subject' }],
  ]) {
    const status = await search(await open(id), options);
    if (id !== 'unknown') assert.equal(status.phase, 'searching');
  }
  assert.deepEqual(await watch(await open('late')), []);
  await viewer.timeout(2000).emitWithAck('test:flush');
  assert.deepEqual(snapshots.flat(), []);
});

test('a stale Join cannot claim a replacement player, but the current ID pairs both clients once', async t => {
  const open = await lobby(t);
  const viewer = await open('watcher');
  const first = await open('old');
  const second = await open('replacement');
  const joiner = await open('joining');
  await watch(viewer);
  const [old] = await Promise.all([next(viewer, 'civil:waiting'), search(first, { subject: soil })]);
  const removed = next(viewer, 'civil:waiting');
  first.disconnect();
  assert.deepEqual(await removed, []);
  const [live] = await Promise.all([next(viewer, 'civil:waiting'), search(second, { subject: soil })]);
  const phases = [];
  joiner.on('matchmaking_status', ({ phase }) => phases.push(phase));
  await search(joiner, { subject: soil, waitingId: old[0].waitingId, requestId: 'expired' });
  await search(joiner, { subject: steel, waitingId: live[0].waitingId, requestId: 'wrong-subject' });
  assert.deepEqual(phases, ['failed', 'failed']);
  assert.equal(Question.aggregate.mock.callCount(), 0);

  const [remaining, host, guest] = await Promise.all([
    next(viewer, 'civil:waiting'),
    next(second, 'match_found'),
    next(joiner, 'match_found'),
    search(joiner, { subject: soil, waitingId: live[0].waitingId, requestId: 'current' }),
  ]);
  assert.deepEqual(remaining, []);
  assert.equal(host.roomId, guest.roomId);
  assert.equal(host.opponent.id, 'joining');
  assert.equal(guest.opponent.id, 'replacement');
  assert.equal(host.subject, soil);
  assert.equal(guest.subject, soil);
  assert.equal(guest.isBotMatch, false);
  assert.deepEqual(phases, ['failed', 'failed', 'starting_match']);
  assert.equal(Question.aggregate.mock.callCount(), 1);
  assert.equal(Object.keys(activeMatches).length, 1);
});

test('a live Join withdraws a pending Soil offer while the original Steel row stays playable', async t => {
  const open = await lobby(t);
  const host = await open('soil-host');
  const offered = await open('steel-player');
  const joiner = await open('direct');
  const viewer = await open('observer');
  await search(host, { subject: soil, allowAlternatives: true });
  const pending = await search(offered, { subject: steel, allowAlternatives: true });
  assert.equal(pending.subject, steel);
  assert.equal(pending.offer.subject, soil);
  const rows = await watch(viewer);
  const soilRow = rows.find(row => row.subject === soil);
  const steelRow = rows.find(row => row.subject === steel);
  const [remaining, withdrawn, match] = await Promise.all([
    next(viewer, 'civil:waiting'),
    next(offered, 'matchmaking_status'),
    next(joiner, 'match_found'),
    search(joiner, { subject: soil, waitingId: soilRow.waitingId }),
  ]);
  assert.equal(match.opponent.id, 'soil-host');
  assert.equal(withdrawn.phase, 'searching');
  assert.equal(withdrawn.subject, steel);
  assert.equal(withdrawn.offer, null);
  assert.ok(withdrawn.remainingMs <= pending.remainingMs);
  assert.deepEqual(remaining.map(row => row.waitingId), [steelRow.waitingId]);
  const reply = await offered.timeout(2000).emitWithAck('civil:respond', {
    requestId: pending.requestId, offerId: pending.offer.id, action: 'accept',
  });
  assert.equal(reply.ok, false);
  const [steelMatch] = await Promise.all([
    next(offered, 'match_found'),
    search(viewer, { subject: steel, waitingId: steelRow.waitingId }),
  ]);
  assert.equal(steelMatch.subject, steel);
  assert.equal(steelMatch.opponent.id, 'observer');
  assert.notEqual(steelMatch.roomId, match.roomId);
});

test('accepting an offer withdraws both live rows in a single update', async t => {
  const open = await lobby(t);
  const host = await open('soil');
  const guest = await open('steel');
  const viewer = await open('observer');
  await search(host, { subject: soil, allowAlternatives: true });
  const pending = await search(guest, { subject: steel, allowAlternatives: true });
  assert.equal((await watch(viewer)).length, 2);
  const [remaining, first, second, ack] = await Promise.all([
    next(viewer, 'civil:waiting'),
    next(host, 'match_found'),
    next(guest, 'match_found'),
    guest.timeout(2000).emitWithAck('civil:respond', {
      requestId: pending.requestId, offerId: pending.offer.id, action: 'accept',
    }),
  ]);
  assert.equal(ack.ok, true);
  assert.deepEqual(remaining, []);
  assert.equal(first.roomId, second.roomId);
  assert.equal(second.subject, soil);
  assert.equal(second.originalSubject, steel);
  assert.equal(first.originalSubject, undefined);
});
