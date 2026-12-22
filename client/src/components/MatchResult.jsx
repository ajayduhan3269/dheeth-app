import { useEffect, useState } from 'react';
import { getAvatarUrl } from '../api';
import { resultMargin, resultScore } from '../utils/matchSummary';
import { sounds } from '../utils/sound';
import Confetti from './Confetti';
import './MatchResult.css';

const titles = { user: 'Victory!', opponent: 'Defeat', draw: 'Draw' };

function Crown() {
  return (
    <svg className="result-crown" viewBox="0 0 54 38" aria-hidden="true">
      <defs>
        <linearGradient id="result-gold" x1="0" x2=".15" y1="0" y2="1">
          <stop stopColor="#fffcd8" /><stop offset=".56" stopColor="#ffdf5b" /><stop offset="1" stopColor="#ff920d" />
        </linearGradient>
      </defs>
      <path d="M3 10 16 19 27 3 38 19 51 10 45 30H9Z" fill="url(#result-gold)" stroke="#ffdd77" strokeLinejoin="round" strokeWidth="1.4" />
      <path d="M8 15 17 23 27 8 18 28H12ZM46 16 41 27 37 24Z" fill="#fff7bd" opacity=".8" />
      <path d="M27 15 32 22 27 28 22 22Z" fill="#b25b07" />
      <rect x="9" y="32" rx="2" width="36" height="4" fill="url(#result-gold)" />
      <g fill="#fff1a0"><circle cx="3" cy="10" r="3" /><circle cx="51" cy="10" r="3" /><circle cx="27" cy="3" r="3" /></g>
    </svg>
  );
}

function Contestant({ player, away, won, stats, total, score }) {
  const name = player?.username || (away ? 'Opponent' : 'You');
  const [loaded, setLoaded] = useState(false);
  return (
    <div className={away ? 'result-player result-away' : 'result-player'}>
      <div className="result-portrait">
        {!loaded && <span aria-hidden="true">{name.slice(0, 1).toUpperCase()}</span>}
        <img src={getAvatarUrl(player?.avatarSeed || name)} alt="" onLoad={() => setLoaded(true)} className={loaded ? '' : 'opacity-0'} />
        {won && <Crown />}
      </div>
      <div className="mt-3.5 truncate px-2 text-lg font-bold" title={name}>{name}</div>
      <div className="result-score" aria-hidden="true">{score}</div>
      <span className="sr-only">{stats.score} points</span>
      <p className="text-sm font-semibold text-slate-300">{stats.correctAnswers}/{total} correct</p>
    </div>
  );
}

export default function MatchResult({ summary, match, subject }) {
  const { winner, userStats, botStats, rivalry, questionsReview = [] } = summary;
  const last = questionsReview.at(-1);
  const [duration] = useState(() => (
    window.matchMedia('(prefers-reduced-motion: reduce)').matches || document.hidden ||
    !Number.isFinite(last?.userPoints) || !Number.isFinite(last?.opponentPoints) ||
    (!last.userPoints && !last.opponentPoints) ? 0 : 850
  ));
  const [progress, setProgress] = useState(duration ? 0 : 1);
  const revealed = progress === 1;
  const round = summary.roundNumber || match.roundNumber || 1;

  useEffect(() => {
    if (document.hidden) {
      setProgress(1);
      return;
    }
    const stop = sounds.matchResult(winner, duration);
    const start = performance.now();
    let frame;
    function tick(now) {
      const t = Math.min(1, Math.max(0, now - start) / duration);
      setProgress(t);
      if (t < 1) frame = requestAnimationFrame(tick);
    }
    function onVisibility() {
      if (document.hidden) {
        stop();
        cancelAnimationFrame(frame);
        setProgress(1);
      }
    }
    if (duration) frame = requestAnimationFrame(tick);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      cancelAnimationFrame(frame);
      stop();
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [winner, duration]);

  return (
    <header className="match-result" data-outcome={revealed ? winner : 'counting'}>
      {revealed && winner === 'user' && (
        <div className="pointer-events-none absolute inset-0 -z-1 [contain:paint] motion-reduce:hidden">
          <Confetti count={32} />
        </div>
      )}
      <div className="result-subject">
        <span className="min-w-0 wrap-anywhere">{subject || 'Quiz'}</span>
        <span className="shrink-0">· Round {round}</span>
      </div>
      <div className="result-heading" aria-live="polite" aria-atomic="true">
        <h1>{revealed ? titles[winner] : 'Final scores'}</h1>
        <p>{revealed ? resultMargin(summary) : `Question ${questionsReview.length} · 1.5× points`}</p>
      </div>
      <div className="result-duel">
        <Contestant player={match.player} stats={userStats} total={questionsReview.length}
          won={revealed && winner === 'user'} score={resultScore(userStats.score, last?.userPoints, progress)} />
        <div className="result-vs" aria-hidden="true">VS</div>
        <Contestant player={match.opponent} stats={botStats} total={questionsReview.length} away
          won={revealed && winner === 'opponent'} score={resultScore(botStats.score, last?.opponentPoints, progress)} />
      </div>
      <div className="result-stats">
        <span className={userStats.eloChange < 0 ? 'text-rose-300' : 'text-emerald-300'}>
          {userStats.eloChange > 0 ? '+' : ''}{userStats.eloChange || 0} ELO
        </span>
        <span className="text-sky-300">+{userStats.xpGained || 0} XP</span>
        {userStats.civilBonus?.daily > 0 &&
          <span className="text-amber-300">Daily Civil +{userStats.civilBonus.daily} coins</span>}
        {userStats.civilBonus?.hour > 0 &&
          <span className="text-amber-300">Battle Hour +{userStats.civilBonus.hour} coins</span>}
        {rivalry && (
          <span title="Session wins reset on return to the dashboard">
            Series <b className="text-emerald-300">{rivalry.myWins}</b> – <b className="text-rose-300">{rivalry.opponentWins}</b>
          </span>
        )}
        {userStats.isPerfectRecall && <span className="text-amber-300">★ Perfect recall · 100%</span>}
      </div>
    </header>
  );
}
