import PhaseResult from '../components/PhaseResult';
import React, { useCallback, useEffect, useState } from 'react';
import { useConcealOnHide } from '../components/useConcealOnHide';
import { useSubmission } from '../components/useSubmission';
import { useGame } from '../context/GameContext';
import MissionTrack from '../components/MissionTrack';
import PlayerCard from '../components/PlayerCard';
import { PAGE_BACKGROUND, cardScrollStyle, cardTexturedStyle } from '../assets';

export default function AssassinationPage() {
  const { state, socket } = useGame();
  const { room, player } = state;
  const { send, pending: submitted, warning } = useSubmission('assassinate', 'targetName');

  const isAssassin = player?.role === 'Assassin';
  const [revealed, setRevealed] = useState(false);
  const [target, setTarget] = useState('');
  const [eligible, setEligible] = useState([]);
  const coverAction = useCallback(() => {
    setRevealed(false);
    setTarget('');
    setEligible([]);
  }, []);
  useConcealOnHide(coverAction);

  // Only the Assassin may request the eligible names after three successes.
  useEffect(() => {
    if (!revealed || !isAssassin) return;
    let active = true;
    function load() {
      socket.timeout(4000).emit('assassin_targets', { roomCode: room.code }, (error, names) => {
        if (!active) return;
        if (error) socket.io.engine?.close();
        else setEligible(names);
      });
    }
    load();
    return () => { active = false; };
  }, [revealed, isAssassin, room.code, socket]);
  const candidates = room.players.filter(p => eligible.includes(p.name));

  function handleAssassinate() {
    send(target);
  }

  const bgStyle = PAGE_BACKGROUND ? { backgroundImage: `url(${PAGE_BACKGROUND})` } : undefined;

  return (
    <div className="page page--assassination" style={bgStyle}>
      <div className="card" style={cardTexturedStyle}>
        <PhaseResult room={room} />
        <h2>Assassination</h2>
        <img
          src="/assets/backgrounds/Assassination.png"
          alt="Assassination"
          style={{ width: '100%', borderRadius: 8, marginTop: 12, marginBottom: 12 }}
        />
        <p style={{ marginBottom: 16 }}>
          Three quests have fallen to the forces of good. The Assassin rises — one final chance to unmask and strike down Merlin.
        </p>

        {!revealed ? (
          <button type="button" className="btn btn-primary" onClick={() => setRevealed(true)}>View private action</button>
        ) : isAssassin ? (
          <>
            <h3>Name your target:</h3>
            <div className="player-grid" style={{ marginBottom: 12 }}>
              {candidates.map(p => (
                <PlayerCard
                  key={p.name}
                  player={p}
                  selected={target === p.name}
                  onClick={() => setTarget(p.name)}
                />
              ))}
            </div>
            {warning && <p role="alert">{warning}</p>}
            <button
              className="btn btn-danger"
              disabled={!target || submitted !== null}
              onClick={handleAssassinate}
            >
              {submitted ? 'Striking…' : `Assassinate ${target || '...'}`}
            </button>
          </>
        ) : (
          <p className="waiting">
            The Assassin deliberates. All fates hang in the balance…
          </p>
        )}
        {revealed && <button type="button" className="btn btn-ghost" onClick={coverAction}>Cover action</button>}
      </div>
    </div>
  );
}
