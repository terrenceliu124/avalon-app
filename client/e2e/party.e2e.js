import { test, expect } from '@playwright/test';
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { lobby } from './lobby.js';

test.use({ trace: 'off' });

const stage = ['before', 'after'].includes(process.env.QA_STAGE) ? process.env.QA_STAGE : null;
const artifact = (issue, ext) => resolve('../artifacts', issue, stage + '.' + ext);
function record(issue, data) {
  if (stage) writeFileSync(artifact(issue, 'json'), JSON.stringify(data, null, 2) + '\n');
}
const latest = s => s.events.filter(e => e.event === 'room_updated').at(-1).room;
const hostOf = s => latest(s).players.filter(p => p.isHost).map(p => p.name).join(',');
const online = s => latest(s).players.filter(p => p.connected).length;
const card = page => page.locator('.flip-card-face--front img');
async function identity(page) {
  await expect(card(page)).toHaveAttribute('alt', /[A-Za-z]/);
  return card(page).getAttribute('alt');
}

test('host transfer survives refresh, extended absence and return', async ({ browser }) => {
  const [ada, ben, cam] = await lobby(browser);
  await ada.page.getByTestId('start-game-btn').click();
  await ada.page.getByText('Tap to reveal').waitFor();
  await ada.page.getByRole('button', {name:'Game info'}).click();
  await ada.page.getByRole('button', {name:'Room',exact:true}).click();
  await ada.page.locator('.info-panel-body li').filter({hasText:'Ben'}).getByText('Make Host').click();
  await expect(ben.page.getByText('Begin the Night')).toBeVisible();
  await expect.poll(() => hostOf(cam)).toBe('Ben');
  const result = { manualHost:hostOf(cam) };
  await ada.page.reload();
  await ada.page.getByText('Tap to reveal').waitFor();
  await expect.poll(() => online(cam)).toBe(5);
  result.returnedHost = hostOf(cam);
  await ben.page.context().setOffline(true);
  await ben.page.evaluate(async () => (await import('/src/socket.js')).default.io.engine.close());
  await expect.poll(() => online(cam)).toBe(4);
  result.offlineHost = hostOf(cam);
  const since = Date.now();
  await expect.poll(() => hostOf(cam), {timeout:process.env.REAL_GRACE ? 37000 : 9000}).not.toBe('Ben').catch(() => {});
  result.takeoverHost = hostOf(cam);
  if (process.env.REAL_GRACE) {
    const observedMs = Date.now() - since;
    console.log('Observed handover after', observedMs, 'ms from offline notification');
    expect(observedMs).toBeGreaterThan(28500);
  }
  await ben.page.context().setOffline(false);
  await expect.poll(() => online(cam), {timeout:15000}).toBe(5);
  result.hostAfterRecovery = hostOf(cam);
  record('AV-005', result);
  expect(result.returnedHost).toBe('Ben');
  expect(result.offlineHost).toBe('Ben');
  expect(result.takeoverHost).toBe('Ada');
  expect(result.hostAfterRecovery).toBe('Ada');
  await expect(ben.page.getByText('Begin the Night')).toHaveCount(0);
  await ada.page.getByText('Begin the Night').click();
  await expect(cam.page.getByText('Night Phase')).toBeVisible();
});

test('a second link failure before rejoin acknowledgement preserves the seat', async ({browser}) => {
  let droppedReply = false;
  const [host, observer, , , eve] = await lobby(browser, {
    intercept: async (page, name) => {
      if (name !== 'Eve') return;
      await page.routeWebSocket('**/socket.io/**', ws => {
        const upstream = ws.connectToServer();
        upstream.onMessage(async packet => {
          if (!droppedReply && String(packet).startsWith('42["rejoined"')) {
            droppedReply = true;
            await Promise.all([ws.close(), upstream.close()]);
          } else ws.send(packet);
        });
      });
    },
  });
  await host.page.getByTestId('start-game-btn').click();
  const initial = await identity(eve.page);
  await eve.page.evaluate(async () => {
    const { default: socket } = await import('/src/socket.js');
    socket.once('rejoined', () => { window.qaRecovery = 'rejoined'; });
    socket.once('rejoin_failed', () => { window.qaRecovery = 'rejoin_failed'; });
    // Limit the retry to WebSocket so the proxy can interrupt the exact response.
    socket.io.opts.transports = ['websocket'];
    socket.io.engine.close();
  });
  await expect.poll(() => droppedReply, {timeout:10000}).toBe(true);
  await eve.page.waitForFunction(() => window.qaRecovery, null, {timeout:15000}).catch(() => {});
  const recovered = await eve.page.evaluate(() => window.qaRecovery === 'rejoined');
  if (recovered) await expect.poll(() => online(observer)).toBe(5);
  const result = {
    droppedReply, recovered,
    sameRole: recovered && await identity(eve.page) === initial,
    onlinePlayers: online(observer),
  };
  record('AV-006', result);
  expect(result).toEqual({droppedReply:true, recovered:true, sameRole:true, onlinePlayers:5});
});

test('a frozen guest catches up and can reopen a closed game tab', async ({ browser }) => {
  const contexts = {newPage: async () => (await browser.newContext()).newPage()};
  const [host, observer, , , eve] = await lobby(contexts);
  const ctx = eve.page.context();
  const cdp = await ctx.newCDPSession(eve.page);
  await cdp.send('Page.setWebLifecycleState', {state:'frozen'});
  await host.page.getByTestId('start-game-btn').click();
  await observer.page.getByText('Tap to reveal').waitFor();
  await cdp.send('Page.setWebLifecycleState', {state:'active'});
  const initial = await identity(eve.page);
  await eve.page.close();
  await expect.poll(() => online(observer)).toBe(4);
  const next = await ctx.newPage();
  await next.goto('/');
  await next.getByPlaceholder('Enter your name').waitFor();
  const resume = next.getByRole('button', { name:/Resume game/i });
  const resumeOffered = await resume.isVisible();
  if (stage) await next.screenshot({ path:artifact('AV-010','png'), animations:'disabled' });
  if (resumeOffered) await resume.click();
  const reopened = resumeOffered && await next.getByText('Tap to reveal').waitFor().then(() => true, () => false);
  const result = { caughtUpAfterFreeze:!!initial, resumeOffered, reopened,
    sameRole: reopened && await identity(next) === initial };
  record('AV-010', result);
  expect(result).toEqual({caughtUpAfterFreeze:true, resumeOffered:true, reopened:true, sameRole:true});
  await expect.poll(() => online(observer)).toBe(5);
});
