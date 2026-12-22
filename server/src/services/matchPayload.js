// Keep the wire format separate from the server's question and player records.
function publicQuestion(question) {
  const { _id, questionText, options, hasDiagram, diagramUrl } = question;
  const choices = Object.fromEntries(['a', 'b', 'c', 'd']
    .filter(key => typeof options?.[key] === 'string')
    .map(key => [key, options[key]]));
  return { _id, questionText, options: choices, hasDiagram, diagramUrl };
}

function publicQuestions(questions) {
  return questions.map(publicQuestion);
}

function scoreOf(player) {
  const { score, correctAnswers, currentStreak } = player;
  return { score, correctAnswers, currentStreak };
}

function captureRoundScores(match) {
  return Object.fromEntries(Object.entries(match.players).map(([id, player]) => [id, scoreOf(player)]));
}

function publicPlayers(match, viewerUserId) {
  return Object.fromEntries(Object.entries(match.players).map(([id, player]) => {
    const { userId, username, avatarSeed, title, connected } = player;
    // A player may see their own points after submitting. Opponent points
    // stay at the previous round total until the round closes.
    const scores = match.roundPhase === 'active' && id !== String(viewerUserId)
      ? match.roundStartScores[id]
      : scoreOf(player);
    return [id, { userId, username, avatarSeed, title, connected, ...scores }];
  }));
}

function selectedOption(answer) {
  return typeof answer === 'string' ? answer : answer?.selectedOption ?? null;
}

function revealedRound(match) {
  if (match.roundPhase !== 'revealed') return null;
  const questionIndex = match.currentQuestionIndex;
  const { correctOption, explanation, solutionDiagramUrls } = match.questions[questionIndex];
  const answers = Object.fromEntries(Object.entries(match.players).map(([id, player]) => [
    id, selectedOption(player.answers?.[questionIndex])
  ]));
  return { questionIndex, correctOption, explanation, solutionDiagramUrls, players: publicPlayers(match), answers };
}

function publicMatchState(match, viewerUserId) {
  const viewer = match.players[viewerUserId];
  const myAnswer = viewer?.answers?.[match.currentQuestionIndex];
  return {
    roomId: match.roomId,
    subject: match.subject,
    ...(viewer?.originalSubject && { originalSubject: viewer.originalSubject }),
    questions: publicQuestions(match.questions),
    players: publicPlayers(match, viewerUserId),
    currentQuestionIndex: match.currentQuestionIndex,
    introEndsAt: match.introEndsAt,
    questionEndsAt: match.questionEndsAt,
    serverNow: Date.now(),
    secondsPerQ: match.secondsPerQ,
    waitingForHost: match.waitingForHost,
    matchPhase: match.waitingForHost ? 'waiting_host' : match.roundPhase,
    isBotMatch: match.isBotMatch,
    isDuel: match.isDuel,
    duelCode: match.duelCode,
    roundNumber: match.roundNumber,
    myAnswer: myAnswer ? {
      selectedOption: selectedOption(myAnswer),
      isCorrect: myAnswer.isCorrect,
      timeSpentMs: myAnswer.timeSpentMs,
    } : null,
    roundReveal: revealedRound(match),
    myPowerupSlot: viewer?.powerupState?.slot || null,
    myEliminatedOptions: viewer?.eliminatedOptionIds || []
  };
}

module.exports = { publicQuestion, publicQuestions, captureRoundScores, publicPlayers, revealedRound, publicMatchState };
