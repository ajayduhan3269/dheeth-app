import { useLayoutEffect, useState } from 'react';
import { COUNTDOWN_MS, IMPACT_MS, INTRO_MS, introCue } from '../utils/matchIntro';
import { sounds } from '../utils/sound';
import './MatchIntro.css';

// The server opens question one. These local cues never enable answers or
// hold the question back if the server advances before the animation finishes.
function useIntroClock(deadline) {
  const [mountedAt] = useState(Date.now);
  const [cue, setCue] = useState(() => introCue(mountedAt + INTRO_MS - deadline));

  useLayoutEffect(() => {
    let timer, frame, playing = false;
    const elapsed = () => Math.max(0, Date.now() + INTRO_MS - deadline);

    function update() {
      const ms = elapsed();
      setCue(introCue(ms));
      const next = COUNTDOWN_MS.find(mark => mark > ms);
      if (next) timer = setTimeout(update, next - ms);
    }

    function play() {
      if (!playing && !document.hidden) playing = sounds.matchIntro(elapsed());
    }

    function resume() {
      clearTimeout(timer);
      cancelAnimationFrame(frame);
      if (document.hidden) {
        playing = false;
        sounds.stopMatchIntro();
        return;
      }
      update();
      frame = requestAnimationFrame(play);
    }

    // On a direct link the browser may only unlock audio after a gesture.
    function retry() {
      if (playing) return;
      sounds.prepare();
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(play);
    }
    resume();
    window.addEventListener('pointerup', retry);
    window.addEventListener('keydown', retry);
    document.addEventListener('visibilitychange', resume);
    return () => {
      clearTimeout(timer);
      cancelAnimationFrame(frame);
      sounds.stopMatchIntro();
      window.removeEventListener('pointerup', retry);
      window.removeEventListener('keydown', retry);
      document.removeEventListener('visibilitychange', resume);
    };
  }, [deadline]);

  return { cue, offset: Math.min(0, deadline - INTRO_MS - mountedAt) };
}

function IntroPlayer({ side, name, avatar, wins }) {
  const [loaded, setLoaded] = useState(false);
  return (
    <div className={`intro-player intro-${side}`}>
      <div className="intro-portrait">
        {!loaded && <span aria-hidden="true">{name.slice(0, 1).toUpperCase()}</span>}
        <img src={avatar} alt="" onLoad={() => setLoaded(true)} style={{ opacity: loaded ? 1 : 0 }} />
      </div>
      <div className="intro-identity">
        <div className="truncate" title={name}>{name}</div>
        {wins != null && <small>{wins} {wins === 1 ? 'win' : 'wins'}</small>}
      </div>
    </div>
  );
}

function Versus() {
  return (
    <svg className="intro-vs" viewBox="0 0 124 122" aria-hidden="true">
      <defs>
        <linearGradient id="vs-gold" x1="0" y1="0" x2=".25" y2="1">
          <stop stopColor="#fff1a8" /><stop offset=".46" stopColor="#ffbe29" /><stop offset="1" stopColor="#ff8520" />
        </linearGradient>
        <linearGradient id="vs-steel" x1="0" y1="0" x2="0" y2="1">
          <stop stopColor="#fff" /><stop offset=".54" stopColor="#fff" /><stop offset=".55" stopColor="#d2dfee" /><stop offset="1" stopColor="#a9bed8" />
        </linearGradient>
      </defs>
      <path d="M92 2 63 51 83 48 31 120 56 67 38 70Z" fill="url(#vs-gold)" />
      <g transform="skewX(-12) translate(14 1)">
        <path fill="#090e1b" stroke="#090e1b" strokeWidth="6" strokeLinejoin="round"
          d="M6 39H23L31 69 39 39H57L39 87H20ZM108 44 100 55Q88 47 78 51 72 56 89 58 107 61 105 74 102 91 79 90 61 89 53 81L62 70Q74 80 86 77 94 73 78 70 57 67 59 53 61 37 85 37 100 37 108 44" />
        <path fill="url(#vs-steel)"
          d="M6 36H23L31 66 39 36H57L39 84H20ZM108 41 100 52Q88 44 78 48 72 53 89 55 107 58 105 71 102 88 79 87 61 86 53 78L62 67Q74 77 86 74 94 70 78 67 57 64 59 50 61 34 85 34 100 34 108 41" />
      </g>
    </svg>
  );
}

const sparks = Array.from({ length: 38 }, (_, i) => (
  <i key={i} style={{
    rotate: `${i * 137.508 + 26}deg`,
    width: `${3 + i * 5 % 14}px`,
    '--travel': `${20 + i * 27 % 26}cqi`,
    '--life': `${350 + i * 41 % 255}ms`,
  }} />
));

export default function MatchIntro({ match, wins, deadline, playerAvatar, opponentAvatar, secondsPerQ }) {
  const { cue, offset } = useIntroClock(deadline);
  const { player, opponent, subject, roundNumber, isDuel, isBotMatch } = match;
  const rematch = match.sourceRoomId || roundNumber > 1;
  const mode = isBotMatch ? 'Bot match' : isDuel ? 'Friend duel' : 'Quick match';
  const total = match.questions?.length || 0;
  const style = {
    '--offset': `${offset}ms`,
    '--impact': `${offset + IMPACT_MS}ms`,
    '--go': `${offset + COUNTDOWN_MS[3]}ms`,
  };

  return (
    <section className="match-intro" style={style} aria-label={`${player.username} versus ${opponent.username}`}>
      <div className="intro-stage">
        <div className="intro-scene">
          <div className="intro-side intro-home" />
          <div className="intro-side intro-away" />
          <div className="intro-divider" />
          <div className="intro-heading">
            <div className="intro-mode">
              <svg width="17" height="17" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                <path d="M2 2l5 1 11 12 2-2 2 2-2.3 2.3 2.8 3-2.2 2.2-3-2.8L15 22l-2-2 2-2L3 7zm20 0-1 5-6.2 5.6-3-3L17 3zM8.2 13 11 16l-2 2 2 2-2 2-2.4-2.3-3 2.8-2.1-2.2 2.8-3L2 15l2-2 2 2z" />
              </svg>
              {rematch ? `${isBotMatch ? 'Bot rematch' : 'Rematch'} · Round ${roundNumber || 2}` : mode}
            </div>
            <h1>{subject || 'General knowledge'}</h1>
          </div>
          <div className="intro-trails intro-home" />
          <div className="intro-trails intro-away" />
          <Versus />
          <div className="intro-flash" />
          <div className="intro-sparks" aria-hidden="true">{sparks}</div>
          <div className="intro-count" key={cue} data-cue={cue}>{cue}</div>
          <div className="intro-meta">{total} {total === 1 ? 'question' : 'questions'} <i /> {secondsPerQ}s each</div>
        </div>
      </div>
      <div className="intro-players max-w-4xl">
        <IntroPlayer side="home" avatar={playerAvatar} name={player.username || 'You'} wins={wins?.mine} />
        <IntroPlayer side="away" avatar={opponentAvatar} name={opponent.username || 'Opponent'} wins={wins?.theirs} />
      </div>
      <div className="intro-wait">Connecting…</div>
    </section>
  );
}
