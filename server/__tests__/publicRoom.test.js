const { publicRoom } = require('../publicRoom');

const room = {
  phase: 'quest',
  players: [{ name: 'Ada', role: 'Merlin', team: 'good', secret: 'private' }],
  votes: { Ada: true, Ben: false },
  questCards: { Ben: 'fail' },
  history: [{ type: 'vote', votes: { Ada: true }, approved: true }],
  revealedPlayers: [{ name: 'Ada', role: 'Merlin', team: 'good' }],
  secret: 'private',
};

test('public state contains only public player fields and submission progress', () => {
  const snapshot = publicRoom(room);
  expect(snapshot.players).toEqual([{ name: 'Ada' }]);
  expect(snapshot).not.toHaveProperty('secret');
  expect(snapshot).not.toHaveProperty('revealedPlayers');
  expect(snapshot.votes).toEqual({ Ada: null, Ben: null });
  expect(snapshot.questCards).toEqual({ Ben: null });
  expect(room.questCards.Ben).toBe('fail');
});

test('concealed votes stay hidden in history without changing server records', () => {
  const hidden = publicRoom({ ...room, showVotingHistory: false });
  expect(hidden.history).toEqual([{ type: 'vote', approved: true }]);
  expect(publicRoom(room).history[0].votes).toEqual({ Ada: true });
});

test('the terminal snapshot reveals roles but keeps individual quest cards secret', () => {
  const final = publicRoom({ ...room, phase: 'game_over' });
  expect(final.revealedPlayers).toEqual(room.revealedPlayers);
  expect(final.questCards).toEqual({ Ben: null });
});
