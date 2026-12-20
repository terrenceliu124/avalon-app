import { test, expect } from '@playwright/test';

import { lobby } from './lobby.js';

function checkRooms(seats) {
  for (const { name, events } of seats) {
    for (const { event, room } of events) {
      if (!room) continue;
      for (const value of [...Object.values(room.votes), ...Object.values(room.questCards)]) {
        expect(value).toBeNull();
      }
      if (!room.showVotingHistory) {
        for (const record of room.history) expect(record).not.toHaveProperty('votes');
      }
      for (const player of room.players) {
        expect(Object.keys(player), name + ' / ' + event + ' / ' + room.phase)
          .not.toContain('role');
        expect(player).not.toHaveProperty('team');
      }
      if (room.phase !== 'game_over') expect(room).not.toHaveProperty('revealedPlayers');
    }
  }
}

test('five players keep private roles across reload, quests and final reveal',
  async ({ browser }) => playGame(browser));

test('proposal and assassination recover from a dropped first submission',
  async ({ browser }) => playGame(browser, true));

async function playGame(browser, simulateLoss = false) {
  const lost = new Set();
  const seats = await lobby(browser, simulateLoss ? {
    intercept: page => page.routeWebSocket('**/socket.io/**', ws => {
      const server = ws.connectToServer();
      ws.onMessage(packet => {
        const event = String(packet).match(/^42[0-9]*\["(propose_team|assassinate)"/)?.[1];
        if (event && !lost.has(event)) {
          lost.add(event);
          return;
        }
        server.send(packet);
      });
    }),
  } : {});
  const [host] = seats;
  const all = fn => Promise.all(seats.map(fn));
  for (const role of ['Percival', 'Morgana']) {
    const toggle = host.page.getByRole('checkbox').filter({ has: host.page.getByText(role, { exact: true }) });
    await toggle.click();
    await expect(toggle).toBeChecked();
  }
  await host.page.getByTestId('start-game-btn').click();
  await all(async s => {
    await s.page.getByText('Tap to reveal').click();
    await expect.poll(() => s.events.find(e => e.event === 'role_assigned')?.player.name).toBe(s.name);
    s.identity = s.events.find(e => e.event === 'role_assigned');
    expect(s.events.some(e => e.room?.phase === 'role_reveal')).toBeTruthy();
  });
  if (process.env.REPORT_PUBLIC_FIELDS === '1') {
    for (const seat of seats) {
      const { room } = seat.events.find(e => e.room?.phase === 'role_reveal');
      const hidden = room.players.filter(p => 'role' in p || 'team' in p).length;
      console.log(seat.name, 'role_reveal: exposed players', hidden, '/', room.players.length,
        'fields:', Object.keys(room.players[0]).join(', '));
    }
  }
  checkRooms(seats);
  const byRole = role => seats.find(s => s.identity.player.role === role);
  const merlin = byRole('Merlin');
  const assassin = byRole('Assassin');
  const morgana = byRole('Morgana');
  const percival = byRole('Percival');
  expect(merlin.identity.nightVision.sees.map(p => p.name).sort()).toEqual([assassin.name, morgana.name].sort());
  expect(percival.identity.nightVision.sees).toHaveLength(2);
  expect(byRole('LoyalServant').identity.nightVision.sees).toEqual([]);
  expect(percival.identity.nightVision.sees).toEqual(expect.arrayContaining(
    [merlin, morgana].map(s => ({ name: s.name, label: 'Merlin or Morgana' }))));
  await percival.page.reload();
  await expect(percival.page.getByText('Tap to reveal')).toBeVisible();
  await expect.poll(() => percival.events.filter(e => e.event === 'role_assigned').length).toBe(2);
  expect(percival.events.find(e => e.event === 'rejoined').player.role).toBe('Percival');
  expect(percival.events.filter(e => e.event === 'role_assigned').at(-1).nightVision)
    .toEqual(percival.identity.nightVision);
  await host.page.getByText('Begin the Night').click();
  await host.page.getByText('Begin the Day').click();
  for (const size of [2, 3, 2]) {
    await all(s => expect(s.page.getByText('Quest Proposal')).toBeVisible());
    const leaderName = await host.page.locator('p').filter({ hasText: 'Leader:' }).locator('strong').innerText();
    const leader = seats.find(s => s.name === leaderName);
    const party = seats.slice(0, size);
    for (const s of party) await leader.page.locator('.player-card-name').filter({ hasText: s.name }).click();
    const propose = leader.page.getByText('Send Proposal', { exact: false });
    const first = !lost.has('propose_team');
    await propose.click();
    if (simulateLoss && first) {
      await expect(leader.page.getByRole('alert')).toContainText('try again');
      await propose.click();
    }
    await all(s => s.page.getByAltText('Approve', { exact: true }).click());
    await Promise.all(party.map(s => s.page.getByAltText('Success', { exact: true }).click()));
  }
  await expect(assassin.page.locator('.player-card-name')).toHaveCount(3);
  await expect(assassin.page.locator('.player-card-name').filter({hasText:morgana.name})).toHaveCount(0);
  const code = host.events.find(e => e.room).room.code;
  expect(await merlin.page.evaluate(async roomCode => {
    const {default:socket} = await import('/src/socket.js');
    return socket.timeout(3000).emitWithAck('assassin_targets',{roomCode});
  },code)).toEqual([]);
  if (!simulateLoss) {
    expect(await assassin.page.evaluate(async ({roomCode,targetName}) => {
      const {default:socket} = await import('/src/socket.js');
      socket.emit('assassinate',{roomCode,targetName});
      return (await socket.timeout(3000).emitWithAck('sync_room',{roomCode})).room.phase;
    },{roomCode:code,targetName:morgana.name})).toBe('assassination');
  }
  await assassin.page.locator('.player-card-name').filter({ hasText: merlin.name }).click();
  const strike = assassin.page.getByRole('button', { name: 'Assassinate ' + merlin.name });
  await strike.click();
  if (simulateLoss) {
    await expect(assassin.page.getByRole('alert')).toContainText('try again');
    expect([...lost]).toEqual(['propose_team', 'assassinate']);
    await strike.click();
  }
  await all(async s => {
    await expect(s.page.getByText('Darkness Triumphs!')).toBeVisible();
    await expect(s.page.locator('.player-list .badge')).toHaveCount(5);
    for (const other of seats) {
      const row = s.page.locator('.player-list li').filter({ hasText: other.name });
      await expect(row.locator('.badge')).toHaveText(other.identity.player.role);
    }
    expect(s.events.filter(e => e.event === 'vote_result')).toHaveLength(3);
    expect(s.events.filter(e => e.event === 'quest_result')).toHaveLength(3);
  });
  checkRooms(seats);
}

test('submitted vote and quest card stay private and locked across host reloads', async ({ browser }) => {
  const seats = await lobby(browser);
  const [host, partner, observer] = seats;
  const toggle = host.page.getByRole('checkbox', { name: /Reveal vote history/ });
  await toggle.click();
  await expect(toggle).not.toBeChecked();
  await host.page.getByTestId('start-game-btn').click();
  await host.page.getByText('Begin the Night').click();
  await host.page.getByText('Begin the Day').click();
  for (const s of [host, partner]) {
    await host.page.locator('.player-card-name').filter({ hasText: s.name }).click();
  }
  await host.page.getByText('Send Proposal', { exact: false }).click();
  await host.page.getByAltText('Reject', { exact: true }).click();
  await expect.poll(() => observer.events.some(e => e.event === 'vote_update' && e.voteCount === 1)).toBe(true);
  await host.page.reload();
  await expect(host.page.getByText(/Your vote is cast/)).toBeVisible();
  await expect(host.page.getByAltText('Approve', { exact: true })).toHaveCount(0);
  await Promise.all(seats.slice(1).map(s => s.page.getByAltText('Approve', { exact: true }).click()));
  await host.page.getByAltText('Success', { exact: true }).click();
  await expect.poll(() => observer.events.some(e => e.event === 'quest_update' && e.cardCount === 1)).toBe(true);
  await host.page.reload();
  await expect(host.page.getByText(/Your card is played/)).toBeVisible();
  await expect(host.page.getByAltText('Success', { exact: true })).toHaveCount(0);
  await partner.page.getByAltText('Success', { exact: true }).click();
  for (const s of seats) {
    await expect(s.page.getByText('Quest Proposal')).toBeVisible();
    expect(s.events.find(e => e.event === 'vote_result').votes).toEqual({ Ada:false, Ben:true, Cam:true, Dan:true, Eve:true });
    expect(s.events.find(e => e.event === 'quest_result').fails).toBe(0);
  }
  checkRooms(seats);
});
