const { hostOffline, restoreHost } = require('../hostRecovery');

describe('host recovery', () => {
  let room, host, guest, broadcast;
  beforeEach(() => {
    jest.useFakeTimers();
    host = { id: 'a', isHost: true, connected: false };
    guest = { id: 'b', isHost: false, connected: true };
    room = { host: host.id, phase: 'night', players: [host, { id: 'bot', isBot: true }, guest] };
    broadcast = jest.fn();
  });
  afterEach(() => jest.useRealTimers());

  test('a short interruption preserves host status', () => {
    hostOffline(room, broadcast);
    host.connected = true;
    jest.runAllTimers();
    expect(room.host).toBe(host.id);
    expect(broadcast).not.toHaveBeenCalled();
  });

  test('transfers once after grace without reclaiming on return', () => {
    hostOffline(room, broadcast);
    expect(restoreHost(room)).toBe(false);
    jest.runAllTimers();
    host.connected = true;
    restoreHost(room);
    expect(broadcast).toHaveBeenCalledTimes(1);
    expect(room.host).toBe(guest.id);
    expect(host.isHost).toBe(false);
    expect(guest.isHost).toBe(true);
  });

  test('the next human can assume host when everyone was offline', () => {
    guest.connected = false;
    hostOffline(room, broadcast);
    jest.runAllTimers();
    expect(room.host).toBe(host.id);
    guest.connected = true;
    expect(restoreHost(room)).toBe(true);
    expect(room.host).toBe(guest.id);
  });

  test('lobby host transfer remains immediate', () => {
    room.phase = 'lobby';
    hostOffline(room, broadcast);
    expect(room.host).toBe(guest.id);
  });
});
