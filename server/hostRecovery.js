const graceMs = Number(process.env.HOST_GRACE_MS) > 0 ? Number(process.env.HOST_GRACE_MS) : 30000;
const deadlines = new WeakMap();

function restoreHost(room) {
  const host = room.players.find(p => p.isHost);
  if (!host || host.connected !== false || room.phase === 'game_over') return false;
  if (room.phase !== 'lobby' && Date.now() < deadlines.get(room)) return false;
  const next = room.players.find(p => !p.isBot && p.connected !== false);
  if (!next) return false;
  host.isHost = false;
  next.isHost = true;
  room.host = next.id;
  deadlines.delete(room);
  return true;
}

function hostOffline(room, broadcast) {
  if (room.phase === 'lobby') return restoreHost(room);
  if (room.phase === 'game_over') return;
  const deadline = Date.now() + graceMs;
  deadlines.set(room, deadline);
  setTimeout(() => {
    if (deadlines.get(room) === deadline && restoreHost(room)) broadcast();
  }, graceMs).unref();
}

module.exports = { restoreHost, hostOffline };
