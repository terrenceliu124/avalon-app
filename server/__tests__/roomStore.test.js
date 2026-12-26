const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { roomStore, ROOM_TTL_MS } = require('../roomStore');
const { createRoom, getRoom, getRooms, joinRoom, makeBot } = require('../gameManager');
const { publicRoom } = require('../publicRoom');
const { credentials, validToken, confirmReceipt } = require('../access');

let dir, file, store;
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'avalon-store-'));
  file = path.join(dir, 'rooms.json');
  store = roomStore(dir);
});
afterEach(() => {
  getRooms().clear();
  fs.rmSync(dir, { force: true, recursive: true });
  jest.restoreAllMocks();
});

function restart() {
  store.save();
  getRooms().clear();
  store = roomStore(dir);
  store.restore();
}

test('private seats, hidden submissions, host, night and history survive repeated restarts', () => {
  const { code, player } = createRoom('Ada', 'old');
  const room = getRoom(code);
  const { code: other } = createRoom('Eve', 'other');
  const night = getRoom(other);
  night.phase = 'night';
  night.ceremony = { step: 2, intervalIdx: 1, repeatIdx: 0, done: false };
  player.role = 'Merlin';
  room.players.push(makeBot(1));
  Object.assign(room, { phase: 'quest', questCards: { Ada: 'success' }, votes: { Ada: false },
    history: [{ type: 'vote', votes: { Ada: false } }], showVotingHistory: false });
  const first = credentials(room, player.name);
  const retryId = 'a'.repeat(48);
  const second = credentials(room, player.name, retryId);
  restart();
  expect(fs.statSync(file).mode & 0o777).toBe(0o600);
  const restored = getRoom(code);
  expect(restored.players[0]).toMatchObject({ role: 'Merlin', connected: false, isHost: true });
  expect(restored.players[1].connected).toBe(true);
  expect(restored.questCards).toEqual(room.questCards);
  expect(restored.history).toEqual(room.history);
  expect(getRoom(other).ceremony).toEqual(night.ceremony);
  expect(validToken(restored, 'Ada', first.rejoinToken, retryId)).toBe(true);
  expect(validToken(restored, 'Ada', first.rejoinToken)).toBe(false);
  expect(validToken(getRoom(other), 'Ada', second.rejoinToken)).toBe(false);
  expect(validToken(restored, 'Ada', second.resumeToken, null, true)).toBe(true);
  const visible = publicRoom(restored);
  expect(visible).toMatchObject({ questCards: { Ada: null }, votes: { Ada: null }, history: [{ type: 'vote' }] });
  expect(visible.history[0].votes).toBeUndefined();
  expect(JSON.stringify(visible)).not.toContain('Merlin');
  expect(JSON.stringify(visible)).not.toContain(second.resumeToken);
  confirmReceipt(restored, 'Ada', second.rejoinToken);
  restart();
  expect(validToken(getRoom(code), 'Ada', first.rejoinToken, retryId)).toBe(false);
  expect(validToken(getRoom(code), 'Ada', second.rejoinToken)).toBe(true);
});

test('downtime counts toward existing expiry and a new join cancels lobby cleanup', () => {
  const clock = jest.spyOn(Date, 'now').mockReturnValue(100000);
  const lobby = createRoom('Ada', 'host').code;
  const game = createRoom('Ben', 'guest').code;
  getRoom(game).phase = 'voting';
  const finished = createRoom('Dee', 'finished').code;
  Object.assign(getRoom(finished), { phase: 'game_over', gameOverAt: Date.now() });
  const nextLobby = createRoom('Eve', 'next').code;
  getRoom(nextLobby).gameNumber = 1;
  restart();
  const joined = createRoom('Cam', 'cam').code;
  restart();
  joinRoom(joined, 'Dan', 'dan');
  expect(getRoom(joined).emptyAt).toBeUndefined();
  clock.mockReturnValue(100000 + ROOM_TTL_MS);
  restart();
  expect(getRoom(lobby)).toBeNull();
  expect(getRoom(game).phase).toBe('voting');
  expect(getRoom(finished).phase).toBe('game_over');
  expect(getRoom(nextLobby)).toMatchObject({ phase: 'lobby', gameNumber: 1 });
  clock.mockReturnValue(100000 + 4 * 3600000);
  restart();
  expect(getRoom(game)).toBeNull();
  expect(getRoom(finished)).toBeNull();
  expect(getRoom(nextLobby)).toBeNull();
});

test('interrupted write leaves the last committed transition intact', () => {
  const room = getRoom(createRoom('Ada', 'host').code);
  store.save();
  room.phase = 'night';
  jest.spyOn(fs, 'renameSync').mockImplementationOnce(() => { throw Error('storage unavailable'); });
  expect(() => store.save()).toThrow('storage unavailable');
  getRooms().clear();
  roomStore(dir).restore();
  expect(getRoom(room.code).phase).toBe('lobby');
});

test('unreadable snapshot blocks startup instead of silently discarding games', () => {
  fs.writeFileSync(file, '{');
  expect(() => store.restore()).toThrow();
  expect(fs.readFileSync(file, 'utf8')).toBe('{');
});
