import assert from 'node:assert/strict';
import { test } from 'node:test';
import { originalSubjectAction, resultMargin, resultScore, reviewItem, swingTitle } from '../src/utils/matchSummary.js';

test('only a player who switched subjects can start a new search for the original Civil subject', () => {
  const match = { subject: 'Surveying' };
  assert.equal(originalSubjectAction(match), null);
  assert.equal(originalSubjectAction({ ...match, originalSubject: match.subject }), null);
  assert.equal(originalSubjectAction({ ...match, originalSubject: ' ' }), null);
  for (const originalSubject of ['Fluid Mechanics', 'Water & Soil', 'Civil Engineering']) {
    const action = originalSubjectAction({ ...match, originalSubject });
    const url = new URL(action.path, 'https://example.test');
    assert.equal(url.pathname, '/dashboard');
    assert.deepEqual(Object.fromEntries(url.searchParams), { quickMatch: originalSubject, mode: 'tech' });
    assert.equal(action.label, originalSubject === 'Civil Engineering' ? 'Surveying · Extra set' : originalSubject);
  }
});

test('review keeps the original question, diagram and solution with mixed-case answer keys', () => {
  const question = {
    questionText: 'Find the current.',
    hasDiagram: true,
    diagramUrl: '/circuit.svg',
    options: { a: '0 A', b: '$3$ A' },
    correctOption: ' B ',
    userSelectedOption: { selectedOption: 'b' },
    opponentSelectedOption: 'a',
    explanation: 'Apply $I = V/R$.',
  };
  const item = reviewItem(question, 4);
  assert.equal(item.question, question);
  assert.equal(item.myHit, true);
  assert.equal(item.theirHit, false);
  assert.equal(item.answer, '$3$ A');
  assert.equal(item.theirs, 'A');
});

test('mistakes include timeouts and wrong picks without renumbering the game changer', () => {
  const questions = ['a', null, 'A', 'c'].map((pick, index) => ({
    correctOption: 'A', userSelectedOption: pick, isSwingQuestion: index === 3,
  }));
  const mistakes = questions.map(reviewItem).filter(row => !row.myHit);
  assert.deepEqual(mistakes.map(row => row.index), [1, 3]);
  assert.equal(mistakes[0].mine, '');
  assert.equal(mistakes[1].question.isSwingQuestion, true);
  assert.equal(mistakes[1].mine, 'C');
});

test('score reveal starts at the previous score, uses the full award and never invents missing points', () => {
  assert.equal(resultScore(534, 186, 0), 348);
  assert.equal(resultScore(534, 186, .5), 441);
  assert.equal(resultScore(534, 186, 1), 534);
  assert.equal(resultScore(534, 186, 2), 534);
  assert.equal(resultScore(534, 0, .6), 534);
  assert.equal(resultScore(534, undefined, .2), 534);
});

test('points, accuracy, speed and a draw use the server verdict, including a one-point margin', () => {
  const result = { winner: 'user', userStats: { score: 501, correctAnswers: 4 }, botStats: { score: 500, correctAnswers: 3 } };
  assert.equal(resultMargin(result), 'You won by 1 point');
  result.userStats.score = 500;
  assert.equal(resultMargin(result), 'You won the accuracy tiebreak');
  result.botStats.correctAnswers = 4;
  assert.equal(resultMargin({ ...result, winner: 'opponent' }), 'You lost the speed tiebreak');
  assert.equal(resultMargin({ ...result, winner: 'draw' }), 'You finished level');
});

test('only describe a lead change when the cumulative scores confirm it', () => {
  const result = {
    winner: 'user', userStats: { score: 534 }, botStats: { score: 524 },
    questionsReview: [[118, 114], [0, 115], [116, 124], [114, 0], [186, 171]]
      .map(([userPoints, opponentPoints]) => ({ userPoints, opponentPoints })),
  };
  assert.equal(swingTitle(result, 4), 'You took the lead on Q5');
  assert.equal(swingTitle(result, 3), 'Game changer · Q4');
  assert.equal(swingTitle({ ...result, botStats: { score: 534 } }, 4), 'Game changer · Q5');
  const reversed = result.questionsReview.map(q => ({ userPoints: q.opponentPoints, opponentPoints: q.userPoints }));
  assert.equal(swingTitle({ ...result, winner: 'opponent', questionsReview: reversed }, 4), 'You fell behind on Q5');
  delete result.questionsReview[1].opponentPoints;
  assert.equal(swingTitle(result, 4), 'Game changer · Q5');
});
