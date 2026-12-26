// Clients only need submission presence to restore progress after a reconnect.
function submitted(entries) {
  return Object.fromEntries(Object.keys(entries).map(name => [name, null]));
}

function publicRoom(room) {
  const {
    code, phase, host, selectedRoles, showVotingHistory, missionResults,
    rejectionCount, currentMission, leaderIndex, proposedTeam,
  } = room;
  const snapshot = {
    practice: !!room.practice,
    gameNumber: room.gameNumber ?? 0,
    code, phase, host, selectedRoles, showVotingHistory, missionResults,
    rejectionCount, currentMission, leaderIndex, proposedTeam,
    players: room.players.map(({ id, name, isHost, isBot, connected, avatar, replaceAt, departed }) =>
      ({ id, name, isHost, isBot, connected, avatar, ...(departed ? { departed: true } : {}),
        ...(replaceAt ? { replaceInMs: Math.max(0, replaceAt - Date.now()) } : {}) })),
    votes: submitted(room.votes),
    questCards: submitted(room.questCards),
    history: room.history.map(record => {
      if (record.type === 'vote' && showVotingHistory === false) {
        const { votes, ...summary } = record;
        return summary;
      }
      return record;
    }),
  };
  if (phase === 'lobby' && room.lastGameIncomplete) snapshot.lastGameIncomplete = true;
  if (phase === 'role_reveal') {
    snapshot.rolesViewed = room.players.filter(p => !p.isBot && p.roleSeen).length;
  }
  if (phase === 'night' && room.ceremony) snapshot.ceremony = room.ceremony;
  if (phase === 'game_over') {
    const { winner, gameOverReason, assassinationTarget, revealedPlayers } = room;
    Object.assign(snapshot, { winner, gameOverReason, assassinationTarget, revealedPlayers });
  }
  return snapshot;
}

module.exports = { publicRoom };
