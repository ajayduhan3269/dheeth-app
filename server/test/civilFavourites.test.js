const assert = require('node:assert/strict');
const { test } = require('node:test');
const jwt = require('jsonwebtoken');
const User = require('../src/models/User');
const Question = require('../src/models/Question');
const router = require('../src/routes/user');

const subjects = [
  'Soil Mechanics', 'Surveying', 'Civil Engineering', 'Design of Steel Structures',
  'Highway Engineering', 'New technical subject',
];

function setup(t, examTrack = 'civil_eng') {
  const account = { _id: 'player', examTrack, civilFavourites: ['Surveying'] };
  t.mock.method(jwt, 'verify', () => ({ id: account._id }));
  t.mock.method(Question, 'distinct', async (field, filter) => {
    assert.equal(field, 'subject');
    assert.deepEqual(filter, { category: 'tech' });
    return subjects;
  });
  t.mock.method(User, 'updateOne', async (filter, update) => {
    if (filter._id !== account._id || filter.examTrack !== account.examTrack) return { matchedCount: 0 };
    account.civilFavourites = update.$set.civilFavourites;
    return { matchedCount: 1, modifiedCount: 0 };
  });
  return account;
}

function put(body, authenticated = true) {
  const headers = authenticated ? { authorization: 'Bearer test' } : {};
  const req = { method: 'PUT', url: '/civil-favourites', headers, body };
  return new Promise((resolve, reject) => {
    const res = {
      code: 200,
      status(code) { this.code = code; return this; },
      json(body) { resolve({ code: this.code, body }); },
    };
    router.handle(req, res, err => reject(err || new Error('Route not found')));
  });
}

test('Civil favourites require a token and the signed-in account’s Civil track', async t => {
  const account = setup(t, 'ssc_allied');
  const body = { subjects: ['Soil Mechanics'], examTrack: 'civil_eng' };
  assert.equal((await put(body, false)).code, 401);
  assert.equal(User.updateOne.mock.callCount(), 0);
  assert.equal((await put(body)).code, 403);
  account.examTrack = null;
  assert.equal((await put(body)).code, 403);
  assert.deepEqual(account.civilFavourites, ['Surveying']);
});

test('saving up to five published names preserves order, legacy sets and repeated saves', async t => {
  const account = setup(t);
  const selected = ['New technical subject', 'Civil Engineering', 'Soil Mechanics', 'Design of Steel Structures', 'Surveying'];
  for (let attempt = 0; attempt < 2; attempt++) {
    const res = await put({ subjects: [...selected], userId: 'someone-else' });
    assert.equal(res.code, 200);
    assert.deepEqual(res.body, { success: true, civilFavourites: selected });
    assert.deepEqual(account.civilFavourites, selected);
  }
  assert.deepEqual(User.updateOne.mock.calls[0].arguments[1], { $set: { civilFavourites: selected } });
});

test('an empty list clears favourites even if there are no published subjects', async t => {
  const account = setup(t);
  const res = await put({ subjects: [] });
  assert.equal(res.code, 200);
  assert.deepEqual(res.body, { success: true, civilFavourites: [] });
  assert.deepEqual(account.civilFavourites, []);
  assert.equal(Question.distinct.mock.callCount(), 0);
});

test('malformed, duplicate, unavailable, incorrectly cased and non-Civil subjects cannot overwrite favourites', async t => {
  const account = setup(t);
  for (const value of [
    undefined, null, 'Surveying', {}, [null], [''], ['  '], [1], [{ subject: 'Surveying' }],
    subjects, ['Surveying', 'Surveying'], ['Surveying', 'Removed subject'], ['surveying'],
    ['Surveying '], ['Polity'],
  ]) {
    const res = await put({ subjects: value });
    assert.equal(res.code, 400, JSON.stringify(value));
    assert.equal(res.body.success, false);
  }
  assert.equal(User.updateOne.mock.callCount(), 0);
  assert.deepEqual(account.civilFavourites, ['Surveying']);
});
