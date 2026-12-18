export function roundDuration(value, fallback = 20) {
  const seconds = Number(value);
  return Number.isFinite(seconds) && seconds > 0 ? seconds : fallback;
}

// Estimate the local time at which the server sent its sync response.
// Keep the offset for subsequent timer_sync events in this match.
export function clockOffset(serverNow, sentAt, receivedAt) {
  return Number.isFinite(serverNow) ? Math.round((sentAt + receivedAt) / 2) - serverNow : 0;
}

export function restoredTimeLeft(payload) {
  const elapsed = payload.myAnswer?.timeSpentMs;
  if (!Number.isFinite(elapsed)) return null;
  return Math.max(0, roundDuration(payload.secondsPerQ) * 1000 - elapsed);
}

// Freeze the remaining milliseconds on tap. Reading the absolute deadline on
// every update also keeps the ring accurate after a backgrounded tab resumes.
export function countdownFrame({ deadline, duration, locked, lockedMs, revealed }, now, reduced = false) {
  const full = duration * 1000;
  const remaining = locked ? lockedMs : revealed ? 0 : deadline ? deadline - now : full;
  const ms = Math.min(full, Math.max(0, remaining ?? 0));
  const seconds = remaining == null ? null : Math.ceil(ms / 1000);
  const phase = locked ? 'locked' : !seconds ? 'empty' : seconds <= 5 ? 'urgent' : seconds <= 10 ? 'warn' : 'calm';
  return {
    seconds,
    phase,
    portion: reduced && seconds ? Math.min(1, seconds / duration) : ms / full,
    nextTickMs: seconds ? ms - (seconds - 1) * 1000 : 0,
  };
}
