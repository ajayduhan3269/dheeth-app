const { randomUUID } = require('node:crypto');
const Question = require('../models/Question');
const User = require('../models/User');
const { initializeMatch, startMatchIntro, hasActiveMatch } = require('./gameplay');
const { botEngine } = require('../services/botEngine');
const { publicQuestions } = require('../services/matchPayload');
const { getCivilGroups } = require('../config/civilGroups');
const { getCivilEvent } = require('../services/civilEvent');
const { createCivilWaiting } = require('./civilWaiting');
const {
  VALID_CATEGORIES,
  buildQuestionFilter,
  getCategoriesForTrack,
} = require('../config/examsConfig');

const BOT_WAIT_MS = 5000;
const CIVIL_OFFER_WAIT_MS = 9000;
const QUESTIONS_PER_MATCH = 5;
const DAILY_CHANGED = 'Today’s Civil Battle has changed. Refresh the dashboard and try again.';
// Only unpaired searches belong here. Set iteration preserves queue order.
const waitingSearches = new Set();
const searchesByUser = new Map();
const civilWaiting = createCivilWaiting(waitingSearches, isAvailable);
const userIdOf = user => user.userId || user.id;

function isCurrent(search) {
  return search.socket.connected && searchesByUser.get(search.userId) === search;
}

function isAvailable(search) {
  return waitingSearches.has(search) && isCurrent(search) &&
    search.deadline > Date.now() && !hasActiveMatch(search.userId);
}

function leaveQueue(search, publish = true) {
  clearTimeout(search.botTimeout);
  if (!waitingSearches.delete(search)) return;
  search.offer = null;
  if (!search.waitingId) return;
  search.waitingId = null;
  for (const other of waitingSearches) {
    if (other.offer?.target !== search) continue;
    other.offer = null;
    notify(other, 'searching', 'That opponent is no longer available. Your search is still active.');
  }
  if (publish) civilWaiting.publish();
}

function clearSearch(search) {
  if (!search) return;
  leaveQueue(search);
  if (searchesByUser.get(search.userId) === search) searchesByUser.delete(search.userId);
}

function notify(search, phase, message, subject = search.subject) {
  const now = Date.now();
  const offer = search.offer;
  search.socket.emit('matchmaking_status', {
    requestId: search.requestId, phase, subject, message,
    ...(phase === 'searching' && {
      remainingMs: Math.max(0, search.deadline - now),
      offer: offer ? {
        id: offer.id, subject: offer.target.subject,
        remainingMs: Math.max(0, Math.min(search.deadline, offer.target.deadline) - now),
      } : null,
    }),
  });
}

function failSearch(search, message) {
  if (!isCurrent(search)) return;
  clearSearch(search);
  notify(search, 'failed', message);
  if (search.requestId === undefined) search.socket.emit('error', { message });
}

function pickSubject(subjects) {
  return subjects.length === 1 ? subjects[0] : subjects[Math.floor(Math.random() * subjects.length)];
}

function resolveSubject(search, subject) {
  if (search.subject) return;
  search.subject = subject;
  search.socket.emit('quick_match_redirect', { subject, mode: search.category });
}

function takeOpponent(search) {
  for (const waiting of waitingSearches) {
    if (!isCurrent(waiting)) {
      clearSearch(waiting);
      continue;
    }
    if (waiting.category !== search.category || !isAvailable(waiting)) continue;
    if (search.joinId && waiting.waitingId !== search.joinId) continue;
    const common = search.subjects.filter(subject => waiting.subjects.includes(subject));
    if (!common.length) continue;

    // Reserve the pair and stop the old timer before any question lookup can yield.
    leaveQueue(waiting);
    return { waiting, subject: pickSubject(common) };
  }
}

async function selectQuestions(subject, category, seenIds) {
  const questions = await Question.aggregate([
    { $match: { subject, category, _id: { $nin: seenIds } } },
    { $sample: { size: QUESTIONS_PER_MATCH } }
  ]);

  // Never fill a Civil match with same-named questions from another category.
  const scopes = [{ subject, category }];
  if (category !== 'tech') scopes.push({ subject });
  for (const scope of scopes) {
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
  // Each player keeps their own queue eligibility even against a Map entrant.
  // Check again here because loading questions or waiting for a bot can cross midnight.
  const now = Date.now();
  const searches = [p1.search, p2.search].filter(Boolean);
  const events = new Map();
  const failed = new Map();
  for (const search of searches) {
    if (!search.civilBank) continue;
    const event = getCivilEvent(search.civilBank, now);
    if (search.featuredDay && (event?.day !== search.featuredDay || event.subject !== subject)) {
      failed.set(search, DAILY_CHANGED);
    } else if (search.featuredDay && questions.length !== QUESTIONS_PER_MATCH) {
      failed.set(search, 'Daily Civil Battle needs five questions. Try another Civil match.');
    } else if (event?.subject === subject && questions.length === QUESTIONS_PER_MATCH) {
      events.set(search, event);
    }
  }
  if (failed.size) {
    for (const [search, message] of failed) failSearch(search, message);
    for (const search of searches) {
      if (failed.has(search)) continue;
      if (search.joinId) failSearch(search, 'That live match is no longer available.');
      else enterQueue(io, search, true);
    }
    return;
  }
  for (const search of searches) resolveSubject(search, subject);
  const isBotMatch = !p2.socket;
  const roomId = (isBotMatch ? 'room_bot_' : 'room_') + randomUUID();
  const originalChoice = player => player.search?.subject && player.search.subject !== subject
    ? { originalSubject: player.search.subject } : {};

  function enter(player) {
    const { id, ...playerProfile } = profile(player);
    if (player.socket) {
      clearSearch(searchesByUser.get(String(id)));
      player.socket.join(roomId);
      player.socket.activeRoomId = roomId;
    }
    return {
      ...playerProfile, ...originalChoice(player), userId: id, socketId: player.socketId,
      civilEvent: events.get(player.search),
      targetState: player.targetState, eloRating: player.user.eloRating || 1200, archetype: player.user.archetype
    };
  }

  initializeMatch(roomId, subject, questions, enter(p1), enter(p2), isBotMatch);
  const base = {
    roomId, subject, questions: publicQuestions(questions), isBotMatch, mode: category,
    ...startMatchIntro(io, roomId)
  };
  for (const [player, opponent] of [[p1, p2], [p2, p1]]) {
    player.socket?.emit('match_found', {
      ...base, targetState: player.targetState, player: profile(player),
      ...originalChoice(player),
      opponent: opponent.socket ? profile(opponent) : { ...opponent.user, isBot: true }
    });
  }
}

async function startHumanMatch(io, p1, p2, subject, category, recoverOnLeave = false) {
  const searches = [p1.search, p2.search].filter(Boolean);
  const players = [p1, p2];
  const error = message => {
    if (searches.length) searches.forEach(search => failSearch(search, message));
    else players.forEach(player => player.socket.emit('error', { message }));
  };

  try {
    const seenIds = [...(p1.user.seenIds || []), ...(p2.user.seenIds || [])];
    const questions = await selectQuestions(subject, category, seenIds);

    if (recoverOnLeave && searches.some(search => !isCurrent(search) || hasActiveMatch(search.userId))) {
      for (const search of searches) {
        if (!isCurrent(search)) continue;
        if (hasActiveMatch(search.userId) || search.joinId) {
          failSearch(search, 'This live match is no longer available.');
        } else {
          // An accepted switch is provisional until both players enter the room.
          // Keep the original subject and deadline, including time spent loading.
          enterQueue(io, search, true);
        }
      }
      return;
    }
    if (searches.some(search => !isCurrent(search)) || players.some(player => !player.socket.connected)) {
      return error('The other player left the search. Try again.');
    }
    if (players.some(player => hasActiveMatch(userIdOf(player.user)))) {
      return error('A player is already in a match. Try again.');
    }
    if (!questions.length && recoverOnLeave) {
      for (const search of searches) {
        if (search.subject !== subject) enterQueue(io, search, true);
        else failSearch(search, `No questions found for ${subject}. Choose another subject.`);
      }
      return;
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
  if (!search.subject) resolveSubject(search, pickSubject(search.subjects));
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

async function queuePlayer(io, search, quickMatch) {
  const { socket, userId, category } = search;
  const civilExact = !quickMatch && category === 'tech' && !search.targetState;
  const [user, bank] = await Promise.all([
    User.findById(userId),
    civilExact || (quickMatch && category === 'tech') ? Question.distinct('subject', { category }) : null,
  ]);
  if (!isCurrent(search)) return;
  search.examTrack = user?.examTrack || search.examTrack || null;
  if (bank && !search.targetState && search.examTrack !== 'ssc_allied') search.civilBank = bank;
  if (search.featuredDay !== undefined) {
    const event = search.civilBank && getCivilEvent(bank);
    if (!event || event.day !== search.featuredDay || event.subject !== search.subject) {
      return failSearch(search, DAILY_CHANGED);
    }
  }

  if (civilExact && bank.includes(search.subject)) {
    search.published = true;
    if (search.allowAlternatives) {
      search.available = bank;
      const group = getCivilGroups(bank).find(item => item.subjects.includes(search.subject));
      search.groupSubjects = group && group.id !== 'other' ? group.subjects : [];
    }
  }
  if (quickMatch && category === 'tech') {
    const available = bank;
    if (search.favourites) {
      const saved = user?.civilFavourites;
      if (search.examTrack !== 'civil_eng' || !Array.isArray(saved) || saved.length > 5) {
        return failSearch(search, 'Select your favourite Civil subjects first.');
      }
      search.subjects = [...new Set(saved)].filter(subject => available.includes(subject));
      if (!search.subjects.length) return failSearch(search, 'No favourites are available. Edit your subjects and try again.');
      search.scopeLabel = search.subjects.length === 1 ? '1 favourite subject' : search.subjects.length + ' favourite subjects';
    } else if (search.groupId) {
      const group = getCivilGroups(available).find(item => item.id === search.groupId);
      if (!group) return failSearch(search, 'This group is unavailable. Choose another Civil group.');
      search.subjects = group.subjects;
      search.scopeLabel = group.name + ' · Any subject';
    } else {
      if (!available.length) return failSearch(search, 'No Civil subjects are ready for Quick Match.');
      search.subjects = available;
      search.scopeLabel = 'Any Civil subject';
    }
  } else if (quickMatch) {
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
    resolveSubject(search, pickSubject(subjects));
  }
  search.subjects ??= [search.subject];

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
  search.player = player;
  enterQueue(io, search);
}

function enterQueue(io, search, resuming = false) {
  const { player } = search;
  if (resuming && search.deadline <= Date.now()) return void startBotMatch(io, search, player);
  const waitMs = resuming ? search.deadline - Date.now() : (search.available ? CIVIL_OFFER_WAIT_MS : BOT_WAIT_MS);
  if (!resuming) search.deadline = Date.now() + waitMs;
  const pair = takeOpponent(search);
  if (pair) {
    const { waiting, subject } = pair;
    notify(waiting, 'starting_match', undefined, subject);
    notify(search, 'starting_match', undefined, subject);
    void startHumanMatch(io, waiting.player, player, subject, search.category, Boolean(search.joinId));
    return;
  }

  if (search.joinId) return failSearch(search, 'That player is no longer waiting. Choose another live match.');
  if (search.published) search.waitingId = randomUUID();
  if (search.available && !resuming) {
    const target = civilWaiting.findAlternative(search);
    if (target) search.offer = { id: randomUUID(), target };
  }
  waitingSearches.add(search);
  notify(search, 'searching', resuming ? 'Match unavailable. Your original search is still active.' : search.scopeLabel);
  search.botTimeout = setTimeout(() => {
    if (isCurrent(search) && waitingSearches.has(search)) void startBotMatch(io, search, player);
  }, waitMs);
  if (search.waitingId) civilWaiting.publish();
}

function respondToOffer(io, search, { action, offerId }) {
  if (!search.offer || search.offer.id !== offerId || !isAvailable(search)) return false;
  const { target } = search.offer;
  if (action === 'decline') {
    search.offer = null;
    notify(search, 'searching');
  } else if (action === 'bot') {
    void startBotMatch(io, search, search.player);
  } else if (action === 'accept') {
    if (!isAvailable(target)) {
      search.offer = null;
      notify(search, 'searching', 'That opponent is no longer available. Your search is still active.');
      return false;
    }
    // A suggestion is not a reservation. Both are still eligible for exact
    // matches until this synchronous claim, before the first database await.
    leaveQueue(search, false);
    leaveQueue(target);
    notify(target, 'starting_match');
    notify(search, 'starting_match', undefined, target.subject);
    void startHumanMatch(io, target.player, search.player, target.subject, 'tech', true);
  } else {
    return false;
  }
  return true;
}

const handleMatchmaking = (io, socket) => {
  const userId = String(userIdOf(socket.user));

  function start({ subject, groupId, mode = 'tech', targetState, requestId, waitingId, allowAlternatives, favourites, featuredDay } = {}, ack, quickMatch) {
    const reply = typeof ack === 'function' ? ack : () => {};
    const invalidFavourites = favourites !== undefined &&
      (favourites !== true || !quickMatch || mode !== 'tech' || subject !== undefined || groupId !== undefined || targetState);
    const invalidDaily = featuredDay !== undefined &&
      (quickMatch || mode !== 'tech' || targetState || waitingId !== undefined || typeof featuredDay !== 'string');
    const invalidGroup = groupId !== undefined &&
      (!quickMatch || mode !== 'tech' || typeof groupId !== 'string' || !groupId.trim() || subject !== undefined);
    const invalidJoin = waitingId !== undefined &&
      (quickMatch || mode !== 'tech' || targetState || typeof waitingId !== 'string' || !waitingId.trim());
    if (invalidFavourites || invalidDaily || invalidJoin || invalidGroup || !VALID_CATEGORIES.includes(mode) || (!quickMatch && (typeof subject !== 'string' || !subject.trim()))) {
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
    const search = {
      socket, userId, requestId, subject: quickMatch ? undefined : subject, groupId, targetState, category: mode,
      favourites, featuredDay, joinId: waitingId,
      allowAlternatives: allowAlternatives === true && !waitingId && featuredDay === undefined,
    };
    searchesByUser.set(userId, search);
    reply({ ok: true });
    queuePlayer(io, search, quickMatch).catch(err => {
      console.error('Matchmaking search failed:', err);
      failSearch(search, 'Could not search for a match. Try again.');
    });
  }

  socket.on('join_queue', (options, ack) => start(options, ack, false));
  socket.on('quick_match', (options, ack) => start(options, ack, true));
  // Old servers ignore this event instead of silently dropping the requested
  // scope from a legacy quick_match or join_queue packet during a rollout.
  socket.on('civil:search', (options, ack) => {
    const flexible = options?.groupId !== undefined || options?.favourites !== undefined;
    if (options?.mode !== 'tech' || (!flexible && options.featuredDay === undefined && options.waitingId === undefined)) {
      if (typeof ack === 'function') ack({ ok: false, message: 'Choose a Civil battle.' });
      return;
    }
    start(options, ack, flexible);
  });
  civilWaiting.watch(socket, userId);
  socket.on('civil:respond', (data, ack) => {
    const search = searchesByUser.get(userId);
    const ok = search?.socket === socket && search.requestId === data?.requestId &&
      Boolean(data) && respondToOffer(io, search, data);
    if (typeof ack === 'function') ack({ ok });
  });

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
  socket.on('disconnect', () => {
    civilWaiting.unwatch(socket);
    cancel();
  });
};

module.exports = { handleMatchmaking };
