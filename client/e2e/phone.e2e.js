import { test, expect } from '@playwright/test';
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { lobby, skipNightCeremony, proposalLeader } from './lobby.js';

test.use({ trace: 'off' });

const stage = process.env.PHONE_EVIDENCE;
function output(file) {
  if (stage !== 'before' && stage !== 'after') return null;
  return resolve(process.env.EVIDENCE_DIR || '../artifacts', file + '-' + stage);
}

async function background(page) {
  // Headless Chromium can report visible even after a lifecycle freeze request.
  // Deliver a deterministic hidden → visible cycle and restore the real getters.
  await page.evaluate(() => {
    Object.defineProperty(document, 'hidden', { configurable: true, value: true });
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'hidden' });
    document.dispatchEvent(new Event('visibilitychange'));
    delete document.hidden;
    delete document.visibilityState;
    document.dispatchEvent(new Event('visibilitychange'));
  });
}

test('switching away conceals an open role card and private information panel', async ({ browser }) => {
  const [host, guest] = await lobby(browser);
  await host.page.getByTestId('start-game-btn').click();
  const { page } = guest;
  await page.getByText('Tap to reveal').tap();
  await expect(page.locator('.role-desc')).toBeVisible();
  await background(page);
  const cardCovered = await page.getByText('Tap to reveal').isVisible();
  const file = output('AV-010/privacy');
  if (file) await page.screenshot({ path: file + '.png', animations: 'disabled' });
  await page.getByRole('button', { name: 'Game info' }).tap();
  await expect(page.locator('.info-panel-body')).toBeVisible();
  await background(page);
  const panelClosed = await page.locator('.info-panel-body').count() === 0;
  if (file) writeFileSync(file + '.json', JSON.stringify({ cardCovered, panelClosed }, null, 2));
  expect({ cardCovered, panelClosed }).toEqual({ cardCovered: true, panelClosed: true });
});

test('AV-032 opening History covers the underlying role card before and after dismissal', async ({ browser, browserName }) => {
  const [host, guest] = await lobby(browser);
  const { page } = guest;
  await host.page.getByTestId('start-game-btn').click();
  const card = page.locator('.role-card');
  const front = card.locator('.flip-card-face--front[aria-hidden="false"]');
  const badge = card.locator('.badge');
  await card.getByText('Tap to reveal', { exact: true }).tap();
  await expect(badge).toBeVisible();
  await expect(front).toHaveCount(1);

  const stage = process.env.HISTORY_PRIVACY_EVIDENCE;
  const prefix = ['before', 'after'].includes(stage) && `../artifacts/AV-032/${stage}-${browserName}`;
  const snapshot = async label => {
    const exposed = { roleFaceExposed: await front.count() > 0, teamBadgeVisible: await badge.isVisible() };
    if (prefix) await page.screenshot({ path: `${prefix}-${label}.png`, animations: 'disabled', scale: 'css' });
    return exposed;
  };

  await page.getByRole('button', { name: 'Game info' }).tap();
  const panel = page.locator('.info-panel-body');
  await expect(panel.getByText('No deeds recorded yet.')).toBeVisible();
  await expect(panel.locator('.role-card-img-sm, .role-desc')).toHaveCount(0);
  const open = await snapshot('open');
  await page.getByRole('button', { name: 'Close', exact: true }).tap();
  await expect(panel).toHaveCount(0);
  const closed = await snapshot('closed');
  if (prefix) writeFileSync(`${prefix}.json`, JSON.stringify({ browserName, viewport: page.viewportSize(), open, closed }, null, 2) + '\n');
  const covered = { roleFaceExposed: false, teamBadgeVisible: false };
  expect({ open, closed }).toEqual({ open: covered, closed: covered });
  await expect(card.getByText('Tap to reveal', { exact: true })).toBeVisible();
});

test('three slow reconnects then an accidental tab close preserve a submitted vote', async ({ browser }) => {
  // Explicit contexts survive closing their last tab, unlike browser.newPage().
  const contexts = { newPage: async () => (await browser.newContext()).newPage() };
  const seats = await lobby(contexts);
  const [host, voter, observer] = seats;
  const ctx = voter.page.context();
  const cdp = await ctx.newCDPSession(voter.page);
  await host.page.getByTestId('start-game-btn').click();
  await host.page.getByText('Begin the Night').click();
  await skipNightCeremony(host.page);
  const leader = await proposalLeader(seats);
  for (const seat of [host, voter]) {
    await leader.locator('.player-card-name').filter({ hasText: seat.name }).tap();
  }
  await leader.getByText('Send Proposal', { exact: false }).click();
  await voter.page.getByAltText('Reject', { exact: true }).click();
  await expect(observer.page.getByText('1 of 5 have voted')).toBeVisible();
  const latest = () => observer.events.filter(e => e.event === 'room_updated').at(-1).room;
  const isOnline = () => latest().players.find(p => p.name === voter.name).connected;
  const samples = [];
  await cdp.send('Network.enable');
  await cdp.send('Network.emulateNetworkConditions', {
    offline: false, latency: 350, downloadThroughput: 64000, uploadThroughput: 32000,
  });
  for (let n = 1; n <= 3; n++) {
    await voter.page.evaluate(async () => (await import('/src/socket.js')).default.io.engine.close());
    await expect.poll(isOnline).toBe(false);
    const start = Date.now();
    await expect.poll(() => voter.events.filter(e => e.event === 'rejoined').length, {timeout:15000}).toBe(n);
    await expect.poll(isOnline).toBe(true);
    await expect(voter.page.getByText(/Your vote is cast/)).toBeVisible();
    samples.push({ cycle:n, observedMs:Date.now() - start, seats:latest().players.length,
      votes:Object.keys(latest().votes).length });
  }
  await voter.page.close();
  await expect.poll(isOnline).toBe(false);
  const reopened = await ctx.newPage();
  await reopened.goto('/');
  await reopened.getByPlaceholder('Enter your name').waitFor();
  const resume = reopened.getByRole('button', { name:/Resume game/i });
  const available = await resume.isVisible();
  const file = output('AV-006/slow');
  if (available) {
    await resume.click();
    await expect(reopened.getByText(/Your vote is cast/)).toBeVisible();
    await expect(reopened.getByAltText('Reject', {exact:true})).toHaveCount(0);
    await Promise.all(seats.filter(s => s !== voter).map(s => s.page.getByAltText('Approve', { exact:true }).click()));
    await expect(reopened.getByRole('heading', { name:'Quest', exact:true })).toBeVisible();
    await expect.poll(() => observer.events.find(e => e.event === 'vote_result')?.votes)
      .toEqual({ Ada:true, Ben:false, Cam:true, Dan:true, Eve:true });
  }
  if (file) writeFileSync(file + '.json', JSON.stringify({ samples, resumedVoteAndReachedQuest:available }, null, 2));
  expect(samples.map(s => [s.seats, s.votes])).toEqual([[5, 1], [5, 1], [5, 1]]);
  expect(available).toBe(true);
});

test('returning after missing the deal restores the correct private card', async ({ browser }) => {
  const [host, guest] = await lobby(browser);
  // Simulate suspended UI listeners while the transport stays connected.
  await guest.page.evaluate(async () => {
    const { default: socket } = await import('/src/socket.js');
    const restore = [];
    for (const event of ['room_updated', 'role_assigned']) {
      for (const listener of [...socket.listeners(event)]) {
        socket.off(event, listener);
        restore.push(() => socket.on(event, listener));
      }
    }
    window.restoreDeal = () => restore.forEach(fn => fn());
  });
  await host.page.getByTestId('start-game-btn').click();
  await expect.poll(() => guest.events.some(e => e.event === 'role_assigned')).toBe(true);
  const assigned = guest.events.find(e => e.event === 'role_assigned').player.role;
  await expect(guest.page.getByTestId('room-code')).toBeVisible();
  await guest.page.evaluate(() => window.restoreDeal());
  await background(guest.page);
  const caughtUp = await guest.page.getByText('Tap to reveal').waitFor({timeout:4000}).then(() => true, () => false);
  const sameRole = caughtUp && await guest.page.locator('.flip-card-face--front img').getAttribute('alt') === assigned;
  const file = output('AV-010/missed');
  if (file) writeFileSync(file + '.json', JSON.stringify({ caughtUp, sameRole }, null, 2));
  expect({ caughtUp, sameRole }).toEqual({ caughtUp:true, sameRole:true });
});

test('a second tab cannot take an occupied seat and forgetting removes the shortcut', async ({ browser }) => {
  const contexts = {newPage: async () => (await browser.newContext()).newPage()};
  const [host, guest] = await lobby(contexts);
  await host.page.getByTestId('start-game-btn').click();
  const tab = await guest.page.context().newPage();
  await tab.goto('/');
  const resume = tab.getByRole('button', {name:/Resume game/i});
  await resume.click();
  await expect(tab.getByRole('alert')).toContainText('active in another tab');
  await host.page.getByText('Begin the Night').click();
  await expect(guest.page.getByText('Night Phase')).toBeVisible();
  await tab.getByText('Forget on this device').click();
  await tab.reload();
  await expect(tab.getByPlaceholder('Enter your name')).toBeVisible();
  await expect(resume).toHaveCount(0);
});
