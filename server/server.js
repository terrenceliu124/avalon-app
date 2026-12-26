const { randomInt } = require('node:crypto');
const { replaceOffline, graceMs } = require('./absence');
const { publicRoom } = require('./publicRoom');
const express = require('express');
const http = require('http');
const path = require('path');
const { Server } = require('socket.io');
const cors = require('cors');
const { createRoom, joinRoom, getRoom, makeBot, getRooms, findPlayerRoom, cleanupExpiredRooms } = require('./gameManager');
const { TEAM_COUNTS, assignRoles, assignRolesWithForced, computeNightVision, getTeamSize, requiresTwoFails, checkWin, advanceLeader } = require('./gameLogic');

const { restoreHost, hostOffline } = require('./hostRecovery');
const { credentials, confirmReceipt, validToken, validPasskey } = require('./access');
const { revokeSeat } = require('./access');
const recovery = require('./seatRecovery');
const devAuthedSockets = new Set();

const LOG_BUFFER_MAX = 200;
const logBuffer = [];

function serverLog(category, message) {
  const entry = { ts: Date.now(), category, message };
  logBuffer.push(entry);
  if (logBuffer.length > LOG_BUFFER_MAX) logBuffer.shift();
  console.log(`[${category}] ${message}`);
  for (const sid of devAuthedSockets) {
    const s = io.sockets.sockets.get(sid);
    if (s) s.emit('server_log', entry);
  }
}

const app = express();
app.use(cors());
app.use(express.json());

const server = http.createServer(app);
const io = new Server(server, {
  cors: { origin: '*', methods: ['GET', 'POST'] },
});

app.get('/health', (_req, res) => res.json({ ok: true }));

// Advance leader, skipping bots
function advanceToHumanLeader(room) {
  for (let i = 0; i < room.players.length; i++) {
    advanceLeader(room);
    if (!room.players[room.leaderIndex].isBot) break;
  }
}

const { roomStore, ROOM_TTL_MS } = require('./roomStore');
// Local runs persist by default. Isolated test servers explicitly opt out.
const store = roomStore(process.env.AVALON_DATA_DIR ?? path.join(__dirname, '.avalon-data'));
store.restore();

// All game commands are synchronous. Queue outgoing state and private
// acknowledgements until the command and its bot moves have been committed.
let pending;
function publish(target, ...args) {
  if (pending) pending.push(() => target.emit(...args));
  else target.emit(...args);
}

function scheduleHostRecovery(room) {
  hostOffline(room, () => {
    if (getRoom(room.code) !== room) return;
    store.save();
    publish(io.to(room.code), 'room_updated', { room: publicRoom(room) });
  });
}
for (const room of getRooms().values()) scheduleHostRecovery(room);

io.on('connection', (socket) => {
  serverLog('connect', `socket=${socket.id}`);

  function onChange(event, handle) {
    socket.on(event, (...args) => {
      const queue = [];
      pending = queue;
      const ack = args.at(-1);
      if (typeof ack === 'function') {
        args[args.length - 1] = (...values) => queue.push(() => ack(...values));
      }
      try {
        handle(...args);
        store.save();
      } finally {
        pending = null;
      }
      for (const send of queue) send();
    });
  }

  // --- Room lifecycle ---

  function canEnter(player) {
    const current = findPlayerRoom(socket.id)?.room;
    if (current?.players.includes(player)) return player.id === socket.id;
    return !current || current.phase === 'game_over';
  }

  function leaveFinishedRoom(room) {
    const index = room.players.findIndex(p => p.id === socket.id);
    if (index < 0 || room.phase !== 'game_over') return false;
    socket.leave(room.code);
    const seat = room.players[index];
    revokeSeat(room, seat.name);
    seat.connected = false;
    seat.departed = true;
    seat.id = 'finished-' + index;
    if (room.host === socket.id) {
      room.host = seat.id;
      restoreHost(room);
    }
    if (!room.players.some(p => !p.isBot && p.connected !== false)) room.emptyAt = Date.now();
    publish(io.to(room.code), 'room_updated', { room: publicRoom(room) });
    return true;
  }

  function enterRoom(code) {
    recovery.cancel(socket);
    for (const oldCode of socket.rooms) {
      if (oldCode === socket.id || oldCode === code) continue;
      const old = getRoom(oldCode);
      if (!old || !leaveFinishedRoom(old)) socket.leave(oldCode);
    }
    socket.join(code);
  }

  function respond(ack, error = null) {
    if (typeof ack === 'function') ack({ error });
    else if (error) socket.emit('error', { message: error });
  }

  onChange('leave_finished_room', (data, ack) => {
    const old = getRoom(data?.roomCode);
    if (!old && !findPlayerRoom(socket.id)) {
      if (typeof data?.roomCode === 'string' && data.roomCode !== socket.id) socket.leave(data.roomCode);
    } else if (!old || !leaveFinishedRoom(old)) {
      return respond(ack, 'The room has changed.');
    }
    respond(ack);
  });

  function returnToLobby(room) {
    room.players = room.players.filter(player => !player.departed).map(player => {
      const { role, team, roleSeen, substitute, ...seat } = player;
      return substitute ? { ...seat, isBot: false, connected: false } : seat;
    });
    for (const key of ['ceremony', 'gameOverAt', 'winner', 'gameOverReason', 'assassinationTarget', 'revealedPlayers']) {
      delete room[key];
    }
    Object.assign(room, {
      phase: 'lobby', leaderIndex: 0, currentMission: 1, rejectionCount: 0,
      missionResults: [], proposedTeam: [], votes: {}, questCards: {}, history: [],
      gameNumber: (room.gameNumber ?? 0) + 1,
    });
  }

  onChange('rematch', (data, ack) => {
    const room = getRoom(data?.roomCode);
    if (!room || room.phase !== 'game_over') return respond(ack, 'This finished game is no longer available.');
    const host = room.players.find(p => p.id === room.host && p.connected !== false) ||
      room.players.find(p => !p.isBot && p.connected !== false);
    if (host?.id !== socket.id) return respond(ack, 'Only the host can start the next game.');

    if (room.host !== host.id) {
      for (const player of room.players) player.isHost = player === host;
      room.host = host.id;
    }
    returnToLobby(room);
    const shouldDeal = !data?.settings && !startProblem(room);
    if (shouldDeal && !dealRoles(room)) return respond(ack);
    publish(io.to(room.code), 'room_updated', { room: publicRoom(room) });
    respond(ack);
  });

  onChange('end_incomplete_game', (data, ack) => {
    const room = getRoom(data?.roomCode);
    if (!room || room.host !== socket.id) {
      return respond(ack, 'Only the current host can end the game.');
    }
    if (data.gameNumber !== (room.gameNumber ?? 0) || room.phase === 'lobby' || room.phase === 'game_over') {
      return respond(ack, 'This game has already ended.');
    }
    if (room.practice || !room.players.some(player => !player.isBot && !player.departed && player.connected === false)) {
      return respond(ack, 'Ending an incomplete game requires an offline player in a standard game.');
    }

    returnToLobby(room);
    room.lastGameIncomplete = true;
    publish(io.to(room.code), 'room_updated', { room: publicRoom(room) });
    respond(ack);
  });

  onChange('create_room', ({ playerName }) => {
    if (!canEnter()) return socket.emit('error', { message: 'Already in a room' });
    if (typeof playerName !== 'string' || !playerName.trim()) {
      return socket.emit('error', { message: 'Player name is required' });
    }
    if (Object.hasOwn(Object.prototype, playerName.trim())) return socket.emit('error', { message: 'Choose another name' });
    recovery.cancel(socket);
    const { code, player } = createRoom(playerName.trim(), socket.id);
    enterRoom(code);
    serverLog('create', `"${playerName.trim()}" created room ${code}`);
    const room = getRoom(code);
    publish(socket, 'room_created', { code, player, room: publicRoom(room), ...credentials(room, player.name) });
  });

  function restoreSeat(room, playerName, token, fail, recoveryId, resume = false) {
    const player = room?.players.find(p => p.name === playerName);
    if (!player || !validToken(room, playerName, token, recoveryId, resume)) {
      return fail('Invalid or expired room session');
    }
    if (player.substitute) return fail('A bot holds your seat until the next game.', false, true);
    if (player.isBot) return fail('Invalid or expired room session');
    if (resume && player.connected !== false && player.id !== socket.id) {
      return fail('This seat is active in another tab.', true);
    }
    if (!canEnter(player)) return fail('Already in a room', true);
    attachSeat(room, player, recoveryId);
  }

  function attachSeat(room, player, recoveryId) {
    const oldId = player.id;
    if (oldId !== socket.id) {
      const previous = io.sockets.sockets.get(oldId);
      devAuthedSockets.delete(oldId);
      previous?.leave(room.code);
      previous?.emit('session_replaced');
    }
    player.id = socket.id;
    player.connected = true;
    delete player.replaceAt;
    delete room.emptyAt;
    if (room.host === oldId) room.host = socket.id;
    enterRoom(room.code);
    restoreHost(room);
    const snapshot = publicRoom(room);
    publish(socket, 'rejoined', { room: snapshot, player, ...credentials(room, player.name, recoveryId) });
    publish(io.to(room.code), 'room_updated', { room: snapshot });
    if (player.role) {
      publish(socket, 'role_assigned', { player, nightVision: computeNightVision(player, room.players) });
    }
  }

  onChange('join_room', ({ roomCode, playerName, rejoinToken } = {}) => {
    if (typeof playerName !== 'string' || !playerName.trim()) {
      return socket.emit('error', { message: 'Player name is required' });
    }
    const code = typeof roomCode === 'string' ? roomCode.toUpperCase().trim() : '';
    const room = getRoom(code);
    recovery.cancel(socket);
    const returning = room?.players.find(p => p.name === playerName.trim() && !p.departed);
    if (rejoinToken === undefined && returning?.substitute) {
      return respond(null, 'A bot holds your seat until the next game.');
    }
    if (rejoinToken === undefined && returning && !returning.isBot && returning.connected === false && canEnter(returning)) {
      return recovery.request(socket, room, returning, () => {
        if (!canEnter(returning)) return 'This device has joined another room.';
        attachSeat(room, returning);
        return null;
      });
    }
    if (rejoinToken !== undefined || (room && room.phase !== 'lobby')) {
      return restoreSeat(room, playerName.trim(), rejoinToken, message => socket.emit('error', { message }));
    }

    if (Object.hasOwn(Object.prototype, playerName.trim())) return socket.emit('error', { message: 'Choose another name' });
    if (!canEnter()) return socket.emit('error', { message: 'Already in a room' });
    const result = joinRoom(code, playerName.trim(), socket.id);
    if (result.error) {
      return socket.emit('error', { message: result.error });
    }
    enterRoom(code);
    restoreHost(result.room);
    serverLog('join', `"${playerName.trim()}" joined room ${code} (${result.room.players.length} players)`);
    publish(socket, 'room_joined', { code, player: result.player, room: publicRoom(result.room), ...credentials(result.room, result.player.name) });
    publish(io.to(code), 'room_updated', { room: publicRoom(result.room) });
  });

  socket.on('cancel_recovery', () => recovery.cancel(socket));

  onChange('approve_seat', (data, ack) => {
    if (typeof ack !== 'function') return;
    const room = getRoom(data?.roomCode);
    const error = recovery.approve(room, socket.id, data?.targetPlayerName, data?.code);
    ack({ error });
  });

  onChange('kick_offline_player', (data, ack) => {
    if (typeof ack !== 'function') return;
    const room = getRoom(data?.roomCode);
    if (!room || room.host !== socket.id || room.phase !== 'lobby') {
      return ack({error:'Only the lobby host can remove an offline player.'});
    }
    const index = room.players.findIndex(p => p.name === data.targetPlayerName && p.id === data.targetId &&
      !p.isHost && !p.isBot && p.connected === false);
    if (index < 0) return ack({error:'That offline seat has changed.'});
    const [player] = room.players.splice(index, 1);
    revokeSeat(room, player.name);
    room.leaderIndex = 0;
    publish(io.to(room.code), 'room_updated', { room:publicRoom(room) });
    ack({error:null});
  });

  onChange('seat_saved', ({ roomCode, rejoinToken } = {}) => {
    const room = getRoom(roomCode);
    const player = room?.players.find(p => p.id === socket.id);
    if (player) confirmReceipt(room, player.name, rejoinToken);
  });

  socket.on('sync_room', ({ roomCode } = {}, reply) => {
    const room = getRoom(roomCode);
    if (typeof reply !== 'function') return;
    const player = room?.players.find(p => p.id === socket.id && !p.isBot);
    if (!player) return reply(null);
    // Private acknowledgement only. A backgrounded tab can miss the deal itself.
    reply({
      room: publicRoom(room),
      player,
      nightVision: player.role ? computeNightVision(player, room.players) : null,
    });
  });

  onChange('rejoin_room', ({ roomCode, playerName, rejoinToken, resumeToken, recoveryId } = {}) => {
    const code = typeof roomCode === 'string' ? roomCode.toUpperCase().trim() : '';
    restoreSeat(getRoom(code), playerName, resumeToken || rejoinToken,
      (reason, active, substituted) => socket.emit('rejoin_failed', { reason, active, substituted }), recoveryId, !!resumeToken);
  });

  onChange('update_roles', ({ roomCode, selectedRoles }) => {
    const room = getRoom(roomCode);
    if (!room) return socket.emit('error', { message: 'Room not found' });
    if (room.host !== socket.id) return socket.emit('error', { message: 'Only host can update roles' });
    if (room.phase !== 'lobby') return socket.emit('error', { message: 'Cannot change roles after game has started' });
    if (!Array.isArray(selectedRoles) || selectedRoles.some(role =>
      !['Merlin','Assassin','Morgana','Percival','Oberon','Mordred'].includes(role))) {
      return socket.emit('error', { message: 'Invalid special roles' });
    }
    room.selectedRoles = [...new Set(selectedRoles)];
    serverLog('lobby', `room ${roomCode} roles updated: [${(selectedRoles || []).join(', ')}]`);
    publish(io.to(roomCode), 'room_updated', { room: publicRoom(room) });
  });

  onChange('update_settings', ({ roomCode, settings }) => {
    const room = getRoom(roomCode);
    if (!room) return socket.emit('error', { message: 'Room not found' });
    if (room.host !== socket.id) return socket.emit('error', { message: 'Only host can update settings' });
    if (room.phase !== 'lobby') return socket.emit('error', { message: 'Cannot change settings after game has started' });
    if (typeof settings?.practice === 'boolean' && !room.players.some(p => p.isBot)) room.practice = settings.practice;
    if (typeof settings?.showVotingHistory === 'boolean') {
      room.showVotingHistory = settings.showVotingHistory;
    }
    publish(io.to(roomCode), 'room_updated', { room: publicRoom(room) });
  });

  onChange('add_bots', ({ roomCode, one }) => {
    if (!devAuthedSockets.has(socket.id)) {
      return socket.emit('error', { message: 'Unauthorized' });
    }
    const room = getRoom(roomCode);
    if (!room) return socket.emit('error', { message: 'Room not found' });
    if (room.host !== socket.id) return socket.emit('error', { message: 'Only host can add bots' });
    if (room.phase !== 'lobby') return socket.emit('error', { message: 'Cannot add bots after game has started' });

    room.practice = true;
    let botN = room.players.filter(p => p.isBot).length;
    if (one) {
      if (room.players.length >= 10) return socket.emit('error', { message: 'Room is full' });
      do { botN += 1; } while (room.players.some(p => p.name === 'Bot ' + botN));
      room.players.push(makeBot(botN));
    } else {
      while (room.players.length < 5) {
        do { botN += 1; } while (room.players.some(p => p.name === 'Bot ' + botN));
        room.players.push(makeBot(botN));
      }
    }

    serverLog('lobby', `room ${roomCode} bots added — total players: ${room.players.length}`);
    publish(io.to(roomCode), 'room_updated', { room: publicRoom(room) });
  });

  onChange('reorder_players', ({ roomCode, fromIndex, toIndex }) => {
    const room = getRoom(roomCode);
    if (!room) return socket.emit('error', { message: 'Room not found' });
    if (room.host !== socket.id) return socket.emit('error', { message: 'Only host can reorder players' });
    if (room.phase !== 'lobby') return socket.emit('error', { message: 'Cannot reorder after game has started' });
    const n = room.players.length;
    if (!Number.isInteger(fromIndex) || !Number.isInteger(toIndex) ||
        fromIndex < 0 || fromIndex >= n || toIndex < 0 || toIndex >= n || fromIndex === toIndex) return;
    const [moved] = room.players.splice(fromIndex, 1);
    room.players.splice(toIndex, 0, moved);
    room.leaderIndex = 0;
    publish(io.to(roomCode), 'room_updated', { room: publicRoom(room) });
  });

  socket.on('logout_dev', () => devAuthedSockets.delete(socket.id));

  socket.on('verify_dev_passkey', data => {
    devAuthedSockets.delete(socket.id);
    if (validPasskey(data?.passkey)) {
      devAuthedSockets.add(socket.id);
      serverLog('admin', `passkey auth success socket=${socket.id}`);
      socket.emit('dev_auth_result', { success: true });
      socket.emit('server_logs', { logs: [...logBuffer] });
    } else {
      serverLog('admin', `passkey auth FAILED socket=${socket.id}`);
      socket.emit('dev_auth_result', { success: false });
    }
  });

  socket.on('get_all_rooms', () => {
    if (!devAuthedSockets.has(socket.id)) {
      return socket.emit('error', { message: 'Unauthorized' });
    }
    serverLog('admin', `get_all_rooms requested socket=${socket.id}`);
    const roomSummaries = [];
    for (const [code, room] of getRooms().entries()) {
      roomSummaries.push({
        code,
        phase: room.phase,
        playerCount: room.players.length,
        playerNames: room.players.map(p => p.name),
      });
    }
    socket.emit('all_rooms', { rooms: roomSummaries });
  });

  socket.on('get_room_detail', ({ roomCode }) => {
    if (!devAuthedSockets.has(socket.id)) {
      return socket.emit('error', { message: 'Unauthorized' });
    }
    const code = (roomCode || '').toUpperCase().trim();
    const room = getRoom(code);
    if (!room) return socket.emit('room_detail', { error: 'Room not found' });

    const leader = room.players[room.leaderIndex];
    socket.emit('room_detail', {
      code,
      phase: room.phase,
      currentMission: room.currentMission,
      rejectionCount: room.rejectionCount,
      selectedRoles: room.selectedRoles || [],
      proposedTeam: room.proposedTeam || [],
      winner: room.winner || null,
      leader: leader ? leader.name : null,
      players: room.players.map(p => ({
        name: p.name,
        socketId: p.id,
        isBot: !!p.isBot,
        isHost: !!p.isHost,
        connected: p.connected !== false,
        role: p.role || null,
        team: p.team || null,
        hasVoted: room.votes ? p.name in room.votes : false,
        vote: room.votes ? room.votes[p.name] ?? null : null,
        hasPlayedQuestCard: room.questCards ? p.name in room.questCards : false,
        onProposedTeam: (room.proposedTeam || []).includes(p.name),
      })),
    });
  });

  function startProblem(room) {
    if (room.players.length < 5) return 'Need at least 5 players';
    if (room.players.some(p => p.connected === false)) return 'Wait for offline players or remove their seats.';
    const specialEvil = room.selectedRoles.filter(r => ['Morgana', 'Mordred', 'Oberon'].includes(r));
    if (specialEvil.length + 1 > TEAM_COUNTS[room.players.length].evil) {
      return 'Too many Evil roles for this player count';
    }
    return null;
  }

  function dealRoles(room, forcedRoles) {
    const result = forcedRoles && Object.keys(forcedRoles).length
      ? assignRolesWithForced(room.players, room.selectedRoles, room.players.length, forcedRoles)
      : assignRoles(room.players, room.selectedRoles, room.players.length);
    if (result.error) return result.error;

    room.players = result.players;
    delete room.lastGameIncomplete;
    const humans = room.players.flatMap((player, index) => player.isBot ? [] : [index]);
    room.leaderIndex = humans[randomInt(humans.length)];
    room.phase = 'role_reveal';
    serverLog('start', `room ${room.code} started (${room.players.length} players)`);
    publish(io.to(room.code), 'room_updated', { room: publicRoom(room) });
    for (const player of room.players) {
      if (!player.isBot) {
        const nightVision = computeNightVision(player, room.players);
        publish(io.to(player.id), 'role_assigned', { player, nightVision });
      }
    }
    return null;
  }

  onChange('start_game', ({ roomCode, forcedRoles }) => {
    if (forcedRoles && Object.keys(forcedRoles).length && !devAuthedSockets.has(socket.id)) {
      return respond(null, 'Unauthorized');
    }
    const room = getRoom(roomCode);
    if (!room) return respond(null, 'Room not found');
    if (room.host !== socket.id) return respond(null, 'Only host can start');
    if (room.phase !== 'lobby') return respond(null, 'Game already started');
    const error = startProblem(room) || dealRoles(room, forcedRoles);
    if (error) respond(null, error);
  });

  onChange('role_seen', data => {
    const room = getRoom(data?.roomCode);
    if (room?.phase !== 'role_reveal' || data.gameNumber !== (room.gameNumber ?? 0)) return;
    const player = room.players.find(p => p.id === socket.id && !p.isBot && p.role);
    if (!player || player.roleSeen) return;
    player.roleSeen = true;
    publish(io.to(room.code), 'room_updated', { room: publicRoom(room) });
  });

  onChange('advance_to_night', ({ roomCode }) => {
    const room = getRoom(roomCode);
    if (!room) return;
    if (room.host !== socket.id) return socket.emit('error', { message: 'Only host can advance' });
    if (room.phase !== 'role_reveal') return;
    room.phase = 'night';
    delete room.ceremony;
    serverLog('phase', `room ${roomCode} → night`);
    publish(io.to(roomCode), 'room_updated', { room: publicRoom(room) });
  });

  onChange('night_checkpoint', data => {
    const room = getRoom(data?.roomCode);
    if (!room || room.phase !== 'night' || room.host !== socket.id) return;
    if (data.reset) {
      delete room.ceremony;
      return;
    }
    const { step, repeatIdx, intervalIdx, done } = data;
    const total = room.selectedRoles.includes('Percival') ? 10 : 7;
    if (![step, repeatIdx, intervalIdx].every(Number.isInteger) ||
        step < 0 || step >= total || repeatIdx < 0 || repeatIdx > 2 ||
        intervalIdx < 0 || intervalIdx > 3) return;
    room.ceremony = { step, repeatIdx, intervalIdx, done: done === true && step === total - 1 };
    if (room.ceremony.done) beginDay(room);
  });

  onChange('advance_to_team_proposal', ({ roomCode }) => {
    const room = getRoom(roomCode);
    if (!room) return;
    if (room.host !== socket.id) return socket.emit('error', { message: 'Only host can advance' });
    if (room.phase !== 'night') return;
    beginDay(room);
  });

  function beginDay(room) {
    if (room.players[room.leaderIndex]?.isBot) advanceToHumanLeader(room);
    room.phase = 'team_proposal';
    const leader = room.players[room.leaderIndex];
    serverLog('phase', `room ${room.code} → team_proposal, leader=${leader?.name}`);
    publish(io.to(room.code), 'room_updated', { room: publicRoom(room) });
  }

  // --- Team proposal ---

  onChange('propose_team', ({ roomCode, team, round, gameNumber }) => {
    const room = getRoom(roomCode);
    if (!room) return socket.emit('error', { message: 'Room not found' });
    if ((gameNumber ?? 0) !== (room.gameNumber ?? 0) || (round !== undefined && round !== room.history.length)) {
      return socket.emit('error', { message: 'This round has ended' });
    }
    if (room.phase !== 'team_proposal') return socket.emit('error', { message: 'Not in team proposal phase' });
    const leader = room.players[room.leaderIndex];
    if (!leader || leader.id !== socket.id) return socket.emit('error', { message: 'Only the leader can propose a team' });

    const required = getTeamSize(room.players.length, room.currentMission);
    if (!Array.isArray(team) || new Set(team).size !== required || team.length !== required) return socket.emit('error', { message: `Team must have exactly ${required} players` });

    const playerNames = room.players.map(p => p.name);
    if (team.some(name => !playerNames.includes(name)))
      return socket.emit('error', { message: 'Team contains unknown players' });

    room.proposedTeam = team;
    room.phase = 'voting';
    room.votes = {};
    serverLog('team', `room ${roomCode} mission ${room.currentMission} — ${leader.name} proposed [${team.join(', ')}]`);
    publish(io.to(roomCode), 'room_updated', { room: publicRoom(room) });

    // Auto-vote for bots (always approve)
    _autoBotVotes(room, roomCode);
  });

  // --- Voting ---

  onChange('submit_vote', ({ roomCode, vote, round, gameNumber }, ack) => {
    const room = getRoom(roomCode);
    if (!room) return socket.emit('error', { message: 'Room not found' });
    if ((gameNumber ?? 0) !== (room.gameNumber ?? 0) || (round !== undefined && round !== room.history.length)) {
      return socket.emit('error', { message: 'This round has ended' });
    }
    if (room.phase !== 'voting') return socket.emit('error', { message: 'Not in voting phase' });

    if (typeof vote !== 'boolean')
      return socket.emit('error', { message: 'Vote must be true or false' });

    const player = room.players.find(p => p.id === socket.id);
    if (!player) return socket.emit('error', { message: 'Player not found' });
    if (room.votes[player.name] !== undefined) return socket.emit('error', { message: 'Already voted' });

    room.votes[player.name] = vote;
    if (typeof ack === 'function') ack(true);
    serverLog('vote', `room ${roomCode} — ${player.name} voted`);

    _resolveVotes(room, roomCode);
  });

  // --- Quest phase ---

  onChange('submit_quest_card', ({ roomCode, card, round, gameNumber }, ack) => {
    const room = getRoom(roomCode);
    if (!room) return socket.emit('error', { message: 'Room not found' });
    if ((gameNumber ?? 0) !== (room.gameNumber ?? 0) || (round !== undefined && round !== room.history.length)) {
      return socket.emit('error', { message: 'This round has ended' });
    }
    if (room.phase !== 'quest') return socket.emit('error', { message: 'Not in quest phase' });

    if (card !== 'success' && card !== 'fail')
      return socket.emit('error', { message: 'Card must be success or fail' });

    const player = room.players.find(p => p.id === socket.id);
    if (!player) return socket.emit('error', { message: 'Player not found' });
    if (!room.proposedTeam.includes(player.name)) return socket.emit('error', { message: 'Not on quest team' });
    if (room.questCards[player.name] !== undefined) return socket.emit('error', { message: 'Already submitted a card' });

    // Good players can only play success
    if (card === 'fail' && player.team === 'good') {
      return socket.emit('error', { message: 'Good players cannot play Fail' });
    }

    room.questCards[player.name] = card;
    if (typeof ack === 'function') ack(true);
    serverLog('quest', `room ${roomCode} — ${player.name} played a card`);

    _resolveQuest(room, roomCode);
  });

  // --- Assassination ---

  socket.on('assassin_targets', ({ roomCode } = {}, reply) => {
    if (typeof reply !== 'function') return;
    const room = getRoom(roomCode);
    if (room?.phase !== 'assassination' || !room.players.some(p => p.id === socket.id && p.role === 'Assassin')) return reply([]);
    reply(room.players.filter(p => p.team === 'good').map(p => p.name));
  });

  onChange('assassinate', ({ roomCode, targetName, round, gameNumber }) => {
    const room = getRoom(roomCode);
    if (!room) return socket.emit('error', { message: 'Room not found' });
    if ((gameNumber ?? 0) !== (room.gameNumber ?? 0) || (round !== undefined && round !== room.history.length)) {
      return socket.emit('error', { message: 'This round has ended' });
    }
    if (room.phase !== 'assassination') return socket.emit('error', { message: 'Not in assassination phase' });

    const assassin = room.players.find(p => p.role === 'Assassin');
    if (!assassin || assassin.id !== socket.id) return socket.emit('error', { message: 'Only the Assassin can assassinate' });

    const target = room.players.find(p => p.name === targetName);
    if (target?.team !== 'good') return socket.emit('error', { message: 'Choose a Good player' });

    const merlinKilled = target.role === 'Merlin';
    room.winner = merlinKilled ? 'evil' : 'good';
    room.phase = 'game_over';
    room.gameOverAt = Date.now();
    room.assassinationTarget = targetName;
    room.gameOverReason = merlinKilled ? 'Merlin assassinated' : 'Wrong target — Good wins';
    serverLog('assassinate', `room ${roomCode} — ${assassin.name} targeted ${targetName} (${merlinKilled ? 'Merlin killed — evil wins' : 'wrong target — good wins'}`);
    room.revealedPlayers = room.players.map(p => ({
      name: p.name, role: p.role, team: p.team, isBot: p.isBot || false,
    }));

    publish(io.to(roomCode), 'room_updated', { room: publicRoom(room) });
  });

  // --- Force advance (host only) ---

  onChange('force_advance', ({ roomCode, targetPhase }) => {
    if (!devAuthedSockets.has(socket.id)) {
      return socket.emit('error', { message: 'Unauthorized' });
    }
    const room = getRoom(roomCode);
    if (!room) return socket.emit('error', { message: 'Room not found' });
    if (room.host !== socket.id) return socket.emit('error', { message: 'Only host can force advance' });
    room.phase = targetPhase;
    serverLog('admin', `room ${roomCode} force_advance → ${targetPhase}`);
    publish(io.to(roomCode), 'room_updated', { room: publicRoom(room) });
  });

  // --- Transfer host ---

  onChange('transfer_host', ({ roomCode, targetPlayerName }) => {
    const room = getRoom(roomCode);
    if (!room) return socket.emit('error', { message: 'Room not found' });
    if (room.host !== socket.id) return socket.emit('error', { message: 'Only the host can transfer host' });

    const target = room.players.find(p => p.name === targetPlayerName);
    if (!target) return socket.emit('error', { message: 'Player not found' });
    if (target.isBot || target.connected === false) return socket.emit('error', { message: 'Choose an online human player' });
    if (target.id === socket.id) return socket.emit('error', { message: 'You are already the host' });

    const currentHost = room.players.find(p => p.isHost);
    for (const p of room.players) {
      p.isHost = (p.name === targetPlayerName);
    }
    room.host = target.id;
    serverLog('host', `room ${roomCode} — host transferred from ${currentHost ? currentHost.name : '?'} to ${targetPlayerName}`);

    publish(io.to(roomCode), 'room_updated', { room: publicRoom(room) });
  });

  onChange('replace_offline_player', (request, ack) => {
    const room = getRoom(request?.roomCode);
    const name = request?.targetPlayerName;
    if (!room?.practice) {
      if (typeof ack === 'function') ack({ error: 'Bot substitutions require practice mode.' });
      return;
    }
    const error = replaceOffline(room, socket.id, name);
    if (typeof ack === 'function') ack({ error });
    if (error) return;

    if (room.phase === 'team_proposal' && room.players[room.leaderIndex].isBot) {
      advanceToHumanLeader(room);
    }
    if (room.phase === 'assassination' && room.players.some(p => p.isBot && p.role === 'Assassin')) {
      _autoBotAssassinate(room);
    }
    serverLog('room', `room ${room.code} — bot took over offline seat "${name}"`);
    publish(io.to(room.code), 'room_updated', { room: publicRoom(room) });
    // Reuse normal resolution, including result overlays and idempotent bot actions.
    if (room.phase === 'voting') _autoBotVotes(room, room.code);
    else if (room.phase === 'quest') _autoBotQuestCards(room, room.code);
  });

  // --- Disconnect ---

  onChange('disconnect', () => {
    recovery.cancel(socket);
    devAuthedSockets.delete(socket.id);
    const found = findPlayerRoom(socket.id);
    serverLog('disconnect', `socket=${socket.id} — ${found ? `in room ${found.code} (${found.room.phase})` : 'not in any room'}`);
    if (found) {
      const player = found.room.players.find(p => p.id === socket.id);
      if (player) {
        player.connected = false;
        player.replaceAt = Date.now() + graceMs;
        serverLog('disconnect', `"${player.name}" marked offline in room ${found.code}`);

        if (player.isHost) {
          scheduleHostRecovery(found.room);
        }
      }

      publish(io.to(found.code), 'room_updated', { room: publicRoom(found.room) });

      const activeHumans = found.room.players.filter(
        p => !p.isBot && p.id !== socket.id && io.sockets.sockets.get(p.id)
      );
      if (activeHumans.length === 0) {
        found.room.emptyAt = Date.now();
      }
    }
    // leaveRoom is no longer called — player stays in room regardless of phase
  });
});

// --- Helpers for bot auto-play ---

function _autoBotVotes(room, roomCode) {
  for (const p of room.players) {
    if (p.isBot && room.votes[p.name] === undefined) {
      room.votes[p.name] = true; // bots always approve
    }
  }
  _resolveVotes(room, roomCode);
}

function _resolveVotes(room, roomCode) {
  if (room.phase !== 'voting') return; // guard against stale calls after phase transition

  const totalPlayers = room.players.length;
  const voteCount = Object.keys(room.votes).length;

  const votedNames = new Set(Object.keys(room.votes));
  const notVoted = room.players
    .filter(p => !p.isBot && !votedNames.has(p.name))
    .map(p => ({ name: p.name, connected: p.connected !== false }));
  publish(io.to(roomCode), 'vote_update', { voteCount, totalPlayers, notVoted });

  if (voteCount === totalPlayers) {
    const approvals = Object.values(room.votes).filter(v => v).length;
    const rejected = approvals <= totalPlayers / 2;
    serverLog('vote', `room ${roomCode} vote resolved — ${approvals}/${totalPlayers} approve — ${rejected ? 'REJECTED' : 'APPROVED'}`);

    const completedVotes = { ...room.votes };
    room.history.push({
      type: 'vote',
      missionNumber: room.currentMission,
      leader: room.players[room.leaderIndex].name,
      team: [...room.proposedTeam],
      votes: completedVotes,
      approved: !rejected,
    });

    if (rejected) {
      room.rejectionCount += 1;
      if (room.rejectionCount >= 5) {
        room.phase = 'game_over';
        room.gameOverAt = Date.now();
        room.winner = 'evil';
        room.gameOverReason = '5 team rejections';
        room.revealedPlayers = room.players.map(p => ({
          name: p.name, role: p.role, team: p.team, isBot: p.isBot || false,
        }));
      } else {
        advanceToHumanLeader(room);
        room.phase = 'team_proposal';
        room.proposedTeam = [];
        room.votes = {};
      }
    } else {
      room.rejectionCount = 0;
      room.phase = 'quest';
      room.questCards = {};

    }

    publish(io.to(roomCode), 'vote_result', {
      ...(room.showVotingHistory !== false ? { votes: completedVotes } : {}),
      approved: !rejected, room: publicRoom(room),
    });
    if (!rejected) _autoBotQuestCards(room, roomCode);
    publish(io.to(roomCode), 'room_updated', { room: publicRoom(room) });
  }
}

function _autoBotQuestCards(room, roomCode) {
  for (const name of room.proposedTeam) {
    const p = room.players.find(pl => pl.name === name);
    if (p && p.isBot && room.questCards[p.name] === undefined) {
      room.questCards[p.name] = 'success';
    }
  }
  _resolveQuest(room, roomCode);
}

function _autoBotAssassinate(room) {
  const goodPlayers = room.players.filter(p => p.team === 'good');
  const target = goodPlayers[Math.floor(Math.random() * goodPlayers.length)];
  room.winner = target.role === 'Merlin' ? 'evil' : 'good';
  room.phase = 'game_over';
  room.gameOverAt = Date.now();
  room.assassinationTarget = target.name;
  room.gameOverReason = target.role === 'Merlin' ? 'Merlin assassinated' : 'Wrong target — Good wins';
  room.revealedPlayers = room.players.map(p => ({
    name: p.name, role: p.role, team: p.team, isBot: p.isBot || false,
  }));
}

function _resolveQuest(room, roomCode) {
  if (room.phase !== 'quest') return; // guard against stale calls after phase transition

  const cardCount = Object.keys(room.questCards).length;

  const playedNames = new Set(Object.keys(room.questCards));
  const notPlayed = room.proposedTeam
    .filter(name => !playedNames.has(name))
    .map(name => {
      const p = room.players.find(pl => pl.name === name);
      return { name, connected: p ? p.connected !== false : true };
    });
  publish(io.to(roomCode), 'quest_update', { cardCount, teamSize: room.proposedTeam.length, notPlayed });

  if (cardCount === room.proposedTeam.length) {
    const fails = Object.values(room.questCards).filter(c => c === 'fail').length;
    const twoFails = requiresTwoFails(room.players.length, room.currentMission);
    const questFailed = twoFails ? fails >= 2 : fails >= 1;
    serverLog('quest', `room ${roomCode} mission ${room.currentMission} resolved — ${fails} fail(s) — ${questFailed ? 'FAILED' : 'PASSED'}`);

    room.history.push({
      type: 'quest',
      missionNumber: room.currentMission,
      team: [...room.proposedTeam],
      result: questFailed ? 'fail' : 'success',
      failCount: fails,
    });

    room.missionResults.push(questFailed ? 'fail' : 'success');
    room.currentMission += 1;

    const winResult = checkWin(room);
    if (winResult === 'good') {
      room.phase = 'assassination';
      room.winner = null;
      const assassin = room.players.find(p => p.role === 'Assassin');
      if (assassin && assassin.isBot) {
        _autoBotAssassinate(room);
      }
    } else if (winResult === 'evil') {
      room.phase = 'game_over';
      room.gameOverAt = Date.now();
      room.winner = 'evil';
      room.gameOverReason = '3 mission failures';
      room.revealedPlayers = room.players.map(p => ({
        name: p.name, role: p.role, team: p.team, isBot: p.isBot || false,
      }));
    } else {
      advanceToHumanLeader(room);
      room.phase = 'team_proposal';
      room.proposedTeam = [];
      room.questCards = {};
      room.votes = {};
    }

    publish(io.to(roomCode), 'quest_result', {
      fails,
      questFailed,
      missionResults: room.missionResults,
      room: publicRoom(room),
    });
    publish(io.to(roomCode), 'room_updated', { room: publicRoom(room) });
  }
}

// Serve React build in production
if (process.env.NODE_ENV === 'production') {
  const clientDist = path.join(__dirname, '../client/dist');
  app.use(express.static(clientDist));
  app.get('*', (_req, res) => res.sendFile(path.join(clientDist, 'index.html')));
}


setInterval(() => {
  const n = cleanupExpiredRooms(ROOM_TTL_MS);
  store.save(true); // Bound the estimated disconnect time after a crash.
  if (n > 0) serverLog('cleanup', `Removed ${n} expired room(s)`);
}, 60_000); // sweep every minute

const PORT = process.env.PORT || 3001;
server.listen(PORT, () => {
  console.log(`Avalon server running on port ${PORT}`);
  // startup log goes to console only (io not ready for broadcast yet)
});

module.exports = { app, server, io };
