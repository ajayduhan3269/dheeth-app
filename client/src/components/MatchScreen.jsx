import React, { useState, useEffect, useRef, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { socket } from '../socket';
import LatexRenderer from './LatexRenderer';
import MatchSummary from './MatchSummary';
import PowerUpDock from './PowerUpDock';
import FloatingEmoteMenu from './FloatingEmoteMenu';
import TripleStrike from './TripleStrike';
import MatchAnswers from './MatchAnswers';
import MatchTimer from './MatchTimer';
import MatchIntro from './MatchIntro';
import { AnswerStatus, ScoreGain, ScoreTrail } from './AnswerFeedback';
import { shouldCelebrateStreak } from '../utils/streakFeedback';
import { clockOffset, restoredTimeLeft, roundDuration } from '../utils/roundTimer';
import { introDeadline, rivalryWins } from '../utils/matchIntro';
import api, { getAvatarUrl } from '../api';
import { sounds } from '../utils/sound';
import { playReactionSound, getSoundTypeForEmoji } from '../utils/audioFx';

const getOptionLetter = value => typeof value === 'string' ? value.trim().toUpperCase() || null : null;

function getMatchState(payload, pId, oId) {
  const currentIndex = payload.currentQuestionIndex ?? 0;
  const player = payload.players?.[pId];
  const opponent = payload.players?.[oId];
  const roundReveal = payload.roundReveal?.questionIndex === currentIndex ? payload.roundReveal : null;
  const selectedOption = getOptionLetter(payload.myAnswer?.selectedOption ?? roundReveal?.answers?.[pId]);

  return {
    currentIndex,
    phase: payload.waitingForHost ? 'waiting_host' : payload.matchPhase || 'intro',
    questionEndsAt: payload.questionEndsAt || 0,
    playerScore: player?.score || 0,
    playerCorrectCount: player?.correctAnswers || 0,
    playerStreak: player?.currentStreak || 0,
    opponentScore: opponent?.score || 0,
    opponentCorrectCount: opponent?.correctAnswers || 0,
    opponentConnected: opponent?.connected ?? true,
    selectedOption,
    feedbackState: payload.myAnswer ? (payload.myAnswer.isCorrect ? 'correct' : 'wrong') : null,
    roundReveal,
  };
}

const MatchScreen = ({ matchPayload }) => {
  const navigate = useNavigate();
  const pId = matchPayload.player.id;
  const oId = matchPayload.opponent.id;
  const roomId = matchPayload.roomId;
  const initial = getMatchState(matchPayload, pId, oId);

  const [matchPhase, setMatchPhase] = useState(initial.phase);
  const [introEndsAt, setIntroEndsAt] = useState(() =>
    initial.phase === 'intro' ? introDeadline(matchPayload, Date.now()) : 0
  );
  const [standbySecondsLeft, setStandbySecondsLeft] = useState(150);
  const [secondsPerQ, setSecondsPerQ] = useState(() => roundDuration(matchPayload.secondsPerQ));
  const [lockedMs, setLockedMs] = useState(() => restoredTimeLeft(matchPayload));
  const [expiredDeadline, setExpiredDeadline] = useState(null);
  const [questionEndsAt, setQuestionEndsAt] = useState(initial.questionEndsAt);
  const clockOffsetMs = useRef(0);
  const [currentIndex, setCurrentIndex] = useState(initial.currentIndex);
  const currentRoundRef = useRef(initial.currentIndex);
  
  const [playerScore, setPlayerScore] = useState(initial.playerScore);
  const [playerCorrectCount, setPlayerCorrectCount] = useState(initial.playerCorrectCount);
  const [opponentScore, setOpponentScore] = useState(initial.opponentScore);
  const [opponentCorrectCount, setOpponentCorrectCount] = useState(initial.opponentCorrectCount);
  const [opponentConnected, setOpponentConnected] = useState(initial.opponentConnected);

  const [selectedOption, setSelectedOption] = useState(initial.selectedOption);
  const pendingAnswerRef = useRef(null);
  const handledRound = useRef(initial.selectedOption || initial.roundReveal ? initial.currentIndex : -1);
  const [answerError, setAnswerError] = useState(null);
  const [isMatchOver, setIsMatchOver] = useState(false);
  const [summaryData, setSummaryData] = useState(null);
  const [abandonedMessage, setAbandonedMessage] = useState('');
  const [activeReactions, setActiveReactions] = useState([]);
  const [mutedReactions, setMutedReactions] = useState(() => {
    try {
      return localStorage.getItem('dheeth_mute_reactions') === 'true';
    } catch {
      return false;
    }
  });
  const mutedReactionsRef = useRef(mutedReactions);
  const reactionTimersRef = useRef(new Set());
  const lastReactionTimeRef = useRef(0);
  const confirmedStreak = useRef(initial.playerStreak);
  const pendingPoints = useRef(null);
  const playerScoreRef = useRef(null);
  const selectedAnswerRef = useRef(null);
  const [feedbackState, setFeedbackState] = useState(initial.feedbackState);
  const [roundReveal, setRoundReveal] = useState(initial.roundReveal);
  const [scoreDiff, setScoreDiff] = useState(null);
  const [savedMatchQuestions, setSavedMatchQuestions] = useState(new Set());

  // EMP Disruptor (50-50) Power-Up States
  const [powerupSlot, setPowerupSlot] = useState(matchPayload.myPowerupSlot || null);
  const [isActivatingPowerup, setIsActivatingPowerup] = useState(false);
  const activatingPowerupRef = useRef(false);
  const [eliminatedOptions, setEliminatedOptions] = useState(() =>
    (matchPayload.myEliminatedOptions || []).map(x => x.toUpperCase())
  );

  useEffect(() => {
    const timers = reactionTimersRef.current;
    return () => {
      timers.forEach(clearTimeout);
      timers.clear();
    };
  }, []);

  const syncMatch = useCallback(() => {
    const sentAt = Date.now();
    socket.timeout(5000).emit('match:sync', (error, response) => {
      if (!error && matchPayload.sourceRoomId && (response?.error === 'No active match' || response?.error === 'Match not active')) {
        setAbandonedMessage('This rematch is no longer available.');
        return;
      }
      if (error || !response?.ok || response.matchId !== roomId) return;
      const updated = getMatchState(response, pId, oId);
      if (updated.currentIndex < currentRoundRef.current) return;
      clockOffsetMs.current = clockOffset(response.serverNow, sentAt, Date.now());
      if (updated.phase === 'intro' && response.introEndsAt) {
        const deadline = introDeadline(response, Date.now(), clockOffsetMs.current);
        // Ignore network jitter so a routine sync won't cut and replay the swoosh.
        setIntroEndsAt(previous => !previous || previous - deadline > 80 ? deadline : previous);
      }

      const newRound = updated.currentIndex > currentRoundRef.current;
      if (newRound) {
        setExpiredDeadline(null);
        setEliminatedOptions((response.myEliminatedOptions || []).map(x => x.toUpperCase()));
        activatingPowerupRef.current = false;
        setIsActivatingPowerup(false);
        pendingPoints.current = null;
        setScoreDiff(null);
      } else if (Array.isArray(response.myEliminatedOptions) && response.myEliminatedOptions.length > 0) {
        setEliminatedOptions(response.myEliminatedOptions.map(x => x.toUpperCase()));
      }
      const awaitingAnswer = pendingAnswerRef.current?.questionIndex === updated.currentIndex
        && updated.phase === 'active' && !updated.selectedOption;
      currentRoundRef.current = updated.currentIndex;
      if (!awaitingAnswer) {
        pendingAnswerRef.current = null;
        setSelectedOption(updated.selectedOption);
        setLockedMs(previous => {
          if (!updated.selectedOption) return null;
          return newRound ? restoredTimeLeft(response) : previous ?? restoredTimeLeft(response);
        });
      }
      setCurrentIndex(updated.currentIndex);
      setSecondsPerQ(previous => roundDuration(response.secondsPerQ, previous));
      setQuestionEndsAt(updated.questionEndsAt ? updated.questionEndsAt + clockOffsetMs.current : 0);
      setMatchPhase(updated.phase);
      if (updated.selectedOption || updated.roundReveal) handledRound.current = updated.currentIndex;
      setPlayerScore(updated.playerScore);
      setPlayerCorrectCount(updated.playerCorrectCount);
      confirmedStreak.current = updated.playerStreak;
      setOpponentScore(updated.opponentScore);
      setOpponentCorrectCount(updated.opponentCorrectCount);
      setOpponentConnected(updated.opponentConnected);
      setFeedbackState(updated.feedbackState);
      setRoundReveal(updated.roundReveal);
      setPowerupSlot(response.myPowerupSlot || null);
      if (updated.selectedOption || updated.roundReveal) setAnswerError(null);
    });
  }, [roomId, pId, oId, matchPayload.sourceRoomId]);

  useEffect(() => {
    if (matchPhase === 'waiting_host') {
      const timer = setInterval(() => {
        setStandbySecondsLeft((prev) => Math.max(0, prev - 1));
      }, 1000);
      return () => clearInterval(timer);
    }
  }, [matchPhase]);

  // Mobile browsers may need a gesture before the first countdown sound.
  useEffect(() => {
    const prepare = sounds.prepare;
    window.addEventListener('pointerup', prepare, { once: true });
    window.addEventListener('keydown', prepare, { once: true });
    return () => {
      window.removeEventListener('pointerup', prepare);
      window.removeEventListener('keydown', prepare);
    };
  }, []);

  useEffect(() => {
    function openRound(questionIndex) {
      if (questionIndex <= currentRoundRef.current) return;
      currentRoundRef.current = questionIndex;
      pendingAnswerRef.current = null;
      pendingPoints.current = null;
      setScoreDiff(null);
      setCurrentIndex(questionIndex);
      setSelectedOption(null);
      setLockedMs(null);
      setExpiredDeadline(null);
      setFeedbackState(null);
      setRoundReveal(null);
      setAnswerError(null);
      activatingPowerupRef.current = false;
      setIsActivatingPowerup(false);
      setEliminatedOptions([]);
    }

    function startTimer(data) {
      if (data.questionIndex < currentRoundRef.current || data.questionIndex === handledRound.current) return;
      openRound(data.questionIndex);
      setSecondsPerQ(previous => roundDuration(data.secondsPerQ, previous));
      setQuestionEndsAt(data.questionEndsAt ? data.questionEndsAt + clockOffsetMs.current : 0);
      setMatchPhase('active');
    }

    function updateScores(players) {
      const player = players?.[pId];
      const opponent = players?.[oId];
      if (player) {
        setPlayerScore(player.score);
        setPlayerCorrectCount(player.correctAnswers || 0);
        // The server sends the breakdown in answer_result, then the authoritative
        // streak in score_update. A timeout or reconnect only restores the count.
        const previous = confirmedStreak.current;
        confirmedStreak.current = player.currentStreak || 0;
        const points = pendingPoints.current;
        pendingPoints.current = null;
        if (points && previous !== player.currentStreak) {
          const strike = shouldCelebrateStreak(previous, player.currentStreak);
          const startedAt = performance.now();
          if (strike) sounds.tripleStrike();
          else sounds.answerCorrect();
          setScoreDiff({
            key: points.questionIndex,
            value: points.scoreGained ?? points.breakdown?.total ?? 0,
            breakdown: points.breakdown,
            streak: strike ? player.currentStreak : 0,
            startedAt,
          });
        }
      }
      if (opponent) {
        setOpponentScore(opponent.score);
        setOpponentCorrectCount(opponent.correctAnswers || 0);
      }
    }

    const handlers = {
      timer_sync: startTimer,
      'player:connection'(data) {
        if (data.userId === oId || data.userId === 'bot') setOpponentConnected(data.connected);
      },
      score_update(data) {
        if (data.questionIndex === currentRoundRef.current) updateScores(data.players);
      },
      answer_result(data) {
        if (data.questionIndex !== currentRoundRef.current || handledRound.current === data.questionIndex) return;
        handledRound.current = data.questionIndex;
        pendingAnswerRef.current = null;
        setSelectedOption(getOptionLetter(data.selectedOption));
        setAnswerError(null);
        setFeedbackState(data.isCorrect ? 'correct' : 'wrong');
        if (data.isCorrect) {
          pendingPoints.current = data;
        } else {
          sounds.answerWrong();
          setScoreDiff({ key: data.questionIndex, value: 0 });
        }
      },
      reveal_answers(data) {
        if (data.questionIndex !== currentRoundRef.current) return;
        handledRound.current = data.questionIndex;
        pendingAnswerRef.current = null;
        setAnswerError(null);
        setSelectedOption(getOptionLetter(data.answers?.[pId]));
        setRoundReveal(data);
        setMatchPhase('revealed');
        updateScores(data.players);
      },
      match_over(data) {
        setIsMatchOver(true);
        setSummaryData(data);
      },
      match_abandoned(data) {
        if (data.roomId === roomId) setAbandonedMessage(data.message || 'This match has ended.');
      },
      next_question(data) {
        if (data.questionIndex <= currentRoundRef.current) return;
        startTimer(data);
      },
      receive_reaction(data) {
        if (mutedReactionsRef.current || !data?.emoji) return;
        const id = Date.now() + Math.random();
        setActiveReactions(prev => [...prev.slice(-4), { emoji: data.emoji, id, isSelf: false }]);
        playReactionSound(getSoundTypeForEmoji(data.emoji));
        const timer = setTimeout(() => {
          reactionTimersRef.current.delete(timer);
          setActiveReactions(prev => prev.filter(r => r.id !== id));
        }, 2200);
        reactionTimersRef.current.add(timer);
      },
      'powerup:charge_update'(data) {
        setPowerupSlot(data.slot || null);
        if (!data.slot) {
          activatingPowerupRef.current = false;
          setIsActivatingPowerup(false);
        }
        if (data.slot) sounds.streak?.();
      },
      'powerup:effect_applied'(data) {
        if (data.questionIndex !== undefined && data.questionIndex !== currentRoundRef.current) return;
        if (data.type === 'EMP' && data.eliminatedOptionIds) {
          setEliminatedOptions(data.eliminatedOptionIds.map(x => x.toUpperCase()));
          sounds.capture?.();
        }
      },
      'duel:both_connected'(data) {
        if (data?.roomId && data.roomId !== roomId) return;
        const deadline = introDeadline(data || {}, Date.now(), clockOffsetMs.current);
        setIntroEndsAt(previous => previous || deadline);
        setSecondsPerQ(previous => roundDuration(data?.secondsPerQ, previous));
        setMatchPhase(previous => previous === 'waiting_host' ? 'intro' : previous);
      },
      'duel:host_timeout'(data) {
        alert(data?.message || 'Challenge standby expired.');
        navigate('/dashboard');
      },
    };

    const listeners = Object.entries(handlers);
    listeners.forEach(([event, handler]) => socket.on(event, handler));
    return () => listeners.forEach(([event, handler]) => socket.off(event, handler));
  }, [navigate, pId, oId, roomId]);

  useEffect(() => {
    if (isMatchOver || abandonedMessage) return;
    socket.on('connect', syncMatch);
    if (socket.connected) syncMatch();
    return () => socket.off('connect', syncMatch);
  }, [syncMatch, isMatchOver, abandonedMessage]);

  const handleAnswer = (option) => {
    const remainingMs = questionEndsAt - Date.now();
    if (selectedOption || pendingAnswerRef.current || matchPhase !== 'active' || remainingMs <= 0 || currentIndex !== currentRoundRef.current) return;
    if (!socket.connected) {
      setAnswerError('Connection lost. Try again when you’re connected.');
      return;
    }
    sounds.stopHeartbeat();
    sounds.answerTap();
    setLockedMs(remainingMs);
    const pendingAnswer = { roomId, selectedOption: option, questionIndex: currentIndex };
    pendingAnswerRef.current = pendingAnswer;
    setAnswerError(null);
    setSelectedOption(option);
    socket.timeout(5000).emit('submit_answer', pendingAnswer, (error, reply) => {
      if (pendingAnswerRef.current !== pendingAnswer) return;
      pendingAnswerRef.current = null;
      if (!error && reply?.ok) return;
      setSelectedOption(null);
      setLockedMs(null);
      setAnswerError(reply?.message || 'Could not confirm your answer. Try again.');
      syncMatch();
    });
  };

  const sendReaction = (emoji) => {
    const now = Date.now();
    if (now - lastReactionTimeRef.current < 1500) return; // 1.5s local cooldown
    lastReactionTimeRef.current = now;

    socket.emit('send_reaction', { roomId: matchPayload.roomId, emoji });
    const id = Date.now() + Math.random();
    setActiveReactions(prev => [...prev.slice(-4), { emoji, id, isSelf: true }]);
    playReactionSound(getSoundTypeForEmoji(emoji));
    const timer = setTimeout(() => {
      reactionTimersRef.current.delete(timer);
      setActiveReactions(prev => prev.filter(r => r.id !== id));
    }, 2200);
    reactionTimersRef.current.add(timer);
  };

  const toggleMuteReactions = () => {
    setMutedReactions(prev => {
      const next = !prev;
      mutedReactionsRef.current = next;
      try {
        localStorage.setItem('dheeth_mute_reactions', String(next));
      } catch {}
      return next;
    });
  };

  const handleActivatePowerup = (slot) => {
    if (!slot || isActivatingPowerup || activatingPowerupRef.current || matchPhase !== 'active' || currentIndex !== currentRoundRef.current) return;
    if (!socket.connected) {
      setAnswerError('Connection lost. Try again when you’re connected.');
      return;
    }
    activatingPowerupRef.current = true;
    setIsActivatingPowerup(true);
    setAnswerError(null);
    const reqRound = currentIndex;
    socket.timeout(5000).emit(
      'powerup:activate',
      { roomId: matchPayload.roomId, powerupInstanceId: slot.instanceId, questionIndex: reqRound },
      (error, ack) => {
        activatingPowerupRef.current = false;
        setIsActivatingPowerup(false);
        if (error || !ack?.ok) {
          setAnswerError(ack?.message || 'Could not activate 50-50. Try again.');
          syncMatch();
          return;
        }
        setPowerupSlot(null);
        if (reqRound === currentRoundRef.current && Array.isArray(ack.eliminatedOptionIds)) {
          setEliminatedOptions(ack.eliminatedOptionIds.map(x => x.toUpperCase()));
        }
      }
    );
  };

  const handleSaveMatchQuestion = async (q, solution = q) => {
    const key = q._id || q.questionId || q.questionText;
    if (!solution?.correctOption || savedMatchQuestions.has(key)) return;
    try {
      await api.post('/api/bookmarks', {
        questionId: q._id || q.questionId,
        questionText: q.questionText,
        options: q.options,
        correctOption: solution.correctOption,
        explanation: solution.explanation || '',
        subject: matchPayload.subject || ''
      });
      setSavedMatchQuestions(prev => {
        const s = new Set(prev);
        s.add(key);
        return s;
      });
    } catch (err) {
      console.error('Failed to save question:', err);
      if (isMatchOver) alert('Could not save the question. Please try again.');
    }
  };

  if (isMatchOver && summaryData) {
    return (
      <MatchSummary
        summaryData={summaryData}
        subject={matchPayload.subject}
        matchPayload={matchPayload}
        savedQuestions={savedMatchQuestions}
        onSaveQuestion={handleSaveMatchQuestion}
      />
    );
  }
  if (abandonedMessage) {
    return (
      <main className="min-h-screen flex flex-col items-center justify-center gap-5 px-5 text-center">
        <p role="status" className="font-heading text-lg font-bold text-dh-text">{abandonedMessage}</p>
        <button onClick={() => navigate('/dashboard', { replace: true })} className="rounded-xl bg-dh-accent px-5 py-3 font-heading font-bold text-black">
          Back to Dashboard
        </button>
      </main>
    );
  }

  const totalQuestions = matchPayload.questions?.length || 0;
  const wins = rivalryWins(matchPayload.rivalry, pId);
  const currentQ = matchPayload.questions?.[currentIndex];
  const showRound = Boolean(currentQ && (matchPhase === 'active' || matchPhase === 'revealed'));
  const correctOption = getOptionLetter(roundReveal?.correctOption);
  const opponentSelected = getOptionLetter(roundReveal?.answers?.[oId]);
  const timedOut = !selectedOption && (matchPhase === 'revealed' || expiredDeadline === questionEndsAt);
  const answerLocked = Boolean(selectedOption || matchPhase !== 'active' || !questionEndsAt || roundReveal || timedOut);
  const verdict = selectedOption && correctOption
    ? (selectedOption === correctOption ? 'correct' : 'wrong')
    : selectedOption && feedbackState;
  const strike = scoreDiff?.streak > 0;
  const showGain = scoreDiff?.value > 0 && !strike;
  const playerAvatar = getAvatarUrl(matchPayload.player.avatarSeed || matchPayload.player.username);
  const opponentAvatar = getAvatarUrl(matchPayload.opponent.avatarSeed || matchPayload.opponent.username);

  return (
    <div className="match-screen min-h-dvh bg-dh-bg flex flex-col">

      {/* Standby Waiting for Host (When friend accepted while host was offline) */}
      {matchPhase === 'waiting_host' && (
        <div className="flex-1 flex flex-col items-center justify-center p-6 text-center wrap-anywhere animate-fade-in w-full max-w-md mx-auto">
          <div className="w-20 h-20 rounded-full border-4 border-dh-accent border-t-transparent animate-spin mb-5 shadow-[0_0_30px_rgba(0,230,118,0.3)]" />
          <h2 className="text-2xl md:text-3xl font-heading font-black text-white mb-2">
            Waiting for {matchPayload.opponent?.username || 'Host'} to Enter...
          </h2>
          <p className="text-dh-text-muted text-sm max-w-sm mb-4">
            Push alert dispatched to <strong className="text-dh-accent">{matchPayload.opponent?.username || 'Host'}</strong>. The match starts instantly the moment they open it!
          </p>

          {/* Standby Countdown Ticker */}
          <div className="bg-slate-900/80 border border-slate-700/80 rounded-2xl py-2 px-4 mb-4 flex items-center justify-center gap-2">
            <span className="text-xs font-mono font-bold text-amber-400">
              ⏳ Standby Window: {Math.floor(standbySecondsLeft / 60)}m {String(standbySecondsLeft % 60).padStart(2, '0')}s remaining
            </span>
          </div>

          <div className="flex flex-col sm:flex-row items-center gap-3 w-full max-w-xs mb-3">
            {matchPayload.duelCode && (
              <button
                onClick={() => {
                  sounds.click?.();
                  const shareUrl = `${window.location.origin}/duel/${matchPayload.duelCode}`;
                  const msg = `⚔️ *Match Ready!* I accepted your 1v1 challenge in *${matchPayload.subject || 'Quiz'}*. Tap here to join now: ${shareUrl}`;
                  window.open(`https://api.whatsapp.com/send?text=${encodeURIComponent(msg)}`, '_blank');
                }}
                className="w-full py-3 rounded-xl bg-[#25D366] hover:bg-[#20bd5a] font-heading font-black text-white text-xs uppercase tracking-wider flex items-center justify-center gap-2 shadow-lg transition-all active:scale-95"
              >
                <span>💬</span> WhatsApp Ping
              </button>
            )}
            <button
              onClick={() => navigate('/dashboard')}
              className="w-full py-3 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 font-heading font-bold text-xs uppercase tracking-wider transition-all"
            >
              Cancel & Exit
            </button>
          </div>

          <div className="inline-flex items-center gap-2 px-4 py-1.5 rounded-full bg-dh-accent/10 border border-dh-accent/30 text-dh-accent text-[11px] font-heading font-bold animate-pulse shadow-md">
            <span className="w-2 h-2 rounded-full bg-dh-accent animate-ping" />
            <span>📱 Notification Dispatched • Standby Active</span>
          </div>
        </div>
      )}

      {matchPhase === 'intro' && (
        <MatchIntro
          match={matchPayload}
          wins={wins}
          deadline={introEndsAt}
          playerAvatar={playerAvatar}
          opponentAvatar={opponentAvatar}
          secondsPerQ={secondsPerQ}
        />
      )}

      {/* Active Match - QuizUp Style */}
      {showRound && (
        <div className="min-h-dvh w-full bg-dh-black flex flex-col font-sans text-white relative overflow-hidden">
          
          {/* Vertical Score Progress Bars (Left and Right edges) */}
          <div className="absolute left-0 top-0 bottom-0 w-2 md:w-3 bg-dh-surface z-0">
            <div 
              className={`absolute bottom-0 left-0 w-full bg-dh-accent transition-all duration-500 ease-out shadow-[0_0_15px_#00e676] ${showGain ? 'answer-progress' : ''}`}
              style={{ height: `${(playerCorrectCount / totalQuestions) * 100}%` }}
            ></div>
          </div>
          <div className="absolute right-0 top-0 bottom-0 w-2 md:w-3 bg-dh-surface z-0">
            <div 
              className="absolute bottom-0 right-0 w-full bg-dh-red transition-all duration-500 ease-out shadow-[0_0_15px_#ff4b4b]"
              style={{ height: `${(opponentCorrectCount / totalQuestions) * 100}%` }}
            ></div>
          </div>

          <div className="flex-1 flex flex-col items-center px-[var(--match-inset)] pt-4 pb-[max(1rem,env(safe-area-inset-bottom))] relative z-10 w-full max-w-4xl mx-auto">
            
            {/* =========================================
                TOP BAR (Scores & Timer)
                ========================================= */}
            <div className="relative z-30 w-full grid grid-cols-[1fr_auto_1fr] items-center gap-2 sm:gap-4 mb-2.5 md:mb-4">
              
              {/* Player Section (Left) */}
              <div className="min-w-0 flex items-center gap-2 sm:gap-3">
                <div className="relative shrink-0">
                  {/* Player Avatar Speech Bubble (Positioned below avatar to prevent top clipping) */}
                  {activeReactions.filter(r => r.isSelf).slice(-1).map(r => (
                    <div 
                      key={r.id}
                      className="absolute top-13 left-0 md:top-16 z-30 animate-bubble-self pointer-events-none flex items-center justify-center bg-slate-900/95 text-white px-2.5 py-1 rounded-2xl shadow-[0_8px_25px_rgba(0,0,0,0.6)] border-2 border-dh-accent font-black text-2xl filter drop-shadow-lg"
                    >
                      <span>{r.emoji}</span>
                      <div className="absolute -top-1.5 left-4 w-2.5 h-2.5 bg-slate-900 border-t-2 border-l-2 border-dh-accent rotate-45" />
                    </div>
                  ))}

                  <div 
                    className={`absolute -inset-1 rounded-full opacity-75 blur-[2px] transition-all ${
                      playerScore >= opponentScore && playerScore > 0 
                        ? 'bg-dh-accent animate-dh-pulse-ring' 
                        : 'bg-dh-accent/40'
                    }`}
                  />
                  <img 
                    src={playerAvatar}
                    alt="You"
                    className={`size-[var(--match-face)] rounded-full relative z-10 border-2 border-dh-accent bg-dh-card object-cover ${showGain ? 'answer-glow' : ''}`}
                  />
                  {playerScore >= opponentScore && playerScore > 0 && (
                    <span className="absolute -top-2 left-1/2 -translate-x-1/2 z-20 text-xs drop-shadow-[0_0_6px_#fbbf24]">
                      👑
                    </span>
                  )}
                </div>
                <div className="min-w-0 flex flex-col">
                  <span className="truncate font-bold text-sm md:text-base text-white" title={matchPayload.player.username}>
                    {matchPayload.player.username}
                  </span>
                  <span ref={playerScoreRef} className={`self-start font-mono font-black text-lg sm:text-xl md:text-2xl text-dh-accent tracking-wider tabular-nums ${showGain ? 'answer-gain' : ''}`}>
                    {showGain ? <ScoreGain key={scoreDiff.key} total={playerScore} award={scoreDiff} /> : playerScore}
                  </span>
                </div>
              </div>

              {/* Timer Section (Center) */}
              <MatchTimer
                key={currentIndex}
                deadline={questionEndsAt}
                duration={secondsPerQ}
                locked={Boolean(selectedOption)}
                lockedMs={lockedMs}
                revealed={matchPhase === 'revealed'}
                onExpire={setExpiredDeadline}
              />

              {/* Opponent Section (Right) */}
              <div className="min-w-0 flex items-center gap-2 sm:gap-3 justify-end">
                <div className="min-w-0 flex flex-col text-right">
                  <span className="truncate font-bold text-sm md:text-base text-white" title={matchPayload.opponent.username}>
                    {matchPayload.opponent.username}
                  </span>
                  <span className="font-mono font-black text-lg sm:text-xl md:text-2xl text-dh-red tracking-wider tabular-nums">
                    {opponentScore}
                  </span>
                </div>
                <div className="relative shrink-0">
                  {/* Opponent Avatar Speech Bubble (Positioned below avatar to prevent top clipping) */}
                  {activeReactions.filter(r => !r.isSelf).slice(-1).map(r => (
                    <div 
                      key={r.id}
                      className="absolute top-13 right-0 md:top-16 z-30 animate-bubble-opp pointer-events-none flex items-center justify-center bg-slate-900/95 text-white px-2.5 py-1 rounded-2xl shadow-[0_8px_25px_rgba(0,0,0,0.6)] border-2 border-dh-red font-black text-2xl filter drop-shadow-lg"
                    >
                      <span>{r.emoji}</span>
                      <div className="absolute -top-1.5 right-4 w-2.5 h-2.5 bg-slate-900 border-t-2 border-r-2 border-dh-red rotate-45" />
                    </div>
                  ))}

                  <div 
                    className={`absolute -inset-1 rounded-full opacity-75 blur-[2px] transition-all ${
                      opponentScore > playerScore 
                        ? 'bg-dh-red animate-dh-pulse-ring' 
                        : opponentConnected ? 'bg-dh-red/40' : 'bg-dh-text-muted/20'
                    }`}
                  />
                  <img 
                    src={opponentAvatar}
                    alt="Opponent"
                    className={`size-[var(--match-face)] rounded-full relative z-10 border-2 ${opponentConnected ? 'border-dh-red' : 'border-dh-text-muted opacity-50'} bg-dh-card object-cover`}
                  />
                  {opponentScore > playerScore && (
                    <span className="absolute -top-2 left-1/2 -translate-x-1/2 z-20 text-xs drop-shadow-[0_0_6px_#fbbf24]">
                      👑
                    </span>
                  )}
                </div>
              </div>
            </div>

            {showGain && <ScoreTrail key={scoreDiff.key} answerRef={selectedAnswerRef} scoreRef={playerScoreRef} />}
            {strike ? (
              <TripleStrike
                scoreRef={playerScoreRef}
                answerRef={selectedAnswerRef}
                streak={scoreDiff.streak}
                bonus={scoreDiff.breakdown?.streak}
                startedAt={scoreDiff.startedAt}
              />
            ) : (
              <AnswerStatus index={currentIndex} total={totalQuestions} verdict={verdict} award={scoreDiff} timedOut={timedOut} />
            )}
            {strike && (
              <div key={scoreDiff.key} className="pointer-events-none strike-points">
                <div className="flex flex-col items-center gap-1">
                  <span className="text-2xl font-black font-heading tracking-tight text-emerald-400 drop-shadow-[0_0_18px_rgba(0,230,118,0.75)]">
                    +{scoreDiff.value} pts
                  </span>
                  {scoreDiff.breakdown && (
                    <div className="flex flex-wrap justify-center gap-1.5 max-w-xs [&>span]:px-1.5">
                      <span className="rounded-full border border-sky-400/40 bg-sky-400/15 px-2.5 py-0.5 text-[10px] font-heading font-black text-sky-300 backdrop-blur-md shadow-sm">
                        🎯 +100 Base
                      </span>
                      {scoreDiff.breakdown.speed > 0 && (
                        <span className="rounded-full border border-amber-300/40 bg-amber-300/15 px-2.5 py-0.5 text-[10px] font-heading font-black text-amber-300 backdrop-blur-md shadow-sm">
                          ⚡ +{scoreDiff.breakdown.speed} Speed
                        </span>
                      )}
                      {scoreDiff.breakdown.streak > 0 && (
                        <span className="rounded-full border border-orange-400/40 bg-orange-400/15 px-2.5 py-0.5 text-[10px] font-heading font-black text-orange-400 backdrop-blur-md shadow-sm">
                          🔥 +{scoreDiff.breakdown.streak} Streak
                        </span>
                      )}
                      {scoreDiff.breakdown.isFinalRound && (
                        <span className="animate-dh-shimmer rounded-full border border-yellow-300/50 bg-gradient-to-r from-amber-400 via-yellow-300 to-amber-400 px-3 py-0.5 text-[10px] font-heading font-black text-slate-950 backdrop-blur-md shadow-[0_0_12px_rgba(251,191,36,0.6)]">
                          👑 1.5x CLUTCH
                        </span>
                      )}
                    </div>
                  )}
                </div>
              </div>
            )}

            {!opponentConnected && (
              <span role="status" className="mb-3 rounded-full border border-dh-red/40 bg-dh-red/20 px-2 py-0.5 text-xs font-bold text-dh-red">
                Opponent reconnecting…
              </span>
            )}

            {/* =========================================
                QUESTION & ARENA HERO (QuizUp Style)
                ========================================= */}
            {(() => {
              const qText = currentQ?.questionText || '';
              const hasTableOrLatexBlock = Boolean(
                qText.includes('\\begin{array}') ||
                qText.includes('\\begin{tabular}') ||
                qText.includes('\\begin{matrix}') ||
                qText.includes('$$') ||
                qText.length > 200
              );

              const len = qText.length;
              let typographyClass = 'text-2xl sm:text-3xl md:text-4xl';
              if (hasTableOrLatexBlock || len > 180) {
                typographyClass = 'text-base sm:text-lg md:text-xl font-bold';
              } else if (len > 80) {
                typographyClass = 'text-xl sm:text-2xl md:text-3xl font-extrabold';
              } else {
                typographyClass = 'text-xl min-[380px]:text-2xl sm:text-3xl md:text-4xl font-extrabold';
              }

              return (
                <>
                  {wins && (
                    <div className="flex items-center gap-2 px-4 py-1 rounded-full bg-dh-surface/90 border border-dh-border text-xs sm:text-sm font-heading font-bold text-dh-text-muted mb-3 shadow-sm">
                      <span className="text-dh-accent font-black tracking-wide">Round #{matchPayload.roundNumber || 1}</span>
                      <span className="text-dh-border">•</span>
                      <span>Rivalry: <strong className="text-dh-green font-black">{wins.mine}</strong> - <strong className="text-dh-red font-black">{wins.theirs}</strong></span>
                    </div>
                  )}

                  {/* Question Container - Full Arena Breadth */}
                  <div className="w-full flex flex-col items-center flex-1 justify-center mb-4 sm:mb-6 max-w-3xl md:max-w-4xl px-2">
                    <div className={`w-full font-heading text-white text-center leading-snug tracking-tight ${typographyClass} drop-shadow-md my-auto`}>
                      <LatexRenderer text={qText} />
                    </div>

                    {/* Bookmark button — appears after answer reveal */}
                    {roundReveal && correctOption && (
                      <button
                        onClick={() => handleSaveMatchQuestion(currentQ, roundReveal)}
                        disabled={savedMatchQuestions.has(currentQ._id || currentQ.questionId || currentQ.questionText)}
                        className={`mt-3 mb-1 px-5 py-1.5 rounded-full border-2 text-xs font-heading font-bold transition-all duration-200 shadow-sm ${
                          savedMatchQuestions.has(currentQ._id || currentQ.questionId || currentQ.questionText)
                            ? 'border-dh-accent text-dh-accent bg-dh-accent/15'
                            : 'border-white/30 text-white/80 hover:border-dh-accent hover:text-dh-accent bg-white/5 hover:bg-white/10'
                        }`}
                      >
                        {savedMatchQuestions.has(currentQ._id || currentQ.questionId || currentQ.questionText) ? '★ Saved to Notebook' : '☆ Save Question'}
                      </button>
                    )}
                    
                    {currentQ.hasDiagram && currentQ.diagramUrl && (
                      <div className="w-full max-w-md my-3 flex justify-center">
                        <img 
                          src={currentQ.diagramUrl} 
                          alt="Diagram" 
                          className="w-full rounded-2xl object-contain border border-white/20 bg-dh-surface/80 max-h-56 shadow-lg"
                        />
                      </div>
                    )}
                  </div>

                  {/* =========================================
                      OPTIONS GRID (QuizUp Tactile 2x2 Layout)
                      ========================================= */}
                  <MatchAnswers
                    key={currentIndex}
                    options={currentQ.options}
                    selected={selectedOption}
                    opponentSelected={opponentSelected}
                    verdict={verdict}
                    revealedAnswer={correctOption}
                    eliminated={eliminatedOptions}
                    locked={answerLocked}
                    playerAvatar={playerAvatar}
                    opponentAvatar={opponentAvatar}
                    selectedRef={selectedAnswerRef}
                    onAnswer={handleAnswer}
                    live={Boolean(scoreDiff)}
                  />
                  {answerError && <p role="status" className="mb-2 text-sm font-semibold text-dh-red">{answerError}</p>}
                </>
              );
            })()}
            
            {/* The picker can take its own row without covering answers or the power-up. */}
            <div className="grid w-full grid-cols-[1fr_auto] items-center gap-x-3 gap-y-3 sm:gap-x-4">
              <PowerUpDock
                powerupSlot={powerupSlot}
                onActivate={handleActivatePowerup}
                disabled={answerLocked}
                isActivating={isActivatingPowerup}
              />
              <FloatingEmoteMenu
                onSendReaction={sendReaction}
                mutedOpponent={mutedReactions}
                onToggleMute={toggleMuteReactions}
                disabled={isMatchOver}
              />
            </div>
          </div>
        </div>
      )}

      {/* Floating Reaction Stream Particles */}
      <div className="fixed inset-0 pointer-events-none z-50 overflow-hidden">
        {activeReactions.map(r => (
          <div 
            key={r.id} 
            className="absolute text-3xl sm:text-4xl animate-particle-stream select-none drop-shadow-[0_4px_14px_rgba(0,0,0,0.6)]"
            style={{ 
              left: r.isSelf ? 'calc(80% + 15px)' : 'calc(20% - 15px)', 
              bottom: '15%',
              '--rot': r.isSelf ? '12deg' : '-12deg'
            }}
          >
            {r.emoji}
          </div>
        ))}
      </div>
    </div>
  );
};

export default MatchScreen;
