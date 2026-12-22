const assert = require('node:assert/strict');
const { test } = require('node:test');
const { getCivilGroups } = require('../src/config/civilGroups');
const { getCivilEvent } = require('../src/services/civilEvent');
const { SUBJECT_META } = require('../src/config/examsConfig');
const { getSubjects } = require('../src/controllers/quizController');
const Question = require('../src/models/Question');

test('all configured Civil subjects appear once under the intended group', () => {
  const subjects = Object.keys(SUBJECT_META).filter(name => SUBJECT_META[name].category === 'tech');
  const groups = getCivilGroups(subjects);
  assert.deepEqual(groups.flatMap(group => group.subjects).sort(), subjects.sort());
  assert.deepEqual(groups.map(group => [group.id, group.subjects]), [
    ['structures', ['Strength of Materials', 'Structural Analysis', 'Design of Steel Structures', 'Design of Masonry Structures']],
    ['materials', ['Building Materials', 'Concrete Technology', 'Construction Planning and Management']],
    ['soil', ['Soil Mechanics', 'Surveying', 'Civil Engineering']],
    ['water', ['Fluid Mechanics', 'Irrigation Engineering', 'Environmental Engineering']],
    ['transport', ['Highway Engineering', 'Railway Engineering', 'Airport Engineering', 'Tunnel Engineering', 'Docks and Harbour Engineering']],
  ]);
});

test('partial banks preserve published names and new subjects without empty groups', () => {
  const subjects = ['Bridge Design', 'Airport Engineering', 'Surveying', 'Bridge Design', 'Surveying'];
  assert.deepEqual(getCivilGroups(subjects), [
    { id: 'soil', name: 'Soil & Surveying', subjects: ['Surveying'] },
    { id: 'transport', name: 'Transportation', subjects: ['Airport Engineering'] },
    { id: 'other', name: 'Other Civil subjects', subjects: ['Bridge Design'] },
  ]);
  assert.deepEqual(getCivilGroups(['Bridge Design']), [
    { id: 'other', name: 'Other Civil subjects', subjects: ['Bridge Design'] },
  ]);
  assert.deepEqual(getCivilGroups([]), []);
});

async function catalogue(query) {
  const res = {
    status(code) { this.code = code; return this; },
    json(body) { this.body = body; },
  };
  await getSubjects({ query }, res);
  assert.equal(res.code, 200);
  return res.body;
}

test('tech responses add groups alongside the original flat list, even when empty', async t => {
  const subjects = ['Fluid Mechanics', 'Concrete Technology', 'Structural Analysis'];
  t.mock.method(Question, 'distinct', async () => subjects);
  const result = await catalogue({ category: 'tech', examTrack: 'civil_eng' });
  assert.deepEqual(result, {
    success: true,
    civilEvent: getCivilEvent(subjects, result.civilEvent.serverNow),
    data: ['Fluid Mechanics', 'Concrete Technology', 'Structural Analysis'],
    groups: [
      { id: 'structures', name: 'Structures', subjects: ['Structural Analysis'] },
      { id: 'materials', name: 'Materials & Construction', subjects: ['Concrete Technology'] },
      { id: 'water', name: 'Water & Environment', subjects: ['Fluid Mechanics'] },
    ],
  });
  Question.distinct.mock.mockImplementation(async () => []);
  assert.deepEqual(await catalogue({ category: 'tech' }), { success: true, data: [], groups: [], civilEvent: null });
});

test('GS, aptitude and track-wide responses keep the original shape', async t => {
  t.mock.method(Question, 'distinct', async () => []);
  for (const [query, data] of [
    [{ category: 'gs', examTrack: 'civil_eng' }, ['Polity']],
    [{ category: 'aptitude_core' }, ['Quantitative Aptitude']],
    [{ examTrack: 'civil_eng' }, ['Surveying', 'Polity']],
  ]) {
    Question.distinct.mock.mockImplementation(async () => data);
    assert.deepEqual(await catalogue(query), { success: true, data });
  }
});
