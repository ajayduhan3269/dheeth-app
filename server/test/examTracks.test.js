const assert = require('node:assert/strict');
const { test } = require('node:test');
const bcrypt = require('bcrypt');
const jwt = require('jsonwebtoken');

const User = require('../src/models/User');
const Question = require('../src/models/Question');
const Duel = require('../src/models/Duel');
const authRouter = require('../src/routes/auth');
const userRouter = require('../src/routes/user');
const duelRouter = require('../src/routes/duel');
const leaderboardRouter = require('../src/routes/leaderboard');
const journeyController = require('../src/controllers/journeyController');
const adminController = require('../src/controllers/adminController');
const { handleMatchmaking } = require('../src/socket/matchmaking');
const { activeMatches } = require('../src/socket/gameplay');
const {
  normalizeExamTrack,
  getDefaultModeForTrack,
  resolveCategoryForSubject,
  buildQuestionFilter,
} = require('../src/config/examsConfig');

function getRouteHandler(router, method, path) {
  const layer = router.stack.find(
    (entry) => entry.route?.path === path && entry.route.methods[method.toLowerCase()]
  );
  assert.ok(layer, `Route ${method.toUpperCase()} ${path} should exist`);
  return layer.route.stack.at(-1).handle;
}

function createMockRes() {
  return {
    statusCode: 200,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(body) {
      this.body = body;
      return this;
    },
  };
}

test('examsConfig normalizes tracks and resolves shared GS filter safely', () => {
  assert.equal(normalizeExamTrack('ssc_cgl'), 'ssc_allied');
  assert.equal(normalizeExamTrack('ssc_allied'), 'ssc_allied');
  assert.equal(normalizeExamTrack('civil_eng'), 'civil_eng');
  assert.equal(normalizeExamTrack('unknown'), null);

  assert.equal(getDefaultModeForTrack('civil_eng'), 'tech');
  assert.equal(getDefaultModeForTrack('ssc_allied'), 'aptitude_core');

  assert.equal(resolveCategoryForSubject('Quantitative Aptitude'), 'aptitude_core');
  assert.equal(resolveCategoryForSubject('Polity'), 'gs');
  assert.equal(resolveCategoryForSubject('Fluid Mechanics'), 'tech');

  const gsFilter = buildQuestionFilter({ category: 'gs', examTrack: 'ssc_allied' });
  assert.equal(gsFilter.category, 'gs');
  assert.ok(Array.isArray(gsFilter.$or));
  assert.deepEqual(gsFilter.$or[0], { examTags: 'ssc_allied' });

  const coreFilter = buildQuestionFilter({ category: 'aptitude_core', examTrack: 'ssc_allied' });
  assert.deepEqual(coreFilter, { category: 'aptitude_core' });
});

test('POST /register returns examTrack=null and needsOnboarding=true for new users', async (t) => {
  const register = getRouteHandler(authRouter, 'post', '/register');
  t.mock.method(User, 'findOne', async () => null);
  t.mock.method(bcrypt, 'genSalt', async () => 'salt');
  t.mock.method(bcrypt, 'hash', async () => 'hashed');
  t.mock.method(jwt, 'sign', () => 'signed-jwt');
  t.mock.method(User.prototype, 'save', async function () {
    this._id = 'new-user-id';
    return this;
  });

  const res = createMockRes();
  await register({ body: { username: 'aspirant1', password: 'secret' } }, res);
  assert.equal(res.statusCode, 201);
  assert.equal(res.body.user.examTrack, null);
  assert.equal(res.body.user.needsOnboarding, true);

  const trackRes = createMockRes();
  await register(
    { body: { username: 'aspirant2', password: 'secret', examTrack: 'ssc_allied', targetExam: 'SSC CGL' } },
    trackRes
  );
  assert.equal(trackRes.statusCode, 201);
  assert.equal(trackRes.body.user.examTrack, 'ssc_allied');
  assert.equal(trackRes.body.user.targetExam, 'SSC CGL');
  assert.equal(trackRes.body.user.needsOnboarding, false);
});

test('PATCH /api/user/exam-track updates track, sets defaultMode, and swaps default bio only', async (t) => {
  const patchTrack = getRouteHandler(userRouter, 'patch', '/exam-track');

  let savedUser;
  const mockUser = {
    _id: 'u1',
    username: 'aspirant1',
    bio: 'Aspiring Civil Engineer',
    examTrack: 'civil_eng',
    targetExam: 'SSC JE',
    async save() {
      savedUser = this;
      return this;
    },
  };

  t.mock.method(User, 'findById', () => ({
    select: async () => mockUser,
  }));

  const badRes = createMockRes();
  await patchTrack({ user: { id: 'u1' }, body: { examTrack: 'invalid' } }, badRes);
  assert.equal(badRes.statusCode, 400);

  const okRes = createMockRes();
  await patchTrack({ user: { id: 'u1' }, body: { examTrack: 'ssc_cgl', targetExam: 'RRB NTPC' } }, okRes);
  assert.equal(okRes.statusCode, 200);
  assert.equal(okRes.body.ok, true);
  assert.equal(okRes.body.defaultMode, 'aptitude_core');
  assert.equal(savedUser.examTrack, 'ssc_allied');
  assert.equal(savedUser.targetExam, 'RRB NTPC');
  assert.equal(savedUser.bio, 'SSC & Govt Exam Aspirant');

  // Custom bio must be preserved when switching back
  mockUser.bio = 'Future IAS / Engineer';
  const backRes = createMockRes();
  await patchTrack({ user: { id: 'u1' }, body: { examTrack: 'civil_eng' } }, backRes);
  assert.equal(backRes.statusCode, 200);
  assert.equal(backRes.body.defaultMode, 'tech');
  assert.equal(savedUser.bio, 'Future IAS / Engineer');
  assert.equal(savedUser.targetExam, 'SSC JE');
});

test('journeyController groups aptitude_core by topic with collision-free nodeIds and completes nodes', async (t) => {
  t.mock.method(Question, 'distinct', async () => ['Quantitative Aptitude']);
  t.mock.method(Question, 'aggregate', async () => [
    { _id: 'Percentage', count: 12, minId: '1' },
  ]);

  const listRes = createMockRes();
  await journeyController.getJourneySubjects(
    { query: { category: 'aptitude_core', examTrack: 'ssc_allied' } },
    listRes
  );
  assert.equal(listRes.statusCode, 200);
  assert.equal(listRes.body.success, true);
  const subj = listRes.body.data[0];
  assert.equal(subj.subject, 'Quantitative Aptitude');
  assert.equal(subj.chapters.length, 1);
  assert.equal(subj.chapters[0].nodes.length, 2);
  assert.equal(subj.chapters[0].nodes[0].nodeId, 'aptitude_core_quantitative_aptitude_percentage_level_1');

  const mockUser = {
    _id: 'u1',
    coins: 0,
    streakFreeze: 0,
    examTrack: 'ssc_allied',
    journeyProgress: new Map(),
    seenQuestions: [],
    wrongQuestions: [],
    async save() { return this; },
  };
  t.mock.method(User, 'findById', async () => mockUser);
  t.mock.method(Question, 'findOne', async () => ({
    subject: 'Quantitative Aptitude',
    category: 'aptitude_core',
  }));

  const completeRes = createMockRes();
  await journeyController.completeNode(
    {
      user: { id: 'u1' },
      body: {
        subject: 'Quantitative Aptitude',
        category: 'aptitude_core',
        nodeId: 'aptitude_core_quantitative_aptitude_percentage_level_1',
        score: 8,
        totalQuestions: 10,
      },
    },
    completeRes
  );
  assert.equal(completeRes.statusCode, 200);
  assert.equal(completeRes.body.data.passed, true);
  assert.equal(completeRes.body.data.coinsAwarded, 50);
  assert.equal(
    mockUser.journeyProgress.get('aptitude_core_quantitative_aptitude_percentage_level_2').status,
    'available'
  );
});

test('leaderboard filters by examTrack cleanly', async (t) => {
  const getLeaderboard = getRouteHandler(leaderboardRouter, 'get', '/');
  const seenFilters = [];

  t.mock.method(User, 'find', (filter) => {
    seenFilters.push(filter);
    return {
      sort: () => ({
        limit: () => ({
          select: async () => [],
        }),
      }),
    };
  });

  await getLeaderboard({ query: { examTrack: 'ssc_allied' } }, createMockRes());
  assert.deepEqual(seenFilters[0], { examTrack: 'ssc_allied' });

  await getLeaderboard({ query: { examTrack: 'civil_eng' } }, createMockRes());
  assert.ok(Array.isArray(seenFilters[1].$or));

  await getLeaderboard({ query: { examTrack: 'all' } }, createMockRes());
  assert.deepEqual(seenFilters[2], {});
});

test('admin bulk upload and duel creation auto-resolve aptitude_core category and examTags', async (t) => {
  t.mock.method(Question, 'deleteMany', async () => ({ deletedCount: 0 }));
  let insertedDocs = [];
  t.mock.method(Question, 'insertMany', async (docs) => {
    insertedDocs = docs;
    return docs;
  });

  const adminRes = createMockRes();
  await adminController.bulkUploadQuestions(
    {
      query: {},
      body: [
        {
          subject: 'Quantitative Aptitude',
          topic: 'Profit & Loss',
          question_text: 'Find profit %',
          options: { a: '10%', b: '20%', c: '25%', d: '30%' },
          correct_answer: 'b',
          solution: '20%',
        },
      ],
    },
    adminRes
  );
  assert.equal(adminRes.statusCode, 201);
  assert.equal(insertedDocs[0].category, 'aptitude_core');
  assert.deepEqual(insertedDocs[0].examTags, ['ssc_allied']);

  // Duel creation with SSC subject
  const createDuel = getRouteHandler(duelRouter, 'post', '/create');
  t.mock.method(User, 'findById', async () => ({ _id: 'u1', username: 'cgl_user', examTrack: 'ssc_allied' }));
  t.mock.method(Duel, 'updateMany', async () => ({ modifiedCount: 0 }));
  let duelPayload;
  t.mock.method(Duel, 'create', async (doc) => {
    duelPayload = doc;
    return doc;
  });

  const duelRes = createMockRes();
  await createDuel(
    { user: { id: 'u1' }, body: { subject: 'Quantitative Aptitude' } },
    duelRes
  );
  assert.equal(duelRes.statusCode, 200);
  assert.equal(duelPayload.config.category, 'aptitude_core');
  assert.equal(duelPayload.config.examTrack, 'ssc_allied');
});

test('quick_match on ssc_allied falls back to gs instead of civil tech when aptitude_core is empty', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  t.mock.method(User, 'findById', async () => ({ examTrack: 'ssc_allied' }));
  let distinctCalls = 0;
  t.mock.method(Question, 'distinct', async (field, filter) => {
    distinctCalls += 1;
    if (distinctCalls === 1) {
      assert.deepEqual(filter, { category: 'aptitude_core' });
      return [];
    }
    assert.equal(filter.category, 'gs');
    assert.ok(Array.isArray(filter.$or));
    return ['Polity'];
  });
  t.mock.method(Question, 'aggregate', async () => [
    { _id: 'q1', questionText: 'Who is...?', options: { a: 'A', b: 'B', c: 'C', d: 'D' }, correctOption: 'a' },
  ]);

  const handlers = new Map();
  const events = [];
  const socket = {
    id: 's1',
    user: { id: 'ssc-user-1', username: 'ssc-user-1' },
    connected: true,
    on: (ev, fn) => handlers.set(ev, fn),
    emit: (ev, payload) => events.push({ ev, payload }),
    join() {},
  };

  t.after(() => {
    handlers.get('disconnect')?.();
    for (const k of Object.keys(activeMatches)) delete activeMatches[k];
  });

  handleMatchmaking({}, socket);
  let ackReply;
  handlers.get('quick_match')({ mode: 'aptitude_core', requestId: 'req-1' }, (res) => { ackReply = res; });
  assert.deepEqual(ackReply, { ok: true });
  await new Promise((resolve) => setImmediate(resolve));

  const redirect = events.find((e) => e.ev === 'quick_match_redirect');
  assert.deepEqual(redirect.payload, { subject: 'Polity', mode: 'gs' });
});
