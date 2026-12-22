// Only publish exact, playable subjects. A row identifies a single queue entry,
// never an account or a socket. Each watcher excludes all tabs of their account.
function createCivilWaiting(waiting, isAvailable) {
  const watchers = new Map();

  function send(socket, userId, rows) {
    const now = Date.now();
    socket.emit('civil:waiting', rows
      .filter(row => row.userId !== userId && row.deadline > now)
      .map(row => ({
        waitingId: row.waitingId,
        subject: row.subject,
        remainingMs: row.deadline - now,
      })));
  }

  function entries() {
    return [...waiting].filter(row => row.waitingId && isAvailable(row));
  }

  function watch(socket, userId) {
    socket.on('civil:watch', enabled => {
      if (enabled !== true) return watchers.delete(socket);
      watchers.set(socket, userId);
      send(socket, userId, entries());
    });
  }

  function publish() {
    if (!watchers.size) return;
    const rows = entries();
    for (const [socket, userId] of watchers) send(socket, userId, rows);
  }

  function findAlternative(search) {
    let oldest;
    for (const row of entries()) {
      if (row.deadline - Date.now() < 3500 || row.userId === search.userId ||
          !search.available.includes(row.subject) || row.subject === search.subject) continue;
      if (search.groupSubjects.includes(row.subject)) return row;
      oldest ??= row;
    }
    return oldest;
  }

  return { watch, unwatch: socket => watchers.delete(socket), publish, findAlternative };
}

module.exports = { createCivilWaiting };
