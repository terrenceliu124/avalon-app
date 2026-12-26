const configured = Number(process.env.BOT_GRACE_MS);
const graceMs = Number.isFinite(configured) && configured > 0 ? configured : 60000;

function replaceOffline(room, hostId, name, now = Date.now()) {
  if (!room || room.host !== hostId) return 'Only the host can replace a player.';
  if (room.phase === 'lobby' || room.phase === 'game_over') return 'No game in progress.';
  const player = room.players.find(p => p.name === name);
  if (!player || player.isHost || player.isBot || player.connected !== false) {
    return 'Choose an offline player.';
  }
  if (!player.replaceAt || now < player.replaceAt) return 'Please allow time to reconnect.';
  // Keep the name, role, seat index and any submissions. restoreSeat rejects bots.
  player.isBot = true;
  player.substitute = true;
  player.id = 'replacement-' + room.players.indexOf(player);
  player.connected = true;
  delete player.replaceAt;
  return null;
}

module.exports = { replaceOffline, graceMs };
