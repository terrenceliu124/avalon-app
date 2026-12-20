import React, { useState, useEffect } from 'react';
import { availableSeats, forgetSeat } from '../seatStorage';
import { useGame } from '../context/GameContext';
import { PAGE_BACKGROUND, cardTexturedStyle } from '../assets';

export default function HomePage() {
  const { socket, state, dispatch, resume } = useGame();
  const params = new URLSearchParams(window.location.search);
  const [urlRoomCode] = useState(() => state.joinCode || params.get('room') || '');
  const [playerName, setPlayerName] = useState(state.joinName || '');
  const [roomCode, setRoomCode] = useState(urlRoomCode.toUpperCase());
  const [mode, setMode] = useState(urlRoomCode || state.joinName ? 'join' : 'create'); // 'create' | 'join'
  const [pending, setPending] = useState(false);
  const [challenge,setChallenge] = useState(null);
  const challengeTimer = React.useRef(null);
  useEffect(() => {
    if (!socket.on) return;

    function reset() {
      clearTimeout(challengeTimer.current);
      setChallenge(null);
      setPending(false);
    }
    function showChallenge(data) {
      reset();
      setChallenge(data);
      challengeTimer.current = setTimeout(() => {
        reset();
        dispatch({type:'SET_ERROR',message:'Code expired. Join again for a new code.'});
      },120000);
    }
    socket.on('seat_challenge',showChallenge);
    socket.on('disconnect',reset);
    return () => {
      clearTimeout(challengeTimer.current);
      socket.off('seat_challenge',showChallenge);
      socket.off('disconnect',reset);
    };
  },[socket,dispatch]);
  const [seats, setSeats] = useState(() => availableSeats(urlRoomCode));
  useEffect(() => {
    const refresh = () => setSeats(availableSeats(urlRoomCode));
    refresh();
    window.addEventListener('storage', refresh);
    return () => window.removeEventListener('storage', refresh);
  }, [urlRoomCode, state.error]);

  // Pre-fill from sessionStorage
  useEffect(() => {
    try {
      const saved = JSON.parse(sessionStorage.getItem('avalon_player') || 'null');
      if (saved) {
        if (saved.playerName) setPlayerName(saved.playerName);
      }
    } catch {}
  }, []);

  // Reset pending if server returns an error
  useEffect(() => {
    if (state.error) setPending(false);
  }, [state.error]);

  // Show reconnecting screen while attempting rejoin
  if (state.reconnecting) {
    const bgStyle = PAGE_BACKGROUND ? { backgroundImage: `url(${PAGE_BACKGROUND})` } : undefined;
    return (
      <div className="page" style={{ justifyContent: 'center', ...bgStyle }}>
        <div className="card reconnecting-card">
          <p>Returning to the realm…</p>
        </div>
      </div>
    );
  }

  function handleCreate(e) {
    e.preventDefault();
    if (!playerName.trim() || pending) return;
    setPending(true);
    dispatch({ type: 'CLEAR_ERROR' });
    socket.emit('create_room', { playerName: playerName.trim() });
  }

  function handleJoin(e) {
    e.preventDefault();
    if (!playerName.trim() || !roomCode.trim() || pending) return;
    setPending(true);
    dispatch({ type: 'CLEAR_ERROR' });
    socket.emit('join_room', { playerName: playerName.trim(), roomCode: roomCode.trim().toUpperCase() });
  }

  const bgStyle = PAGE_BACKGROUND ? { backgroundImage: `url(${PAGE_BACKGROUND})` } : undefined;

  return (
    <div className="page" style={{ justifyContent: 'center', ...bgStyle }}>
      <div className="card" style={cardTexturedStyle}>
        <h1 style={{ textAlign: 'center', marginBottom: 4 }}>Avalon</h1>
        <div className="home-divider"><span className="home-crest">⚔</span></div>
        <p style={{ textAlign: 'center', marginBottom: 24, color: '#888' }}>The Resistance</p>

        {state.error && <div className="error-msg" role="alert">{state.error}</div>}

        {challenge && <section style={{textAlign:'center'}}>
          <h2>Restore your seat</h2>
          <p>{challenge.playerName} · {challenge.roomCode}</p>
          <p data-testid="recovery-code" style={{fontSize:'2rem',letterSpacing:6,color:'#e2b96f'}}>{challenge.code}</p>
          <p>Show this code to the host within two minutes. Ask them to open Game info → Room → Verify player.</p>
          <button className="btn btn-ghost" onClick={()=>{
            clearTimeout(challengeTimer.current);
            socket.emit('cancel_recovery');
            setChallenge(null);
          }}>Cancel</button>
        </section>}
        {!challenge && <>
        {seats.map(seat => (
          <div key={seat.roomCode + ':' + seat.playerName} style={{ marginBottom: 16 }}>
            <p>{seat.playerName} · {seat.roomCode}</p>
            <button className="btn btn-primary" onClick={() => resume(seat)}>Resume game</button>
            <button className="btn btn-ghost" onClick={() => {
              forgetSeat(seat);
              setSeats(availableSeats(urlRoomCode));
            }}>Forget on this device</button>
          </div>
        ))}

        <div className="tab-row">
          <button
            className={`tab-btn${mode === 'create' ? ' active' : ''}`}
            onClick={() => setMode('create')}
          >
            Create Room
          </button>
          <button
            className={`tab-btn${mode === 'join' ? ' active' : ''}`}
            onClick={() => setMode('join')}
          >
            Join Room
          </button>
        </div>

        <form onSubmit={mode === 'create' ? handleCreate : handleJoin}>
          <label>
            Your Name
            <input
              className="input"
              value={playerName}
              onChange={e => setPlayerName(e.target.value)}
              placeholder="Enter your name"
              data-testid="player-name-input"
              autoComplete="off"
            />
          </label>

          {mode === 'join' && (
            <label>
              Room Code
              <input
                className="input"
                value={roomCode}
                onChange={e => setRoomCode(e.target.value)}
                placeholder="Enter room code"
                data-testid="room-code-input"
                autoComplete="off"
                style={{ textTransform: 'uppercase', letterSpacing: '0.1em' }}
              />
            </label>
          )}
          <button className="btn btn-primary" type="submit" style={{ marginTop: 20 }} disabled={pending}>
            {mode === 'create' ? 'Create Room' : 'Join Room'}
          </button>
        </form>
        </>}
      </div>
    </div>
  );
}
