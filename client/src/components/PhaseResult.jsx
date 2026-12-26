import React from 'react';

export default function PhaseResult({ room }) {
  const result = room.history.at(-1);
  if (!result) return null;
  if (room.phase === 'quest' && result.type === 'vote' && result.approved) {
    const votes = Object.values(result.votes || {});
    const approved = votes.filter(Boolean).length;
    return <p className="phase-result" role="status">
      Party approved{votes.length > 0 && ` · ${approved}–${votes.length - approved}`}
    </p>;
  }
  if (room.phase === 'team_proposal' && result.type === 'vote' && !result.approved) {
    return <p className="phase-result" role="status">Party rejected</p>;
  }
  if (['team_proposal', 'assassination'].includes(room.phase) && result.type === 'quest') {
    return <p className="phase-result" role="status">
      Quest {result.missionNumber} {result.result === 'success' ? 'succeeded' : 'failed'} · {result.failCount} {result.failCount === 1 ? 'Fail' : 'Fails'}
    </p>;
  }
  return null;
}
