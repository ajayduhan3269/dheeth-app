const User = require('../models/User');

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;
const IST_OFFSET_MS = 5.5 * HOUR_MS;

function getCivilEvent(availableSubjects, now = Date.now()) {
  const subjects = [...new Set(availableSubjects)]
    .filter(subject => typeof subject === 'string' && subject.trim())
    .sort();
  if (!subjects.length) return null;

  const serverNow = Number(now);
  const dayIndex = Math.floor((serverNow + IST_OFFSET_MS) / DAY_MS);
  const midnight = dayIndex * DAY_MS - IST_OFFSET_MS;
  return {
    day: new Date(dayIndex * DAY_MS).toISOString().slice(0, 10),
    serverNow,
    subject: subjects.at(dayIndex % subjects.length),
    startsAt: midnight + 21 * HOUR_MS,
    endsAt: midnight + 22 * HOUR_MS,
    resetsAt: midnight + DAY_MS,
    dailyCoins: 25,
    hourCoins: 40,
  };
}

async function claimOnce(userId, day, field, coins) {
  const other = field === 'civilDailyClaimed' ? 'civilHourClaimed' : 'civilDailyClaimed';
  try {
    // ISO dates sort chronologically. $not includes users missing either marker.
    // An older match cannot pay out after either bonus has advanced to a new day.
    const result = await User.updateOne({
      _id: userId,
      [field]: { $not: { $gte: day } },
      [other]: { $not: { $gt: day } },
    }, {
      $set: { [field]: day },
      $inc: { coins },
    });
    return result.modifiedCount === 1 ? coins : 0;
  } catch (error) {
    console.error('Could not award Civil event bonus:', field, error);
    return 0;
  }
}

async function claimCivilBonuses(userId, event, { correctAnswers, isWinner, isBotMatch, questionCount }) {
  if (!event || !userId || userId === 'bot' || userId === 'bot_user_id' || questionCount !== 5) {
    return { daily: 0, hour: 0 };
  }

  // Eligibility belongs to the match start, even if the final question ends later.
  const duringHour = event.serverNow >= event.startsAt && event.serverNow < event.endsAt;
  const [daily, hour] = await Promise.all([
    correctAnswers >= 3 ? claimOnce(userId, event.day, 'civilDailyClaimed', event.dailyCoins) : 0,
    duringHour && isWinner && !isBotMatch ? claimOnce(userId, event.day, 'civilHourClaimed', event.hourCoins) : 0,
  ]);
  return { daily, hour };
}

module.exports = { getCivilEvent, claimCivilBonuses };
