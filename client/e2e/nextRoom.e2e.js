import { test, expect } from '@playwright/test';
import { writeFileSync } from 'node:fs';
import { lobby } from './lobby.js';

async function finishGame(browser) {
  const seats = await lobby(browser);
  const [{page}, {page:guest}, {page:observer}] = seats;
  const code = await page.locator('.room-code-value').innerText();
  const sync = (p,roomCode) => p.evaluate(async roomCode => {
    const {default:s} = await import('/src/socket.js');
    const reply = await s.timeout(3000).emitWithAck('sync_room',{roomCode});
    return reply?.room || null;
  },roomCode);
  const emit = (p,event,data) => p.evaluate(async args => {
    const {default:s} = await import('/src/socket.js');
    s.emit(args.event,args.data);
  },{event,data:{roomCode:code,...data}});
  await page.getByTestId('start-game-btn').click();
  await page.getByText('Begin the Night').click();
  await page.getByText('Begin the Day').click();
  for (let i=0;i<5;i++) {
    const room = await sync(page,code);
    const leader = seats.find(s=>s.name===room.players[room.leaderIndex].name);
    await emit(leader.page,'propose_team',{team:['Ada','Ben']});
    await expect.poll(async ()=>(await sync(leader.page,code)).phase).toBe('voting');
    await Promise.all(seats.map(s=>emit(s.page,'submit_vote',{vote:false})));
    await expect.poll(async ()=>(await sync(page,code)).rejectionCount).toBe(i+1);
  }
  const finished = p => p.getByText('Darkness Triumphs!');
  await Promise.all(seats.map(s=>expect(finished(s.page)).toBeVisible()));
  const create = page.getByRole('button',{name:/Create new room/i});
  const join = guest.getByRole('button',{name:/Join another room/i});
  return {page,guest,observer,seats,code,create,join,sync};
}

test('all five connected players move together with their existing sockets and seats', async ({browser}) => {
  const {page,guest,seats,code,create,sync} = await finishGame(browser);
  const original = await sync(page,code);
  await create.click();
  const next = await page.locator('.room-code-value').innerText();
  expect(next).not.toBe(code);
  const room = await sync(page,next);
  const stage = process.env.REMATCH_STAGE;
  const prefix = ['before','after'].includes(stage) && '../artifacts/AV-024/'+stage;
  const roster = r => r.players.map(p=>[p.name,p.id]);
  const results = {online:5,moved:room.players.length,sameOrderAndConnections:JSON.stringify(roster(room))===JSON.stringify(roster(original))};
  const save = () => prefix && writeFileSync(prefix+'.json',JSON.stringify(results,null,2));
  await expect(page.getByTestId('player-list').locator('li')).toHaveCount(room.players.length);
  if(prefix) await page.screenshot({path:prefix+'.png',fullPage:true,animations:'disabled'});
  save();
  expect(room.players).toHaveLength(5);
  expect(roster(room)).toEqual(roster(original));
  expect(room.host).toBe(original.host);
  expect(room).toMatchObject({phase:'lobby',leaderIndex:0,currentMission:1,rejectionCount:0,history:[],missionResults:[],votes:{},questCards:{},proposedTeam:[]});
  expect(room).not.toHaveProperty('revealedPlayers');
  for (const s of seats) {
    await expect(s.page.locator('.room-code-value')).toHaveText(next);
    expect(s.page.context().pages()).toHaveLength(1);
    expect(await sync(s.page,code)).toBeNull();
    expect(roster(await sync(s.page,next))).toEqual(roster(room));
    const clean = await s.page.evaluate(async roomCode=>{
      const {default:socket} = await import('/src/socket.js');
      const {player,nightVision} = await socket.timeout(3000).emitWithAck('sync_room',{roomCode});
      return Boolean(!player.role && !player.team && !nightVision && player.id===socket.id);
    },next);
    expect(clean).toBe(true);
  }
  await guest.reload();
  await expect(guest.locator('.room-code-value')).toHaveText(next);
  await expect(page.getByTestId('player-list').getByText('Offline')).toHaveCount(0);
  await page.getByTestId('start-game-btn').click();
  for(const seat of seats) {
    await expect(seat.page.getByText('Tap to reveal')).toBeVisible();
    await expect.poll(()=>seat.events.filter(e=>e.event==='role_assigned').length).toBe(2);
  }
  Object.assign(results,{sameTabs:true,oldRoomIsolated:true,cleanState:true,guestReload:true,redealt:5});
  save();
});

test('players who left or disconnected do not occupy seats in the next room', async ({browser})=>{
  const {page,guest,observer,code,create,join,sync} = await finishGame(browser);
  const retry = p => p.evaluate(async roomCode=>{
    const {default:socket} = await import('/src/socket.js');
    return socket.timeout(3000).emitWithAck('rematch',{roomCode});
  },code);
  expect((await retry(guest)).error).toBeTruthy();
  await join.click();
  await expect(guest.getByPlaceholder('Enter your name')).toHaveValue('Ben');
  await observer.close();
  await expect.poll(async()=> (await sync(page,code)).players.filter(p=>p.connected!==false).length).toBe(3);
  await create.click();
  const next = await page.locator('.room-code-value').innerText();
  const room = await sync(page,next);
  expect((await retry(page)).error).toBeTruthy();
  expect(room.players.map(p=>p.name).sort()).toEqual(['Ada','Dan','Eve']);
  await guest.getByPlaceholder('Enter room code').fill(next);
  await guest.locator('form button').click();
  await expect(page.getByTestId('player-list')).toContainText('Ben');
  await expect(page.getByTestId('start-game-btn')).toBeDisabled();
});

test('a guest cannot split the table and the next seat can restart after the host leaves', async ({browser})=>{
  const {page,guest,seats,code,sync} = await finishGame(browser);
  const original = await sync(page,code);
  const rematch = p => p.evaluate(async roomCode=>{
    const {default:socket} = await import('/src/socket.js');
    return socket.timeout(3000).emitWithAck('rematch',{roomCode});
  },code);
  expect((await rematch(guest)).error).toBeTruthy();
  await page.getByRole('button',{name:'Join another room'}).click();
  await expect(page.getByPlaceholder('Enter room code')).toBeVisible();
  const nextHost = seats.find(s=>s.name===original.players[1].name).page;
  await nextHost.getByRole('button',{name:'Create new room'}).click();
  const nextCode = await nextHost.locator('.room-code-value').innerText();
  expect((await rematch(nextHost)).error).toBeTruthy();
  const room = await sync(nextHost,nextCode);
  expect(room.host).toBe(original.players[1].id);
  expect(room.players.map(p=>p.id)).toEqual(original.players.slice(1).map(p=>p.id));
  await expect(page.getByPlaceholder('Enter room code')).toBeVisible();
});
