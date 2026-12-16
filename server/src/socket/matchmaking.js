const { randomUUID } = require('node:crypto');
const Question = require('../models/Question');
const User = require('../models/User');
const { initializeMatch, startQuestionTimer, hasActiveMatch } = require('./gameplay');
const { botEngine } = require('../services/botEngine');
const { publicQuestions } = require('../services/matchPayload');
const {
  VALID_CATEGORIES,
  buildQuestionFilter,
  getCategoriesForTrack,
} = require('../config/examsConfig');

const BOT_WAIT_MS = 5000;
const QUESTIONS_PER_MATCH = 5;
const queues = new Map();
const searchesByUser = new Map();
const userIdOf = user => user.userId || user.id;

function isCurrent(search) {
  return search.socket.connected && searchesByUser.get(search.userId) === search;
}

function leaveQueue(search) {
  clearTimeout(search.botTimeout);
  if (queues.get(search.queueKey) === search) queues.delete(search.queueKey);
}

function clearSearch(search) {
  if (!search) return;
  leaveQueue(search);
  if (searchesByUser.get(search.userId) === search) searchesByUser.delete(search.userId);
}

function notify(search, phase, message) {
  search.socket.emit('matchmaking_status', {
    requestId: search.requestId, phase, subject: search.subject, message
  });
}

function failSearch(search, message) {
  if (!isCurrent(search)) return;
  clearSearch(search);
  notify(search, 'failed', message);
  if (search.requestId === undefined) search.socket.emit('error', { message });
}

async function selectQuestions(subject, category, seenIds) {
  const questions = await Question.aggregate([
    { $match: { subject, category, _id: { $nin: seenIds } } },
    { $sample: { size: QUESTIONS_PER_MATCH } }
  ]);

  // Repeat relevant questions if needed, using the existing subject-only fallback last.
  for (const scope of [{ subject, category }, { subject }]) {
    if (questions.length >= QUESTIONS_PER_MATCH) break;
    const more = await Question.aggregate([
      { $match: { ...scope, _id: { $nin: questions.map(question => question._id) } } },
      { $sample: { size: QUESTIONS_PER_MATCH - questions.length } }
    ]);
    questions.push(...more);
  }

  return questions;
}

function profile(player) {
  const { username, avatarSeed, title } = player.user;
  return { id: userIdOf(player.user), username, avatarSeed, title };
}

function commitMatch(io, p1, p2, subject, category, questions) {
  const isBotMatch = !p2.socket;
  const roomId = (isBotMatch ? 'room_bot_' : 'room_') + randomUUID();

  function enter(player) {
    const { id, ...playerProfile } = profile(player);
    if (player.socket) {
      clearSearch(searchesByUser.get(String(id)));
      player.socket.join(roomId);
      player.socket.activeRoomId = roomId;
    }
    return {
      ...playerProfile, userId: id, socketId: player.socketId,
      targetState: player.targetState, eloRating: player.user.eloRating || 1200, archetype: player.user.archetype
    };
  }

  initializeMatch(roomId, subject, questions, enter(p1), enter(p2), isBotMatch);
  const base = { roomId, subject, questions: publicQuestions(questions), isBotMatch, mode: category };
  for (const [player, opponent] of [[p1, p2], [p2, p1]]) {
    player.socket?.emit('match_found', {
      ...base, targetState: player.targetState, player: profile(player),
      opponent: opponent.socket ? profile(opponent) : { ...opponent.user, isBot: true }
    });
  }
  setTimeout(() => startQuestionTimer(io, roomId), 3500);
}

async function startHumanMatch(io, p1, p2, subject, category) {
  const searches = [p1.search, p2.search].filter(Boolean);
  const players = [p1, p2];
  const error = message => {
    if (searches.length) searches.forEach(search => failSearch(search, message));
    else players.forEach(player => player.socket.emit('error', { message }));
  };

  try {
    const seenIds = [...(p1.user.seenIds || []), ...(p2.user.seenIds || [])];
    const questions = await selectQuestions(subject, category, seenIds);

    if (searches.some(search => !isCurrent(search)) || players.some(player => !player.socket.connected)) {
      return error('The other player left the search. Try again.');
    }
    if (players.some(player => hasActiveMatch(userIdOf(player.user)))) {
      return error('A player is already in a match. Try again.');
    }
    if (!questions.length) return error(`No questions found for ${subject}. Choose another subject or retry.`);
    commitMatch(io, p1, p2, subject, category, questions);
  } catch (err) {
    console.error('Could not prepare human match:', err);
    error('Could not start the match. Try again.');
  }
}

async function startBotMatch(io, search, player) {
  leaveQueue(search);
  notify(search, 'starting_bot');
  try {
    const questions = await selectQuestions(search.subject, search.category, player.user.seenIds);
    if (!isCurrent(search)) return;
    if (hasActiveMatch(search.userId)) return failSearch(search, 'You already have an active match.');
    if (!questions.length) return failSearch(search, `No questions found for ${search.subject}. Choose another subject or retry.`);
    const bot = botEngine.generateBotProfile(player.user, search.subject, search.category, search.examTrack);
    commitMatch(io, player, { socketId: 'bot_socket_id', user: { ...bot, id: 'bot' } }, search.subject, search.category, questions);
  } catch (err) {
    console.error('Could not prepare bot match:', err);
    failSearch(search, 'Could not start the bot match. Try again.');
  }
}

async function queuePlayer(io, search, randomSubject) {
  const { socket, userId, category } = search;
  const user = await User.findById(userId);
  if (!isCurrent(search)) return;
  search.examTrack = user?.examTrack || search.examTrack || null;

  if (randomSubject) {
    const activeCategory = category;
    const distinctFilter = activeCategory === 'gs' && search.examTrack
      ? buildQuestionFilter({ category: activeCategory, examTrack: search.examTrack })
      : { category: activeCategory };
    let subjects = await Question.distinct('subject', distinctFilter);
    if (!isCurrent(search)) return;
    if (!subjects.length && activeCategory === 'gs') {
      subjects = await Question.distinct('subject', { category: activeCategory });
      if (!isCurrent(search)) return;
    }
    if (!subjects.length && search.examTrack) {
      const trackCats = getCategoriesForTrack(search.examTrack);
      for (const altCat of trackCats) {
        if (altCat === activeCategory) continue;
        const altFilter = altCat === 'gs'
          ? buildQuestionFilter({ category: altCat, examTrack: search.examTrack })
          : { category: altCat };
        const altSubjects = await Question.distinct('subject', altFilter);
        if (!isCurrent(search)) return;
        if (altSubjects.length) {
          subjects = altSubjects;
          search.category = altCat;
          break;
        }
      }
    }
    if (!subjects.length && !search.examTrack) {
      subjects = await Question.distinct('subject');
      if (!isCurrent(search)) return;
    }
    if (!subjects.length) return failSearch(search, 'No subjects are ready for Quick Match.');
    search.subject = subjects[Math.floor(Math.random() * subjects.length)];
    socket.emit('quick_match_redirect', { subject: search.subject, mode: search.category });
  }

  const player = {
    socketId: socket.id,
    socket,
    search,
    targetState: search.targetState,
    user: {
      ...socket.user,
      avatarSeed: user?.equippedAvatar || user?.avatarSeed || 'default-seed',
      title: user?.title || 'Novice',
      eloRating: user?.eloRating || 1200,
      seenIds: user?.seenQuestions || []
    }
  };

  if (hasActiveMatch(userId)) return failSearch(search, 'You already have an active match.');
  const resolvedCategory = search.category;
  search.queueKey = JSON.stringify([resolvedCategory, search.subject]);
  const waiting = queues.get(search.queueKey);
  if (waiting && isCurrent(waiting)) {
    leaveQueue(waiting);
    notify(waiting, 'starting_match');
    notify(search, 'starting_match');
    await startHumanMatch(io, waiting.player, player, search.subject, resolvedCategory);
    return;
  }

  if (waiting) clearSearch(waiting);
  search.player = player;
  queues.set(search.queueKey, search);
  notify(search, 'searching');
  search.botTimeout = setTimeout(() => {
    if (isCurrent(search)) void startBotMatch(io, search, player);
  }, BOT_WAIT_MS);
}

const handleMatchmaking = (io, socket) => {
  const userId = String(userIdOf(socket.user));

  function start({ subject, mode = 'tech', targetState, requestId } = {}, ack, randomSubject) {
    const reply = typeof ack === 'function' ? ack : () => {};
    if (!VALID_CATEGORIES.includes(mode) || (!randomSubject && (typeof subject !== 'string' || !subject.trim()))) {
      const message = 'Select a valid subject and category to start matching.';
      reply({ ok: false, message });
      if (requestId === undefined) socket.emit('error', { message });
      return;
    }

    const previous = searchesByUser.get(userId);
    if (previous?.socket === socket && requestId !== undefined && previous.requestId === requestId) {
      reply({ ok: true });
      return;
    }
    if (previous && previous.socket !== socket) failSearch(previous, 'Search continued in another tab.');
    clearSearch(previous);
    const search = { socket, userId, requestId, subject, targetState, category: mode };
    searchesByUser.set(userId, search);
    reply({ ok: true });
    queuePlayer(io, search, randomSubject).catch(err => {
      console.error('Matchmaking search failed:', err);
      failSearch(search, 'Could not search for a match. Try again.');
    });
  }

  socket.on('join_queue', (options, ack) => start(options, ack, false));
  socket.on('quick_match', (options, ack) => start(options, ack, true));

  socket.on('send_match_request', ({ friendId, subject, mode }) => {
    const friendSocketId = global.connectedUsers?.get(friendId);
    
    if (friendSocketId) {
      io.to(friendSocketId).emit('match_request_received', {
        userId: socket.user.id || socket.user.userId,
        username: socket.user.username,
        subject,
        mode
      });
    } else {
      socket.emit('error', { message: 'User is offline' });
    }
  });

  socket.on('accept_match_request', async ({ senderId, subject, mode }) => {
    const senderSocketId = global.connectedUsers?.get(senderId);
    
    if (senderSocketId) {
      const senderSocket = io.sockets.sockets.get(senderSocketId);
      if (senderSocket) {
        
        const fetchUserData = async (usrSocket) => {
          const uId = usrSocket.user.id || usrSocket.user.userId;
          const dbUser = await User.findById(uId);
          return {
            socketId: usrSocket.id,
            socket: usrSocket,
            user: { 
              ...usrSocket.user, 
              avatarSeed: dbUser?.equippedAvatar || dbUser?.avatarSeed || 'default-seed',
              title: dbUser?.title || 'Novice',
              seenIds: dbUser?.seenQuestions || []
            }
          };
        };

        const p1 = await fetchUserData(senderSocket);
        const p2 = await fetchUserData(socket);
        
        await startHumanMatch(io, p1, p2, subject, mode);
      }
    } else {
      socket.emit('error', { message: 'Sender is offline or disconnected' });
    }
  });

  socket.on('decline_match_request', ({ senderId }) => {
    const senderSocketId = global.connectedUsers?.get(senderId);
    
    if (senderSocketId) {
      io.to(senderSocketId).emit('match_request_declined', {
        userId: socket.user.id || socket.user.userId
      });
    }
  });

  function cancel({ requestId } = {}) {
    const search = searchesByUser.get(userId);
    if (search?.socket === socket && (requestId === undefined || search.requestId === requestId)) clearSearch(search);
  }

  socket.on('cancel_search', cancel);
  socket.on('disconnect', () => cancel());
};

module.exports = { handleMatchmaking };
