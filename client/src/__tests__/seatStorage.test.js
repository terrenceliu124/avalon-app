import { availableSeats, clearSeat, currentSeat, forgetSeat, prepareRetry, saveSeat } from '../seatStorage';

function create(code = 'ABCD') {
  saveSeat({
    player: { name: 'Ada', role: 'Merlin', team: 'good' },
    room: { code, phase: 'night' },
    rejoinToken: 'secret-live',
    resumeToken: 'offline-only',
    expiresAt: Date.now() + 10000,
  });
}

// Node 25 can expose a nonfunctional global localStorage. Use jsdom's
// own origin-scoped Storage object in every test.
beforeEach(() => {
  const frame = document.createElement('iframe');
  document.body.appendChild(frame);
  vi.stubGlobal('localStorage', frame.contentWindow.localStorage);
  vi.stubGlobal('sessionStorage', frame.contentWindow.sessionStorage);
});

afterEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  vi.unstubAllGlobals();
  document.querySelector('iframe').remove();
});

test('persistent recovery excludes live tokens and role information', () => {
  create();
  const retry = prepareRetry(currentSeat());
  expect(retry.recoveryId).toMatch(/^[a-f0-9]{48}$/);
  expect(prepareRetry(currentSeat())).toEqual(retry);
  sessionStorage.clear();
  expect(currentSeat()).toBeNull();
  expect(JSON.stringify(localStorage)).not.toMatch(/secret-live|Merlin|good/);
  expect(availableSeats('ABCD')[0]).toMatchObject({
    roomCode: 'ABCD', resumeToken: 'offline-only', recoveryId: retry.recoveryId,
  });
});

test('forgetting one room leaves the other intact and exit clears both copies', () => {
  create();
  create('EFGH');
  expect(availableSeats()).toHaveLength(2);
  forgetSeat(availableSeats('abcd')[0]);
  expect(availableSeats().map(s => s.roomCode)).toEqual(['EFGH']);
  clearSeat(true);
  expect(currentSeat()).toBeNull();
  expect(availableSeats()).toEqual([]);
});

test('expired recovery is removed from storage', () => {
  create();
  vi.useFakeTimers();
  try {
    vi.advanceTimersByTime(20000);
    expect(availableSeats()).toEqual([]);
    expect(localStorage.length).toBe(0);
  } finally { vi.useRealTimers(); }
});
