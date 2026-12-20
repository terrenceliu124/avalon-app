import { test, expect } from '@playwright/test';
import { io } from 'socket.io-client';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { once } from 'node:events';

// Do not persist traces containing session credentials.
test.use({ trace: 'off' });

function report(issue, results) {
  const stage = process.env.QA_STAGE;
  if (['before', 'after'].includes(stage)) {
    writeFileSync(resolve('../artifacts', issue, stage + '.json'), JSON.stringify(results, null, 2) + '\n');
  }
}

async function connect(url) {
  const socket = io(url, { transports: ['websocket'], reconnection: false, timeout: 3000 });
  await new Promise((ok, fail) => {
    socket.once('connect', ok);
    socket.once('connect_error', fail);
  });
  return socket;
}

function request(socket, event, data, replies) {
  return new Promise((ok, fail) => {
    const timer = setTimeout(() => {
      socket.offAny(listener);
      fail(Error('No response for ' + event));
    }, 4000);
    function listener(name, value) {
      if (!replies.includes(name)) return;
      clearTimeout(timer);
      socket.offAny(listener);
      ok({ name, value });
    }
    socket.onAny(listener);
    socket.emit(event, data);
  });
}

test('five players: host survives reconnect and reload, unverified sessions stay out', async ({browser, baseURL}) => {
  const host = await browser.newPage();
  await host.goto('/');
  await host.getByPlaceholder('Enter your name').fill('Ada');
  await host.locator('form button').click();
  const roomCode = await host.locator('.room-code-value').innerText();
  const guests = await Promise.all(['Ben','Cam','Dan','Eve'].map(async name => {
    const page = await browser.newPage();
    await page.goto('/?room=' + roomCode);
    await page.getByPlaceholder('Enter your name').fill(name);
    await page.locator('form button').click();
    await expect(page.getByTestId('room-code')).toBeVisible();
    return page;
  }));
  await host.getByTestId('start-game-btn').click();
  const start = host.getByText('Begin the Night');
  await expect(start).toBeVisible();
  const role = host.locator('.flip-card-face--front img');
  await expect(role).toHaveAttribute('alt', /[A-Za-z]/);
  const initial = await role.getAttribute('alt');
  const oldToken = await host.evaluate(() => JSON.parse(sessionStorage.avalon_player).rejoinToken);
  const results = {};
  await host.evaluate(async () => {
    const {default: socket} = await import('/src/socket.js');
    await new Promise(resolve => {
      socket.once('rejoined', () => resolve());
      socket.io.engine.close();
    });
  });
  results.reconnect = await start.isVisible() && await role.getAttribute('alt') === initial;
  await host.reload();
  await expect(start).toBeVisible();
  await expect(role).toHaveAttribute('alt', initial);
  results.reload = true;
  const identity = {roomCode, playerName:'Ada'};
  for (const [label, event, fields] of [
    ['missing', 'rejoin_room', {}],
    ['invalid', 'rejoin_room', {rejoinToken:randomUUID()}],
    ['expired', 'rejoin_room', {rejoinToken:oldToken}],

  ]) {
    const client = await connect(baseURL);
    try {
      const reply = await request(client, event, {...identity, ...fields}, ['rejoin_failed','error','rejoined','room_joined']);
      results[label] = reply.name;
      if (reply.value.room) expect(JSON.stringify(reply.value.room).includes('rejoinToken')).toBe(false);
    } finally { client.disconnect(); }
  }
  const duplicate = await browser.newPage();
  await duplicate.goto('/?room=' + roomCode);
  await duplicate.getByPlaceholder('Enter your name').fill('Ada');
  await duplicate.locator('form button').click();
  await duplicate.getByRole('alert').or(duplicate.getByText('Tap to reveal')).waitFor();
  results.duplicate = await duplicate.getByRole('alert').isVisible() ? 'error' : 'rejoined';
  if (['before','after'].includes(process.env.QA_STAGE)) {
    await duplicate.screenshot({animations:'disabled', path:resolve('../artifacts/AV-002', process.env.QA_STAGE+'.png')});
  }
  await start.click();
  results.originalHostAdvanced = await guests[0].getByText('Night Phase').waitFor({timeout:3000}).then(() => true, () => false);
  report('AV-002', results);
  expect(results).toEqual({
    reconnect:true, reload:true, missing:'rejoin_failed', invalid:'rejoin_failed',
    expired:'rejoin_failed', duplicate:'error', originalHostAdvanced:true,
  });
});

test('admin requires server configuration and fresh authorization per connection', async () => {
  const passkey = randomUUID();
  const results = {};
  // The OS allocates a fresh port. Only connect after our child reports its listener.
  const fixture = `
    const { server } = require('../server/server.js');
    server.once('listening', () => process.send(server.address().port));
  `;
  for (const enabled of [false, true]) {
    const env = {...process.env, PORT:'0', AVALON_DATA_DIR:'', QA_LEGACY_FIXTURE:passkey};
    delete env.DEV_PASSKEY;
    if (enabled) env.DEV_PASSKEY = passkey;
    const server = spawn(process.execPath, ['-e', fixture], { env, stdio:['ignore', 'ignore', 'ignore', 'ipc'] });
    const clients = [];
    try {
      const [port] = await once(server, 'message', { signal: AbortSignal.timeout(5000) });
      const url = 'http://127.0.0.1:' + port;
      const first = await connect(url);
      clients.push(first);
      const auth = async key => (await request(first, 'verify_dev_passkey', {passkey:key}, ['dev_auth_result'])).value.success;
      if (!enabled) {
        results.withoutConfiguration = await auth(passkey);
        continue;
      }
      const {value:created} = await request(first, 'create_room', {playerName:'Ada'}, ['room_created']);
      expect(JSON.stringify(created.room).includes('rejoinToken')).toBe(false);
      results.wrong = await auth(randomUUID());
      results.correct = await auth(passkey);
      const list = socket => request(socket, 'get_all_rooms', {}, ['error','all_rooms']);
      results.authorizedList = (await list(first)).name;
      const second = await connect(url);
      clients.push(second);
      results.playerRecovery = (await request(second, 'rejoin_room', {
        roomCode:created.code, playerName:'Ada', rejoinToken:created.rejoinToken,
      }, ['rejoined','rejoin_failed'])).name;
      results.newConnectionList = (await list(second)).name;
      results.replacedConnectionList = (await list(first)).name;
    } finally {
      clients.forEach(s => s.disconnect());
      if (server.exitCode === null && server.signalCode === null) {
        const exited = once(server, 'exit');
        server.kill();
        await exited;
      }
    }
  }
  report('AV-003', results);
  expect(results).toEqual({
    withoutConfiguration:false, wrong:false, correct:true,
    authorizedList:'all_rooms', playerRecovery:'rejoined', newConnectionList:'error', replacedConnectionList:'error',
  });
});
