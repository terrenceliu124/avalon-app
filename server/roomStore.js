const fs = require('node:fs');
const path = require('node:path');
const { exportSeats, importSeats } = require('./access');
const { getRooms, cleanupExpiredRooms } = require('./gameManager');
const { graceMs } = require('./absence');

const ROOM_TTL_MS = 5 * 60 * 1000;

function roomStore(directory) {
  if (!directory) return { save() {}, restore() {} };
  fs.mkdirSync(directory, { recursive: true, mode: 0o700 });
  const file = path.join(directory, 'rooms.json');
  const tmp = file + '.tmp';
  let previous;

  // Commit the complete transition (including any automatic resolutions)
  // before sending confirmations. A storage failure must fail closed.
  function save(heartbeat = false) {
    const records = Array.from(getRooms().values(), room => ({ room, seats: exportSeats(room) }));
    const json = JSON.stringify(records);
    if (json === previous && (!heartbeat || !records.length)) return;
    const contents = '{"version":1,"savedAt":' + Date.now() + ',"records":' + json + '}';
    fs.rmSync(tmp, { force: true });
    const fd = fs.openSync(tmp, 'wx', 0o600);
    try {
      fs.writeFileSync(fd, contents);
      fs.fsyncSync(fd);
    } finally {
      fs.closeSync(fd);
    }
    fs.renameSync(tmp, file);
    const dir = fs.openSync(directory, 'r');
    try { fs.fsyncSync(dir); } finally { fs.closeSync(dir); }
    previous = json;
  }

  function restore() {
    let contents;
    try { contents = fs.readFileSync(file, 'utf8'); }
    catch (error) {
      if (error.code === 'ENOENT') return;
      throw error;
    }
    const { version, savedAt, records } = JSON.parse(contents);
    if (version !== 1 || !Number.isSafeInteger(savedAt) || !Array.isArray(records)) {
      throw new Error('Unsupported room snapshot');
    }
    for (const { room, seats } of records) {
      if (!Array.isArray(seats) || !room.code || getRooms().has(room.code)) {
        throw new Error('Invalid room record');
      }
      importSeats(room, seats);
      room.emptyAt ??= savedAt;
      for (const player of room.players) {
        if (player.isBot) continue;
        player.connected = false;
        player.replaceAt ??= Date.now() + graceMs;
      }
      getRooms().set(room.code, room);
    }
    cleanupExpiredRooms(ROOM_TTL_MS);
    save();
  }

  return { save, restore };
}

module.exports = { roomStore, ROOM_TTL_MS };
