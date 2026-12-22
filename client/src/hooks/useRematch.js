import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { socket } from '../socket';
import { sounds } from '../utils/sound';

const idle = { phase: 'idle', acceptedCount: 0, opponentRequested: false, message: '' };

export default function useRematch({ roomId, opponent, originalSubject }) {
  const opponentId = opponent?.id;
  const navigate = useNavigate();
  const [state, setState] = useState(idle);
  const pending = useRef(null);
  const left = useRef(false);

  useEffect(() => {
    let navigationTimer;
    function leaveResults() {
      if (left.current) return;
      left.current = true;
      clearTimeout(navigationTimer);
      if (socket.connected) socket.emit('leave_rematch', { roomId, requestId: pending.current });
      pending.current = null;
    }
    function onStatus(data) {
      if (left.current || data.sourceRoomId !== roomId) return;
      if (data.requestId && data.requestId !== pending.current) return;
      const opponentRequested = data.requestedByUserIds?.includes(String(opponentId));
      setState(current => ({ ...current, acceptedCount: data.acceptedCount, opponentRequested, message: '' }));
    }
    function onAccepted(data) {
      if (left.current || data.sourceRoomId !== roomId || !pending.current || data.requestId !== pending.current) return;
      clearTimeout(navigationTimer);
      function enterMatch() {
        left.current = true;
        pending.current = null;
        // Keep the original queue choice local to the player who switched subjects.
        const matchData = originalSubject ? { ...data, originalSubject } : data;
        navigate('/match', { state: { matchData, remountKey: data.roomId }, replace: true });
      }
      if (data.introEndsAt) return enterMatch();
      // Older servers do not provide a shared intro deadline.
      setState(current => ({ ...current, phase: 'accepted', message: '' }));
      sounds.capture();
      navigationTimer = setTimeout(enterMatch, 1500);
    }
    function onFailed(data) {
      if (left.current || data.sourceRoomId !== roomId) return;
      if (!data.closed && (data.requestId || pending.current) && data.requestId !== pending.current) return;
      clearTimeout(navigationTimer);
      pending.current = null;
      setState({ ...idle, phase: data.closed ? 'closed' : 'idle', message: data.message });
    }
    function onDisconnect() {
      clearTimeout(navigationTimer);
      pending.current = null;
      setState({ ...idle, phase: 'closed', message: 'The connection was lost. Start a new match from the dashboard.' });
    }
    socket.on('rematch_status', onStatus);
    socket.on('rematch_accepted', onAccepted);
    socket.on('rematch_failed', onFailed);
    socket.on('disconnect', onDisconnect);
    window.addEventListener('pagehide', leaveResults);
    window.addEventListener('popstate', leaveResults);
    return () => {
      clearTimeout(navigationTimer);
      socket.off('rematch_status', onStatus);
      socket.off('rematch_accepted', onAccepted);
      socket.off('rematch_failed', onFailed);
      socket.off('disconnect', onDisconnect);
      window.removeEventListener('pagehide', leaveResults);
      window.removeEventListener('popstate', leaveResults);
      if (pending.current) leaveResults();
    };
  }, [navigate, roomId, opponentId, originalSubject]);

  function request() {
    if (pending.current || left.current || state.phase === 'closed') return;
    sounds.prepare();
    if (!socket.connected) {
      setState({ ...idle, message: 'Reconnect to request a rematch.' });
      return;
    }
    const requestId = window.crypto?.randomUUID?.() || `${Date.now()}-${Math.random()}`;
    pending.current = requestId;
    setState(current => ({ ...current, phase: 'waiting', message: '' }));
    socket.emit('request_rematch', { roomId, requestId });
  }

  function cancel() {
    const requestId = pending.current;
    if (!requestId) return;
    pending.current = null;
    setState({ ...idle, message: 'Rematch cancelled.' });
    if (socket.connected) socket.emit('cancel_rematch', { roomId, requestId });
  }

  function leaveFor(path) {
    left.current = true;
    if (socket.connected) socket.emit('leave_rematch', { roomId, requestId: pending.current });
    pending.current = null;
    navigate(path);
  }

  return { ...state, request, cancel, leaveFor };
}
