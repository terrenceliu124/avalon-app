import { test, expect } from '@playwright/test';
import { writeFileSync } from 'node:fs';
import { lobby } from './lobby.js';

test('the first listed player proposes, then a rejection advances one seat', async ({browser}) => {
  const seats = await lobby(browser);
  const [host] = seats;
  const roomCode = await host.page.locator('.room-code-value').innerText();
  const order = await host.page.evaluate(async roomCode => {
    const {default:socket} = await import('/src/socket.js');
    const initial = await socket.timeout(3000).emitWithAck('sync_room',{roomCode});
    const fromIndex = initial.room.players.findIndex(p=>p.name==='Ben');
    socket.emit('reorder_players',{roomCode,fromIndex,toIndex:0});
    const {room} = await socket.timeout(3000).emitWithAck('sync_room',{roomCode});
    return room.players.map(p=>p.name);
  }, roomCode);
  expect(order[1]).toBe(host.name);
  const first = seats.find(s=>s.name===order[0]);
  await host.page.getByTestId('start-game-btn').click();
  await host.page.getByText('Begin the Night').click();
  await host.page.getByText('Begin the Day').click();
  const leader = page => page.locator('p').filter({hasText:'Leader:'}).locator('strong');
  const getViews = () => Promise.all(seats.map(async s => ({
    name:s.name, leader:await leader(s.page).innerText(),
    canPropose:await s.page.getByText(/Send Proposal/).isVisible(),
  })));
  const views = await getViews();
  const stage = process.env.LEADER_STAGE;
  const path = ['before','after'].includes(stage) && '../artifacts/AV-020/'+stage;
  const result = {host:host.name,order,views};
  const save = () => path && writeFileSync(path+'.json',JSON.stringify(result,null,2));
  if (path) await first.page.screenshot({path:path+'.png',animations:'disabled'});
  save();
  const expected = name => seats.map(s=>({name:s.name,leader:name,canPropose:s.name===name}));
  expect(views).toEqual(expected(first.name));
  const phase = await host.page.evaluate(async ({roomCode,team})=>{
    const {default:socket} = await import('/src/socket.js');
    socket.emit('propose_team',{roomCode,team});
    return (await socket.timeout(3000).emitWithAck('sync_room',{roomCode})).room.phase;
  },{roomCode,team:order.slice(0,2)});
  expect(phase).toBe('team_proposal');
  for (const name of order.slice(0,2)) await first.page.locator('.player-card-name').filter({hasText:name}).click();
  await first.page.getByText(/Send Proposal/).click();
  await Promise.all(seats.map(s=>s.page.getByAltText('Reject',{exact:true}).click()));
  await expect(leader(host.page)).toHaveText(order[1]);
  result.afterRejection = await getViews();
  expect(result.afterRejection).toEqual(expected(order[1]));
  save();
});
