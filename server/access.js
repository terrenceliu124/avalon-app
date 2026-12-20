const { randomBytes, timingSafeEqual } = require('node:crypto');

// Rooms outlive socket IDs and player objects are replaced during role assignment.
// Keeping credentials outside both objects also excludes them from admin responses.
const sessions = new WeakMap();
const secret = () => randomBytes(32).toString('base64url');

function matches(expected, value) {
  if (!expected || typeof value !== 'string' || value.length !== expected.length) return false;
  const actual = Buffer.from(value);
  const bytes = Buffer.from(expected);
  return actual.length === bytes.length && timingSafeEqual(actual, bytes);
}

function issueToken(room, name, recoveryId) {
  if (!sessions.has(room)) sessions.set(room, new Map());
  const seats = sessions.get(room);
  const prior = seats.get(name);
  const token = secret();
  const session = { token, resumeToken: secret(), expiresAt: Date.now() + 4 * 3600000 };
  // Until the client confirms durable receipt, only the exact same retry can
  // redeem an old token. Keep the original across repeated transport drops.
  if (prior && typeof recoveryId === 'string' && /^[a-f0-9]{48}$/.test(recoveryId)) {
    session.retry = prior.retry?.id === recoveryId ? prior.retry : {
      id: recoveryId, token: prior.token, resumeToken: prior.resumeToken, expiresAt: prior.expiresAt,
    };
  }
  seats.set(name, session);
  return token;
}

function credentials(room, name, recoveryId) {
  const rejoinToken = issueToken(room, name, recoveryId);
  const { resumeToken, expiresAt } = sessions.get(room).get(name);
  return { rejoinToken, resumeToken, expiresAt };
}

function confirmReceipt(room, name, token) {
  const seat = sessions.get(room)?.get(name);
  if (matches(seat?.token, token)) delete seat.retry;
}

function validToken(room, name, token, recoveryId, resume = false) {
  const seat = sessions.get(room)?.get(name);
  const accepts = record => resume
    ? record?.expiresAt > Date.now() && matches(record.resumeToken, token)
    : matches(record?.token, token);
  return accepts(seat) || (matches(seat?.retry?.id, recoveryId) && accepts(seat.retry));
}

function validPasskey(passkey) {
  return matches(process.env.DEV_PASSKEY?.trim(), passkey);
}

module.exports = { issueToken, credentials, confirmReceipt, validToken, validPasskey };

// Only the private on-disk store may export seat credentials.
module.exports.revokeSeat = (room, name) => sessions.get(room)?.delete(name);
module.exports.exportSeats = room => Array.from(sessions.get(room) || []);
module.exports.importSeats = (room, entries) => sessions.set(room, new Map(entries));
