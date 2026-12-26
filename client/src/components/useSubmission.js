import { useEffect, useRef, useState } from 'react';
import { useGame } from '../context/GameContext';

// Never replay a private choice automatically. If the receipt is missing,
// check the authoritative phase and submission markers before allowing retry.
export function useSubmission(event, field) {
  const { socket, state: { room, roomCode, player }, dispatch } = useGame();
  const [pending, setPending] = useState(null);
  const [confirmed, setConfirmed] = useState(false);
  const [warning, setWarning] = useState('');
  const inFlight = useRef(false);
  const round = room.history.length;
  const gameNumber = room.gameNumber ?? 0;

  useEffect(() => {
    inFlight.current = false;
    setPending(null);
    setConfirmed(false);
    setWarning('');
    return () => { inFlight.current = false; };
  }, [roomCode, room.phase, round, gameNumber]);

  function send(value) {
    if (inFlight.current || !socket.connected || !navigator.onLine) return;
    const request = {};
    const id = socket.id;
    inFlight.current = request;
    setPending(value);
    setWarning('');
    const current = () => inFlight.current === request && socket.connected && socket.id === id;
    socket.timeout(3500).emit(event, { roomCode, round, gameNumber, [field]: value }, (error, accepted) => {
      if (!current()) return;
      if (!error && accepted) {
        setConfirmed(true);
        return;
      }
      socket.timeout(4000).emit('sync_room', { roomCode }, (syncError, snapshot) => {
        if (!current()) return;
        if (syncError || !snapshot?.room) return socket.io.engine?.close();
        const updated = snapshot.room;
        dispatch({ type: 'ROOM_UPDATED', room: updated });
        if (updated.phase !== room.phase || updated.history.length !== round || (updated.gameNumber ?? 0) !== gameNumber) return;
        const submitted = event === 'submit_vote' ? updated.votes :
          event === 'submit_quest_card' ? updated.questCards : null;
        if (submitted && Object.hasOwn(submitted, player.name)) return;
        inFlight.current = false;
        setPending(null);
        setWarning('Not recorded. Please try again.');
      });
    });
  }

  return { send, pending, confirmed, warning };
}
