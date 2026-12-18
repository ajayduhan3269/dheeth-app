export const INTRO_MS = 3500;
export const IMPACT_MS = 410;
export const COUNTDOWN_MS = [660, 1500, 2340, 3180];

// Before the first sync, use the time remaining in the server's event so
// even a phone with a different wall clock starts on the right beat.
export function introDeadline({ introEndsAt, serverNow }, now, offset) {
  if (!introEndsAt) return now + INTRO_MS;
  const skew = offset ?? (Number.isFinite(serverNow) ? now - serverNow : 0);
  return Math.min(now + INTRO_MS, introEndsAt + skew);
}

// Initial duels list the host first. Rematches already list the viewer first.
export function rivalryWins(rivalry, playerId) {
  if (!rivalry) return null;
  const { hostId, scoreHost, scoreGuest } = rivalry;
  return hostId && hostId !== String(playerId)
    ? { mine: scoreGuest, theirs: scoreHost }
    : { mine: scoreHost, theirs: scoreGuest };
}

export function introCue(elapsed) {
  if (elapsed >= COUNTDOWN_MS[3]) return 'GO!';
  if (elapsed >= COUNTDOWN_MS[2]) return '1';
  if (elapsed >= COUNTDOWN_MS[1]) return '2';
  if (elapsed >= COUNTDOWN_MS[0]) return '3';
  return 'Get ready';
}
