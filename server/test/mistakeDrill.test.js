const assert = require('node:assert/strict');
const { test } = require('node:test');
const { Types } = require('mongoose');
const MistakeNotebook = require('../src/models/MistakeNotebook');
const Question = require('../src/models/Question');
const router = require('../src/routes/mistakes');

const userId = new Types.ObjectId();
const drill = router.stack.find(layer => layer.route?.path === '/drill').route.stack.at(-1).handle;

async function requestDrill(query) {
  const res = {
    statusCode: 200,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; }
  };
  await drill({ userId: userId.toString(), query }, res);
  return res;
}

test('all drill scopes select only the learner’s active mistakes before ranking or filling slots', async t => {
  const aggregate = t.mock.method(MistakeNotebook, 'aggregate', async () => []);
  const subject = 'World Core & Climate';
  const topic = 'Climate / pressure';
  for (const scope of [{}, { subject }, { subject, topic }]) {
    const res = await requestDrill(scope);
    assert.equal(res.statusCode, 200);
    assert.deepEqual(res.body, { ok: true, questions: [] });
    const [pipeline] = aggregate.mock.calls.at(-1).arguments;
    assert.deepEqual(pipeline[0], { $match: { userId, active: true, ...scope } });
    assert.equal(pipeline.find(stage => stage.$sort).$sort.due, -1);
    assert.equal(pipeline.find(stage => stage.$lookup).$lookup.from, Question.collection.name);
    assert.ok(pipeline.findIndex(stage => stage.$unwind) < pipeline.findIndex(stage => stage.$limit));
    assert.equal(pipeline.find(stage => stage.$limit).$limit, 10);
    const projection = pipeline.find(stage => stage.$project).$project;
    assert.equal(projection.questionText, '$question.questionText');
    assert.equal(projection.options, '$question.options');
    for (const field of ['question', 'correctOption', 'correctAnswerSnapshot', 'explanation', 'solutionDiagramUrls', 'occurrences']) {
      assert.equal(Object.hasOwn(projection, field), false);
    }
  }
});

test('General includes uncategorized records and the batch size is bounded', async t => {
  const aggregate = t.mock.method(MistakeNotebook, 'aggregate', async () => [{ subject: null }]);
  const res = await requestDrill({ subject: 'General', topic: 'General', limit: '500' });
  const [pipeline] = aggregate.mock.calls[0].arguments;
  const general = { $in: ['General', '', null] };
  assert.deepEqual(pipeline[0].$match, { userId, active: true, subject: general, topic: general });
  assert.equal(pipeline.find(stage => stage.$limit).$limit, 50);
  assert.deepEqual(res.body.questions, [{ subject: 'General', topic: 'General' }]);
});

test('malformed focus or size returns an error before reading the notebook', async t => {
  const aggregate = t.mock.method(MistakeNotebook, 'aggregate', async () => []);
  for (const query of [
    { topic: 'General' }, { subject: ['A', 'B'] }, { subject: 'A', topic: ' ' },
    { limit: '0' }, { limit: '-1' }, { limit: '1.5' }
  ]) {
    assert.equal((await requestDrill(query)).statusCode, 400);
  }
  assert.equal(aggregate.mock.callCount(), 0);
});
