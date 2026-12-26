import React from 'react';
import MissionTrack from './MissionTrack';
import { cardScrollStyle } from '../assets';
import { getRequiredPlayers } from '../gameUtils';

export default function MissionHeader({ room }) {
  const required = getRequiredPlayers(room.players.length, room.currentMission);
  const twoFailCards = room.players.length >= 7 && room.currentMission === 4;

  const rejections = room.rejectionCount ?? 0;

  return (
    <div className="card" style={{ ...cardScrollStyle, alignItems: 'center', textAlign: 'center' }}>
      <MissionTrack results={room.missionResults} current={room.currentMission} playerCount={room.players.length} />
      <p style={{ fontSize: '0.85rem', color: '#3a2a0a' }}>
        Needs {required} players{twoFailCards && '. 2 fail cards.'}
      </p>
      <p className="rejection-count">Rejections · {rejections}/5</p>
      {room.phase === 'voting' && rejections === 4 && (
        <p className="rejection-warning" role="alert">If this party is rejected, Evil wins.</p>
      )}
    </div>
  );
}
