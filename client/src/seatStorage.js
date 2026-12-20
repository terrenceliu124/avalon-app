// Only the tab gets the live credential. The persistent one can never take
// over an online seat, and requires an explicit choice on the home screen.
const current = 'avalon_player';
const prefix = 'avalon_resume:';
const key = seat => prefix + seat.roomCode + ':' + seat.playerName;

export function currentSeat() {
  try {
    const seat = JSON.parse(sessionStorage.getItem(current));
    return seat?.roomCode && seat.playerName && (seat.rejoinToken || seat.resumeToken) ? seat : null;
  } catch { return null; }
}

export function forgetSeat(seat) {
  try {
    const stored = JSON.parse(localStorage.getItem(key(seat)));
    if (stored?.resumeToken === seat.resumeToken) localStorage.removeItem(key(seat));
  } catch {}
}

export function clearSeat(forget = false) {
  const seat = currentSeat();
  if (seat && forget) forgetSeat({ ...seat, resumeToken: seat.resumeToken || seat.backup });
  try { sessionStorage.removeItem(current); } catch {}
}

export function availableSeats(code) {
  const result = [];
  try {
    for (const k of Object.keys(localStorage).filter(k => k.startsWith(prefix))) {
      let seat;
      try { seat = JSON.parse(localStorage.getItem(k)); } catch {}
      if (!seat?.resumeToken || !seat.playerName || !seat.roomCode || !(Date.now() < seat.expiresAt)) {
        localStorage.removeItem(k);
      } else if (!code || seat.roomCode === code.toUpperCase()) result.push(seat);
    }
  } catch {}
  return result;
}

export function saveSeat({ room, player, rejoinToken, resumeToken, expiresAt }) {
  const identity = { roomCode: room.code, playerName: player.name };
  const backup = { ...identity, resumeToken, expiresAt };
  try {
    sessionStorage.setItem(current, JSON.stringify({ ...identity, rejoinToken, backup: resumeToken }));
  } catch { return false; }
  try {
    if (room.phase !== 'game_over') localStorage.setItem(key(identity), JSON.stringify(backup));
    else localStorage.removeItem(key(identity));
  } catch {}
  return true;
}

export function prepareRetry(seat) {
  if (!seat.recoveryId) {
    const bytes = crypto.getRandomValues(new Uint8Array(24));
    seat.recoveryId = Array.from(bytes, n => n.toString(16).padStart(2, '0')).join('');
  }
  sessionStorage.setItem(current, JSON.stringify(seat));
  // Preserve the retry nonce with the offline credential too, in case the
  // browser closes between the server rotating credentials and our receipt.
  try {
    const saved = JSON.parse(localStorage.getItem(key(seat)));
    if (saved && saved.resumeToken === (seat.resumeToken || seat.backup)) {
      localStorage.setItem(key(seat), JSON.stringify({ ...saved, recoveryId: seat.recoveryId }));
    }
  } catch {}
  const { roomCode, playerName, rejoinToken, resumeToken, recoveryId } = seat;
  return { roomCode, playerName, rejoinToken, resumeToken, recoveryId };
}
