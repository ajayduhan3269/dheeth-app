const { randomUUID } = require('node:crypto');
const User = require('../models/User');
const Question = require('../models/Question');
const Rivalry = require('../models/Rivalry');
const Duel = require('../models/Duel');
const MistakeNotebook = require('../models/MistakeNotebook');
const QuestionAttempt = require('../models/QuestionAttempt');
const { evaluatePowerupGrants, applyEmp } = require('../services/powerupEngine');
const { botEngine } = require('../services/botEngine');
const { claimCivilBonuses } = require('../services/civilEvent');
const { botEmoteEngine } = require('../services/botEmoteEngine');
const { emoteRateLimiter } = require('../services/emoteRateLimiter');
const { publicQuestions, publicPlayers, publicMatchState, captureRoundScores, revealedRound } = require('../services/matchPayload');
const { VALID_CATEGORIES, resolveCategoryForSubject } = require('../config/examsConfig');
const statesData = require('../../data/statesData.json');

const activeMatches = {};
const rematchState = new Map();
const MATCH_INTRO_MS = 3500;
const REMATCH_WAIT_MS = 30_000;
const RESULTS_IDLE_MS = 5 * 60_000;
const activeMatchByUser = {}; // userId -> roomId
const disconnectGraceTimers = new Map(); // `${roomId}:${userId}` -> Timeout
const GRACE_PERIOD_MS = 30_000;

const clearMatchGraceTimers = (roomId) => {
  for (const [key, timer] of disconnectGraceTimers.entries()) {
    if (key.startsWith(`${roomId}:`)) {
      clearTimeout(timer);
      disconnectGraceTimers.delete(key);
    }
  }
};

const SHIELD_HOURS = 12;

const normalizeAttemptMode = (m) => {
  if (!m) return 'RANKED';
  const s = String(m).trim().toUpperCase();
  if (s === 'GS' || s === 'TECH' || s === 'APTITUDE_CORE') return 'RANKED';
  if (s === 'DUEL' || s === 'FRIEND' || s === 'FRIEND_DUEL') return 'FRIEND_DUEL';
  if (s === 'BOT' || s === 'BOT_MATCH') return 'BOT';
  if (s === 'DRILL') return 'DRILL';
  if (s === 'REDEEM') return 'REDEEM';
  return 'RANKED';
};

async function recordAttemptAndMistake({ userId, question, isCorrect, selectedOption, timeSpentMs, mode, matchId, usedPowerup, powerupType }) {
  if (!userId || userId === 'bot' || !question || !question._id) return;
  const attemptId = `att_${Date.now()}_${Math.random().toString(36).substring(2, 8)}`;
  const answeredAt = new Date();
  const resolvedMode = normalizeAttemptMode(mode);
  const resolvedCategory = resolveCategoryForSubject(
    question.subject,
    VALID_CATEGORIES.includes(question.category) ? question.category : (VALID_CATEGORIES.includes(mode) ? mode : undefined)
  );
  const resolvedExam = resolvedCategory === 'aptitude_core' ? 'ssc_allied' : resolvedCategory === 'gs' ? 'gs' : 'civil_eng';

  try {
    // 1. Immutable Attempt Record
    await QuestionAttempt.create({
      attemptId,
      userId,
      questionId: question._id,
      matchId: matchId || null,
      mode: resolvedMode,
      category: resolvedCategory,
      subject: question.subject || 'General',
      topic: question.topic || 'General',
      correct: Boolean(isCorrect),
      selectedAnswer: selectedOption || null,
      correctAnswer: question.correctOption,
      timeSpentMs: timeSpentMs || 0,
      usedPowerup: Boolean(usedPowerup),
      powerupType: powerupType || null,
      answeredAt
    });

    // 2. Mistake Notebook Entry (Level 1)
    if (!isCorrect) {
      await MistakeNotebook.findOneAndUpdate(
        { userId, questionId: question._id },
        {
          $set: {
            exam: resolvedExam,
            category: resolvedCategory,
            subject: question.subject || 'General',
            topic: question.topic || 'General',
            level: 1,
            active: true,
            lastMissedAt: answeredAt,
            nextReviewAt: answeredAt,
            lastSelectedAnswer: selectedOption,
            correctAnswerSnapshot: question.correctOption,
            lastTimeSpentMs: timeSpentMs || 0,
            revisionReason: 'RECENT_MISS',
            masteredAt: null,
            level2AchievedAt: null
          },
          $setOnInsert: { firstMissedAt: answeredAt },
          $inc: { wrongCount: 1 },
          $push: {
            occurrences: {
              $each: [{
                attemptId,
                matchId: matchId || null,
                mode: resolvedMode,
                selectedAnswer: selectedOption,
                correctAnswer: question.correctOption,
                timeSpentMs: timeSpentMs || 0,
                occurredAt: answeredAt
              }],
              $slice: -20
            }
          }
        },
        { upsert: true, returnDocument: 'after' }
      );
    }
  } catch (err) {
    console.error('[MistakeCapture] Error:', err.message);
  }
}

const handleConquest = async (userId, targetStateId) => {
  if (!userId || userId === 'bot' || userId === 'bot_user_id' || !targetStateId) return null;
  try {
    const state = statesData.find(s => s.id === targetStateId);
    if (!state) return null;
    const user = await User.findById(userId);
    if (!user) return null;
    if (user.conqueredStates.some(c => c.stateId === state.id)) return null;

    const allUsers = await User.find({ 'conqueredStates.stateId': state.id });
    const owner = allUsers.find(u => u.conqueredStates.some(c => c.stateId === state.id));

    if (owner && owner._id.toString() !== userId.toString()) {
      const conquest = owner.conqueredStates.find(c => c.stateId === state.id);

      // Shield blocks any takeover
      if (conquest.shieldUntil && new Date(conquest.shieldUntil) > new Date()) {
        return { type: 'shielded', stateName: state.name };
      }

      // Castle defense absorbs the hit (siege)
      if ((conquest.castleLevel || 1) > 1) {
        conquest.castleLevel -= 1;
        await owner.save();
        return { type: 'damaged', stateName: state.name, castleLevel: conquest.castleLevel };
      }

      // Castle broken - state is captured
      owner.conqueredStates = owner.conqueredStates.filter(c => c.stateId !== state.id);
      await owner.save();
    }

    user.conqueredStates.push({
      stateId: state.id,
      castleLevel: 1,
      ownedSince: new Date(),
      shieldUntil: new Date(Date.now() + SHIELD_HOURS * 3600 * 1000),
      lastTributeAt: new Date(),
    });
    await user.save();
    return { type: 'captured', stateName: state.name, castleLevel: 1 };
  } catch (_) {
    return null;
  }
};

const extractAnswerOption = (ans) => {
  if (!ans) return null;
  if (typeof ans === 'string') return ans.trim();
  if (typeof ans === 'object') {
    if (ans.selectedOption != null) return String(ans.selectedOption).trim();
    if (ans.selectedAnswer != null) return String(ans.selectedAnswer).trim();
  }
  return null;
};

/**
 * Calculates true zero-inflation Elo delta using expected probability (FIDE/Glicko standard)
 * @param {number} ratingA - Player A current Elo
 * @param {number} ratingB - Opponent current Elo
 * @param {number} scoreA - 1 (Win), 0.5 (Draw), 0 (Loss)
 * @param {number} matchesA - Total matches played
 */
const calculateEloDelta = (ratingA = 1200, ratingB = 1200, scoreA = 1, matchesA = 0) => {
  const expectedA = 1 / (1 + Math.pow(10, (ratingB - ratingA) / 400));
  
  // Dynamic K-factor: K=32 for beginners (<30 matches), K=16 for high-rated masters (>1800), K=24 standard
  let k = 24;
  if (matchesA < 30) k = 32;
  else if (ratingA >= 1800) k = 16;
  
  const delta = Math.round(k * (scoreA - expectedA));
  
  // Guaranteed minimal delta for decisive victories/defeats
  if (scoreA === 1 && delta <= 0) return 2;
  if (scoreA === 0 && delta >= 0) return -2;
  return delta;
};

/**
 * Unified atomic post-match user update
 * Eliminates Mongoose VersionError and duplicate document saves
 */
const updateUserMatchCompletion = async (userId, {
  isWinner = false, isDraw = false, subject = 'General', correctAnswers = 0, opponentRating = 1200,
  questions = null, playerAnswers = null, questionCount = 5, civilEvent, isBotMatch,
}) => {
  if (!userId || userId === 'bot' || userId === 'bot_user_id' || String(userId).startsWith('guest_')) {
    return { xpGained: 0, newLevel: 0, eloChange: 0 };
  }

  try {
    const user = await User.findById(userId);
    if (!user) return { xpGained: 0, newLevel: 0, eloChange: 0 };

    // 1. Elo, Coins & Subject XP
    const winIncrement = isWinner ? 1 : 0;
    const scoreResult = isWinner ? 1 : (isDraw ? 0.5 : 0);
    const xpGained = (isWinner ? 30 : (isDraw ? 15 : 10)) + (correctAnswers * 8);
    const coinsGained = isWinner ? 40 : (isDraw ? 20 : 10);

    const eloChange = calculateEloDelta(user.eloRating || 1200, opponentRating || 1200, scoreResult, user.matches || 0);
    user.eloRating = Math.max(100, (user.eloRating || 1200) + eloChange);

    if (!user.subjectXP) user.subjectXP = new Map();
    const currentXP = user.subjectXP.get(subject) || 0;
    const newXP = currentXP + xpGained;
    user.subjectXP.set(subject, newXP);

    user.matches = (user.matches || 0) + 1;
    user.wins = (user.wins || 0) + winIncrement;

    let maxXP = newXP;
    user.subjectXP.forEach((xp) => {
      if (xp > maxXP) maxXP = xp;
    });

    const calculateLevel = (xp) => Math.floor(Math.sqrt(xp / 100));
    const globalLevel = calculateLevel(maxXP);

    let newTitle = 'Novice';
    if (globalLevel >= 15) newTitle = 'Dheeth Legend';
    else if (globalLevel >= 10) newTitle = 'Master';
    else if (globalLevel >= 5) newTitle = 'Adept';
    user.title = newTitle;

    // 2. Seen and Wrong Questions (if provided)
    if (questions && Array.isArray(questions)) {
      const questionIds = questions.map(q => q._id).filter(Boolean);
      const wrongIds = [];

      questions.forEach((q, idx) => {
        const ansObj = playerAnswers ? playerAnswers[idx] : null;
        const userOpt = extractAnswerOption(ansObj);
        const correctOpt = String(q.correctOption || '').trim();
        if (ansObj && (!userOpt || userOpt.toLowerCase() !== correctOpt.toLowerCase())) {
          wrongIds.push(q._id);
        }
      });

      const existingSeen = new Set((user.seenQuestions || []).map(id => id.toString()));
      const newSeen = questionIds.filter(id => !existingSeen.has(id.toString()));
      if (newSeen.length > 0) {
        if (!user.seenQuestions) user.seenQuestions = [];
        user.seenQuestions.push(...newSeen);
      }

      const MAX_SEEN_LIMIT = 50;
      if (user.seenQuestions && user.seenQuestions.length > MAX_SEEN_LIMIT) {
        user.seenQuestions = user.seenQuestions.slice(-MAX_SEEN_LIMIT);
      }

      const existingWrong = new Set((user.wrongQuestions || []).map(id => id.toString()));
      const wrongToAdd = wrongIds.filter(id => !existingWrong.has(id.toString()));
      const wrongToRemove = [];
      questions.forEach((q, idx) => {
        const ansObj = playerAnswers ? playerAnswers[idx] : null;
        const userOpt = extractAnswerOption(ansObj);
        const correctOpt = String(q.correctOption || '').trim();
        if (userOpt && userOpt.toLowerCase() === correctOpt.toLowerCase() && existingWrong.has(q._id.toString())) {
          wrongToRemove.push(q._id);
        }
      });

      if (wrongToAdd.length > 0) {
        if (!user.wrongQuestions) user.wrongQuestions = [];
        user.wrongQuestions.push(...wrongToAdd);
      }
      if (wrongToRemove.length > 0) {
        user.wrongQuestions = user.wrongQuestions.filter(
          id => !wrongToRemove.some(removeId => removeId.toString() === id.toString())
        );
      }
    }

    // 3. Daily Progress & Streaks
    const today = new Date().toISOString().split('T')[0];
    if (user.lastActiveDate !== today) {
      const yesterday = new Date(Date.now() - 86400000).toISOString().split('T')[0];
      if (user.lastActiveDate !== yesterday && user.streak > 0) {
        if (user.streakFreeze > 0) user.streakFreeze -= 1;
        else user.streak = 0;
      }
      user.dailyQuestionsAnswered = 0;
      user.dailyWins = 0;
      user.dailyTiersClaimed = [];
      user.lastActiveDate = today;
    }

    const prevCount = user.dailyQuestionsAnswered || 0;
    user.dailyQuestionsAnswered = prevCount + (questionCount || 5);
    if (isWinner) user.dailyWins = (user.dailyWins || 0) + 1;

    const tiersClaimed = new Set(user.dailyTiersClaimed || []);
    let bonusCoins = 0;

    if (user.dailyQuestionsAnswered >= 10 && !tiersClaimed.has(10)) {
      tiersClaimed.add(10);
      bonusCoins += 50;
      user.streak = (user.streak || 0) + 1;
    }

    if (user.dailyQuestionsAnswered >= 25 && !tiersClaimed.has(25)) {
      tiersClaimed.add(25);
      bonusCoins += 100;
    }

    if (user.dailyQuestionsAnswered >= 50 && !tiersClaimed.has(50)) {
      tiersClaimed.add(50);
      bonusCoins += 200;
      if ((user.streakFreeze || 0) < 2) {
        user.streakFreeze = (user.streakFreeze || 0) + 1;
      }
    }

    user.dailyTiersClaimed = Array.from(tiersClaimed);
    // Increment the balance so a concurrent event credit isn't overwritten.
    user.$inc('coins', coinsGained + bonusCoins);
    await user.save();

    const stats = { xpGained, newTitle, newLevel: calculateLevel(newXP), eloChange };
    if (civilEvent) {
      const bonus = await claimCivilBonuses(userId, civilEvent, { correctAnswers, isWinner, isBotMatch, questionCount });
      if (bonus.daily || bonus.hour) stats.civilBonus = bonus;
    }
    return stats;
  } catch (err) {
    console.error(`[Match] Error in updateUserMatchCompletion for user ${userId}:`, err.message || err);
    return { xpGained: 0, newLevel: 0, eloChange: 0 };
  }
};

const initializeMatch = (roomId, subject, questions, p1, p2, isBotMatch, config = {}) => {
  const secondsPerQ = Number(config?.secondsPerQ) || 60;
  const isWaitingHost = Boolean(config?.waitingForHost);
  const match = {
    roomId,
    powerupSecret: randomUUID(),
    subject,
    questions,
    currentQuestionIndex: 0,
    isBotMatch,
    isDuel: Boolean(config.isDuel),
    duelCode: config.duelCode,
    secondsPerQ,
    questionCount: questions.length,
    roundNumber: Number(config?.roundNumber) || 1,
    sessionRivalry: config?.sessionRivalry || null,
    waitingForHost: isWaitingHost,
    hostUserId: p1.userId ? String(p1.userId) : null,
    guestUserId: p2.userId ? String(p2.userId) : null,
    mode: config?.mode || 'RANKED',
    timerTimeout: null,
    botAnswerTimeout: null,
    status: 'active',
    roundPhase: 'intro',
    introEndsAt: 0,
    questionEndsAt: 0,
    questionStartedAt: 0,
    pendingEffects: {}, // effectId -> { type, sourceUserId, targetUserId, parryDeadlineAt, ... }
    players: {
      [p1.userId]: {
        socketId: p1.socketId || '',
        username: p1.username,
        userId: p1.userId,
        avatarSeed: p1.avatarSeed,
        title: p1.title || 'Novice',
        archetype: p1.archetype || null,
        targetState: p1.targetState,
        originalSubject: p1.originalSubject,
        civilEvent: p1.civilEvent,
        eloRating: p1.eloRating || 1200,
        score: 0,
        grossBaseScore: 0,
        answers: [],
        hasAnswered: false,
        correctAnswers: 0,
        currentStreak: 0,
        multiplier: 1,
        connected: Boolean(p1.socketId && !isWaitingHost),
        activePowerupThisQuestion: null,
        eliminatedOptionIds: [],
        powerupState: {
          slot: null,
          underdogGrants: 0,
          wrongStreakGrants: 0,
          momentumGrants: 0,
          successfulParries: 0
        }
      },
      [p2.userId]: {
        socketId: p2.socketId || '',
        username: p2.username,
        userId: p2.userId,
        avatarSeed: p2.avatarSeed,
        title: p2.title || 'Novice',
        archetype: p2.archetype || null,
        targetState: p2.targetState,
        originalSubject: p2.originalSubject,
        civilEvent: p2.civilEvent,
        eloRating: p2.eloRating || 1200,
        score: 0,
        grossBaseScore: 0,
        answers: [],
        hasAnswered: false,
        correctAnswers: 0,
        currentStreak: 0,
        multiplier: 1,
        connected: Boolean(p2.socketId),
        activePowerupThisQuestion: null,
        eliminatedOptionIds: [],
        powerupState: {
          slot: null,
          underdogGrants: 0,
          wrongStreakGrants: 0,
          momentumGrants: 0,
          successfulParries: 0
        }
      }
    }
  };
  activeMatches[roomId] = match;
  if (p1.userId !== 'bot') activeMatchByUser[p1.userId] = roomId;
  if (p2.userId !== 'bot') activeMatchByUser[p2.userId] = roomId;
};

// Announce the deadline from the same timer that opens the first question.
// Standby rooms have no deadline until the host connects.
function startMatchIntro(io, roomId, beforeStart) {
  const match = activeMatches[roomId];
  const serverNow = Date.now();
  if (!match.waitingForHost && match.roundPhase === 'intro' && !match.introEndsAt) {
    match.introEndsAt = serverNow + MATCH_INTRO_MS;
    match.timerTimeout = setTimeout(() => {
      beforeStart?.();
      startQuestionTimer(io, roomId);
    }, MATCH_INTRO_MS);
  }
  return { introEndsAt: match.introEndsAt, serverNow, secondsPerQ: match.secondsPerQ };
}

const startQuestionTimer = (io, roomId, announceNext = false) => {
  const match = activeMatches[roomId];
  if (!match || match.status !== 'active' || match.waitingForHost || match.roundPhase !== 'intro') return;

  const seconds = match.secondsPerQ;
  const questionIndex = match.currentQuestionIndex;
  match.roundPhase = 'active';
  match.introEndsAt = 0;
  match.questionStartedAt = Date.now();
  match.questionEndsAt = match.questionStartedAt + seconds * 1000;
  match.roundStartScores = captureRoundScores(match);

  Object.values(match.players).forEach(p => {
    p.hasAnswered = false;
    p.activePowerupThisQuestion = null;
    p.eliminatedOptionIds = [];
  });

  if (match.timerTimeout) clearTimeout(match.timerTimeout);
  if (match.botAnswerTimeout) clearTimeout(match.botAnswerTimeout);

  const timer = { questionIndex, questionEndsAt: match.questionEndsAt, secondsPerQ: seconds };
  if (announceNext) io.to(roomId).emit('next_question', timer);
  io.to(roomId).emit('timer_sync', timer);

  match.timerTimeout = setTimeout(() => {
    handleQuestionDeadline(io, roomId, questionIndex);
  }, seconds * 1000);

  if (match.isBotMatch) {
    const botPlayer = Object.values(match.players).find(p => p.userId === 'bot');
    const humanPlayer = Object.values(match.players).find(p => p.userId !== 'bot');
    if (botPlayer) {
      const currentQ = match.questions[match.currentQuestionIndex];
      const decision = botEngine.determineBotAction({
        question: currentQ,
        botPlayer,
        humanPlayer,
        roundIndex: match.currentQuestionIndex,
        totalRounds: match.questions.length,
        secondsPerQ: seconds
      });

      // Emit dynamic emote if triggered (Formula dread or archetype decision)
      const formulaEmote = botEmoteEngine.evaluateEvent('QUESTION_STARTED', match);
      const chosenEmote = decision.emote || (formulaEmote ? formulaEmote.emoji : null);
      if (chosenEmote) {
        setTimeout(() => {
          const currentMatch = activeMatches[roomId];
          if (currentMatch === match && match.roundPhase === 'active' && match.currentQuestionIndex === questionIndex && !match.players.bot?.hasAnswered) {
            io.to(roomId).emit('receive_reaction', { emoji: chosenEmote, senderId: 'bot' });
          }
        }, Math.min(1200, Math.floor(decision.thinkingTime / 2)));
      }

      match.botAnswerTimeout = setTimeout(() => {
        const currentMatch = activeMatches[roomId];
        if (currentMatch !== match || match.status !== 'active' || match.roundPhase !== 'active' ||
            match.currentQuestionIndex !== questionIndex || Date.now() >= match.questionEndsAt) return;

        const bot = currentMatch.players['bot'];
        if (bot && !bot.hasAnswered) {
          bot.hasAnswered = true;

          const isCorrect = decision.isCorrect;
          const selectedOption = decision.selectedOption;
          const timeSpentMs = decision.thinkingTime;
          const timeSpentSec = timeSpentMs / 1000;
          const durationSec = currentMatch.secondsPerQ || 20;

          bot.answers = bot.answers || [];
          bot.correctAnswers = bot.correctAnswers || 0;
          bot.currentStreak = bot.currentStreak || 0;

          if (isCorrect) {
            bot.correctAnswers += 1;
            bot.currentStreak += 1;

            // Base 100 + Speed (max 25 with 2s grace) + Additive Streak (+10 / +20)
            const basePoints = 100;
            const decayWindow = Math.max(1, durationSec - 2);
            const speedFraction = Math.max(0, Math.min(1, (durationSec - Math.max(2, timeSpentSec)) / decayWindow));
            const speedBonus = Math.round(25 * speedFraction);
            const streakBonus = bot.currentStreak >= 5 ? 20 : (bot.currentStreak >= 3 ? 10 : 0);

            const isFinalRound = currentMatch.currentQuestionIndex === currentMatch.questions.length - 1;
            const roundMultiplier = isFinalRound ? 1.5 : 1;

            const rawScore = basePoints + speedBonus + streakBonus;
            const grossEarned = Math.round(rawScore * roundMultiplier);

            bot.answers[currentMatch.currentQuestionIndex] = {
              selectedOption,
              isCorrect: true,
              timeSpentMs,
              isTimeout: false
            };
            bot.grossBaseScore = (bot.grossBaseScore || 0) + rawScore;
            bot.score += grossEarned;
          } else {
            bot.currentStreak = 0;
            bot.answers[currentMatch.currentQuestionIndex] = {
              selectedOption,
              isCorrect: false,
              timeSpentMs,
              isTimeout: false
            };
            // 0 points on wrong answer (no negative match score)
          }

          if (Object.values(currentMatch.players).every(p => p.hasAnswered)) closeRound(io, currentMatch);
        }
      }, decision.thinkingTime);
    }
  }
};

const closeRound = (io, match, timedOut = false) => {
  if (match.status !== 'active' || match.roundPhase !== 'active') return;
  match.roundPhase = 'revealed';
  clearTimeout(match.timerTimeout);
  clearTimeout(match.botAnswerTimeout);
  // Use the awarded score, including streaks, rounding and the final multiplier.
  for (const [id, player] of Object.entries(match.players)) {
    player.answers[match.currentQuestionIndex].points = player.score - match.roundStartScores[id].score;
  }
  const room = io.to(match.roomId);
  if (timedOut) room.emit('time_up', { questionIndex: match.currentQuestionIndex });
  room.emit('reveal_answers', revealedRound(match));
  match.timerTimeout = setTimeout(() => moveToNextQuestion(io, match.roomId), 3000);
};

const handleQuestionDeadline = (io, roomId, questionIndex) => {
  const match = activeMatches[roomId];
  if (!match || match.status !== 'active' || match.roundPhase !== 'active' ||
      match.currentQuestionIndex !== questionIndex) return;

  const currentQ = match.questions[match.currentQuestionIndex];

  // Process timeouts for any player who didn't submit
  Object.values(match.players).forEach(p => {
    if (!p.hasAnswered) {
      p.hasAnswered = true;
      p.currentStreak = 0;
      // 0 points on timeout, resets streak

      p.answers = p.answers || [];
      p.answers[match.currentQuestionIndex] = {
        selectedOption: null,
        isCorrect: false,
        timeSpentMs: (match.secondsPerQ || 20) * 1000,
        isTimeout: true
      };

      if (p.userId && p.userId !== 'bot') {
        recordAttemptAndMistake({
          userId: p.userId,
          question: currentQ,
          isCorrect: false,
          selectedOption: null,
          timeSpentMs: (match.secondsPerQ || 20) * 1000,
          mode: match.mode || 'RANKED',
          matchId: roomId,
          usedPowerup: Boolean(p.activePowerupThisQuestion),
          powerupType: p.activePowerupThisQuestion
        });
      }
    }
  });

  closeRound(io, match, true);
};

function swingQuestionIndex(winner, loser) {
  let winnerScore = 0;
  let loserScore = 0;
  let lastLeadChange = -1;
  let biggestSoloGain = 0;
  let soloIndex = -1;

  winner.answers.forEach((answer, index) => {
    const other = loser.answers[index];
    // An opening lead from 0–0 isn't a comeback. Both players can score on a swing.
    const wasBehindOrTied = loserScore > 0 && winnerScore <= loserScore;
    winnerScore += answer.points;
    loserScore += other.points;
    if (wasBehindOrTied && winnerScore > loserScore) lastLeadChange = index;
    if (answer.isCorrect && !other.isCorrect && answer.points > biggestSoloGain) {
      biggestSoloGain = answer.points;
      soloIndex = index;
    }
  });

  // A points tie is settled by a tiebreaker, not an earlier change of lead.
  return winnerScore > loserScore && lastLeadChange !== -1 ? lastLeadChange : soloIndex;
}

const moveToNextQuestion = (io, roomId) => {
  const match = activeMatches[roomId];
  if (!match || match.status !== 'active' || match.roundPhase !== 'revealed') return;

  if (match.botAnswerTimeout) {
    clearTimeout(match.botAnswerTimeout);
    delete match.botAnswerTimeout;
  }
  if (match.timerTimeout) clearTimeout(match.timerTimeout);

  const completedRound = match.currentQuestionIndex + 1;
  match.currentQuestionIndex++;
  if (match.currentQuestionIndex >= match.questions.length) {
    match.status = 'finishing';
    clearMatchGraceTimers(roomId);

    const playersList = Object.values(match.players);
    const p1 = playersList[0];
    const p2 = playersList[1];

    const p1Id = p1 ? p1.userId : null;
    const p2Id = p2 ? p2.userId : null;

    const p1Score = p1 ? p1.score : 0;
    const p2Score = p2 ? p2.score : 0;

    let isDraw = p1Score === p2Score;
    let p1Wins = p1Score > p2Score;
    let p2Wins = p2Score > p1Score;

    if (isDraw) {
      // Tiebreaker 1: Total correct answers
      const p1Answers = p1?.correctAnswers || 0;
      const p2Answers = p2?.correctAnswers || 0;
      if (p1Answers > p2Answers) {
        p1Wins = true;
        isDraw = false;
      } else if (p2Answers > p1Answers) {
        p2Wins = true;
        isDraw = false;
      } else {
        // Tiebreaker 2: Speed on correct answers (faster total correct recall wins)
        const p1Time = (p1?.answers || []).filter(a => a.isCorrect).reduce((acc, a) => acc + (a.timeSpentMs || 0), 0);
        const p2Time = (p2?.answers || []).filter(a => a.isCorrect).reduce((acc, a) => acc + (a.timeSpentMs || 0), 0);
        if (p1Time > 0 && p2Time > 0) {
          if (p1Time < p2Time) {
            p1Wins = true;
            isDraw = false;
          } else if (p2Time < p1Time) {
            p2Wins = true;
            isDraw = false;
          }
        }
      }
    }

    const p1Rating = p1?.eloRating || 1200;
    const p2Rating = p2?.eloRating || 1200;

    // Session-based Rivalry (resets to 0-0 when leaving match arena to home)
    const sessionRivalry = match.sessionRivalry || { [p1Id || 'p1']: 0, [p2Id || 'p2']: 0 };
    if (p1Wins && p1Id) sessionRivalry[p1Id] = (sessionRivalry[p1Id] || 0) + 1;
    if (p2Wins && p2Id) sessionRivalry[p2Id] = (sessionRivalry[p2Id] || 0) + 1;

    const p1SessionWins = p1Id ? (sessionRivalry[p1Id] || 0) : 0;
    const p2SessionWins = p2Id ? (sessionRivalry[p2Id] || 0) : 0;
    const isDeciderGame = p1SessionWins === 1 && p2SessionWins === 1;

    // Perfect Recall Mastery check (100% accuracy)
    const p1Perfect = (p1?.correctAnswers || 0) === match.questions.length && match.questions.length > 0;
    const p2Perfect = (p2?.correctAnswers || 0) === match.questions.length && match.questions.length > 0;

    const swingIndex = isDraw ? -1 : swingQuestionIndex(p1Wins ? p1 : p2, p1Wins ? p2 : p1);

    Promise.all([
      updateUserMatchCompletion(p1Id, {
        isWinner: p1Wins,
        isDraw,
        subject: match.subject,
        correctAnswers: p1?.correctAnswers || 0,
        opponentRating: p2Rating,
        questions: match.questions,
        playerAnswers: p1?.answers,
        questionCount: match.questions.length,
        civilEvent: p1?.civilEvent,
        isBotMatch: match.isBotMatch,
      }),
      updateUserMatchCompletion(p2Id, {
        isWinner: p2Wins,
        isDraw,
        subject: match.subject,
        correctAnswers: p2?.correctAnswers || 0,
        opponentRating: p1Rating,
        questions: match.questions,
        playerAnswers: p2?.answers,
        questionCount: match.questions.length,
        civilEvent: p2?.civilEvent,
        isBotMatch: match.isBotMatch,
      }),
    ]).then(async ([p1Stats, p2Stats]) => {
      console.log(`Stats updated for room. Match Over.`);

      // Update persistent DB Rivalry and conquest state in parallel
      const rivalryTask = (p1 && p2 && p1Id && p2Id && p1Id !== 'bot' && p2Id !== 'bot')
        ? (async () => {
            try {
              const record = await Rivalry.getOrCreateRivalry(p1Id, p2Id);
              record.totalDuels = (record.totalDuels || 0) + 1;
              record.lastPlayedAt = new Date();

              const isP1UserA = record.players[0]?.toString() === p1Id.toString();

              if (p1Wins) {
                if (isP1UserA) record.scoreA = (record.scoreA || 0) + 1;
                else record.scoreB = (record.scoreB || 0) + 1;

                if (record.currentStreak?.holderId?.toString() === p1Id.toString()) {
                  record.currentStreak.count = (record.currentStreak.count || 0) + 1;
                } else {
                  record.currentStreak = { holderId: p1Id, count: 1 };
                }
              } else if (p2Wins) {
                if (isP1UserA) record.scoreB = (record.scoreB || 0) + 1;
                else record.scoreA = (record.scoreA || 0) + 1;

                if (record.currentStreak?.holderId?.toString() === p2Id.toString()) {
                  record.currentStreak.count = (record.currentStreak.count || 0) + 1;
                } else {
                  record.currentStreak = { holderId: p2Id, count: 1 };
                }
              } else if (isDraw) {
                record.draws = (record.draws || 0) + 1;
              }
              await record.save();
              return record;
            } catch (rErr) {
              console.error('Error updating rivalry:', rErr);
              return null;
            }
          })()
        : Promise.resolve(null);

      const [rivalryRecord, p1Conquest, p2Conquest] = await Promise.all([
        rivalryTask,
        p1Wins ? handleConquest(p1Id, p1?.targetState) : Promise.resolve(null),
        p2Wins ? handleConquest(p2Id, p2?.targetState) : Promise.resolve(null),
      ]);

      const extractSelectedOption = (ans) => {
        if (!ans) return null;
        if (typeof ans === 'string') return ans;
        if (typeof ans === 'object' && ans.selectedOption) return ans.selectedOption;
        return null;
      };

      const createSummary = (isPlayer1) => {
        const me = (isPlayer1 ? p1 : p2) || { score: 0, correctAnswers: 0, answers: [] };
        const opp = (isPlayer1 ? p2 : p1) || { score: 0, correctAnswers: 0, answers: [] };
        const meWins = isPlayer1 ? p1Wins : p2Wins;
        const meEloChange = isPlayer1 ? (p1Stats.eloChange || 0) : (p2Stats.eloChange || 0);
        const myStats = isPlayer1 ? p1Stats : p2Stats;
        const isPerfect = isPlayer1 ? p1Perfect : p2Perfect;

        const conquest = isPlayer1 ? p1Conquest : p2Conquest;
        return {
          winner: isDraw ? 'draw' : (meWins ? 'user' : 'opponent'),
          userStats: {
            score: me.score,
            correctAnswers: me.correctAnswers || 0,
            eloChange: meEloChange,
            xpGained: myStats.xpGained || 0,
            ...(myStats.civilBonus && { civilBonus: myStats.civilBonus }),
            isPerfectRecall: isPerfect
          },
          conquest,
          botStats: { score: opp.score, correctAnswers: opp.correctAnswers || 0 },
          rivalry: {
            myWins: isPlayer1 ? p1SessionWins : p2SessionWins,
            opponentWins: isPlayer1 ? p2SessionWins : p1SessionWins,
            totalDuels: (p1SessionWins + p2SessionWins),
            isDecider: isDeciderGame,
            roundNumber: match.roundNumber || 1,
            streak: rivalryRecord ? rivalryRecord.currentStreak : null,
          },
          roundNumber: match.roundNumber || 1,
          questionsReview: match.questions.map((q, idx) => ({
            questionId: q._id,
            questionText: q.questionText,
            options: q.options,
            correctOption: q.correctOption,
            explanation: q.explanation,
            solutionDiagramUrls: q.solutionDiagramUrls,
            hasDiagram: q.hasDiagram,
            diagramUrl: q.diagramUrl,
            isSwingQuestion: idx === swingIndex,
            userPoints: me.answers[idx].points,
            opponentPoints: opp.answers[idx].points,
            userSelectedOption: extractSelectedOption(me.answers ? me.answers[idx] : null),
            opponentSelectedOption: extractSelectedOption(opp.answers ? opp.answers[idx] : null)
          }))
        };
      };

      if (p1 && p1.userId && p1.userId !== 'bot' && p1.socketId) {
        io.to(p1.socketId).emit('match_over', createSummary(true));
        delete activeMatchByUser[p1.userId];
      }
      if (p2 && p2.userId && p2.userId !== 'bot' && p2.socketId) {
        io.to(p2.socketId).emit('match_over', createSummary(false));
        delete activeMatchByUser[p2.userId];
      }

      // Bot post-match GG / respect reaction
      if (match.isBotMatch) {
        const botScore = (p1.userId === 'bot' ? p1.score : p2.score) || 0;
        const humanScore = (p1.userId !== 'bot' ? p1.score : p2.score) || 0;
        const humanWon = humanScore > botScore;
        const isDraw = humanScore === botScore;
        const ggIntent = botEmoteEngine.evaluateEvent('MATCH_ENDED', match, { humanWon, isDraw });
        if (ggIntent) {
          setTimeout(() => {
            if (rematchState.has(roomId)) {
              io.to(roomId).emit('receive_reaction', { emoji: ggIntent.emoji, senderId: 'bot' });
            }
          }, ggIntent.delayMs);
        }
      }

      // Save session rivalry to rematch state before deleting
      openRematch(io, {
        roomId,
        subject: match.subject || 'General',
        p1: p1 ? { socketId: p1.socketId || '', username: p1.username || '', userId: p1.userId || '', avatarSeed: p1.avatarSeed || '', targetState: p1.targetState || null, originalSubject: p1.originalSubject } : null,
        p2: p2 ? { socketId: p2.socketId || '', username: p2.username || '', userId: p2.userId || '', avatarSeed: p2.avatarSeed || '', targetState: p2.targetState || null, originalSubject: p2.originalSubject, title: p2.title, eloRating: p2.eloRating, archetype: p2.archetype } : null,
        isBotMatch: Boolean(match.isBotMatch),
        mode: match.mode,
        duelCode: match.duelCode,
        secondsPerQ: match.secondsPerQ || 20,
        questionCount: match.questionCount || 5,
        roundNumber: (match.roundNumber || 1) + 1,
        sessionRivalry,
        rivalryRecord
      });

      Duel.updateOne({ roomId }, { status: 'completed' }).catch(() => { });
      delete activeMatches[roomId];
    }).catch(err => {
      console.error(`[Match] Error finalizing ${roomId}:`, err);
      if (p1 && p1.userId) delete activeMatchByUser[p1.userId];
      if (p2 && p2.userId) delete activeMatchByUser[p2.userId];
      Duel.updateOne({ roomId }, { status: 'completed' }).catch(() => { });
      delete activeMatches[roomId];
    });
  } else {
    // Evaluate EMP Power-up grants only when another round will be played
    const powerupUpdates = evaluatePowerupGrants(match, completedRound);
    powerupUpdates.forEach(update => {
      const playerObj = match.players[update.userId];
      if (playerObj && playerObj.userId !== 'bot' && playerObj.socketId) {
        io.to(playerObj.socketId).emit('powerup:charge_update', {
          reason: update.reason,
          slot: update.slot
        });
      }
    });

    match.roundPhase = 'intro';
    startQuestionTimer(io, roomId, true);
  }
};

const finishMatchForfeit = (io, roomId, loserId, winnerId) => {
  const match = activeMatches[roomId];
  if (!match || match.status !== 'active') return;

  match.status = 'finishing';
  clearMatchGraceTimers(roomId);
  if (match.timerTimeout) clearTimeout(match.timerTimeout);
  if (match.botAnswerTimeout) clearTimeout(match.botAnswerTimeout);
  if (match.standbyTimeout) clearTimeout(match.standbyTimeout);

  io.to(roomId).emit('opponent_disconnected', {
    message: 'Opponent fled the arena. You win by forfeit!'
  });

  const remainingPlayer = match.players ? match.players[winnerId] : null;
  const loserPlayer = match.players ? match.players[loserId] : null;

  const winnerRating = remainingPlayer?.eloRating || 1200;
  const loserRating = loserPlayer?.eloRating || 1200;

  const totalQuestionCount = match.questions?.length || match.questionCount || 5;
  Promise.all([
    loserId && loserId !== 'bot'
      ? updateUserMatchCompletion(loserId, {
        isWinner: false,
        isDraw: false,
        subject: match.subject,
        correctAnswers: 0,
        opponentRating: winnerRating,
        questionCount: totalQuestionCount,
      })
      : Promise.resolve({ xpGained: 0, newLevel: 0, eloChange: 0 }),
    winnerId && winnerId !== 'bot'
      ? updateUserMatchCompletion(winnerId, {
        isWinner: true,
        isDraw: false,
        subject: match.subject,
        correctAnswers: remainingPlayer?.correctAnswers || 0,
        opponentRating: loserRating,
        questionCount: totalQuestionCount,
      })
      : Promise.resolve({ xpGained: 0, newLevel: 0, eloChange: 0 })
  ]).then(() => console.log(`[Match] Stats updated after forfeit for room ${roomId}`))
    .catch(err => console.error('[Match] Forfeit stats error:', err));

  if (loserId) delete activeMatchByUser[loserId];
  if (winnerId) delete activeMatchByUser[winnerId];
  Duel.updateOne({ roomId }, { status: 'completed' }).catch(() => { });
  delete activeMatches[roomId];
};

const finishMatchAbandoned = (io, roomId, message = 'Both players disconnected. Match cancelled.') => {
  const match = activeMatches[roomId];
  if (!match || match.status !== 'active') return;

  match.status = 'abandoned';
  clearMatchGraceTimers(roomId);
  if (match.timerTimeout) clearTimeout(match.timerTimeout);
  if (match.botAnswerTimeout) clearTimeout(match.botAnswerTimeout);
  if (match.standbyTimeout) clearTimeout(match.standbyTimeout);

  io.to(roomId).emit('match_abandoned', { roomId, message });

  Object.keys(match.players || {}).forEach(uid => {
    if (activeMatchByUser[uid] === roomId) delete activeMatchByUser[uid];
  });
  Duel.updateOne({ roomId }, { status: 'completed' }).catch(() => { });
  delete activeMatches[roomId];
};

async function loadRematchQuestions(state) {
  const size = state.questionCount || 5;
  const sample = filter => Question.aggregate([{ $match: filter }, { $sample: { size } }]);
  const bySubject = await sample({ subject: state.subject });
  if (bySubject.length) return bySubject;
  const fallbackCategory = VALID_CATEGORIES.includes(state.mode) ? state.mode : 'tech';
  const byCategory = await sample({ category: fallbackCategory });
  if (!byCategory.length) throw new Error('No questions available for the rematch');
  return byCategory;
}

const rematchMessages = {
  cancelled: 'The rematch request was cancelled.',
  expired: 'The rematch request expired. You can try again.',
  left: 'A player left the results screen. The rematch is closed.',
  unavailable: 'This rematch is no longer available.',
  failed: 'Could not start the rematch. Try again.'
};

function rematchEvent(state, player, payload) {
  const requestId = state.invitation?.requests.get(String(player.userId))?.requestId;
  return { ...payload, sourceRoomId: state.roomId, ...(requestId && { requestId }) };
}

function discardRematch(io, state) {
  clearTimeout(state.timer);
  clearTimeout(state.invitation?.botTimer);
  rematchState.delete(state.roomId);
  state.invitation = null;
  for (const player of state.humans) {
    const member = io.sockets.sockets.get(player.socketId);
    if (member?.rematchRoomId === state.roomId) {
      delete member.rematchRoomId;
      if (member.activeRoomId === state.roomId) delete member.activeRoomId;
      member.leave(state.roomId);
    }
  }
}

function armResultsTimer(io, state) {
  state.timer = setTimeout(() => endRematch(io, state, 'unavailable', true), RESULTS_IDLE_MS);
  state.timer.unref?.();
}

function openRematch(io, state) {
  state.humans = [state.p1, state.p2].filter(player => player && player.userId !== 'bot');
  const members = state.humans.map(player => io.sockets.sockets.get(player.socketId));
  if (members.some(member => !member || member.connected === false)) return;
  for (const member of members) {
    const previous = rematchState.get(member.rematchRoomId);
    if (previous) endRematch(io, previous, 'left', true);
    member.rematchRoomId = state.roomId;
  }
  rematchState.set(state.roomId, state);
  armResultsTimer(io, state);
}

function endRematch(io, state, reason, closed = false) {
  if (rematchState.get(state.roomId) !== state) return;
  if (state.startedRoomId) {
    const match = getMatchByRoomId(state.startedRoomId);
    if (!match || match.currentQuestionIndex !== 0 || match.roundPhase !== 'intro') {
      discardRematch(io, state);
      return;
    }
    closed = true;
    finishMatchAbandoned(io, state.startedRoomId, rematchMessages[reason]);
    for (const player of state.humans) {
      const member = io.sockets.sockets.get(player.socketId);
      member?.leave(state.startedRoomId);
      if (member?.activeRoomId === state.startedRoomId) delete member.activeRoomId;
    }
  }
  for (const player of state.humans) {
    const failure = rematchEvent(state, player, { reason, message: rematchMessages[reason], closed });
    io.to(player.socketId).emit('rematch_failed', failure);
    if (failure.requestId) player.lastEndedRequestId = failure.requestId;
  }
  if (closed) {
    discardRematch(io, state);
  } else {
    clearTimeout(state.timer);
    clearTimeout(state.invitation?.botTimer);
    state.invitation = null;
    armResultsTimer(io, state);
  }
}

function currentInvitation(io, state, invitation) {
  if (state.invitation !== invitation || rematchState.get(state.roomId) !== state) return false;
  if (Date.now() < invitation.expiresAt) return true;
  endRematch(io, state, 'expired');
  return false;
}

function startRematchIntro(io, state, newRoomId) {
  // A cancellation sent before the client saw acceptance can still arrive during the intro.
  state.startedRoomId = newRoomId;
  clearTimeout(state.timer);
  const timing = startMatchIntro(io, newRoomId, () => discardRematch(io, state));
  state.timer = activeMatches[newRoomId].timerTimeout;
  return timing;
}

const setupGameplaySockets = (io, socket) => {
  socket.on('match:sync', (ack) => {
    const userId = socket.user?.id || socket.user?.userId;
    if (!userId) {
      if (typeof ack === 'function') ack({ ok: false, error: 'Unauthorized' });
      return;
    }

    const roomId = activeMatchByUser[userId];
    if (!roomId) {
      if (typeof ack === 'function') ack({ ok: false, error: 'No active match' });
      return;
    }

    const match = activeMatches[roomId];
    if (!match || match.status !== 'active') {
      if (typeof ack === 'function') ack({ ok: false, error: 'Match not active' });
      return;
    }

    const player = match.players[userId];
    if (!player) {
      if (typeof ack === 'function') ack({ ok: false, error: 'Player not in match' });
      return;
    }

    const timerKey = `${roomId}:${userId}`;
    if (disconnectGraceTimers.has(timerKey)) {
      clearTimeout(disconnectGraceTimers.get(timerKey));
      disconnectGraceTimers.delete(timerKey);
    }

    const oldSocket = io.sockets.sockets.get(player.socketId);
    player.socketId = socket.id;
    player.connected = true;
    socket.join(roomId);
    socket.activeRoomId = roomId;

    if (oldSocket && oldSocket !== socket) {
      // Transfer ownership before the old socket's disconnect listeners run.
      const results = rematchState.get(oldSocket.rematchRoomId);
      if (results?.startedRoomId === roomId) {
        const participant = results.humans.find(member => member.socketId === oldSocket.id);
        if (participant) {
          participant.socketId = socket.id;
          socket.rematchRoomId = results.roomId;
          delete oldSocket.rematchRoomId;
        }
      }
      oldSocket.disconnect(true);
    }

    io.to(roomId).emit('player:connection', { userId, connected: true });

    // If duel was waiting for host, only transition to live when HOST connects
    if (match.waitingForHost) {
      const isHostConnecting = String(userId) === String(match.hostUserId);
      const guestPlayer = match.guestUserId ? match.players[match.guestUserId] : null;
      const isGuestConnected = guestPlayer ? Boolean(guestPlayer.connected) : true;

      if (isHostConnecting && isGuestConnected) {
        if (match.standbyTimeout) {
          clearTimeout(match.standbyTimeout);
          match.standbyTimeout = null;
        }
        match.waitingForHost = false;

        Duel.updateOne({ roomId }, { status: 'live' }).catch(() => { });

        io.to(roomId).emit('duel:both_connected', {
          roomId,
          ...startMatchIntro(io, roomId),
          message: 'Both contenders ready! Commencing match!',
        });
      }
    }

    if (typeof ack === 'function') {
      const response = { ok: true, matchId: roomId, ...publicMatchState(match, userId) };
      const results = rematchState.get(socket.rematchRoomId);
      if (results?.startedRoomId === roomId) response.sourceRoomId = results.roomId;
      ack(response);
    }
  });

  socket.on('submit_answer', (data, ack) => {
    const userId = socket.user?.id || socket.user?.userId;
    const { roomId, selectedOption: submittedOption, questionIndex } = data || {};
    const reply = typeof ack === 'function' ? ack : () => {};
    const match = typeof roomId === 'string' ? activeMatches[roomId] : null;
    if (!match || match.status !== 'active') return reply({ ok: false, message: 'This match is no longer active.' });

    const player = match.players[userId];
    if (!player || player.socketId !== socket.id) return reply({ ok: false, message: 'Rejoin the match to answer.' });
    const submittedAt = Date.now();
    if (match.waitingForHost || match.roundPhase !== 'active' || submittedAt >= match.questionEndsAt) {
      return reply({ ok: false, message: 'This question is closed.' });
    }
    if (questionIndex !== match.currentQuestionIndex) return reply({ ok: false, message: 'This question has changed.' });
    if (player.hasAnswered) return reply({ ok: false, message: 'Your answer has already been recorded.' });

    const currentQ = match.questions[questionIndex];
    const selectedOption = typeof submittedOption === 'string' ? submittedOption.trim().toLowerCase() : '';
    if (!['a', 'b', 'c', 'd'].includes(selectedOption) || typeof currentQ?.options?.[selectedOption] !== 'string') {
      return reply({ ok: false, message: 'Choose one of the available answers.' });
    }
    if (Array.isArray(player.eliminatedOptionIds) && player.eliminatedOptionIds.includes(selectedOption)) {
      return reply({ ok: false, message: 'That option was removed by 50-50.' });
    }

    player.hasAnswered = true;

    const timeSpentMs = Math.max(0, submittedAt - match.questionStartedAt);
    const timeSpentSec = timeSpentMs / 1000;
    const durationSec = match.secondsPerQ || 20;
    const isCorrect = selectedOption === String(currentQ.correctOption || '').trim().toLowerCase();

    player.answers = player.answers || [];
    player.answers[match.currentQuestionIndex] = {
      selectedOption,
      isCorrect,
      timeSpentMs,
      isTimeout: false
    };

    let scoreGained = 0;
    let scoreBreakdown = { base: 0, speed: 0, streak: 0, isFinalRound: false, multiplier: 1, total: 0 };

    if (isCorrect) {
      player.correctAnswers = (player.correctAnswers || 0) + 1;
      player.currentStreak = (player.currentStreak || 0) + 1;

      // 1. Accuracy Base Points (+100)
      const basePoints = 100;

      // 2. Speed Bonus with 2-second grace period (Max +25)
      const decayWindow = Math.max(1, durationSec - 2);
      const speedFraction = Math.max(0, Math.min(1, (durationSec - Math.max(2, timeSpentSec)) / decayWindow));
      const speedBonus = Math.round(25 * speedFraction);

      // 3. Additive Streak Bonus (+0 for 1-2, +10 for 3-4, +20 for 5+)
      const streakBonus = player.currentStreak >= 5 ? 20 : (player.currentStreak >= 3 ? 10 : 0);

      // 4. Final Round (1.5x clutch multiplier)
      const isFinalRound = match.currentQuestionIndex === match.questions.length - 1;
      const roundMultiplier = isFinalRound ? 1.5 : 1;

      const rawQuestionScore = basePoints + speedBonus + streakBonus;
      scoreGained = Math.round(rawQuestionScore * roundMultiplier);

      player.grossBaseScore = (player.grossBaseScore || 0) + rawQuestionScore;
      player.score += scoreGained;

      scoreBreakdown = {
        base: basePoints,
        speed: speedBonus,
        streak: streakBonus,
        isFinalRound,
        multiplier: roundMultiplier,
        total: scoreGained
      };
    } else {
      // Wrong answer: 0 points (no negative match score), reset streak
      player.currentStreak = 0;
      scoreBreakdown = { base: 0, speed: 0, streak: 0, isFinalRound: false, multiplier: 1, total: 0 };
    }

    // Record attempt and mistake telemetry
    recordAttemptAndMistake({
      userId,
      question: currentQ,
      isCorrect,
      selectedOption,
      timeSpentMs,
      mode: match.mode || 'RANKED',
      matchId: roomId,
      usedPowerup: Boolean(player.activePowerupThisQuestion),
      powerupType: player.activePowerupThisQuestion
    });

    socket.emit('answer_result', {
      isCorrect,
      selectedOption,
      questionIndex,
      scoreGained,
      breakdown: scoreBreakdown
    });
    socket.emit('score_update', { questionIndex, players: publicPlayers(match, userId) });
    reply({ ok: true });

    // Bot psychological reactions to human answer and streaks
    if (match.isBotMatch) {
      const shockIntent = botEmoteEngine.evaluateEvent('HUMAN_ANSWERED', match, { isCorrect, timeSpentMs });
      if (shockIntent) {
        setTimeout(() => {
          const cur = activeMatches[roomId];
          if (cur && cur.status === 'active' && cur.currentQuestionIndex === questionIndex) {
            io.to(roomId).emit('receive_reaction', { emoji: shockIntent.emoji, senderId: 'bot' });
          }
        }, shockIntent.delayMs);
      } else if (player.currentStreak >= 3) {
        const streakIntent = botEmoteEngine.evaluateEvent('STREAK_MILESTONE', match, { streak: player.currentStreak, playerId: userId });
        if (streakIntent) {
          setTimeout(() => {
            const cur = activeMatches[roomId];
            if (cur && cur.status === 'active' && cur.currentQuestionIndex === questionIndex) {
              io.to(roomId).emit('receive_reaction', { emoji: streakIntent.emoji, senderId: 'bot' });
            }
          }, streakIntent.delayMs);
        }
      }
    }

    const allAnswered = Object.values(match.players).every(p => p.hasAnswered);
    if (allAnswered) {
      closeRound(io, match);

      // Clutch pressure check at round close
      if (match.isBotMatch) {
        const clutchIntent = botEmoteEngine.evaluateEvent('SCORE_UPDATED', match);
        if (clutchIntent) {
          setTimeout(() => {
            const cur = activeMatches[roomId];
            if (cur && cur.status === 'active') {
              io.to(roomId).emit('receive_reaction', { emoji: clutchIntent.emoji, senderId: 'bot' });
            }
          }, clutchIntent.delayMs);
        }
      }
    }
  });

  // Power-up Activation
  socket.on('powerup:activate', (data, ack) => {
    const reply = typeof ack === 'function' ? ack : () => {};
    const userId = socket.user?.id || socket.user?.userId;
    const { roomId, powerupInstanceId, questionIndex } = data || {};
    const match = typeof roomId === 'string' ? activeMatches[roomId] : null;
    if (!match || match.status !== 'active' || match.roundPhase !== 'active' || Date.now() >= match.questionEndsAt) {
      reply({ ok: false, message: 'This question is closed.' });
      return;
    }

    if (questionIndex !== undefined && questionIndex !== match.currentQuestionIndex) {
      reply({ ok: false, message: 'This question has changed.' });
      return;
    }

    const player = match.players[userId];
    if (!player || player.socketId !== socket.id) {
      reply({ ok: false, message: 'Player not in match' });
      return;
    }

    if (player.hasAnswered) {
      reply({ ok: false, message: 'Already answered this question' });
      return;
    }

    const slot = player.powerupState?.slot;
    if (!slot || slot.status !== 'READY' || (powerupInstanceId && slot.instanceId !== powerupInstanceId)) {
      reply({ ok: false, message: 'Power-up not ready' });
      return;
    }

    const currentQ = match.questions[match.currentQuestionIndex];
    if (!currentQ) {
      reply({ ok: false, message: 'Question unavailable' });
      return;
    }

    const cardType = slot.type;
    const eliminated = cardType === 'EMP'
      ? applyEmp(currentQ, match.powerupSecret || match.roomId, match.currentQuestionIndex)
      : [];

    slot.status = 'CONSUMED';
    player.activePowerupThisQuestion = cardType;
    player.eliminatedOptionIds = eliminated;
    player.powerupState.slot = null;

    // Acknowledge card consumption to sender
    reply({
      ok: true,
      type: cardType,
      questionIndex: match.currentQuestionIndex,
      eliminatedOptionIds: eliminated
    });
    socket.emit('powerup:charge_update', { reason: 'CONSUMED', slot: null });

    if (cardType === 'EMP') {
      socket.emit('powerup:effect_applied', {
        type: 'EMP',
        phase: 'ACTIVE',
        questionIndex: match.currentQuestionIndex,
        sourceUserId: userId,
        targetUserId: userId,
        eliminatedOptionIds: eliminated
      });
    }
  });

  socket.on('request_rematch', async (data) => {
    const { roomId, requestId } = data || {};
    const state = rematchState.get(roomId);
    const userId = String(socket.user?.id || socket.user?.userId || '');
    const participant = state?.humans.find(player => String(player.userId) === userId && player.socketId === socket.id);
    const replyUnavailable = closed => socket.emit('rematch_failed', {
      sourceRoomId: roomId, requestId, reason: 'unavailable', message: rematchMessages.unavailable, closed
    });
    if (!participant) return replyUnavailable(true);
    if (requestId !== undefined && (typeof requestId !== 'string' || !requestId || requestId.length > 128)) return replyUnavailable(false);
    if (requestId && participant.lastEndedRequestId === requestId) return replyUnavailable(false);
    if (state.startedRoomId) return;
    if (state.invitation && Date.now() >= state.invitation.expiresAt) {
      state.invitation.requests.set(userId, { requestId });
      return endRematch(io, state, 'expired');
    }
    if (!state.invitation) {
      clearTimeout(state.timer);
      state.invitation = { requests: new Map(), expiresAt: Date.now() + REMATCH_WAIT_MS };
      state.timer = setTimeout(() => endRematch(io, state, 'expired'), REMATCH_WAIT_MS);
    }
    const invitation = state.invitation;
    const previous = invitation.requests.get(userId);
    if (previous && previous.requestId !== requestId) return replyUnavailable(false);
    const username = socket.user?.username || 'Opponent';
    invitation.requests.set(userId, { requestId });
    if (state.humans.some(player => hasActiveMatch(player.userId) || !io.sockets.sockets.has(player.socketId))) {
      return endRematch(io, state, 'unavailable', true);
    }
    for (const player of state.humans) {
      io.to(player.socketId).emit('rematch_status', rematchEvent(state, player, {
        acceptedCount: invitation.requests.size,
        requestedByUserIds: Array.from(invitation.requests.keys()),
        lastRequesterUsername: username,
        expiresAt: invitation.expiresAt
      }));
    }
    if (previous) return;

    const failedToStart = error => {
      if (!currentInvitation(io, state, invitation)) return;
      console.error('Could not start rematch:', error);
      endRematch(io, state, 'failed');
    };

    if (state.isBotMatch) {
      invitation.botTimer = setTimeout(async () => {
        try {
          const questions = await loadRematchQuestions(state);
          if (!currentInvitation(io, state, invitation)) return;
          const pId = socket.user.id || socket.user.userId;
          const dbUser = await User.findById(pId);
          if (!currentInvitation(io, state, invitation)) return;
          const guestSocket = io.sockets.sockets.get(participant.socketId);
          if (!guestSocket || hasActiveMatch(pId)) return endRematch(io, state, 'unavailable', true);
          const pAvatar = dbUser?.equippedAvatar || socket.user.avatarSeed || 'default-seed';
          const botOpp = state.p2.userId === 'bot' ? state.p2 : state.p1;
          const newRoomId = 'room_' + randomUUID();

          guestSocket.leave(roomId);
          guestSocket.join(newRoomId);
          guestSocket.activeRoomId = newRoomId;

          const matchPayload = {
            roomId: newRoomId, subject: state.subject, questions: publicQuestions(questions), isBotMatch: true,
            roundNumber: state.roundNumber || 2,
            player: { id: pId, username: socket.user.username, avatarSeed: pAvatar },
            opponent: {
              id: "bot",
              username: botOpp.username,
              avatarSeed: botOpp.avatarSeed || "bot-ronin",
              title: botOpp.title || "Novice",
              eloRating: botOpp.eloRating || 1200,
              archetype: botOpp.archetype || null,
              isBot: true
            }
          };

          initializeMatch(newRoomId, state.subject, questions,
            { socketId: guestSocket.id, username: socket.user.username, userId: pId, avatarSeed: pAvatar, targetState: socket.user.targetState, eloRating: dbUser?.eloRating || socket.user.eloRating || 1200 },
            { socketId: "bot_socket_id", username: botOpp.username, userId: "bot", avatarSeed: botOpp.avatarSeed || "bot-ronin", title: botOpp.title, eloRating: botOpp.eloRating, archetype: botOpp.archetype },
            true,
            { secondsPerQ: state.secondsPerQ, roundNumber: state.roundNumber, sessionRivalry: state.sessionRivalry, mode: state.mode });
          const timing = startRematchIntro(io, state, newRoomId);
          guestSocket.emit('rematch_accepted', rematchEvent(state, participant, { ...matchPayload, ...timing }));
        } catch (error) {
          failedToStart(error);
        }
      }, Math.random() * 2000 + 1500);
    } else if (invitation.requests.size === 2) {
      try {
        const questions = await loadRematchQuestions(state);
        if (!currentInvitation(io, state, invitation)) return;
        const playerSockets = [state.p1, state.p2].map(player => io.sockets.sockets.get(player.socketId));
        if (playerSockets.some(socket => !socket) || [state.p1, state.p2].some(player => hasActiveMatch(player.userId))) {
          return endRematch(io, state, 'unavailable', true);
        }
        const newRoomId = 'room_' + randomUUID();

        for (const playerSocket of playerSockets) {
          playerSocket.leave(roomId);
          playerSocket.join(newRoomId);
          playerSocket.activeRoomId = newRoomId;
        }

        const p1WinsCount = state.rivalryRecord ? (state.rivalryRecord.players[0]?.toString() === state.p1.userId.toString() ? state.rivalryRecord.scoreA : state.rivalryRecord.scoreB) : 0;
        const p2WinsCount = state.rivalryRecord ? (state.rivalryRecord.players[1]?.toString() === state.p2.userId.toString() ? state.rivalryRecord.scoreB : state.rivalryRecord.scoreA) : 0;

        const prompts = publicQuestions(questions);
        const p1Payload = {
          roomId: newRoomId, subject: state.subject, questions: prompts, isBotMatch: false,
          roundNumber: state.roundNumber || 2,
          isDuel: true,
          rivalry: state.rivalryRecord ? {
            scoreHost: p1WinsCount,
            scoreGuest: p2WinsCount,
            totalDuels: state.rivalryRecord.totalDuels,
            streak: state.rivalryRecord.currentStreak,
          } : null,
          player: { id: state.p1.userId, username: state.p1.username, avatarSeed: state.p1.avatarSeed },
          opponent: { id: state.p2.userId, username: state.p2.username, avatarSeed: state.p2.avatarSeed }
        };
        const p2Payload = {
          roomId: newRoomId, subject: state.subject, questions: prompts, isBotMatch: false,
          roundNumber: state.roundNumber || 2,
          isDuel: true,
          rivalry: state.rivalryRecord ? {
            scoreHost: p2WinsCount,
            scoreGuest: p1WinsCount,
            totalDuels: state.rivalryRecord.totalDuels,
            streak: state.rivalryRecord.currentStreak,
          } : null,
          player: { id: state.p2.userId, username: state.p2.username, avatarSeed: state.p2.avatarSeed },
          opponent: { id: state.p1.userId, username: state.p1.username, avatarSeed: state.p1.avatarSeed }
        };

        initializeMatch(newRoomId, state.subject, questions, state.p1, state.p2, false, {
          secondsPerQ: state.secondsPerQ, roundNumber: state.roundNumber, sessionRivalry: state.sessionRivalry,
          isDuel: true, duelCode: state.duelCode, mode: state.mode
        });
        const timing = startRematchIntro(io, state, newRoomId);
        io.to(state.p1.socketId).emit('rematch_accepted', rematchEvent(state, state.p1, { ...p1Payload, ...timing }));
        io.to(state.p2.socketId).emit('rematch_accepted', rematchEvent(state, state.p2, { ...p2Payload, ...timing }));
      } catch (error) {
        failedToStart(error);
      }
    }
  });

  socket.on('cancel_rematch', data => {
    const { roomId, requestId } = data || {};
    const state = rematchState.get(roomId);
    if (!state || socket.rematchRoomId !== roomId) return;
    const userId = String(socket.user?.id || socket.user?.userId || '');
    const consent = state.invitation?.requests.get(userId);
    if (consent && consent.requestId === requestId) {
      endRematch(io, state, 'cancelled');
    }
  });

  socket.on('leave_rematch', data => {
    const state = rematchState.get(data?.roomId);
    if (state && socket.rematchRoomId === state.roomId) endRematch(io, state, 'left', true);
  });

  socket.on('send_reaction', (data) => {
    const { roomId, emoji } = data || {};
    if (!roomId || !emoji) return;

    const match = activeMatches[roomId];
    const currentRound = match ? (match.currentQuestionIndex || 0) : 0;
    const limitKey = `${roomId}:${socket.id}`;
    const limitResult = emoteRateLimiter.consume(limitKey, currentRound);
    if (!limitResult.allowed) return;

    socket.to(roomId).emit('receive_reaction', { emoji, senderId: socket.user?.userId || socket.id });
  });

  socket.on('disconnect', () => {
    const results = rematchState.get(socket.rematchRoomId);
    if (results) endRematch(io, results, 'left', true);
    const userId = socket.user?.id || socket.user?.userId;
    if (!userId) return;

    const roomId = activeMatchByUser[userId];
    if (!roomId) return;

    const match = activeMatches[roomId];
    if (!match || match.status !== 'active') return;

    const player = match.players[userId];
    if (!player || player.socketId !== socket.id) return;

    player.connected = false;
    io.to(roomId).emit('player:connection', { userId, connected: false });

    const timerKey = `${roomId}:${userId}`;
    if (disconnectGraceTimers.has(timerKey)) {
      clearTimeout(disconnectGraceTimers.get(timerKey));
      disconnectGraceTimers.delete(timerKey);
    }

    const timer = setTimeout(() => {
      disconnectGraceTimers.delete(timerKey);
      if (!activeMatches[roomId] || activeMatches[roomId].status !== 'active') return;

      const opponent = Object.values(match.players).find(p => p.userId !== userId);
      const oppTimerKey = opponent ? `${roomId}:${opponent.userId}` : null;
      const oppHasGraceTimer = oppTimerKey ? disconnectGraceTimers.has(oppTimerKey) : false;

      if (!opponent || (!opponent.connected && oppHasGraceTimer)) {
        finishMatchAbandoned(io, roomId);
      } else {
        finishMatchForfeit(io, roomId, userId, opponent.userId);
      }
    }, GRACE_PERIOD_MS);

    disconnectGraceTimers.set(timerKey, timer);
  });
};

const getMatchByRoomId = (roomId) => activeMatches[roomId] || null;
const hasActiveMatch = userId => getMatchByRoomId(activeMatchByUser[userId])?.status === 'active';

module.exports = { initializeMatch, startMatchIntro, startQuestionTimer, setupGameplaySockets, activeMatches, getMatchByRoomId, hasActiveMatch };

