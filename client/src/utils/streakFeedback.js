export function shouldCelebrateStreak(previous, current) {
  return Number.isSafeInteger(current)
    && current >= 3
    && current % 3 === 0
    && previous === current - 1;
}
