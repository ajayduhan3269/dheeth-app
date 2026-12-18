import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { socket } from '../socket';
import { sounds } from '../utils/sound';

const QuickMatchContext = createContext(null);

export const useQuickMatch = () => useContext(QuickMatchContext);

export function QuickMatchProvider({ children }) {
  const [search, setSearch] = useState(null);
  const current = useRef(null);
  const nextRequestId = useRef(0);
  const { pathname } = useLocation();
  const navigate = useNavigate();

  const updateSearch = useCallback(next => {
    current.current = next;
    setSearch(next);
  }, []);

  const cancelSearch = useCallback(() => {
    const pending = current.current;
    if (pending && pending.phase !== 'failed' && socket.connected) {
      socket.emit('cancel_search', { requestId: pending.requestId });
    }
    if (pending) updateSearch(null);
  }, [updateSearch]);

  const startSearch = useCallback(intent => {
    if (current.current && current.current.phase !== 'failed') return;
    sounds.prepare();
    const requestId = String(++nextRequestId.current);
    const pending = { intent, requestId, subject: intent.subject, phase: 'preparing' };
    if (!socket.connected) {
      updateSearch({ ...pending, phase: 'failed', message: 'Connecting to the arena. Try again in a moment.' });
      return;
    }

    updateSearch(pending);
    const event = intent.subject ? 'join_queue' : 'quick_match';
    socket.timeout(7000).emit(event, { ...intent, requestId }, (error, reply) => {
      const active = current.current;
      if (active?.requestId !== requestId || active.phase !== 'preparing') return;
      if (error || !reply?.ok) {
        if (error && socket.connected) socket.emit('cancel_search', { requestId });
        updateSearch({ ...active, phase: 'failed', message: reply?.message || 'Could not reach the arena. Try again.' });
      }
    });
  }, [updateSearch]);

  useEffect(() => {
    function handleStatus(status) {
      const active = current.current;
      if (!active || active.phase === 'failed' || status.requestId !== active.requestId) return;
      updateSearch({ ...active, phase: status.phase, subject: status.subject || active.subject, message: status.message });
    }
    function handleDisconnect() {
      const active = current.current;
      if (active && active.phase !== 'failed') {
        updateSearch({ ...active, phase: 'failed', message: 'Connection lost. Try again when you’re back online.' });
      }
    }
    function handleMatchFound(payload) {
      cancelSearch();
      navigate('/match', { state: { matchData: payload } });
    }

    socket.on('matchmaking_status', handleStatus);
    socket.on('disconnect', handleDisconnect);
    socket.on('match_found', handleMatchFound);
    return () => {
      socket.off('matchmaking_status', handleStatus);
      socket.off('disconnect', handleDisconnect);
      socket.off('match_found', handleMatchFound);
    };
  }, [cancelSearch, navigate, updateSearch]);

  useEffect(() => {
    if (pathname !== '/dashboard') cancelSearch();
  }, [pathname, cancelSearch]);

  return <QuickMatchContext.Provider value={{ search, startSearch, cancelSearch }}>{children}</QuickMatchContext.Provider>;
}
