export const TRAIL_MS = 339;
const COUNT_MS = 205;

// Before the round closes only the player's own answer can have a verdict.
export function optionState(option, selected, verdict, revealedAnswer, eliminated) {
  if (revealedAnswer) {
    if (option === revealedAnswer) return 'correct';
    return option === selected ? 'wrong' : 'dim';
  }
  if (option === selected) return verdict || 'locked';
  return eliminated ? 'eliminated' : 'idle';
}

// Animate the display only. The actual score and leader always come from the server.
export function scoreAtTime(total, earned, elapsed) {
  const progress = Math.min(1, Math.max(0, (elapsed - TRAIL_MS) / COUNT_MS));
  return Math.max(0, total - earned) + Math.round(Math.min(total, earned) * (1 - (1 - progress) ** 3));
}

export function scoreTrailPath(area, tile, score) {
  const x = score.left - area.left + score.width / 2;
  const y = score.bottom - area.top + 4;
  const left = tile.left - area.left;
  const rightColumn = left >= area.width / 2;
  // For a right-hand tile, travel through the gap above the row.
  const sy = tile.top - area.top + (rightColumn ? -8 : tile.height / 2);
  const start = rightColumn ? `M ${left + 7} ${sy + 13} l -13 -13` : `M ${left + 3} ${sy}`;
  return `${start} Q 12 ${sy} 12 ${sy - 16} V ${y + 31} Q 12 ${y} ${x} ${y}`;
}
