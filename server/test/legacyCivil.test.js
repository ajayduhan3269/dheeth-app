const assert = require('node:assert/strict');
const { test } = require('node:test');
const { legacyCivilFiles, civilFiles, readCivilFile } = require('../scripts/civilSeeds');
const { questionKey } = require('../scripts/seed');
const { getJourneySubjects } = require('../src/controllers/journeyController');
const { getSoloPracticeQuestions } = require('../src/controllers/quizController');
const Question = require('../src/models/Question');
const User = require('../src/models/User');
const SavedQuestion = require('../src/models/SavedQuestion');
const bookmarks = require('../src/routes/bookmarks');

const read = file => readCivilFile(file, require('../data/seeds/' + file));
const bank = [...legacyCivilFiles.keys()].flatMap(read);

test('legacy Civil cards have unique playable questions, consistent keys and separate diagrams', () => {
  const all = bank.concat([...civilFiles.keys()].flatMap(read));
  assert.equal(new Set(all.map(questionKey)).size, all.length);
  assert.equal(bank.length, 1651);
  assert.equal(new Set(bank.map(q => q.subject + '#' + q.questionNumber)).size, bank.length);
  assert.equal(bank.filter(q => q.subject === 'Surveying').length, 337);
  assert.equal(bank.filter(q => q.subject === 'Civil Engineering').length, 29);
  for (const q of bank) {
    assert.match(q.questionNumber, /^\d+$/);
    assert.ok(q.explanation.length > 14);
    const printed = q.explanation.match(/^\s*sol\.?\s*\(([abcd])\)/i);
    if (printed) assert.equal(printed[1].toLowerCase(), q.correctOption);
    assert.doesNotMatch(q.questionText, /\(a\)[\s\S]*\(b\)[\s\S]*\(c\)[\s\S]*\(d\)/i);
    assert.ok(!q.solutionDiagramUrls?.includes(q.diagramUrl));
  }
  const fluid = num => bank.find(q => q.subject === 'Fluid Mechanics' && q.questionNumber === num);
  assert.equal(fluid('79').options[fluid('79').correctOption], '6750');
  assert.ok(fluid('365').diagramUrl);
  assert.ok(!fluid('358').diagramUrl && fluid('358').solutionDiagramUrls.length);
});

test('sampling excludes duplicate IDs while explicit history lookups still work', async t => {
  const id = new Question()._id;
  t.mock.method(Question.collection, 'aggregate', stages => {
    const pos = stages.findIndex(stage => stage.$sample);
    assert.deepEqual(stages[pos - 1], { $match: { duplicateOf: { $exists: false } } });
    return { toArray: async () => [] };
  });
  await Question.aggregate([{ $sample: { size: 1 } }]);
  await Question.aggregate([{ $match: { category: 'tech' } }, { $sample: { size: 5 } }]);
  t.mock.method(Question.collection, 'findOne', filter => {
    assert.deepEqual(filter, { _id: id });
    return { _id: id };
  });
  assert.deepEqual(await Question.findById(id).lean(), { _id: id });
});

test('Notebook returns corrected content, preserving save IDs, dates and unmatched snapshots', async t => {
  const questionId = new Question()._id;
  const saved = { _id: 'saved', questionId: String(questionId), savedAt: new Date(),
    explanation: 'old', diagramUrl: 'reveals-answer' };
  const other = { _id: 'other', questionId: 'offline', explanation: 'retained' };
  t.mock.method(SavedQuestion, 'find', () => ({
    sort() { return this; }, lean: async () => [saved, other],
  }));
  t.mock.method(Question, 'find', filter => {
    assert.deepEqual(filter, { category: 'tech', _id: { $in: [String(questionId)] } });
    return { select() { return this; }, lean: async () => [
      { _id: questionId, explanation: 'corrected', solutionDiagramUrls: ['solution'] },
    ] };
  });
  const get = bookmarks.stack.find(layer => layer.route?.methods.get).route.stack.at(-1).handle;
  const res = { json(data) { this.body = data; } };
  await get({ user: { id: 'test' } }, res);
  assert.deepEqual(res.body, [{ ...saved, explanation: 'corrected', diagramUrl: null,
    solutionDiagramUrls: ['solution'] }, other]);
  assert.equal(saved.explanation, 'old');
});

test('all 23 Highway and 37 Fluid levels still work and serve each unique question once', async t => {
  const subjects = ['Highway Engineering', 'Fluid Mechanics'];
  const rows = filter => {
    assert.deepEqual(filter.duplicateOf, { $exists: false });
    return bank.filter(q => q.subject === filter.subject);
  };
  t.mock.method(User, 'findById', async () => ({ examTrack: 'civil_eng' }));
  t.mock.method(Question, 'distinct', async () => [...subjects]);
  t.mock.method(Question, 'countDocuments', async filter => rows(filter).length);
  t.mock.method(Question, 'find', filter => ({
    sort() { return this; },
    skip(n) { this.offset = n; return this; },
    limit(n) { this.size = n; return this; },
    async lean() { return rows(filter).slice(this.offset, this.offset + this.size); },
  }));
  const res = { status() { return this; }, json(data) { this.body = data; } };
  await getJourneySubjects({ query: { category: 'tech' } }, res);
  assert.equal(res.body.data.length, 2);
  for (const { subject, nodes } of res.body.data) {
    assert.equal(nodes.length, subject === 'Highway Engineering' ? 23 : 37);
    const served = [];
    for (const node of nodes) {
      const query = { category: 'tech', subject, nodeIndex: String(node.nodeIndex) };
      await getSoloPracticeQuestions({ user: { id: 'test' }, query }, res);
      assert.equal(res.body.count, node.questionsRequired);
      assert.ok(res.body.count > 0);
      served.push(...res.body.data);
    }
    assert.deepEqual(served, bank.filter(q => q.subject === subject));
  }
});
