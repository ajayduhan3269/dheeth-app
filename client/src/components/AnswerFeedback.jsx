import { useEffect, useRef, useState } from 'react';
import { scoreAtTime, scoreTrailPath, TRAIL_MS } from '../utils/answerFeedback';
import './AnswerFeedback.css';

export function ScoreGain({ total, award }) {
  const [display, setDisplay] = useState(() => (
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
      ? total : scoreAtTime(total, award.value, 0)
  ));

  useEffect(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      setDisplay(total);
      return;
    }
    let frame;
    const count = now => {
      const value = scoreAtTime(total, award.value, now - award.startedAt);
      setDisplay(value);
      if (value < total) frame = requestAnimationFrame(count);
    };
    frame = requestAnimationFrame(count);
    return () => cancelAnimationFrame(frame);
  }, [total, award]);

  return <><span aria-hidden="true">{display}</span><span className="sr-only">{total}</span></>;
}

export function ScoreTrail({ answerRef, scoreRef }) {
  const trail = useRef(null);
  useEffect(() => {
    const svg = trail.current;
    const tile = answerRef.current;
    const score = scoreRef.current;
    if (!tile || !score || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const path = scoreTrailPath(svg.getBoundingClientRect(), tile.getBoundingClientRect(), score.getBoundingClientRect());
    svg.querySelectorAll('path').forEach(layer => layer.setAttribute('d', path));
  }, [answerRef, scoreRef]);

  return (
    <svg className="answer-trail" aria-hidden="true" ref={trail} style={{ animationDuration: `${TRAIL_MS}ms` }}>
      <path pathLength="1" stroke="#00dd8b" strokeWidth="6" strokeDasharray=".145 1.5" />
      <path pathLength="1" stroke="#acffdd" strokeWidth="3.5" strokeDasharray=".09 1.5" />
      <path pathLength="1" stroke="white" strokeWidth="2" strokeDasharray=".032 1.5" />
    </svg>
  );
}

export function AnswerStatus({ index, total, verdict, award, timedOut }) {
  const details = award?.breakdown;
  const description = details && [
    details.base > 0 && `Base +${details.base}`,
    details.speed > 0 && `Speed +${details.speed}`,
    details.streak > 0 && `Streak +${details.streak}`,
    details.isFinalRound && 'Final round ×1.5',
  ].filter(Boolean).join(' · ');
  const label = verdict === 'correct' ? 'Correct' : 'Incorrect';
  const points = award?.value ? `+${award.value} pts` : '0 pts';
  return (
    <div className="answer-status" role="status" aria-atomic="true" data-verdict={timedOut ? 'wrong' : verdict}>
      {timedOut ? (
        <>Time’s up <strong>0 pts</strong></>
      ) : !verdict ? `Question ${index + 1} of ${total}` : description ? (
        <details>
          <summary>
            {label} <strong>{points}</strong>
            <span className="sr-only">Show points breakdown</span>
          </summary>
          <div>{description}</div>
        </details>
      ) : (
        <>{label} {(award || verdict === 'wrong') && <strong>{points}</strong>}</>
      )}
    </div>
  );
}
