import React, { useCallback, useEffect, useRef, useState } from 'react';
import { clearSeat } from '../seatStorage';
import { useGame } from '../context/GameContext';
import { PAGE_BACKGROUND, cardTexturedStyle } from '../assets';
import PlayerAvatar from '../components/PlayerAvatar';
import { useConcealOnHide } from '../components/useConcealOnHide';

export default function GameOverPage() {
  const { dispatch, state, socket } = useGame();
  const { room, devMode, devWinner } = state;

  const [pending, setPending] = useState(null);
  const [revealed, setRevealed] = useState(false);
  useConcealOnHide(useCallback(() => setRevealed(false), []));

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
    const message = event === 'settings' ? 'rematch' : event;
    socket.timeout(6000).emit(message, { roomCode: room.code, settings: event === 'settings' }, (timeout, reply) => {
      if (!active.current) return;
      setPending(null);
      if (timeout || reply?.error || !reply) {
        dispatch({ type: 'SET_ERROR', message: reply?.error || 'No response. Please try again.' });
        return;
      }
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
      </div>

      <div className="card" style={cardTexturedStyle}>
        {state.error && <p role="alert">{state.error}</p>}
        {canCreate ? (
          <>
            <button className="btn btn-primary" disabled={!!pending} onClick={() => changeRoom('rematch')}>
              {pending === 'rematch' ? 'Starting…' : 'Play Again'}
            </button>
            <button className="btn btn-ghost" disabled={!!pending} onClick={() => changeRoom('settings')}>
              Game Settings
            </button>
          </>
        ) : (
          <p>Waiting for {organizer?.name || 'the host'} to start the next game.</p>
        )}
        <button className="btn btn-ghost" disabled={!!pending} onClick={() => changeRoom('leave_finished_room')}>
          Join another room
        </button>
      </div>

      <div className="card" style={cardTexturedStyle}>
        <h3>The Unmasking</h3>
        <button
          className="btn btn-ghost"
          type="button"
          aria-expanded={revealed}
          aria-controls="final-roles"
          onClick={() => setRevealed(value => !value)}
        >
          {revealed ? 'Hide roles' : 'Reveal roles'}
        </button>
        <div id="final-roles" hidden={!revealed}>
          {revealed && (
            <>
              {room.assassinationTarget && (
                <p style={{ marginTop: 8 }}>
                  The Assassin struck: <strong>{room.assassinationTarget}</strong>
                </p>
              )}
              <ul className="player-list">
                {(room.revealedPlayers || room.players).map(p => (
                  <li key={p.name}>
                    <PlayerAvatar name={p.name} emoji={p.avatar} />
                    <span style={{ flex: 1 }}>{p.name}</span>
                    <span className={`badge badge-${p.team || 'good'}`}>{p.role || '?'}</span>
                  </li>
                ))}
              </ul>
            </>
          )}
        </div>
      </div>

    </div>
  );
}
