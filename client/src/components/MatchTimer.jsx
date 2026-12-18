import { useLayoutEffect, useRef, useState } from 'react';
import { countdownFrame } from '../utils/roundTimer';
import { sounds } from '../utils/sound';
import './MatchTimer.css';

function readHeartbeat() {
  try {
    return localStorage.getItem('dheeth_heartbeat') !== 'false';
  } catch {
    return true;
  }
}

export default function MatchTimer({ deadline, duration, locked, lockedMs, revealed, onExpire }) {
  const arc = useRef(null);
  const tip = useRef(null);
  const lastBeat = useRef(null);
  const [heartbeat, setHeartbeat] = useState(readHeartbeat);
  const [{ seconds, phase }, setDisplay] = useState(() =>
    countdownFrame({ deadline, duration, locked, lockedMs, revealed }, Date.now())
  );

  function toggleHeartbeat() {
    if (heartbeat) sounds.stopHeartbeat();
    else sounds.prepare();
    setHeartbeat(!heartbeat);
    try {
      localStorage.setItem('dheeth_heartbeat', String(!heartbeat));
    } catch {
      // Keep the in-memory setting when browser storage is unavailable.
    }
  }

  useLayoutEffect(() => {
    const clock = { deadline, duration, locked, lockedMs, revealed };
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
    const running = deadline && !locked && !revealed;
    let frame, timeout, beat, previous;

    function stop() {
      cancelAnimationFrame(frame);
      clearTimeout(timeout);
      clearTimeout(beat);
      sounds.stopHeartbeat();
    }

    function update() {
      const next = countdownFrame(clock, Date.now(), reduced.matches);
      // Only the two SVG attributes move between whole seconds.
      arc.current.setAttribute('stroke-dasharray', `${100 * next.portion} 100`);
      tip.current.setAttribute('transform', `rotate(${360 * next.portion} 50 50)`);
      if (next.seconds !== previous) {
        previous = next.seconds;
        setDisplay(next);
        if (running && !document.hidden && next.phase === 'urgent' && lastBeat.current !== next.seconds) {
          beat = setTimeout(() => {
            lastBeat.current = next.seconds;
            if (heartbeat) sounds.heartbeat(next.seconds);
          }, 0);
        }
      }
      if (!running) return;
      if (!next.seconds) {
        sounds.stopHeartbeat();
        onExpire(deadline);
        return;
      }
      if (document.hidden) return;
      if (reduced.matches) timeout = setTimeout(update, next.nextTickMs);
      else frame = requestAnimationFrame(update);
    }

    function refresh() {
      stop();
      update();
    }

    update();
    document.addEventListener('visibilitychange', refresh);
    reduced.addEventListener('change', refresh);
    return () => {
      stop();
      document.removeEventListener('visibilitychange', refresh);
      reduced.removeEventListener('change', refresh);
    };
  }, [deadline, duration, locked, lockedMs, revealed, heartbeat, onExpire]);

  const time = seconds == null ? '' : `${seconds} ${seconds === 1 ? 'second' : 'seconds'} remaining`;
  return (
    <div className="match-timer" data-phase={phase}>
      <div role="timer" aria-label={locked ? `Answer locked. ${time}` : time}>
        <svg className="timer-dial" viewBox="0 0 100 100" aria-hidden="true">
          <circle cx="50" cy="50" r="42" fill="#0e1a2d" stroke="#27364b" strokeWidth="5.5" />
          <circle cx="50" cy="50" r="34" fill="none" stroke="#647d99" opacity=".59" strokeWidth="3"
            strokeDasharray=".15 .85" pathLength="20" transform="rotate(-91.35 50 50)" />
          <circle ref={arc} className="timer-arc" cx="50" cy="50" r="42" fill="none" stroke="currentColor"
            strokeWidth="5.5" strokeLinecap="round" pathLength="100" transform="rotate(-90 50 50)" />
          <circle ref={tip} className="timer-tip" cx="50" cy="8" r="4.1" fill="white" stroke="currentColor" strokeWidth="2" />
        </svg>
        <div key={phase === 'urgent' ? seconds : phase} aria-hidden="true">
          <div className="timer-echo" />
          <div className="timer-value" data-double={seconds <= 2}>
            <strong>{seconds}</strong>
            {locked ? (
              <svg viewBox="0 0 16 18" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round">
                <rect x="2" y="8" width="12" height="8" rx="2" />
                <path d="M4.5 8V5a3.5 3.5 0 1 1 7 0v3" />
              </svg>
            ) : <small>s</small>}
          </div>
        </div>
      </div>
      <span role="status" className="sr-only">{!locked && seconds === 5 && '5 seconds remaining'}</span>
      <button type="button" className="timer-heart" aria-label="Countdown heartbeat" aria-pressed={heartbeat}
        title={heartbeat ? 'Mute countdown heartbeat' : 'Enable countdown heartbeat'} onClick={toggleHeartbeat}>
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M20 5a5.5 5.5 0 0 0-8 1 5.5 5.5 0 0 0-8 0c-4 5 1 10 8 15 7-5 12-11 8-16Z" />
          <path d={heartbeat ? 'M2 12h5l2-3 3 7 2-4h8' : 'M3 2l18 20'} />
        </svg>
      </button>
    </div>
  );
}
