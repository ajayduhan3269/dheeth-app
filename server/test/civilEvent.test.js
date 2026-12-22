const assert = require('node:assert/strict');
const { test } = require('node:test');
const User = require('../src/models/User');
const { getCivilEvent, claimCivilBonuses } = require('../src/services/civilEvent');

const dayMs = 86_400_000;
const start = Date.parse('2026-12-22T21:00:00+05:30');
const end = Date.parse('2026-12-22T22:00:00+05:30');
const eventAt = time => getCivilEvent(['Surveying'], time);
const won = { questionCount: 5, correctAnswers: 3, isWinner: true, isBotMatch: false };
const none = { daily: 0, hour: 0 };

test('saving a legacy player leaves independently updated Civil fields untouched', () => {
  const user = User.hydrate({ username: 'legacy', coins: 120 });
  user.$inc('coins', 40);
  const changes = user.$getChanges();
  assert.equal(changes.$inc.coins, 40);
  for (const field of ['civilFavourites', 'civilDailyClaimed', 'civilHourClaimed']) {
    assert.ok(!Object.values(changes).some(operation => Object.hasOwn(operation, field)));
  }
});

test('Civil schedule uses IST midnight and 21:00–22:00 regardless of server timezone', () => {
  const midnight = Date.parse('2026-12-21T18:30:00Z');
  assert.deepEqual(eventAt(midnight), {
    day: '2026-12-22', subject: 'Surveying', serverNow: midnight,
    startsAt: start, endsAt: end, resetsAt: midnight + dayMs, dailyCoins: 25, hourCoins: 40,
  });
  assert.equal(eventAt(midnight - 1).day, '2026-12-21');
  assert.equal(eventAt(midnight + dayMs - 1).day, '2026-12-22');
  assert.equal(eventAt(midnight + dayMs).day, '2026-12-23');
});

test('rotation visits each published subject once per cycle, independent of order and duplicates', () => {
  assert.equal(getCivilEvent([]), null);
  assert.equal(getCivilEvent([null, '  ']), null);
  const subjects = ['Surveying', 'Fluid Mechanics', 'Airport Engineering'];
  const rotation = subjects.map((_, i) => getCivilEvent(subjects, start + i * dayMs).subject);
  assert.deepEqual(new Set(rotation), new Set(subjects));
  const shuffled = ['Surveying', ...subjects.slice().reverse()];
  assert.deepEqual(rotation, subjects.map((_, i) => getCivilEvent(shuffled, start + i * dayMs).subject));
  assert.equal(getCivilEvent(subjects, start + subjects.length * dayMs).subject, rotation[0]);
});

// Emulate a single atomic update per call, including missing claim markers on legacy users.
function mockUser(t, markers = {}) {
  const user = { _id: 'player', coins: 100, ...markers };
  t.mock.method(User, 'updateOne', async (filter, update) => {
    if (filter._id !== user._id) return { modifiedCount: 0 };
    for (const field of ['civilDailyClaimed', 'civilHourClaimed']) {
      const guard = filter[field].$not;
      if (('$gte' in guard && user[field] >= guard.$gte) || ('$gt' in guard && user[field] > guard.$gt)) {
        return { modifiedCount: 0 };
      }
    }
    Object.assign(user, update.$set);
    user.coins += update.$inc.coins;
    return { modifiedCount: 1 };
  });
  return user;
}

test('non-featured, short, and below-threshold losing games never trigger a write', async t => {
  mockUser(t);
  const event = eventAt(start);
  assert.deepEqual(await claimCivilBonuses('player', null, won), none);
  assert.deepEqual(await claimCivilBonuses('player', event, { ...won, questionCount: 4 }), none);
  assert.deepEqual(await claimCivilBonuses('player', event, { ...won, correctAnswers: 2, isWinner: false }), none);
  assert.deepEqual(await claimCivilBonuses('bot', event, won), none);
  assert.equal(User.updateOne.mock.callCount(), 0);
});

test('a bot game can earn daily and a later low-scoring human win can still earn hour', async t => {
  const user = mockUser(t, { civilDailyClaimed: '', civilHourClaimed: '' });
  const event = eventAt(start);
  assert.deepEqual(await claimCivilBonuses('player', event, { ...won, isBotMatch: true }), { daily: 25, hour: 0 });
  assert.deepEqual(await claimCivilBonuses('player', event, { ...won, correctAnswers: 1 }), { daily: 0, hour: 40 });
  assert.deepEqual(await claimCivilBonuses('player', event, won), none);
  assert.equal(user.coins, 165);
});

test('hour is based on match start, inclusive of 21:00 and exclusive of 22:00', async t => {
  const user = mockUser(t);
  const lowWin = { ...won, correctAnswers: 1 };
  for (const [time, hour] of [[start - 1, 0], [start, 40], [end + dayMs - 1, 40], [end + 2 * dayMs, 0]]) {
    assert.deepEqual(await claimCivilBonuses('player', eventAt(time), lowWin), { daily: 0, hour });
  }
  assert.equal(user.coins, 180);
});

test('concurrent retries grant each bonus once and stale completions cannot roll back either marker', async t => {
  const user = mockUser(t);
  const event = eventAt(start);
  const results = await Promise.all(Array.from({ length: 8 }, () => claimCivilBonuses('player', event, won)));
  assert.equal(results.reduce((sum, item) => sum + item.daily, 0), 25);
  assert.equal(results.reduce((sum, item) => sum + item.hour, 0), 40);
  assert.equal(user.coins, 165);
  const later = eventAt(start + 2 * dayMs);
  assert.deepEqual(await claimCivilBonuses('player', later, { ...won, isWinner: false }), { daily: 25, hour: 0 });
  assert.deepEqual(await claimCivilBonuses('player', eventAt(start + dayMs), won), none);
  assert.deepEqual(await claimCivilBonuses('player', later, won), { daily: 0, hour: 40 });
  assert.deepEqual(await claimCivilBonuses('player', event, won), none);
  assert.equal(user.coins, 230);
  assert.equal(user.civilDailyClaimed, later.day);
  assert.equal(user.civilHourClaimed, later.day);
});

test('a failed bonus write does not block the other and only the missing reward can be retried', async t => {
  const user = mockUser(t);
  t.mock.method(console, 'error', () => {});
  User.updateOne.mock.mockImplementationOnce(async () => { throw new Error('write failed'); });
  const event = eventAt(start);
  assert.deepEqual(await claimCivilBonuses('player', event, won), { daily: 0, hour: 40 });
  assert.equal(user.coins, 140);
  assert.deepEqual(await claimCivilBonuses('player', event, won), { daily: 25, hour: 0 });
  assert.equal(user.coins, 165);
});
