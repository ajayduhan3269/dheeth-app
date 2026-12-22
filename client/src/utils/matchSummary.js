import { civilSubjectLabel } from '../config/examsConfig.js';

function optionLetter(value) {
  const option = typeof value === 'object' ? value?.selectedOption : value;
  return typeof option === 'string' ? option.trim().toUpperCase() : '';
}

export function originalSubjectAction({ originalSubject, subject }) {
  if (typeof originalSubject !== 'string' || !originalSubject.trim() || originalSubject === subject) return null;
  const params = new URLSearchParams({ quickMatch: originalSubject, mode: 'tech' });
  return {
    label: civilSubjectLabel(originalSubject),
    path: `/dashboard?${params}`,
  };
}

// Keep the original question numbers and the full question (including its solution)
// when switching between the complete review and mistakes.
export function reviewItem(question, index) {
  const correct = optionLetter(question.correctOption);
  const mine = optionLetter(question.userSelectedOption);
  const theirs = optionLetter(question.opponentSelectedOption);
  const options = Object.entries(question.options || {}).map(([key, text]) => [optionLetter(key), text]);
  return {
    question, index, correct, mine, theirs, options,
    answer: options.find(([letter]) => letter === correct)?.[1] ?? correct,
    myHit: Boolean(correct && correct === mine),
    theirHit: Boolean(correct && correct === theirs),
  };
}

export function resultMargin({ winner, userStats, botStats }) {
  if (winner === 'draw') return 'You finished level';
  const gap = Math.abs(userStats.score - botStats.score);
  const verb = winner === 'user' ? 'won' : 'lost';
  if (gap) return `You ${verb} by ${gap} ${gap === 1 ? 'point' : 'points'}`;
  const rule = userStats.correctAnswers !== botStats.correctAnswers ? 'accuracy' : 'speed';
  return `You ${verb} the ${rule} tiebreak`;
}

// Old servers flag a swing but omit round points. Never infer a lead change
// from correctness alone, or make up points by replaying the scoring formula.
export function swingTitle({ winner, questionsReview, userStats, botStats }, index) {
  const fallback = `Game changer · Q${index + 1}`;
  if (userStats.score === botStats.score) return fallback;
  let lead = 0;
  for (let i = 0; i <= index; i++) {
    const { userPoints, opponentPoints } = questionsReview[i];
    if (!Number.isFinite(userPoints) || !Number.isFinite(opponentPoints)) return fallback;
    const previous = lead;
    lead += userPoints - opponentPoints;
    if (i === index && i > 0) {
      if (winner === 'user' && previous <= 0 && lead > 0) return `You took the lead on Q${i + 1}`;
      if (winner === 'opponent' && previous >= 0 && lead < 0) return `You fell behind on Q${i + 1}`;
    }
  }
  return fallback;
}

export function resultScore(total, lastAward, progress) {
  if (!Number.isFinite(lastAward)) return total;
  const t = Math.max(0, Math.min(1, progress));
  return total - Math.round(Math.min(total, lastAward) * (1 - t * t * (3 - 2 * t)));
}
