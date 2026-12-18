import LatexRenderer from './LatexRenderer';
import { optionState } from '../utils/answerFeedback';
import './AnswerFeedback.css';

function AnswerMark({ correct }) {
  return (
    <svg viewBox="0 0 24 24" className="answer-mark" role="img" aria-label={correct ? 'Correct' : 'Incorrect'}>
      <path d={correct ? 'M5.7 12.3l4 4.1 8.7-9' : 'M7.3 7.3l9.4 9.4M16.7 7.3l-9.4 9.4'}
        pathLength="1" fill="none" stroke="currentColor" strokeWidth="2.65"
        strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function press(event) {
  const tile = event.currentTarget;
  const box = tile.getBoundingClientRect();
  // Keyboard activation has no pointer coordinates.
  const x = event.detail ? (event.clientX - box.left) / box.width : 0.5;
  const y = event.detail ? (event.clientY - box.top) / box.height : 0.5;
  tile.style.setProperty('--tap-x', `${x * 100}%`);
  tile.style.setProperty('--tap-y', `${y * 100}%`);
  if (!window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    tile.animate?.([{ translate: '0 0' }, { translate: '0 3px' }, { translate: '0 0' }], 128);
  }
}

export default function MatchAnswers({
  options, selected, opponentSelected, verdict, revealedAnswer, eliminated, locked,
  playerAvatar, opponentAvatar, selectedRef, onAnswer, live,
}) {
  return (
    <div className="relative w-full max-w-3xl md:max-w-4xl grid grid-cols-1 sm:grid-cols-2 gap-2 min-[380px]:gap-3 sm:gap-4 md:gap-4.5 pb-3">
      {Object.entries(options || {}).map(([key, value]) => {
        const option = key.toUpperCase();
        const mine = option === selected;
        const theirs = revealedAnswer && option === opponentSelected;
        const state = optionState(option, selected, verdict, revealedAnswer, eliminated.includes(option));
        return (
          <button
            key={key}
            type="button"
            ref={mine ? selectedRef : null}
            onClick={event => { press(event); onAnswer(option); }}
            disabled={locked || state === 'eliminated'}
            data-state={state}
            data-hit={mine && live ? state : undefined}
            className="match-answer min-h-14 min-[380px]:min-h-16 sm:min-h-[72px] md:min-h-[82px] rounded-2xl font-heading text-base sm:text-lg md:text-xl font-bold shadow-md select-none"
          >
            {(state === 'correct' || state === 'wrong') && <AnswerMark correct={state === 'correct'} />}
            <span className="relative min-w-0 w-full leading-snug wrap-anywhere">
              <LatexRenderer text={value} />
            </span>
            {(mine || theirs) && (
              <span className="answer-avatars">
                {mine && <img src={playerAvatar} alt="You" className="bg-dh-accent" />}
                {theirs && <img src={opponentAvatar} alt="Opponent" className="bg-dh-red" />}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}
