import React, { useState, useEffect, useRef, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { socket } from '../socket';
import LatexRenderer from './LatexRenderer';
import MatchSummary from './MatchSummary';
import PowerUpDock from './PowerUpDock';
import FloatingEmoteMenu from './FloatingEmoteMenu';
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
  const [standbySecondsLeft, setStandbySecondsLeft] = useState(150);
  const [secondsPerQ, setSecondsPerQ] = useState(Number(matchPayload.secondsPerQ) || 20);
  const [timeLeft, setTimeLeft] = useState(initial.phase === 'revealed' ? 0 : Number(matchPayload.secondsPerQ) || 20);
  const [questionEndsAt, setQuestionEndsAt] = useState(initial.questionEndsAt);
  const [currentIndex, setCurrentIndex] = useState(initial.currentIndex);
  const currentRoundRef = useRef(initial.currentIndex);
  
  const [playerScore, setPlayerScore] = useState(initial.playerScore);
  const [playerCorrectCount, setPlayerCorrectCount] = useState(initial.playerCorrectCount);
  const [opponentScore, setOpponentScore] = useState(initial.opponentScore);
  const [opponentCorrectCount, setOpponentCorrectCount] = useState(initial.opponentCorrectCount);
  const [opponentConnected, setOpponentConnected] = useState(initial.opponentConnected);

  const [selectedOption, setSelectedOption] = useState(initial.selectedOption);
  const pendingAnswerRef = useRef(null);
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
  const lastReactionTimeRef = useRef(0);
  const [playerStreak, setPlayerStreak] = useState(initial.playerStreak);
  const [feedbackState, setFeedbackState] = useState(initial.feedbackState);
  const [roundReveal, setRoundReveal] = useState(initial.roundReveal);
  const [showLightning, setShowLightning] = useState(false);
  const [vibrate, setVibrate] = useState(false);
  const [scoreDiff, setScoreDiff] = useState(null);
  const [savedMatchQuestions, setSavedMatchQuestions] = useState(new Set());

  // EMP Disruptor Power-Up States
  const [powerupSlot, setPowerupSlot] = useState(matchPayload.myPowerupSlot || null);
  const [isActivatingPowerup, setIsActivatingPowerup] = useState(false);
  const [eliminatedOptions, setEliminatedOptions] = useState([]);

  const syncMatch = useCallback(() => {
    socket.timeout(5000).emit('match:sync', (error, response) => {
      if (!error && matchPayload.sourceRoomId && (response?.error === 'No active match' || response?.error === 'Match not active')) {
        setAbandonedMessage('This rematch is no longer available.');
        return;
      }
      if (error || !response?.ok || response.matchId !== roomId) return;
      const updated = getMatchState(response, pId, oId);
      if (updated.currentIndex < currentRoundRef.current) return;

      if (updated.currentIndex > currentRoundRef.current) {
        setEliminatedOptions([]);
      }
      const awaitingAnswer = pendingAnswerRef.current?.questionIndex === updated.currentIndex
        && updated.phase === 'active' && !updated.selectedOption;
      currentRoundRef.current = updated.currentIndex;
      if (!awaitingAnswer) {
        pendingAnswerRef.current = null;
        setSelectedOption(updated.selectedOption);
      }
      setCurrentIndex(updated.currentIndex);
      setQuestionEndsAt(updated.questionEndsAt);
      setMatchPhase(updated.phase);
      if (response.secondsPerQ) setSecondsPerQ(Number(response.secondsPerQ));
      if (updated.phase === 'revealed') setTimeLeft(0);
      setPlayerScore(updated.playerScore);
      setPlayerCorrectCount(updated.playerCorrectCount);
      setPlayerStreak(updated.playerStreak);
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

  // Local timer based on absolute end time
  useEffect(() => {
    if (matchPhase !== 'active' || !questionEndsAt) return;
    
    const tick = () => {
      const now = Date.now();
      const remaining = Math.max(0, Math.ceil((questionEndsAt - now) / 1000));
      setTimeLeft(prev => {
        if (prev > 5 && remaining <= 5 && remaining > 0) sounds.tick();
        return remaining;
      });
    };
    
    tick(); // initial
    const interval = setInterval(tick, 1000);
    return () => clearInterval(interval);
  }, [questionEndsAt, matchPhase]);

  useEffect(() => {
    function openRound(questionIndex) {
      if (questionIndex <= currentRoundRef.current) return;
      currentRoundRef.current = questionIndex;
      pendingAnswerRef.current = null;
      setCurrentIndex(questionIndex);
      setSelectedOption(null);
      setFeedbackState(null);
      setRoundReveal(null);
      setAnswerError(null);
      setEliminatedOptions([]);
    }

    function updateScores(players) {
      const player = players?.[pId];
      const opponent = players?.[oId];
      if (player) {
        setPlayerScore(player.score);
        setPlayerCorrectCount(player.correctAnswers || 0);
      }
      if (opponent) {
        setOpponentScore(opponent.score);
        setOpponentCorrectCount(opponent.correctAnswers || 0);
      }
    }

    const handlers = {
      timer_sync(data) {
        if (data.questionIndex < currentRoundRef.current) return;
        openRound(data.questionIndex);
        if (data.secondsPerQ) setSecondsPerQ(Number(data.secondsPerQ));
        setQuestionEndsAt(data.questionEndsAt);
        setMatchPhase('active');
      },
      'player:connection'(data) {
        if (data.userId === oId || data.userId === 'bot') setOpponentConnected(data.connected);
      },
      score_update(data) {
        if (data.questionIndex === currentRoundRef.current) updateScores(data.players);
      },
      answer_result(data) {
        if (data.questionIndex !== currentRoundRef.current) return;
        pendingAnswerRef.current = null;
        setSelectedOption(getOptionLetter(data.selectedOption));
        setAnswerError(null);
        setFeedbackState(data.isCorrect ? 'correct' : 'wrong');
        setPlayerStreak(prev => (data.isCorrect ? prev + 1 : 0));
        if (data.isCorrect) {
          sounds.correct();
          const key = Date.now();
          const value = data.scoreGained || data.breakdown?.total || 100;
          setScoreDiff({ value, breakdown: data.breakdown, key });
          setTimeout(() => setScoreDiff(prev => (prev?.key === key ? null : prev)), 2200);
        } else {
          sounds.wrong();
          setVibrate(true);
          setTimeout(() => setVibrate(false), 500);
        }
      },
      reveal_answers(data) {
        if (data.questionIndex !== currentRoundRef.current) return;
        pendingAnswerRef.current = null;
        setAnswerError(null);
        setSelectedOption(getOptionLetter(data.answers?.[pId]));
        setRoundReveal(data);
        setMatchPhase('revealed');
        setTimeLeft(0);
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
        openRound(data.questionIndex);
        setQuestionEndsAt(0);
      },
      receive_reaction(data) {
        if (mutedReactions || !data?.emoji) return;
        const id = Date.now() + Math.random();
        setActiveReactions(prev => [...prev.slice(-4), { emoji: data.emoji, id, isSelf: false }]);
        playReactionSound(getSoundTypeForEmoji(data.emoji));
        setTimeout(() => setActiveReactions(prev => prev.filter(r => r.id !== id)), 2200);
      },
      'powerup:charge_update'(data) {
        setPowerupSlot(data.slot || null);
        if (data.slot) sounds.streak?.();
      },
      'powerup:effect_applied'(data) {
        if (data.type === 'EMP' && data.eliminatedOptionIds) {
          setEliminatedOptions(data.eliminatedOptionIds.map(x => x.toUpperCase()));
          sounds.capture?.();
        }
      },
      'duel:both_connected'() {
        sounds.success?.();
        setMatchPhase('intro');
      },
      'duel:host_timeout'(data) {
        alert(data?.message || 'Challenge standby expired.');
        navigate('/dashboard');
      },
    };

    const listeners = Object.entries(handlers);
    listeners.forEach(([event, handler]) => socket.on(event, handler));
    return () => listeners.forEach(([event, handler]) => socket.off(event, handler));
  }, [mutedReactions, navigate, pId, oId, roomId]);

  useEffect(() => {
    syncMatch();
  }, [syncMatch]);

  useEffect(() => {
    // Lightning strike on every 3-answer streak (3, 6, 9...)
    if (playerStreak >= 3 && playerStreak % 3 === 0) {
      setShowLightning(true);
      sounds.streak();
      const t = setTimeout(() => setShowLightning(false), 1500);
      return () => clearTimeout(t);
    }
  }, [playerStreak]);

  const handleAnswer = (option) => {
    if (selectedOption || pendingAnswerRef.current || matchPhase !== 'active' || !questionEndsAt || currentIndex !== currentRoundRef.current) return;
    if (!socket.connected) {
      setAnswerError('Connection lost. Try again when you’re connected.');
      return;
    }
    const pendingAnswer = { roomId, selectedOption: option, questionIndex: currentIndex };
    pendingAnswerRef.current = pendingAnswer;
    setAnswerError(null);
    setSelectedOption(option);
    socket.timeout(5000).emit('submit_answer', pendingAnswer, (error, reply) => {
      if (pendingAnswerRef.current !== pendingAnswer) return;
      pendingAnswerRef.current = null;
      if (!error && reply?.ok) return;
      setSelectedOption(null);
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
    setTimeout(() => setActiveReactions(prev => prev.filter(r => r.id !== id)), 2200);
  };

  const toggleMuteReactions = () => {
    setMutedReactions(prev => {
      const next = !prev;
      try {
        localStorage.setItem('dheeth_mute_reactions', String(next));
      } catch {}
      return next;
    });
  };

  const handleActivatePowerup = (slot) => {
    if (!slot || isActivatingPowerup) return;
    setIsActivatingPowerup(true);
    socket.emit('powerup:activate', { roomId: matchPayload.roomId, powerupInstanceId: slot.instanceId }, (ack) => {
      setIsActivatingPowerup(false);
      if (ack?.ok) {
        setPowerupSlot(null);
      }
    });
  };

  const handleSaveMatchQuestion = async (q) => {
    const key = q._id || q.questionId || q.questionText;
    if (!roundReveal?.correctOption || savedMatchQuestions.has(key)) return;
    try {
      await api.post('/api/bookmarks', {
        questionId: q._id || q.questionId,
        questionText: q.questionText,
        options: q.options,
        correctOption: roundReveal.correctOption,
        explanation: roundReveal.explanation || '',
        subject: matchPayload.subject || ''
      });
      setSavedMatchQuestions(prev => {
        const s = new Set(prev);
        s.add(key);
        return s;
      });
    } catch (err) {
      console.error('Failed to save question:', err);
    }
  };

  if (isMatchOver && summaryData) {
    return <MatchSummary summaryData={summaryData} subject={matchPayload.subject} matchPayload={matchPayload} />;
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
  const currentQ = matchPayload.questions?.[currentIndex];
  const showRound = Boolean(currentQ && (matchPhase === 'active' || matchPhase === 'revealed'));
  const correctOption = getOptionLetter(roundReveal?.correctOption);
  const opponentSelected = getOptionLetter(roundReveal?.answers?.[oId]);
  const answerLocked = Boolean(selectedOption || matchPhase !== 'active' || !questionEndsAt || roundReveal);
  const timerPercent = (timeLeft / (secondsPerQ || 20)) * 100;
  const playerAvatar = getAvatarUrl(matchPayload.player.avatarSeed || matchPayload.player.username);
  const opponentAvatar = getAvatarUrl(matchPayload.opponent.avatarSeed || matchPayload.opponent.username);

  return (
    <div className={`min-h-screen bg-dh-bg flex flex-col ${vibrate ? 'animate-vibration' : ''}`}>

      {/* Streak Lightning Overlay */}
      {showLightning && (
        <div className="fixed inset-0 z-50 pointer-events-none">
          {/* Screen flash */}
          <div className="absolute inset-0 bg-white animate-screen-flash" />
          <div className="absolute top-1/4 left-1/2 -translate-x-1/2 text-7xl animate-lightning-strike drop-shadow-[0_0_25px_#ffc800]">⚡</div>
          <div className="absolute top-1/3 left-1/4 text-5xl animate-lightning-strike drop-shadow-[0_0_20px_#ffc800]" style={{ animationDelay: '0.1s' }}>⚡</div>
          <div className="absolute top-1/3 right-1/4 text-5xl animate-lightning-strike drop-shadow-[0_0_20px_#ffc800]" style={{ animationDelay: '0.2s' }}>⚡</div>
          {/* Streak callout */}
          <div className="absolute top-[45%] left-1/2 -translate-x-1/2 animate-pop-in text-center">
            <span className="block text-4xl md:text-5xl font-heading font-black text-dh-yellow uppercase tracking-widest drop-shadow-[0_0_20px_#ffc800]">
              {playerStreak} Streak!
            </span>
            <span className="block text-sm font-heading font-bold text-white/80 uppercase tracking-[0.3em] mt-1">
              On Fire 🔥
            </span>
          </div>
        </div>
      )}

      {/* Standby Waiting for Host (When friend accepted while host was offline) */}
      {matchPhase === 'waiting_host' && (
        <div className="flex-1 flex flex-col items-center justify-center p-6 text-center animate-fade-in max-w-md mx-auto">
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

      {/* Intro Animation */}
      {matchPhase === 'intro' && (
        <div className="flex-1 flex flex-col items-center justify-center p-4">
          <div className="animate-match-found text-center max-w-sm w-full">
            {matchPayload.isDuel && (
              <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-dh-accent/15 border border-dh-accent/40 text-dh-accent font-heading font-black text-xs uppercase tracking-widest mb-4">
                <span>⚔️</span> Friend Duel • Round {matchPayload.roundNumber || 1}
              </div>
            )}
            <div className="flex items-center justify-center gap-6 mb-6">
              <div className="flex flex-col items-center">
                <img src={playerAvatar} alt="You" className="w-20 h-20 rounded-full border-3 border-dh-accent shadow-lg shadow-dh-accent/40 bg-dh-card" />
                <p className="text-dh-text font-heading font-bold text-sm mt-2">{matchPayload.player.username}</p>
                {matchPayload.rivalry && (
                  <span className="text-[10px] font-heading font-black text-dh-accent bg-dh-accent/10 px-2 py-0.5 rounded-full mt-1">
                    {matchPayload.rivalry.scoreHost} Wins
                  </span>
                )}
              </div>
              <div className="text-3xl font-heading font-black text-dh-secondary animate-pulse">VS</div>
              <div className="flex flex-col items-center">
                <img src={opponentAvatar} alt="Opponent" className="w-20 h-20 rounded-full border-3 border-dh-red shadow-lg shadow-dh-red/40 bg-dh-card" />
                <p className="text-dh-text font-heading font-bold text-sm mt-2">{matchPayload.opponent.username}</p>
                {matchPayload.rivalry && (
                  <span className="text-[10px] font-heading font-black text-dh-red bg-dh-red/10 px-2 py-0.5 rounded-full mt-1">
                    {matchPayload.rivalry.scoreGuest} Wins
                  </span>
                )}
              </div>
            </div>
            <div className="text-dh-accent text-lg font-heading font-bold animate-pulse">
              {matchPayload.isDuel ? '⚔️ DUEL COMMENCING!' : matchPayload.isBotMatch ? 'BOT MATCH FOUND!' : 'MATCH FOUND!'}
            </div>
          </div>
        </div>
      )}

      {/* Active Match - QuizUp Style */}
      {showRound && (
        <div className="min-h-screen w-full bg-dh-black flex flex-col font-sans text-white relative overflow-hidden">
          
          {/* Vertical Score Progress Bars (Left and Right edges) */}
          <div className="absolute left-0 top-0 bottom-0 w-2 md:w-3 bg-dh-surface z-0">
            <div 
              className="absolute bottom-0 left-0 w-full bg-dh-accent transition-all duration-500 ease-out shadow-[0_0_15px_#00e676]"
              style={{ height: `${(playerCorrectCount / totalQuestions) * 100}%` }}
            ></div>
          </div>
          <div className="absolute right-0 top-0 bottom-0 w-2 md:w-3 bg-dh-surface z-0">
            <div 
              className="absolute bottom-0 right-0 w-full bg-dh-red transition-all duration-500 ease-out shadow-[0_0_15px_#ff4b4b]"
              style={{ height: `${(opponentCorrectCount / totalQuestions) * 100}%` }}
            ></div>
          </div>

          <div className="flex-1 flex flex-col items-center px-4 md:px-8 py-4 relative z-10 w-full max-w-4xl mx-auto">
            
            {/* =========================================
                TOP BAR (Scores & Timer)
                ========================================= */}
            <div className="w-full flex items-start justify-between mb-8">
              
              {/* Player Section (Left) */}
              <div className="flex items-center gap-3">
                <div className="relative">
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
                    className="w-12 h-12 md:w-16 md:h-16 rounded-full relative z-10 border-2 border-dh-accent bg-dh-card object-cover"
                  />
                  {playerScore >= opponentScore && playerScore > 0 && (
                    <span className="absolute -top-2 left-1/2 -translate-x-1/2 z-20 text-xs drop-shadow-[0_0_6px_#fbbf24]">
                      👑
                    </span>
                  )}
                </div>
                <div className="flex flex-col">
                  <span className="font-bold text-sm md:text-base text-white">
                    {matchPayload.player.username}
                  </span>
                  <span className="font-mono font-black text-xl md:text-2xl text-dh-accent tracking-wider tabular-nums">
                    {playerScore}
                  </span>
                </div>
              </div>

              {/* Timer Section (Center) */}
              <div className="flex flex-col items-center justify-center pt-2">
                <span className="text-[10px] md:text-xs font-bold text-[#1cb0f6] tracking-widest uppercase mb-1">
                  Time Left
                </span>
                <span 
                  className={`font-mono text-3xl md:text-5xl font-black tabular-nums transition-colors ${
                    timeLeft <= 5 
                      ? 'animate-dh-tick-flash text-dh-red' 
                      : 'text-[#1cb0f6]'
                  }`}
                  style={{ textShadow: timeLeft <= 5 ? '0 0 14px #ff4b4b' : '0 0 8px rgba(28,176,246,0.4)' }}
                >
                  {timeLeft}
                </span>
              </div>

              {/* Opponent Section (Right) */}
              <div className="flex items-center gap-3 justify-end">
                <div className="flex flex-col items-end">
                  <span className="font-bold text-sm md:text-base text-white flex items-center gap-2">
                    {!opponentConnected && <span className="text-[10px] bg-dh-red/20 text-dh-red px-2 py-0.5 rounded-full animate-pulse border border-dh-red/40">Reconnecting...</span>}
                    {matchPayload.opponent.username}
                  </span>
                  <span className="font-mono font-black text-xl md:text-2xl text-dh-red tracking-wider tabular-nums">
                    {opponentScore}
                  </span>
                </div>
                <div className="relative">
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
                    className={`w-12 h-12 md:w-16 md:h-16 rounded-full relative z-10 border-2 ${opponentConnected ? 'border-dh-red' : 'border-dh-text-muted opacity-50'} bg-dh-card object-cover`}
                  />
                  {opponentScore > playerScore && (
                    <span className="absolute -top-2 left-1/2 -translate-x-1/2 z-20 text-xs drop-shadow-[0_0_6px_#fbbf24]">
                      👑
                    </span>
                  )}
                </div>
              </div>
            </div>

            {/* Score popup & Live Component Breakdown */}
            {scoreDiff && (
              <div key={scoreDiff.key} className="pointer-events-none absolute left-1/2 top-20 z-50 -translate-x-1/2 animate-dh-float-out">
                <div className="animate-dh-pop flex flex-col items-center gap-2">
                  <span className="text-3xl sm:text-4xl font-black font-heading tracking-tight text-emerald-400 drop-shadow-[0_0_18px_rgba(0,230,118,0.75)]">
                    +{scoreDiff.value} pts
                  </span>
                  {scoreDiff.breakdown && (
                    <div className="flex flex-wrap justify-center gap-1.5 max-w-xs">
                      <span className="rounded-full border border-sky-400/40 bg-sky-400/15 px-2.5 py-0.5 text-[10px] font-heading font-black text-sky-300 backdrop-blur-md shadow-sm">
                        🎯 +100 Base
                      </span>
                      {scoreDiff.breakdown.speed > 0 && (
                        <span className="rounded-full border border-amber-300/40 bg-amber-300/15 px-2.5 py-0.5 text-[10px] font-heading font-black text-amber-300 backdrop-blur-md shadow-sm">
                          ⚡ +{scoreDiff.breakdown.speed}s Speed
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
                typographyClass = 'text-2xl sm:text-3xl md:text-4xl font-extrabold';
              }

              return (
                <>
                  {matchPayload.rivalry && (
                    <div className="flex items-center gap-2 px-4 py-1 rounded-full bg-dh-surface/90 border border-dh-border text-xs sm:text-sm font-heading font-bold text-dh-text-muted mb-3 shadow-sm">
                      <span className="text-dh-accent font-black tracking-wide">Round #{matchPayload.roundNumber || 1}</span>
                      <span className="text-dh-border">•</span>
                      <span>Rivalry: <strong className="text-dh-green font-black">{matchPayload.rivalry.scoreHost}</strong> - <strong className="text-dh-red font-black">{matchPayload.rivalry.scoreGuest}</strong></span>
                    </div>
                  )}

                  {/* Question Container - Full Arena Breadth */}
                  <div className="w-full flex flex-col items-center flex-1 justify-center mb-6 max-w-3xl md:max-w-4xl px-2">
                    <div className={`w-full font-heading text-white text-center leading-snug tracking-tight ${typographyClass} drop-shadow-md my-auto`}>
                      <LatexRenderer text={qText} />
                    </div>

                    {/* Bookmark button — appears after answer reveal */}
                    {roundReveal && correctOption && (
                      <button
                        onClick={() => handleSaveMatchQuestion(currentQ)}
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
                  <div className="relative w-full max-w-3xl md:max-w-4xl grid grid-cols-1 sm:grid-cols-2 gap-3 sm:gap-4 md:gap-4.5 pb-3">
                    {Object.entries(currentQ.options || {}).map(([key, value]) => {
                      const keyUpper = key.toUpperCase();
                      const isCorrect = keyUpper === correctOption;
                      const isPlayerSelected = keyUpper === selectedOption;
                      const isOpponentSelected = keyUpper === opponentSelected;
                      const isEliminated = eliminatedOptions.includes(keyUpper);

                      let styleClasses = "bg-white text-slate-950 border-b-[5px] border-slate-300 hover:border-slate-400 hover:bg-slate-50";
                      
                      if (roundReveal) {
                        if (isCorrect) {
                           styleClasses = "bg-dh-accent text-slate-950 border-b-[5px] border-emerald-700 font-black shadow-[0_0_30px_rgba(0,230,118,0.7)] animate-pop-in";
                        } else if (isPlayerSelected) {
                           styleClasses = "bg-dh-red text-white border-b-[5px] border-rose-800 font-black shadow-[0_0_30px_rgba(255,75,75,0.7)] animate-vibration";
                        } else if (isOpponentSelected) {
                           styleClasses = "bg-slate-800 text-slate-300 border-b-[5px] border-slate-950 opacity-80";
                        } else {
                           styleClasses = "bg-white/60 text-slate-600 border-b-[5px] border-slate-300/40 opacity-40";
                        }
                      } else { // Not revealed
                        if (isPlayerSelected) {
                          styleClasses = feedbackState === 'correct'
                            ? "bg-dh-accent text-slate-950 border-b-[5px] border-emerald-700 font-black shadow-[0_0_25px_rgba(0,230,118,0.5)]"
                            : feedbackState === 'wrong'
                            ? "bg-dh-red text-white border-b-[5px] border-rose-800 font-black"
                            : "bg-sky-100 text-slate-950 border-b-[5px] border-sky-500 font-black";
                        } else if (isEliminated) {
                          styleClasses = "bg-slate-900/60 text-slate-500 line-through border-2 border-dashed border-cyan-500/40 cursor-not-allowed opacity-30";
                        }
                      }

                      return (
                        <button
                          key={key}
                          onClick={() => handleAnswer(keyUpper)}
                          disabled={answerLocked || isEliminated}
                          className={`relative w-full min-h-[64px] sm:min-h-[72px] md:min-h-[82px] p-3.5 sm:p-5 flex items-center justify-center text-center font-heading font-bold text-base sm:text-lg md:text-xl rounded-2xl transition-all duration-150 active:translate-y-1 active:border-b-[2px] overflow-hidden shadow-md select-none ${styleClasses}`}
                        >
                          {/* Player Avatar Indicator (Left) */}
                          {isPlayerSelected && (
                            <div className="absolute left-3 top-1/2 -translate-y-1/2 flex items-center justify-center w-8 h-8 rounded-full border-2 border-white bg-dh-accent shadow-lg z-20">
                               <img src={playerAvatar} alt="You" className="w-full h-full rounded-full" />
                            </div>
                          )}
                          
                          {/* Opponent Avatar Indicator (Right) - ONLY SHOW AFTER REVEAL */}
                          {roundReveal && isOpponentSelected && (
                            <div className="absolute right-3 top-1/2 -translate-y-1/2 flex items-center justify-center w-8 h-8 rounded-full border-2 border-white bg-dh-red shadow-lg z-20">
                               <img src={opponentAvatar} alt="Opp" className="w-full h-full rounded-full" />
                            </div>
                          )}
                          
                          <span className="relative z-10 w-full px-6 leading-snug"><LatexRenderer text={value} /></span>
                        </button>
                      );
                    })}
                  </div>
                  {answerError && <p role="status" className="mb-2 text-sm font-semibold text-dh-red">{answerError}</p>}
                </>
              );
            })()}
            
            {/* Tactical Power-Up Dock */}
            <PowerUpDock
              powerupSlot={powerupSlot}
              onActivate={handleActivatePowerup}
              disabled={answerLocked}
              isActivating={isActivatingPowerup}
            />

          </div>
        </div>
      )}

      {/* Floating Action Button Emote Menu */}
      {showRound && (
        <FloatingEmoteMenu
          onSendReaction={sendReaction}
          mutedOpponent={mutedReactions}
          onToggleMute={toggleMuteReactions}
          disabled={isMatchOver}
        />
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
