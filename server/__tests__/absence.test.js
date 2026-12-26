const { replaceOffline } = require('../absence');
const { publicRoom } = require('../publicRoom');
const { createRoom, getRoom, deleteRoom, cleanupExpiredRooms } = require('../gameManager');

const ben = { id:'b', name:'Ben', connected:false, replaceAt:1000, role:'Assassin', team:'evil' };
function game() {
  return {
    phase:'voting', host:'a', players:[{ id:'a', name:'Ada', isHost:true }, { ...ben }],
    votes:{ Ben:false }, questCards:{ Ben:'fail' }, history:[],
  };
}

test('rejects non-hosts, short outages, online players and inactive games', () => {
  for (const phase of ['lobby','game_over']) {
    expect(replaceOffline({ ...game(), phase }, 'a','Ben',1001)).toBeTruthy();
  }
  const room = game();
  expect(replaceOffline(room,'b','Ben',1001)).toBeTruthy();
  expect(replaceOffline(room,'a','Ben',999)).toBeTruthy();
  room.players[1].connected = true;
  expect(replaceOffline(room,'a','Ben',1001)).toBeTruthy();
  expect(room.players[1].isBot).toBeFalsy();
});

test('replacement is permanent and preserves private role and submissions', () => {
  const room = game();
  expect(replaceOffline(room,'a','Ben',1000)).toBeNull();
  expect(room.players[1]).toMatchObject({ isBot:true, role:'Assassin', name:'Ben' });
  expect(room.votes.Ben).toBe(false);
  expect(room.questCards.Ben).toBe('fail');
  expect(replaceOffline(room,'a','Ben',2000)).toBeTruthy();
  const snapshot = publicRoom(room);
  expect(snapshot.players[1]).not.toHaveProperty('role');
  expect(snapshot.players[1]).not.toHaveProperty('replaceInMs');
  expect(snapshot.questCards.Ben).toBeNull();
});

test.each([
  ['new lobby', { phase: 'lobby' }, 5 * 60000],
  ['active game', { phase: 'voting' }, 4 * 3600000],
  ['finished game', { phase: 'game_over', gameOverAt: 1000 }, 4 * 3600000],
  ['next lobby', { phase: 'lobby', gameNumber: 1 }, 4 * 3600000],
])('cleanup respects the idle time limit for a %s', (_, state, ttl) => {
  const { code } = createRoom('Ada','a');
  const room = getRoom(code);
  const clock = jest.spyOn(Date, 'now');
  try {
    Object.assign(room, state, { emptyAt: 2000 });
    room.players[0].connected = false;
    clock.mockReturnValue(room.emptyAt + ttl - 1);
    cleanupExpiredRooms(5 * 60000);
    expect(getRoom(code)).toBe(room);
    clock.mockReturnValue(room.emptyAt + ttl);
    cleanupExpiredRooms(5 * 60000);
    expect(getRoom(code)).toBeNull();
  } finally {
    clock.mockRestore();
    deleteRoom(code);
  }
});

test('a finished table stays available while people discuss the result', () => {
  const { code } = createRoom('Ada','a');
  const room = getRoom(code);
  try {
    room.phase = 'game_over';
    room.gameOverAt = Date.now() - 20 * 60000;
    cleanupExpiredRooms(300000);
    expect(getRoom(code)).toBe(room);
    room.players[0].connected = false;
    room.emptyAt = Date.now();
    cleanupExpiredRooms(300000);
    expect(getRoom(code)).toBe(room);
    room.emptyAt -= 6 * 60000;
    cleanupExpiredRooms(300000);
    expect(getRoom(code)).toBe(room);
  } finally { deleteRoom(code); }
});
