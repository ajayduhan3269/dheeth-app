import { createContext, useContext, useEffect, useState } from 'react';
import { socket } from '../socket';

export const QuickMatchContext = createContext(null);

export const useQuickMatch = () => useContext(QuickMatchContext);

export function useCivilWaiting(enabled) {
  const [rows, setRows] = useState([]);
  useEffect(() => {
    if (!enabled) return;
    let expiry;
    function replace(snapshot) {
      clearTimeout(expiry);
      const now = Date.now();
      const active = snapshot.filter(row => row.expiresAt > now);
      setRows(active);
      if (active.length) {
        const earliest = Math.min(...active.map(row => row.expiresAt));
        expiry = setTimeout(() => replace(active), earliest - now);
      }
    }
    function receive(snapshot) {
      const now = Date.now();
      replace(snapshot.map(row => ({ ...row, expiresAt: now + row.remainingMs })));
    }
    const clear = () => replace([]);
    const watch = () => socket.emit('civil:watch', true);
    socket.on('civil:waiting', receive);
    socket.on('connect', watch);
    socket.on('disconnect', clear);
    if (socket.connected) watch();
    return () => {
      socket.off('civil:waiting', receive);
      socket.off('connect', watch);
      socket.off('disconnect', clear);
      if (socket.connected) socket.emit('civil:watch', false);
      clear();
    };
  }, [enabled]);
  return enabled ? rows : [];
}
