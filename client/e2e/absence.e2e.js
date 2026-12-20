import { test as base, expect } from '@playwright/test';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { lobby } from './lobby.js';

// Run each game in its own real server process. Only the QA process can
// advance the cleanup clock, via IPC. No test routes in the application.
const fixture = `
  const original = global.setInterval;
  let sweep;
  global.setInterval = (fn, interval, ...args) => {
    if (interval === 60000) sweep = fn;
    return original(fn, interval, ...args);
  };
  const {server} = require('../server/server.js');
  const {getRoom} = require('../server/gameManager.js');
  global.setInterval = original;
  server.once('listening', async () => {
    process.env.SOCKET_PROXY_TARGET = 'http://127.0.0.1:' + server.address().port;
    const {createServer} = await import('vite');
    const ui = await createServer({ server: { port:0, host:'127.0.0.1', hmr:false }, logLevel:'error' });
    await ui.listen();
    process.send('http://127.0.0.1:' + ui.httpServer.address().port);
  });
  process.on('message', ({code, elapsed}) => {
    const room = getRoom(code);
    if (!room?.emptyAt || room.players.some(p => p.connected)) return process.send('waiting');
    const now = Date.now;
    try {
      Date.now = () => room.emptyAt + elapsed;
      sweep();
      process.send(getRoom(code) ? 'retained' : 'removed');
    } finally { Date.now = now; }
  });
`;
const test = base.extend({
  game: async ({ browser }, use) => {
    const child = spawn(process.execPath, ['-e', fixture], {
      env: { ...process.env, PORT:'0', AVALON_DATA_DIR:'', BOT_GRACE_MS:'1000', DEV_PASSKEY:'' },
      stdio: ['ignore', 'ignore', 'inherit', 'ipc'],
    });
    const message = async () => (await once(child, 'message', {signal:AbortSignal.timeout(10000)}))[0];
    try {
      const baseURL = await message();
      const seats = await lobby({ newPage: async () => (await browser.newContext({baseURL})).newPage() });
      await use({ seats, sweep: (code, elapsed) => {
        const next = message();
        child.send({code, elapsed});
        return next;
      } });
    } finally {
      if (child.exitCode === null && child.signalCode === null) {
        const exit = once(child, 'exit');
        child.kill();
        await exit;
      }
    }
  },
});
test.use({ trace: 'off' });
const stage = process.env.ABSENCE_EVIDENCE;
const evidence = (issue, ext) => resolve(process.env.EVIDENCE_DIR || '../artifacts', issue, stage + ext);
const capture = async (page, issue) => {
  if (['before','after'].includes(stage)) await page.screenshot({ path:evidence(issue,'.png'), animations:'disabled' });
};
const report = (issue, data) => {
  if (['before','after'].includes(stage)) writeFileSync(evidence(issue,'.json'), JSON.stringify(data,null,2)+'\n');
};

test('confirmed offline replacements preserve a reject and unblock the quest', async ({ game }) => {
  const [ada, ben, cam, dan, eve] = game.seats;
  const page = ada.page;
  const practice = page.getByRole('checkbox', { name:/Practice mode/ });
  await practice.click();
  await expect(practice).toBeChecked();
  await page.getByTestId('start-game-btn').click();
  await page.getByText('Begin the Night').click();
  await page.getByText('Begin the Day').click();
  for (const name of ['Ada','Ben']) await page.locator('.player-card-name').filter({hasText:name}).click();
  await page.getByText('Send Proposal', {exact:false}).click();
  await cam.page.getByAltText('Reject', {exact:true}).click();
  await Promise.all([ada,dan,eve].map(s => s.page.getByAltText('Approve', {exact:true}).click()));
  await expect(page.getByText('4 of 5 have voted')).toBeVisible();
  await Promise.all([ben.page.close(),cam.page.close()]);
  await page.getByRole('button', {name:'Game info'}).click();
  await page.getByRole('button', {name:'Room',exact:true}).click();
  const row = name => page.locator('.info-panel-body li').filter({hasText:name});
  await expect(row('Ben').getByText('Offline')).toBeVisible();
  await expect(row('Cam').getByText('Offline')).toBeVisible();
  const replace = name => row(name).getByRole('button', {name:'Replace with bot'});
  const offered = await replace('Cam').waitFor({ timeout:5000 }).then(()=>true,()=>false);
  await row('Ben').scrollIntoViewIfNeeded();
  await capture(page, 'AV-011');
  const result = { initialVotes:4, offline:2, offered, confirmations:0, reachedNextProposal:false };
  if (offered) {
    for (const name of ['Cam','Ben']) {
      await replace(name).click();
      await page.getByRole('button', {name:'Confirm replacement'}).click();
      result.confirmations++;
    }
    await page.getByRole('button', {name:'Close', exact:true}).click();
    await page.getByAltText('Success', {exact:true}).click();
    await expect(dan.page.getByText('Quest Proposal')).toBeVisible();
    const votes = dan.events.find(e => e.event === 'vote_result').votes;
    result.rejectPreserved = votes.Cam === false;
    result.finalVotes = Object.keys(votes).length;
    result.reachedNextProposal = true;
    expect(votes).toEqual({Ada:true,Ben:true,Cam:false,Dan:true,Eve:true});
  }
  report('AV-011', result);
  expect(result.reachedNextProposal).toBe(true);
});

test('all five seats survive a six-minute break', async ({ game }) => {
  const host = game.seats[0].page;
  const code = await host.locator('.room-code-value').innerText();
  await host.getByTestId('start-game-btn').click();
  const card = page => page.locator('.flip-card-face--front img');
  const roles = await Promise.all(game.seats.map(async ({page}) => {
    await expect(card(page)).toHaveAttribute('alt', /[A-Za-z]/);
    return card(page).getAttribute('alt');
  }));
  const contexts = game.seats.map(s => s.page.context());
  await Promise.all(game.seats.map(s => s.page.close()));
  let status;
  await expect.poll(async () => (status = await game.sweep(code, 360000))).not.toBe('waiting');
  const recovered = await Promise.all(contexts.map(async (ctx,i) => {
    const page = await ctx.newPage();
    await page.goto('/');
    await page.getByRole('button', { name:/Resume game/i }).click();
    await page.getByRole('alert').or(page.getByText('Tap to reveal')).waitFor();
    if (i === 0) await capture(page,'AV-015');
    if (await page.getByRole('alert').isVisible()) return false;
    await expect(card(page)).toHaveAttribute('alt',roles[i]);
    return true;
  }));
  const result = { simulatedMinutes:6, status, restoredRoles:recovered.filter(Boolean).length };
  report('AV-015',result);
  expect(result.restoredRoles).toBe(5);
});
