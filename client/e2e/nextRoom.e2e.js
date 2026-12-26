import { test, expect } from '@playwright/test';
import { lobby, skipNightCeremony } from './lobby.js';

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
  await skipNightCeremony(page);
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
  const create = page.getByRole('button',{name:/Play Again/i});
  const join = guest.getByRole('button',{name:/Join another room/i});
  return {page,guest,observer,seats,code,create,join,sync};
}


test('settings return the full table to a clean lobby on the same invite', async ({browser}) => {
  const {page,seats,code,sync} = await finishGame(browser);
  const original = await sync(page,code);
  await page.getByRole('button',{name:'Game Settings',exact:true}).click();
  await expect(page.locator('.room-code-value')).toHaveText(code);
  const next = await sync(page,code);
  expect(next.players.map(p=>[p.id,p.name])).toEqual(original.players.map(p=>[p.id,p.name]));
  expect(next).toMatchObject({phase:'lobby',currentMission:1,rejectionCount:0,history:[],missionResults:[],votes:{},questCards:{},proposedTeam:[]});
  expect(next).not.toHaveProperty('revealedPlayers');
  for (const {page:peer} of seats) {
    await expect(peer.locator('.room-code-value')).toHaveText(code);
    const response = await peer.evaluate(async roomCode=>{
      const {default:socket} = await import('/src/socket.js');
      const {player,nightVision} = await socket.timeout(3000).emitWithAck('sync_room',{roomCode});
      return {role:player.role ?? null, nightVision};
    },code);
    expect(response).toEqual({role:null,nightVision:null});
  }
});

test('a departed seat clears and a disconnected seat can return or be removed', async ({browser})=>{
  const {page,guest,observer,code,create,join,sync} = await finishGame(browser);
  const reply = await guest.evaluate(async roomCode=>{
    const {default:socket} = await import('/src/socket.js');
    return socket.timeout(3000).emitWithAck('rematch',{roomCode});
  }, code);
  expect(reply.error).toBeTruthy();
  await join.click();
  await expect(guest.getByPlaceholder('Enter your name')).toHaveValue('Ben');
  await observer.close();
  await expect.poll(async()=> (await sync(page,code)).players.filter(p=>p.connected!==false).length).toBe(3);
  await create.click();
  await expect(page.locator('.room-code-value')).toHaveText(code);
  const lobby = page.getByTestId('player-list');
  await expect(lobby).not.toContainText('Ben');
  const offline = lobby.locator('li').filter({hasText:'Cam'});
  await expect(offline.getByText('Offline')).toBeVisible();
  await offline.getByRole('button',{name:'Remove player'}).click();
  await offline.getByRole('button',{name:'Confirm removal'}).click();
  await expect(offline).toHaveCount(0);
  await guest.getByPlaceholder('Enter room code').fill(code);
  await guest.locator('form button').click();
  await expect(lobby).toContainText('Ben');
  await expect(page.getByTestId('start-game-btn')).toBeDisabled();
});

test('the next online seat can restart after the host leaves', async ({browser})=>{
  const {page,seats,code,sync} = await finishGame(browser);
  const original = await sync(page,code);
  await page.getByRole('button',{name:'Join another room'}).click();
  await expect(page.getByPlaceholder('Enter room code')).toBeVisible();
  const nextHost = seats.find(s=>s.name===original.players[1].name).page;
  await nextHost.getByRole('button',{name:'Play Again',exact:true}).click();
  await expect(nextHost.locator('.room-code-value')).toHaveText(code);
  const room = await sync(nextHost,code);
  expect(room.host).toBe(original.players[1].id);
  expect(room.players.map(p=>p.id)).toEqual(original.players.slice(1).map(p=>p.id));
});
