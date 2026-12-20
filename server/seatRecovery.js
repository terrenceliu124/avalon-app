const { randomInt } = require('node:crypto');

// Challenges never enter room snapshots. The host must read the number
// from the returning player's screen, not from a room broadcast.
const requests = new Map();
const lifetime = 120000;

function cancel(socket) {
  const code = socket.data.seatCode;
  if (!code) return;
  const pending = requests.get(code);
  if (pending?.socket === socket) {
    clearTimeout(pending.timer);
    requests.delete(code);
  }
  delete socket.data.seatCode;
}

function request(socket, room, player, attach) {
  cancel(socket);
  let code;
  do { code = String(randomInt(100000, 1000000)); } while (requests.has(code));
  const timer = setTimeout(() => cancel(socket), lifetime);
  timer.unref();
  requests.set(code, {socket, room, player, id:player.id, attach, timer, expires: Date.now()+lifetime});
  socket.data.seatCode = code;
  socket.emit('seat_challenge', { code, playerName:player.name, roomCode:room.code });
}

function approve(room, hostId, name, code) {
  if (!room || room.host !== hostId || room.phase === 'game_over') return 'Only the current host can restore a seat.';
  const pending = requests.get(code);
  if (!pending || pending.room !== room || pending.player.name !== name ||
      !room.players.includes(pending.player) || pending.player.id !== pending.id ||
      pending.player.connected !== false || pending.player.isBot ||
      !pending.socket.connected || pending.expires <= Date.now()) {
    return 'Check the player and code. A code lasts two minutes.';
  }
  cancel(pending.socket);
  return pending.attach();
}

module.exports = { request, approve, cancel };
