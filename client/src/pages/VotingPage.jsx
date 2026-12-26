import React from 'react';
import { useSubmission } from '../components/useSubmission';
import { useGame } from '../context/GameContext';
import MissionHeader from '../components/MissionHeader';
import TokenButton from '../components/TokenButton';
import { PAGE_BACKGROUND, cardTexturedStyle } from '../assets';

export default function VotingPage() {
  const { state } = useGame();
  const { room, player, voteProgress } = state;
  const { send, pending: pendingVote, confirmed, warning } = useSubmission('submit_vote', 'vote');

  const hasVoted = confirmed || room.votes && player && room.votes[player.name] !== undefined;
  const team = room.proposedTeam || [];

  const totalPlayers = room.players.length;
  const voteCount = voteProgress?.voteCount ?? Object.keys(room.votes || {}).length;
  const pct = totalPlayers > 0 ? Math.round((voteCount / totalPlayers) * 100) : 0;

  const notVoted = voteProgress?.notVoted
    ?? room.players
        .filter(p => !p.isBot && (!room.votes || room.votes[p.name] === undefined))
        .map(p => ({ name: p.name, connected: p.connected !== false }));

  const handleVote = send;

  const bgStyle = PAGE_BACKGROUND ? { backgroundImage: `url(${PAGE_BACKGROUND})` } : undefined;

  return (
    <div className="page" style={bgStyle}>
      <MissionHeader room={room} />

      <div className="card" style={cardTexturedStyle}>
        <h2>Cast Your Vote</h2>
        <p style={{ marginBottom: 8 }}>Proposed party:</p>
        <ul className="player-list" style={{ marginBottom: 12 }}>
          {team.map(name => (
            <li key={name}>{name}</li>
          ))}
        </ul>

        <div className="progress-bar">
          <div className="progress-fill" style={{ width: `${pct}%` }} />
        </div>
        <p style={{ fontSize: '0.85rem', color: '#888', marginBottom: 4 }}>
          {voteCount} of {totalPlayers} have voted
        </p>
        {notVoted.length > 0 && (
          <p style={{ fontSize: '0.8rem', color: '#888', marginBottom: 8 }}>
            Waiting for:{' '}
            {notVoted.map((p, i) => (
              <span key={p.name}>
                {i > 0 && ', '}
                <span style={{ color: p.connected ? '#c8d8e8' : '#d04848', fontWeight: p.connected ? 'normal' : '600' }}>
                  {p.name}{!p.connected && ' (offline)'}
                </span>
              </span>
            ))}
          </p>
        )}
        {room.players.length >= 7 && room.currentMission === 4 && (
          <p style={{ fontSize: '0.8rem', color: '#888', marginBottom: 12 }}>2 fail cards required to fail this quest</p>
        )}

        {warning && <p role="alert">{warning}</p>}
        {hasVoted ? (
          <p className="waiting">Your vote is cast. Awaiting the others…</p>
        ) : (
          <>
            <div className="btn-row" style={{ justifyContent: 'center', gap: 24 }}>
              <TokenButton
                src="/assets/backgrounds/vote_Approve.png"
                alt="Approve"
                onClick={pendingVote === null ? () => handleVote(true) : undefined}
                selected={pendingVote === true}
                isPending={pendingVote !== null}
              />
              <TokenButton
                src="/assets/backgrounds/vote_Reject.png"
                alt="Reject"
                onClick={pendingVote === null ? () => handleVote(false) : undefined}
                selected={pendingVote === false}
                isPending={pendingVote !== null}
              />
            </div>
            {pendingVote === null && (
              <p style={{ fontSize: '0.8rem', color: '#888', marginTop: 10, textAlign: 'center' }}>
                Your vote is final once cast
              </p>
            )}
          </>
        )}
      </div>

    </div>
  );
}
