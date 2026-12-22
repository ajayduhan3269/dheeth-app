import { useRef, useState } from 'react';
import useRematch from '../hooks/useRematch';
import api, { getAvatarUrl } from '../api';
import { originalSubjectAction, reviewItem, swingTitle } from '../utils/matchSummary';
import { civilSubjectLabel } from '../config/examsConfig';
import MatchResult from './MatchResult';
import MatchReview from './MatchReview';

function MatchInsight({ summary, swing, opponentName, onOpen }) {
  const { userStats, botStats, winner } = summary;
  const gap = Math.abs(userStats.score - botStats.score);
  if (swing) {
    const { userPoints, opponentPoints } = swing.question;
    return (
      <button type="button" onClick={onOpen} aria-controls="match-review"
        className="result-insight mb-4 flex w-full items-center gap-3 rounded-2xl bg-[#19253b] px-4 py-3 text-left transition-colors hover:bg-slate-700">
        <svg width="25" height="32" viewBox="0 0 32 36" className="shrink-0 text-amber-300" aria-hidden="true">
          <path d="M17 2H30L19 15H28L5 35 12 20H3Z" fill="currentColor" />
        </svg>
        <span className="min-w-0 flex-1">
          <strong className="block text-base leading-snug text-white">{swingTitle(summary, swing.index)}</strong>
          <span className="mt-1 flex items-center gap-1 text-sm text-slate-300">
            {Number.isFinite(userPoints) && Number.isFinite(opponentPoints) ? (
              <>
                <span className="shrink-0">You +{userPoints} <span className="mx-1">·</span></span>
                <span className="truncate" title={opponentName}>{opponentName}</span>
                <span>+{opponentPoints}</span>
              </>
            ) : 'Review this question'}
          </span>
        </span>
        <svg width="18" height="18" viewBox="0 0 16 16" className="shrink-0 text-slate-300" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
          <path d="m3 6 5 5 5-5" />
        </svg>
      </button>
    );
  }

  // Speed, streaks and the final multiplier can all separate equally accurate players.
  if (gap === 0) return null;
  const equalHits = userStats.correctAnswers === botStats.correctAnswers;
  const close = winner === 'user' ? gap <= 30 : gap <= 40;
  const insight = equalHits ? `Both got ${userStats.correctAnswers} right. Bonus points made the difference.`
    : close ? (winner === 'user' ? 'Clutch victory! Can you defend your lead?' : 'Close finish! Try a rematch to even the score.')
    : winner === 'user' ? 'Dominant win! Ready for another round?' : 'Review your missed questions below.';
  return <p className="result-insight mb-3 text-center text-sm text-slate-300">{insight}</p>;
}

function MatchActions({ rematch, summary, subject, matchPayload, opponentName }) {
  const [friendStatus, setFriendStatus] = useState('none');
  const [message, setMessage] = useState('');
  const { userStats, questionsReview = [] } = summary;
  const isDecider = summary.rivalry?.isDecider;
  const original = originalSubjectAction(matchPayload);
  const waiting = rematch.phase === 'waiting';
  const closed = rematch.phase === 'closed';
  const requested = rematch.opponentRequested && rematch.phase === 'idle';
  const opponent = <span className="inline-block max-w-[12ch] truncate align-bottom sm:max-w-[24ch]" title={opponentName}>{opponentName}</span>;

  async function share() {
    setMessage('');
    const text = `⚔️ DHEETH Battle: I scored ${userStats.score} pts (${userStats.correctAnswers}/${questionsReview.length} correct) in ${subject}! Can you beat my score? 🚀`;
    try {
      if (navigator.share) await navigator.share({ title: 'Dheeth 1v1 Battle Result', text });
      else {
        await navigator.clipboard.writeText(text);
        setMessage('Battle result copied to clipboard.');
      }
    } catch (error) {
      if (error.name !== 'AbortError') setMessage('Could not share the battle report. Please try again.');
    }
  }

  async function addFriend() {
    setFriendStatus('sending');
    setMessage('');
    try {
      await api.post('/api/friends/request', { username: opponentName });
      setFriendStatus('sent');
    } catch (error) {
      setFriendStatus('none');
      setMessage(error.response?.data?.message || 'Failed to send request.');
    }
  }

  return (
    <div className="mb-3 text-center">
      {isDecider && <p className="mb-2 text-sm font-bold text-amber-300">Series tied · Next match is the decider</p>}
      {requested && <p role="status" className="mb-2 text-sm font-bold text-emerald-300">{opponent} wants a rematch!</p>}
      <button type="button" onClick={rematch.request} disabled={rematch.phase !== 'idle'}
        className={`w-full rounded-2xl px-2 py-3.5 text-lg font-extrabold transition-transform enabled:active:translate-y-0.5 ${waiting || closed
          ? 'bg-slate-700 text-slate-200 shadow-[0_4px_0_#192a43]'
          : isDecider ? 'bg-linear-to-b from-amber-200 to-amber-400 text-slate-950 shadow-[0_4px_0_#ba7710]'
          : 'bg-linear-to-b from-[#3df3ae] to-[#08df8b] text-[#06281f] shadow-[0_4px_0_#07865e]'}`}>
        {closed ? 'Rematch unavailable' : waiting ? <>Waiting for {opponent}…</> : (
          <>
            <svg className="mr-2 inline-block align-[-4px]" viewBox="0 0 24 24" width="21" height="21" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round">
              <path d="m16 2 4 4-4 4M20 6H9a6 6 0 0 0-6 6m5 10-4-4 4-4m-4 4h11a6 6 0 0 0 6-6" />
            </svg>
            {requested ? 'Accept rematch' : isDecider ? 'Play decider' : 'Rematch'}
          </>
        )}
        {rematch.acceptedCount > 0 && <span className="ml-2 inline-block rounded-full bg-slate-950/15 px-2 py-0.5 text-xs">{rematch.acceptedCount}/2 Ready</span>}
      </button>
      {waiting && <button type="button" onClick={rematch.cancel} className="mt-2 block min-h-11 w-full text-sm font-bold text-rose-300">Cancel rematch</button>}
      {rematch.message && <p role="status" className="mt-3 text-sm text-slate-300">{rematch.message}</p>}
      {original && (
        <button type="button" onClick={() => rematch.leaveFor(original.path)}
          className="mt-3 min-h-11 w-full wrap-anywhere rounded-xl border border-emerald-400/40 px-3 py-2 text-sm font-bold text-emerald-300 hover:bg-emerald-400/10">
          Play {original.label}
        </button>
      )}

      <div className="mt-2 flex flex-wrap items-center justify-evenly gap-x-1 text-sm font-semibold text-slate-300 [&>button]:min-h-11 [&>button]:px-2 [&>button]:hover:text-white">
        <button type="button" onClick={() => rematch.leaveFor('/dashboard')}>Dashboard</button>
        <button type="button" onClick={share} aria-label="Share battle report">Share</button>
        {matchPayload.opponent?.username && !matchPayload.isBotMatch && matchPayload.opponent.id !== 'bot' && (
          <button type="button" onClick={addFriend} disabled={friendStatus !== 'none'} aria-label={`Add ${opponentName} as friend`} className="text-emerald-300">
            {friendStatus === 'sent' ? '✓ Request sent' : friendStatus === 'sending' ? 'Sending…' : '+ Add friend'}
          </button>
        )}
      </div>
      {message && <p role="status" className="wrap-anywhere text-sm text-slate-300">{message}</p>}
    </div>
  );
}

export default function MatchSummary({ summaryData, subject, matchPayload, savedQuestions = new Set(), onSaveQuestion }) {
  const rematch = useRematch(matchPayload);
  const displaySubject = civilSubjectLabel(subject);
  const [mistakesOnly, setMistakesOnly] = useState(false);
  const swingRef = useRef(null);
  const opponentName = matchPayload.opponent?.username || 'Opponent';

  if (rematch.phase === 'accepted') {
     const playerName = matchPayload?.player?.username || 'You';
     const playerAvatar = getAvatarUrl(matchPayload?.player?.avatarSeed || playerName);
     const opponentAvatar = getAvatarUrl(matchPayload?.opponent?.avatarSeed || opponentName);
     return (
       <div className="fixed inset-0 z-50 bg-dh-bg flex flex-col items-center justify-center overflow-hidden">
         {/* Ambient corner glows */}
         <div className="absolute -top-24 -left-24 w-80 h-80 rounded-full bg-dh-accent/10 blur-3xl" />
         <div className="absolute -bottom-24 -right-24 w-80 h-80 rounded-full bg-dh-red/10 blur-3xl" />

         <span className="inline-block text-[10px] font-heading font-black uppercase tracking-[0.3em] text-dh-accent mb-6 px-3 py-1 rounded-full bg-dh-accent/10 border border-dh-accent/20">
           Rematch Accepted
         </span>

         {/* Avatars facing off */}
         <div className="grid w-full max-w-sm grid-cols-[1fr_auto_1fr] items-center gap-3 px-4 mb-8">
           <div className="min-w-0 flex flex-col items-center">
             <div className="w-20 h-20 rounded-full p-1 bg-gradient-to-tr from-dh-accent to-dh-yellow shadow-lg shadow-dh-accent/20">
               <img src={playerAvatar} alt={playerName} className="w-full h-full rounded-full object-cover bg-dh-card" />
             </div>
             <p className="max-w-full truncate text-dh-text font-heading font-bold text-sm mt-3" title={playerName}>{playerName}</p>
           </div>
           <div className="text-2xl font-heading font-black text-dh-yellow animate-pulse">VS</div>
           <div className="min-w-0 flex flex-col items-center">
             <div className="w-20 h-20 rounded-full p-1 bg-gradient-to-tr from-dh-red to-orange-500 shadow-lg shadow-dh-red/20">
               <img src={opponentAvatar} alt={opponentName} className="w-full h-full rounded-full object-cover bg-dh-card" />
             </div>
             <p className="max-w-full truncate text-dh-text font-heading font-bold text-sm mt-3" title={opponentName}>{opponentName}</p>
           </div>
         </div>

         <h1 className="text-3xl md:text-4xl font-heading font-black text-white uppercase tracking-widest text-center animate-dh-pop">
           Rematch <span className="text-dh-accent">On!</span>
         </h1>
         <p className="text-dh-text-muted text-sm mt-2 mb-8">
           {summaryData?.roundNumber ? `Round ${summaryData.roundNumber + 1}. Settle the score. ⚔️` : 'Round two. Settle the score. ⚔️'}
         </p>

         {/* Arena loading bar */}
         <div className="w-56 h-1.5 rounded-full bg-dh-card overflow-hidden">
           <div className="h-full rounded-full bg-gradient-to-r from-dh-accent to-dh-yellow animate-arena-fill" />
         </div>
         <p className="text-dh-accent font-heading font-black text-[11px] uppercase tracking-[0.3em] mt-3">
           Entering the arena…
         </p>
       </div>
     );
  }

  const items = (summaryData.questionsReview || []).map(reviewItem);
  const swing = items.find(item => item.question.isSwingQuestion);

  function openSwing() {
    if (mistakesOnly && swing.myHit) setMistakesOnly(false);
    // Wait for the filter to clear before focusing a previously hidden row.
    requestAnimationFrame(() => {
      const row = swingRef.current;
      if (!row) return;
      row.open = true;
      row.querySelector('summary')?.focus({ preventScroll: true });
      const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      row.scrollIntoView({ block: 'start', behavior: reduced ? 'instant' : 'smooth' });
    });
  }

  return (
    <main className="min-h-dvh bg-dh-black text-dh-text">
      <MatchResult summary={summaryData} match={matchPayload} subject={displaySubject} />
      <div className="result-body mx-auto max-w-2xl px-4 pb-[calc(2rem+env(safe-area-inset-bottom))]">
        <MatchInsight summary={summaryData} swing={swing} opponentName={opponentName} onOpen={openSwing} />
        <MatchActions rematch={rematch} summary={summaryData} subject={displaySubject} matchPayload={matchPayload} opponentName={opponentName} />
        <MatchReview items={items} opponentName={opponentName} savedQuestions={savedQuestions} onSaveQuestion={onSaveQuestion}
          mistakesOnly={mistakesOnly} setMistakesOnly={setMistakesOnly} swingRef={swingRef} />
      </div>
    </main>
  );
}
