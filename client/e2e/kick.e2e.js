import { test, expect } from '@playwright/test';
import { writeFileSync } from 'node:fs';
import { lobby } from './lobby.js';

test('only the host can remove a disconnected lobby seat and its old credentials expire', async ({browser}) => {
  const seats = await lobby({newPage:async () => (await browser.newContext()).newPage()});
  const [host,guest,observer] = seats;
  const page = host.page;
  const roomCode = await page.locator('.room-code-value').innerText();
  const context = guest.page.context();
  const row = page.getByTestId('player-list').locator('li').filter({hasText:guest.name});
  await guest.page.close();
  await expect(row.getByText('Offline')).toBeVisible();
  const kick = row.getByRole('button',{name:'Remove player'});
  const available = await kick.isVisible();
  const stage = process.env.KICK_STAGE;
  const report = {available};
  async function capture() {
    if (!['before','after'].includes(stage)) return;
    const prefix = '../artifacts/AV-022/'+stage;
    await page.screenshot({path:prefix+'.png',animations:'disabled',fullPage:true});
    writeFileSync(prefix+'.json',JSON.stringify(report,null,2));
  }
  if (!available) await capture();
  expect(available).toBe(true);
  const targetId = name => host.events.filter(e=>e.room).at(-1).room.players.find(p=>p.name===name).id;
  const command = (seat,name) => seat.page.evaluate(async ({roomCode,name,id})=>{
    const {default:socket} = await import('/src/socket.js');
    return socket.timeout(3000).emitWithAck('kick_offline_player',{roomCode,targetPlayerName:name,targetId:id});
  },{roomCode,name,id:targetId(name)});
  expect((await command(observer,guest.name)).error).toBeTruthy();
  expect((await command(host,observer.name)).error).toBeTruthy();
  await kick.click();
  await capture();
  await row.getByRole('button',{name:'Confirm removal'}).click();
  for (const s of seats.filter(s=>s!==guest)) await expect(s.page.getByTestId('player-list').locator('li')).toHaveCount(4);
  await expect(page.getByTestId('start-game-btn')).toBeDisabled();
  const next = await context.newPage();
  await next.goto('/?room='+roomCode);
  await next.getByRole('button',{name:/Resume game/}).click();
  await expect(next.getByRole('alert')).toContainText('expired');
  await next.getByText('Join Room',{exact:true}).first().click();
  await next.getByPlaceholder('Enter your name').fill(guest.name);
  await next.getByPlaceholder('Enter room code').fill(roomCode);
  await next.locator('form button').click();
  await expect(next.getByTestId('room-code')).toBeVisible();
  await expect(page.getByTestId('start-game-btn')).toBeEnabled();
  if (stage==='after') writeFileSync('../artifacts/AV-022/after.json',JSON.stringify({...report,remaining:4,oldResumeRejected:true,sameNameFreshJoin:true},null,2));
});
