const BATCH_SIZE = 10;

// Highway had 23 unlockable levels before duplicate removal. Keep levels 1–10
// unchanged and split the next 60 questions into twelve five-question levels.
// Level 23 and any later additions use the normal batch size.
function journeyBatch(subject, index) {
  if (subject === 'Highway Engineering' && index >= 10) {
    const shortened = Math.min(index - 10, 12);
    return { skip: index * BATCH_SIZE - shortened * 5, size: index < 22 ? 5 : BATCH_SIZE };
  }
  return { skip: index * BATCH_SIZE, size: BATCH_SIZE };
}

module.exports = { BATCH_SIZE, journeyBatch };
