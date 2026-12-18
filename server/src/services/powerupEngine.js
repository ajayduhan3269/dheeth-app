const crypto = require('crypto');

/**
 * Evaluates round outcome to award EMP Disruptor (50-50) lifelines
 */
function evaluatePowerupGrants(match, roundNumber) {
  const updates = [];
  const pIds = Object.keys(match.players || {});
  if (pIds.length !== 2) return updates;

  const [p1Id, p2Id] = pIds;
  const p1 = match.players[p1Id];
  const p2 = match.players[p2Id];

  // Initialize powerup state container if missing
  [p1, p2].forEach(p => {
    if (!p.powerupState) {
      p.powerupState = {
        slot: null, // { instanceId, type: 'EMP', source, earnedRound, expiresAfterRound, status: 'READY' }
        underdogGrants: 0,
        wrongStreakGrants: 0
      };
    }
    // Check card expiration (expires after completing expiresAfterRound)
    if (p.powerupState.slot && p.powerupState.slot.status === 'READY') {
      if (roundNumber >= p.powerupState.slot.expiresAfterRound) {
        p.powerupState.slot = null;
        updates.push({
          userId: p.userId,
          reason: 'EXPIRED',
          slot: null
        });
      }
    }
  });

  // Calculate grossBaseScore deficit
  const p1Gross = p1.grossBaseScore || 0;
  const p2Gross = p2.grossBaseScore || 0;
  const p1Deficit = Math.max(0, p2Gross - p1Gross);
  const p2Deficit = Math.max(0, p1Gross - p2Gross);

  const playersToCheck = [
    { p: p1, opp: p2, deficit: p1Deficit },
    { p: p2, opp: p1, deficit: p2Deficit }
  ];

  playersToCheck.forEach(({ p, deficit }) => {
    if (!p || p.userId === 'bot') return;
    const state = p.powerupState;
    if (state.slot && state.slot.status === 'READY') {
      return; // Already holding EMP
    }

    // 1. Underdog Deficit Trigger (Deficit >= 150, round >= 2, max 2 grants)
    if (deficit >= 150 && state.underdogGrants < 2 && roundNumber >= 2) {
      state.underdogGrants += 1;
      state.slot = {
        instanceId: `pu_${crypto.randomUUID()}`,
        type: 'EMP',
        source: 'UNDERDOG_DEFICIT',
        earnedRound: roundNumber,
        expiresAfterRound: roundNumber + 2,
        status: 'READY'
      };

      updates.push({
        userId: p.userId,
        reason: 'UNDERDOG_DEFICIT',
        slot: state.slot
      });
      return;
    }

    // 2. Qualifying Two-Wrong Streak Trigger (round >= 2, max 1 grant)
    const prevAnswer = p.answers?.[roundNumber - 2];
    const lastAnswer = p.answers?.[roundNumber - 1];
    if (prevAnswer && lastAnswer && state.wrongStreakGrants < 1 && roundNumber >= 2) {
      const allWrong = [prevAnswer, lastAnswer].every(
        a => !a.isCorrect && !a.isTimeout && (a.timeSpentMs || 0) >= 2000
      );
      if (allWrong) {
        state.wrongStreakGrants += 1;
        state.slot = {
          instanceId: `pu_${crypto.randomUUID()}`,
          type: 'EMP',
          source: 'WRONG_STREAK',
          earnedRound: roundNumber,
          expiresAfterRound: roundNumber + 2,
          status: 'READY'
        };

        updates.push({
          userId: p.userId,
          reason: 'WRONG_STREAK',
          slot: state.slot
        });
      }
    }
  });

  return updates;
}

/**
 * Generates EMP eliminated option IDs for an active question
 */
function applyEmp(question, matchSecret, roundIdx) {
  const correctOpt = (question.correctOption || 'a').toLowerCase();
  const allKeys = Object.keys(question.options || { a: 1, b: 1, c: 1, d: 1 })
    .map(k => k.toLowerCase())
    .filter(k => k !== correctOpt);

  // Shuffle remaining incorrect options uniformly and deterministically per key
  const ranked = [...allKeys].sort((a, b) => {
    const ha = crypto.createHash('sha256').update(`${matchSecret}:emp:${roundIdx}:${a}`).digest();
    const hb = crypto.createHash('sha256').update(`${matchSecret}:emp:${roundIdx}:${b}`).digest();
    return Buffer.compare(ha, hb);
  });

  return ranked.slice(0, 2); // Eliminate up to 2 wrong options
}

module.exports = {
  evaluatePowerupGrants,
  applyEmp
};
