import { test, expect } from '@playwright/test';
import { io } from 'socket.io-client';

async function game(baseURL, count, run) {
  const sockets = [];
  const names = Array.from({ length:count },(_,i)=>'Seat '+(i+1));
  const wait = (s, event) => new Promise(resolve => s.once(event, resolve));
  const send = (s, event, payload, reply) => {
    const response = wait(s,reply);
    s.emit(event,payload);
    return response;
  };
  try {
    let roomCode;
    for (const playerName of names) {
      const s = io(baseURL,{forceNew:true, transports:['websocket']});
      sockets.push(s);
      const {code} = await send(s,roomCode?'join_room':'create_room',{playerName,roomCode},roomCode?'room_joined':'room_created');
      roomCode = code;
    }
    const [host] = sockets;
    const roles = Promise.all(sockets.map(s => wait(s,'role_assigned')));
    host.emit('start_game',{roomCode});
    const players = (await roles).map(r=>r.player);
    host.emit('advance_to_night',{roomCode});
    host.emit('advance_to_team_proposal',{roomCode});
    const sync = async () => (await host.timeout(3000).emitWithAck('sync_room',{roomCode})).room;
    async function ballot(team, approvals) {
      const room = await sync();
      expect(room.phase).toBe('team_proposal');
      await send(sockets[room.leaderIndex],'propose_team',{roomCode,team},'vote_update');
      const done = wait(host,'vote_result');
      sockets.forEach((s,i)=>s.emit('submit_vote',{roomCode,vote:i<approvals}));
      return done;
    }
    await run({sockets,roomCode,host,names,players,ballot,wait,sync});
  } finally {
    sockets.forEach(s=>s.disconnect());
  }
}

test('independent five-player games draw different first leaders without moving seats', async ({baseURL}) => {
  const leaders = new Set();
  // A fixed leader fails deterministically. Independent fair draws would
  // all land on one seat only once in 5^15 runs.
  for (let trial = 0; trial < 16; trial++) {
    await game(baseURL, 5, async ({names, sync}) => {
      const room = await sync();
      expect(room.phase).toBe('team_proposal');
      expect(room.players.map(player => player.name)).toEqual(names);
      expect(room.players[room.leaderIndex].isBot).toBe(false);
      leaders.add(room.leaderIndex);
    });
  }
  expect(leaders.size).toBeGreaterThan(1);
});

test('six players tie five times, rotating the leader and ending in an Evil win', async ({baseURL}) => {
  await game(baseURL,6,async ({host,roomCode,names,ballot,sync}) => {
    expect((await host.timeout(3000).emitWithAck('replace_offline_player',{roomCode,targetPlayerName:names[1]})).error).toMatch(/practice/);
    const first = (await sync()).leaderIndex;
    for (let i=0;i<5;i++) {
      expect((await sync()).leaderIndex).toBe((first + i) % names.length);
      const {approved,room,votes} = await ballot(names.slice(0,2),3);
      expect(approved).toBe(false);
      expect(Object.keys(votes)).toHaveLength(6);
      expect(room.rejectionCount).toBe(i+1);
      expect(room.phase).toBe(i===4?'game_over':'team_proposal');
      if (i===4) expect(room.winner).toBe('evil');
    }
  });
});

for (const fails of [1,2]) test('seven players, quest four with '+fails+' Fail card(s)', async ({baseURL}) => {
  await game(baseURL,7,async ({sockets,host,roomCode,players,ballot,wait}) => {
    const order = [0,1,2,3,4,5,6].sort((a,b)=>players[a].team.localeCompare(players[b].team));
    expect(players[order[0]].team).toBe('evil');
    for (const [i,size] of [2,3,3,4].entries()) {
      const party = order.slice(0,size);
      const {approved} = await ballot(party.map(j=>players[j].name),4);
      expect(approved).toBe(true);
      const done = wait(host,'quest_result');
      const n = [1,0,0,fails][i];
      party.forEach((j,k)=>sockets[j].emit('submit_quest_card',{roomCode,card:k<n?'fail':'success'}));
      const result = await done;
      expect(result.fails).toBe(n);
      expect(result.questFailed).toBe(i===0 || (i===3 && fails===2));
      if (i===3) expect(result.room.phase).toBe(fails===1?'assassination':'team_proposal');
    }
  });
});
