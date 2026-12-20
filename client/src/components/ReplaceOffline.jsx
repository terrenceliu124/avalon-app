import React, { useEffect, useState } from 'react';

export default function ReplaceOffline({ player, roomCode, socket }) {
  const [seconds, setSeconds] = useState(Math.max(0, Math.ceil((player.replaceDeadline - Date.now()) / 1000)));
  const [confirm, setConfirm] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    const deadline = player.replaceDeadline;
    const tick = () => {
      const remaining = Math.max(0, Math.ceil((deadline - Date.now()) / 1000));
      setSeconds(remaining);
      if (!remaining) clearInterval(timer);
    };
    const timer = setInterval(tick, 500);
    tick();
    return () => clearInterval(timer);
  }, [player.replaceDeadline]);

  function replace() {
    if (!socket.connected || pending) return;
    setPending(true);
    socket.timeout(5000).emit('replace_offline_player', {
      roomCode, targetPlayerName: player.name,
    }, (timeout, reply) => {
      setPending(false);
      setError(timeout ? 'Check the room before retrying.' : reply?.error || '');
    });
  }

  return (
    <div style={{ flexBasis: '100%', marginTop: 8 }}>
      {seconds > 0 ? (
        <small>Waiting for reconnect · {seconds}s</small>
      ) : confirm ? (
        <>
          <p>Replace {player.name} for the rest of this game? They cannot rejoin. Submitted votes and cards stay. The bot approves and plays Success. If it is the Assassin, it picks a random Good target. This cannot be undone.</p>
          <button className="btn btn-danger" disabled={pending} onClick={replace}>Confirm replacement</button>
          <button className="btn btn-ghost" disabled={pending} onClick={() => setConfirm(false)}>Cancel</button>
          {error && <p role="alert">{error}</p>}
        </>
      ) : (
        <button className="btn btn-ghost" onClick={() => setConfirm(true)}>Replace with bot</button>
      )}
    </div>
  );
}
