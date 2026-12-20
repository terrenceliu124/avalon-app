import React, { useEffect, useRef, useState } from 'react';
import { clearSeat } from '../seatStorage';
import { useGame } from '../context/GameContext';
import { PAGE_BACKGROUND, cardTexturedStyle } from '../assets';
import PlayerAvatar from '../components/PlayerAvatar';

export default function GameOverPage() {
  const { dispatch, state, socket } = useGame();
  const { room, devMode, devWinner } = state;

  const [pending, setPending] = useState(null);
  const active = useRef(true);
  useEffect(() => {
    active.current = true;
    return () => { active.current = false; };
  }, []);
  const online = room.players.filter(p => !p.isBot && p.connected !== false);
  const organizer = online.find(p => p.id === room.host) || online[0];
  const canCreate = organizer?.name === state.player?.name;

  function changeRoom(event) {
    if (pending) return;
    if (!socket.connected) {
      dispatch({ type: 'SET_ERROR', message: 'Reconnect to change rooms.' });
      return;
    }
    dispatch({ type: 'CLEAR_ERROR' });
    setPending(event);
    socket.timeout(6000).emit(event, { roomCode: room.code }, (timeout, reply) => {
      if (!active.current) return;
      setPending(null);
      if (timeout || reply?.error || !reply) {
        dispatch({ type: 'SET_ERROR', message: reply?.error || 'No response. Please try again.' });
        return;
      }
      // A rematch arrives as a private seat event on each existing connection.
      if (event === 'leave_finished_room') {
        window.history.replaceState({}, '', window.location.pathname);
        clearSeat(true);
        dispatch({ type: 'RESET', joinName: state.player.name });
      }
    });
  }

  const isGoodWin = devMode && devWinner !== null ? devWinner === 'good' : room.winner === 'good';

  const bgStyle = PAGE_BACKGROUND ? { backgroundImage: `url(${PAGE_BACKGROUND})` } : undefined;

  return (
    <div className="page" style={bgStyle}>
      <div className={`card ${isGoodWin ? 'game-over-glow-good' : 'game-over-glow-evil'}`} style={{ textAlign: 'center', ...cardTexturedStyle }}>
        <h1 className={`${isGoodWin ? 'winner-good' : 'winner-evil'} winner-reveal`}>
          {isGoodWin ? 'The Light Prevails!' : 'Darkness Triumphs!'}
        </h1>
        <img
          src={isGoodWin ? '/assets/backgrounds/goodWin.png' : '/assets/backgrounds/evilWin.png'}
          alt={isGoodWin ? 'Good wins' : 'Evil wins'}
          style={{ width: '100%', borderRadius: 8, marginTop: 12 }}
        />
        {room.gameOverReason && (
          <p style={{ marginTop: 8 }}>{room.gameOverReason}</p>
        )}
        {room.assassinationTarget && (
          <p style={{ marginTop: 8, color: '#888' }}>
            The Assassin struck: <strong>{room.assassinationTarget}</strong>
          </p>
        )}
      </div>

      <div className="card" style={cardTexturedStyle}>
        <h3>The Unmasking</h3>
        <ul className="player-list">
          {(room.revealedPlayers || room.players).map(p => (
            <li key={p.name}>
              <PlayerAvatar name={p.name} emoji={p.avatar} />
              <span>{p.name}</span>
              <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                <span className={`badge badge-${p.team || 'good'}`}>{p.role || '?'}</span>
              </div>
            </li>
          ))}
        </ul>
      </div>

      <div className="card" style={cardTexturedStyle}>
        {state.error && <p role="alert">{state.error}</p>}
        {canCreate ? (
          <>
            <p>Bring all {online.length} online {online.length === 1 ? 'player' : 'players'} into the new room in the same order.</p>
            <button className="btn btn-primary" disabled={!!pending} onClick={() => changeRoom('rematch')}>
              {pending === 'rematch' ? 'Creating…' : 'Create new room'}
            </button>
          </>
        ) : (
          <p>You’ll join automatically when {organizer?.name || 'the host'} creates the next room.</p>
        )}
        <button className="btn btn-ghost" disabled={!!pending} onClick={() => changeRoom('leave_finished_room')}>
          Join another room
        </button>
      </div>
    </div>
  );
}
