import { useState } from 'react';
import LatexRenderer from './LatexRenderer';
import './MatchReview.css';

function AnswerComparison({ item, opponentName }) {
  const { mine, theirs, myHit, theirHit, options } = item;
  if (myHit && theirHit) return 'Both correct';
  if (!mine && !theirs) return 'Both unanswered';
  if (!mine) return 'You didn’t answer';
  // Keep short answers readable at a glance. Long choices and equations
  // are displayed in full in the options below.
  const pick = myHit ? theirs : mine;
  const text = options.find(([key]) => key === pick)?.[1];
  const choice = text && text.length <= 20 && !/[$\\\n]/.test(text) ? text : `option ${pick}`;
  if (!myHit) return `You chose ${choice}`;
  return (
    <span className="flex min-w-0 gap-1">
      <span className="max-w-[12ch] truncate" title={opponentName}>{opponentName}</span>
      <span className="min-w-0">{theirs ? `chose ${choice}` : 'didn’t answer'}</span>
    </span>
  );
}

function Pick({ name, points }) {
  return (
    <span className="inline-flex min-w-0 max-w-full gap-1 text-xs font-bold">
      <span className="max-w-[15ch] truncate" title={name}>{name}</span>
      {Number.isFinite(points) && <span>+{points}</span>}
    </span>
  );
}

function Solution({ item, opponentName, explanation }) {
  const { question, options, correct, mine, theirs } = item;
  return (
    <div className="px-3 pb-4 sm:px-5">
      <div className="space-y-1.5">
        {options.map(([key, text]) => {
          const hit = key === correct;
          const picked = key === mine || key === theirs;
          return (
            <div key={key} className={`review-choice ${hit ? 'review-correct' : picked ? 'review-incorrect' : ''}`}>
              <span className="font-bold">{key}</span>
              <LatexRenderer className="min-w-0 flex-auto" text={text} />
              {hit && <span aria-label="Correct answer">✓</span>}
              {!hit && picked && <span aria-label="Incorrect answer">✕</span>}
              {key === mine && <Pick name="You" points={question.userPoints} />}
              {key === theirs && <Pick name={opponentName} points={question.opponentPoints} />}
            </div>
          );
        })}
        {(!mine || !theirs) && (
          <div className="review-choice">
            <span className="flex-auto">No answer</span>
            {!mine && <Pick name="You" points={question.userPoints} />}
            {!theirs && <Pick name={opponentName} points={question.opponentPoints} />}
          </div>
        )}
      </div>
      {explanation && (
        <section className="mt-3 rounded-xl bg-dh-black/65 px-3.5 py-3">
          <h4 className="mb-1 text-sm font-bold text-emerald-300">Solution &amp; Concept</h4>
          <LatexRenderer className="text-sm leading-relaxed text-slate-100 sm:text-base" text={explanation} />
        </section>
      )}
    </div>
  );
}

function ReviewQuestion({ item, opponentName, isSaved, onSaveQuestion, swingRef, hidden }) {
  const [saving, setSaving] = useState(false);
  const { question, index, myHit, theirHit, answer } = item;
  const supplied = question.explanation?.trim();
  const explanation = supplied === 'No explanation provided.' ? '' : supplied;
  const swing = question.isSwingQuestion;
  const number = index + 1;

  async function bookmark() {
    setSaving(true);
    try {
      await onSaveQuestion(question);
    } finally {
      setSaving(false);
    }
  }

  return (
    <li hidden={hidden} className={`review-row ${swing ? 'review-swing' : ''} ${myHit ? '' : 'review-missed'}`}>
      <details ref={swing ? swingRef : undefined} className="scroll-mt-4">
        <summary>
          <div className="flex items-start gap-2 pr-8">
            <span className={`mt-0.5 text-sm font-extrabold ${myHit ? 'text-slate-400' : 'text-rose-300'}`}>Q{number}</span>
            <div className="min-w-0 flex-1">
              {swing && <div className="mb-1 text-xs font-black uppercase tracking-wide text-amber-300">⚡ Game changer</div>}
              <LatexRenderer className="font-semibold text-white sm:text-lg" text={question.questionText} />
            </div>
          </div>
          {question.hasDiagram && question.diagramUrl && (
            <img src={question.diagramUrl} alt={`Diagram for question ${number}`}
              className="mx-auto mt-2 max-h-52 max-w-full rounded-xl bg-white object-contain p-1" />
          )}
          <div className="review-line">
            <div className="review-answer">
              <span aria-label="Correct answer">✓</span>
              <LatexRenderer className="min-w-0" text={answer} />
            </div>
            <div className={`review-picks min-w-0 ${myHit && theirHit ? 'text-slate-300' : 'text-rose-300'}`}>
              <AnswerComparison item={item} opponentName={opponentName} />
            </div>
            <span className="review-toggle">
              {explanation ? 'Solution' : 'Options'}
              <svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
                <path d="m3 6 5 5 5-5" />
              </svg>
            </span>
          </div>
        </summary>
        <Solution item={item} opponentName={opponentName} explanation={explanation} />
      </details>
      <button type="button" className="absolute right-1 top-1 grid size-11 place-items-center rounded-full text-2xl text-slate-400 hover:text-amber-300 disabled:text-amber-300"
        aria-label={isSaved ? `Question ${number} saved` : `Bookmark question ${number}`}
        disabled={isSaved || saving} onClick={bookmark}>
        {isSaved ? '★' : '☆'}
      </button>
    </li>
  );
}

export default function MatchReview({ items, mistakesOnly, setMistakesOnly, savedQuestions, ...props }) {
  const missed = items.filter(item => !item.myHit).length;
  return (
    <section id="match-review" aria-label="Match review">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-1">
        <h2 className="flex items-center gap-2 text-lg font-extrabold sm:text-xl">
          Questions
          <span className="rounded-lg bg-slate-700/70 px-2 py-0.5 text-xs text-slate-200" aria-live="polite">
            {mistakesOnly ? missed : items.length}
          </span>
        </h2>
        {missed > 0 && (
          <button type="button" aria-controls="review-list" aria-pressed={mistakesOnly} onClick={() => setMistakesOnly(!mistakesOnly)}
            className="flex min-h-11 items-center gap-1.5 text-sm font-semibold text-slate-300 hover:text-white aria-pressed:text-rose-300">
            <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" aria-hidden="true">
              <path d="M1 3h14M3.5 8h9M6 13h4" />
            </svg>
            {mistakesOnly ? 'Show all questions' : `My mistakes (${missed})`}
          </button>
        )}
      </div>
      <ol id="review-list" className="overflow-hidden rounded-2xl bg-[#172339]">
        {items.map(item => (
          <ReviewQuestion key={item.index} item={item} hidden={mistakesOnly && item.myHit}
            isSaved={savedQuestions.has(item.question.questionId || item.question.questionText)} {...props} />
        ))}
      </ol>
    </section>
  );
}
