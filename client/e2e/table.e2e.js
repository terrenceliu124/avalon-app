import { test, expect } from '@playwright/test';
import { writeFileSync } from 'node:fs';
import { lobby } from './lobby.js';

async function start(browser) {
  const seats = await lobby(browser);
  const { page } = seats[0];
  await page.getByTestId('start-game-btn').tap();
  await page.getByText('Begin the Night').tap();
  await page.getByText('Begin the Day').tap();
  await expect(page.getByText('Quest Proposal')).toBeVisible();
  return seats;
}

async function capture(page, issue, results) {
  const stage = process.env.TABLE_STAGE;
  if (!['before','after'].includes(stage)) return;
  const file = (process.env.EVIDENCE_DIR || '../artifacts') + '/' + issue + '/' + stage;
  await page.screenshot({ path: file + '.png', animations: 'disabled' });
  writeFileSync(file + '.json', JSON.stringify(results, null, 2));
}

test('a phone returning to a secret quest conceals both alignments until tapped', async ({ browser }) => {
  const seats = await start(browser);
  const { page } = seats[0];
  const team = ['evil','good'].map(team => seats.find(s => s.events.some(e => e.event === 'role_assigned' && e.player.team === team)));
  for (const s of team) await page.locator('.player-card-name').filter({ hasText:s.name }).tap();
  await page.getByText('Send Proposal', {exact:false}).tap();
  await Promise.all(seats.map(s => s.page.getByAltText('Approve',{exact:true}).tap()));
  const covered = [];
  for (const { page } of team) {
    await expect(page.getByAltText('Success',{exact:true})).toBeVisible();
    await page.evaluate(() => {
      window.dispatchEvent(new PageTransitionEvent('pagehide',{persisted:true}));
      window.dispatchEvent(new PageTransitionEvent('pageshow',{persisted:true}));
    });
    covered.push(await page.getByRole('button',{name:'Reveal cards'}).isVisible()
      && await page.getByAltText(/^(Fail|Success)$/).count() === 0);
  }
  await capture(team[0].page,'AV-017',{covered});
  expect(covered).toEqual([true,true]);
  for (const { page } of team) await page.getByRole('button',{name:'Reveal cards'}).tap();
  await expect(team[1].page.getByAltText('Fail',{exact:true})).toHaveCount(0);
  await team[0].page.getByAltText('Fail',{exact:true}).tap();
  await team[1].page.getByAltText('Success',{exact:true}).tap();
  await expect.poll(()=>seats.filter(s=>s.events.some(e=>e.event==='quest_result' && e.questFailed && e.fails===1)).length).toBe(5);
});

test('the leader must nominate distinct people', async ({ browser }) => {
  const [host] = await start(browser);
  const {page} = host;
  const code = host.events.find(e => e.room).room.code;
  const phase = await page.evaluate(async roomCode => {
    const {default:socket} = await import('/src/socket.js');
    socket.emit('propose_team',{roomCode, team:['Ada','Ada']});
    return (await socket.timeout(3000).emitWithAck('sync_room',{roomCode})).room.phase;
  },code);
  await expect(page.getByText(phase==='voting'?'Cast Your Vote':'Quest Proposal')).toBeVisible();
  await capture(page,'AV-018',{phase});
  expect(phase).toBe('team_proposal');
});

test('Oberon stays hidden from Evil but raises a thumb for Merlin', async ({ browser }) => {
  const seats = await lobby(browser);
  const [host] = seats;
  const {page} = host;
  const role = page.getByRole('checkbox').filter({has:page.getByText('Oberon',{exact:true})});
  await role.tap();
  await expect(role).toBeChecked();
  await page.getByTestId('start-game-btn').tap();
  await page.getByText('Begin the Night').tap();
  await expect(page.getByText('Begin the Day')).toBeVisible();
  const code = host.events.find(e=>e.room).room.code;
  await page.evaluate(async roomCode=>{
    const {default:socket} = await import('/src/socket.js');
    socket.emit('night_checkpoint',{roomCode, step:3, intervalIdx:0, repeatIdx:0});
    await socket.timeout(3000).emitWithAck('sync_room',{roomCode});
  },code);
  await page.reload();
  const line = await page.getByText(/raise their thumbs so Merlin/).innerText();
  const deal = seats.map(s=>s.events.find(e=>e.event==='role_assigned'));
  const byRole = role => deal.find(e=>e.player.role===role);
  const seesOberon = role => byRole(role).nightVision.sees.some(p=>p.name===byRole('Oberon').player.name);
  await capture(page,'AV-019',{line,merlinSees:seesOberon('Merlin'),assassinSees:seesOberon('Assassin')});
  expect(seesOberon('Merlin')).toBe(true);
  expect(seesOberon('Assassin')).toBe(false);
  expect(byRole('Oberon').nightVision.sees).toEqual([]);
  expect(line).not.toMatch(/excluding Oberon/);
});
