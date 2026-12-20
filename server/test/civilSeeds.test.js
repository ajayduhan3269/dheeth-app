const assert = require('node:assert/strict');
const { test } = require('node:test');
const { civilFiles, readCivilFile } = require('../scripts/civilSeeds');
const { questionKey, insertMissing } = require('../scripts/seed');
const { publicQuestion } = require('../src/services/matchPayload');
const { getJourneySubjects } = require('../src/controllers/journeyController');
const { getRandomQuestions } = require('../src/controllers/quizController');
const Question = require('../src/models/Question');
const SavedQuestion = require('../src/models/SavedQuestion');
const bookmarks = require('../src/routes/bookmarks');

const bank = [...civilFiles.keys()].flatMap(file => readCivilFile(file, require('../data/seeds/' + file)));
const subjects = [...civilFiles.values()].map(row => row.subject);

test('the 11 Civil files contain 2,020 distinct playable questions and separate prompt and solution figures', () => {
  assert.equal(civilFiles.size, 11);
  assert.equal(bank.length, 2020);
  assert.equal(new Set(bank.map(questionKey)).size, bank.length);
  assert.equal(bank.filter(q => q.diagramUrl).length, 262);
  assert.equal(bank.flatMap(q => q.solutionDiagramUrls || []).length, 394);
  for (const q of bank) {
    assert.equal(q.category, 'tech');
    assert.deepEqual(q.examTags, ['civil_eng']);
    assert.ok(q.options[q.correctOption]);
    assert.equal(q.hasDiagram, !!q.diagramUrl);
    const player = publicQuestion(q);
    assert.equal(player.diagramUrl, q.diagramUrl);
    assert.ok(!('solutionDiagramUrls' in player));
    assert.ok(!('correctOption' in player));
    assert.ok(!q.solutionDiagramUrls?.includes(player.diagramUrl));
  }
});

test('import leaves legacy IDs intact, skips reordered duplicates and is idempotent', async t => {
  const [existing, next] = bank;
  const rows = [{ ...existing, _id: 'original' }];
  const duplicate = {
    ...existing, questionText: '  ' + existing.questionText,
    options: { ...existing.options, a: existing.options.b, b: existing.options.a },
  };
  t.mock.method(Question, 'find', filter => {
    assert.deepEqual(filter.category.$in, ['tech']);
    return { select() { return this; }, lean() { return this; }, cursor() { return rows; } };
  });
  t.mock.method(Question.collection, 'createIndex', async () => {});
  t.mock.method(Question.collection, 'bulkWrite', async ops => {
    for (const { updateOne } of ops) {
      assert.deepEqual(Object.keys(updateOne.update), ['$setOnInsert']);
      assert.equal(updateOne.upsert, true);
      rows.push(updateOne.update.$setOnInsert);
    }
    return { upsertedCount: ops.length };
  });
  assert.equal(await insertMissing([duplicate, next, next], { dryRun: true }), 0);
  assert.equal(rows.length, 1);
  assert.equal(await insertMissing([duplicate, next, next]), 1);
  assert.equal(await insertMissing([existing, next]), 0);
  assert.equal(rows.length, 2);
  assert.deepEqual(rows[0], { ...existing, _id: 'original' });
});

test('Journey includes each new subject, including the partial final level', async t => {
  t.mock.method(Question, 'distinct', async () => [...subjects]);
  t.mock.method(Question, 'countDocuments', async filter =>
    bank.filter(q => q.category === filter.category && q.subject === filter.subject).length);
  const res = { json(data) { this.body = data; } };
  await getJourneySubjects({ query: { category: 'tech', examTrack: 'civil_eng' } }, res);
  const levels = res.body.data.flatMap(s => s.nodes);
  assert.equal(new Set(levels.map(n => n.nodeId)).size, levels.length);
  assert.equal(levels.reduce((n, level) => n + level.questionsRequired, 0), bank.length);
  for (const s of res.body.data) {
    assert.ok(s.nodes.length && s.icon !== '📖');
    assert.ok(s.nodes.at(-1).questionsRequired <= 10);
  }
});

test('random subject selection stays within the requested technical subject', async t => {
  t.mock.method(Question, 'aggregate', async ([{ $match }]) =>
    bank.filter(q => q.category === $match.category && q.subject === $match.subject).slice(0, 5));
  for (const subject of subjects) {
    const res = { status() { return this; }, json(data) { this.body = data; } };
    await getRandomQuestions({ query: { category: 'tech', subject } }, res);
    assert.equal(res.body.count, 5);
    assert.ok(res.body.data.every(q => q.subject === subject));
  }
});

test('Notebook retains both figures even when bookmarking a public match payload', async t => {
  const q = bank.find(q => q.diagramUrl && q.solutionDiagramUrls);
  t.mock.method(SavedQuestion, 'findOne', async () => null);
  t.mock.method(SavedQuestion.prototype, 'save', async function () { return this; });
  t.mock.method(Question, 'findById', () => ({
    select() { return this; },
    lean: async () => ({ diagramUrl: q.diagramUrl, solutionDiagramUrls: q.solutionDiagramUrls }),
  }));
  const save = bookmarks.stack.find(layer => layer.route?.methods.post).route.stack.at(-1).handle;
  const res = { status() { return this; }, json(data) { this.body = data; } };
  await save({
    user: { id: '123456789012345678901234' },
    body: { ...publicQuestion(q), questionId: 'abcdefabcdefabcdefabcdef', subject: q.subject,
      correctOption: q.correctOption, explanation: q.explanation },
  }, res);
  assert.equal(res.body.savedQuestion.diagramUrl, q.diagramUrl);
  assert.deepEqual([...res.body.savedQuestion.solutionDiagramUrls], q.solutionDiagramUrls);
});
