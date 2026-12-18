import { useEffect, useRef } from 'react';
import { animateStrike } from '../utils/tripleStrike';
import './TripleStrike.css';

export default function TripleStrike({ answerRef, scoreRef, streak, bonus, startedAt }) {
  const canvas = useRef(null);

  useEffect(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    if (!canvas.current || !answerRef.current || !scoreRef.current) return;
    return animateStrike(canvas.current, answerRef.current, scoreRef.current, startedAt);
  }, [answerRef, scoreRef, startedAt]);

  return (
    <>
      <canvas ref={canvas} aria-hidden="true" className="strike-arcs" />
      <div className="strike-banner" role="status">
        <div className="strike-medal">
          <svg viewBox="0 0 32 43" aria-hidden="true">
            <path d="M17 2H31L19 16H30L4 42L12 23H1Z" fill="#ffb511" />
            <path d="M17 2H29L15 17H25L8 35L15 21H4Z" fill="#fff6b7" />
          </svg>
          {streak} in a row
          {bonus > 0 && <span>+{bonus}<span className="sr-only"> bonus points</span></span>}
        </div>
      </div>
    </>
  );
}
