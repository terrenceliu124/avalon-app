import { test, expect } from '@playwright/test';
import { lobby, skipNightCeremony, proposalLeader } from './lobby.js';

// Take two transports down while the other three browser sessions stay connected.
test('host and voter reconnect together mid-vote without losing their seats or votes', async ({ browser }) => {
  const links = new Map();
  const seats = await lobby(browser, {
    intercept: (page, name) => page.routeWebSocket('**/socket.io/**', ws => {
      const upstream = ws.connectToServer();
      links.set(name, { ws, upstream });
    }),
  });
  const [host, voter, observer] = seats;
  const returning = [host, voter];
  const all = fn => Promise.all(seats.map(fn));
  await host.page.getByTestId('start-game-btn').click();
  await all(s => expect(s.page.getByText('Tap to reveal')).toBeVisible());
  await host.page.getByText('Begin the Night').click();
  await skipNightCeremony(host.page);
  const leader = await proposalLeader(seats);
  for (const s of returning) {
    await leader.locator('.player-card-name').filter({ hasText: s.name }).click();
  }
  await leader.getByText('Send Proposal', { exact: false }).click();
  await voter.page.getByAltText('Reject', { exact: true }).click();
  await expect(observer.page.getByText('1 of 5 have voted')).toBeVisible();

  await Promise.all(returning.map(async s => {
    const { ws, upstream } = links.get(s.name);
    await s.page.context().setOffline(true);
    await Promise.all([ws.close(), upstream.close()]);
  }));
  const latest = () => observer.events.filter(e => e.event === 'room_updated').at(-1).room;
  await expect.poll(() => latest().players.filter(p => !p.connected).map(p => p.name).sort())
    .toEqual(['Ada', 'Ben']);
  await Promise.all(returning.map(s => s.page.context().setOffline(false)));
  await expect.poll(() => latest().players.filter(p => p.connected).length, { timeout: 15000 }).toBe(5);
  for (const s of returning) {
    const initial = s.events.find(e => e.event === 'role_assigned').player;
    await expect.poll(() => s.events.find(e => e.event === 'rejoined')?.player.role).toBe(initial.role);
    expect(s.events.find(e => e.event === 'rejoined').player.name).toBe(s.name);
  }
  expect(latest().players.filter(p => p.isHost).map(p => p.name)).toEqual([host.name]);
  expect(latest().players).toHaveLength(5);
  await expect(voter.page.getByText(/Your vote is cast/)).toBeVisible();
  await Promise.all(seats.filter(s => s !== voter).map(s => s.page.getByAltText('Approve', { exact: true }).click()));
  await all(s => expect(s.page.getByRole('heading', { name: 'Quest', exact: true })).toBeVisible());
  expect(observer.events.find(e => e.event === 'vote_result').votes)
    .toEqual({ Ada: true, Ben: false, Cam: true, Dan: true, Eve: true });
});
