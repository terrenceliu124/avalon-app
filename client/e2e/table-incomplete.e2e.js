import { expect, test } from '@playwright/test';
import { writeFileSync } from 'node:fs';
import { lobby, proposalLeader, skipNightCeremony } from './lobby.js';

function sync(page, code) {
  return page.evaluate(async roomCode => {
    const { default: socket } = await import('/src/socket.js');
    return socket.timeout(3000).emitWithAck('sync_room', { roomCode });
  }, code);
}

async function roomPanel(page) {
  await page.getByRole('button', { name: 'Game info' }).click();
  await page.getByRole('button', { name: 'Room', exact: true }).click();
  return page.locator('.info-panel-body');
}

test('AV-029 the host can end a blocked game and recover the same table lobby', async ({ browser, browserName }) => {
  const seats = await lobby(browser);
  const [host, guest, offline] = seats;
  const { page } = host;
  const code = await page.locator('.room-code-value').innerText();
  const percival = page.getByRole('checkbox').filter({ has: page.getByText('Percival', { exact: true }) });
  await percival.click();
  await expect(percival).toBeChecked();
  await page.getByTestId('start-game-btn').click();
  await page.getByText('Begin the Night').click();
  await skipNightCeremony(page);
  const end = surface => surface.getByRole('button', { name: 'End incomplete game', exact: true });
  await expect(end(await roomPanel(page))).toHaveCount(0);
  await page.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(page.locator('.info-overlay')).toHaveCount(0);

  const leader = await proposalLeader(seats);
  for (const name of [host.name, guest.name]) {
    await leader.locator('.player-card-name').filter({ hasText: name }).click();
  }
  await leader.getByText(/Send Proposal/).click();
  const online = seats.filter(seat => seat !== offline);
  await Promise.all(online.map(({ page }) => page.getByAltText('Approve', { exact: true }).click()));
  await offline.page.close();
  await expect.poll(async () => (await sync(page, code)).room.players.find(p => p.name === offline.name).connected).toBe(false);
  const original = (await sync(page, code)).room;
  expect(original).toMatchObject({ phase: 'voting', practice: false });
  expect(Object.keys(original.votes)).toHaveLength(4);
  await expect(end(await roomPanel(guest.page))).toHaveCount(0);
  const panel = await roomPanel(page);
  const stage = process.env.TABLE_INCOMPLETE_EVIDENCE;
  const file = ['before', 'after'].includes(stage) && `../artifacts/AV-029/${stage}-${browserName}`;
  const result = { browserName, viewport: page.viewportSize(), voteCount: 4, offlineSeat: offline.name, hostEndAvailable: await end(panel).isVisible() };
  if (file) {
    await page.screenshot({ path: `${file}.png`, fullPage: true, animations: 'disabled', scale: 'css' });
    writeFileSync(`${file}.json`, JSON.stringify(result, null, 2) + '\n');
  }
  expect(result.hostEndAvailable).toBe(true);
  const guestResponse = await guest.page.evaluate(async ({ roomCode, gameNumber }) => {
    const { default: socket } = await import('/src/socket.js');
    return socket.timeout(3000).emitWithAck('end_incomplete_game', { roomCode, gameNumber });
  }, { roomCode: code, gameNumber: original.gameNumber });
  expect(guestResponse.error).toBeTruthy();
  expect((await sync(page, code)).room.phase).toBe('voting');

  const confirm = panel.getByRole('button', { name: 'Confirm end game', exact: true });
  await end(panel).click();
  await expect(confirm).toBeVisible();
  await panel.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(end(panel)).toBeVisible();
  const cancelled = (await sync(page, code)).room;
  expect(cancelled.phase).toBe('voting');
  expect(cancelled.votes).toEqual(original.votes);

  await end(panel).click();
  await confirm.click();
  for (const { page } of online) {
    await expect(page.getByTestId('room-code')).toBeVisible();
    await expect(page.locator('.room-code-value').first()).toHaveText(code);
    const notice = page.getByRole('status').filter({ hasText: 'The previous game ended without a winner.' });
    await expect(notice).toBeVisible();
    const response = await sync(page, code);
    expect(response.room).toMatchObject({
      phase: 'lobby', practice: false, selectedRoles: ['Percival'], currentMission: 1,
      lastGameIncomplete: true, gameNumber: original.gameNumber + 1,
      rejectionCount: 0, votes: {}, questCards: {}, history: [], missionResults: [], proposedTeam: [],
    });
    expect(response.room.players.map(p => [p.name, p.connected])).toEqual(original.players.map(p => [p.name, p.connected]));
    expect(response.room).not.toHaveProperty('winner');
    expect(response.room).not.toHaveProperty('revealedPlayers');
    expect(response.player.role).toBeFalsy();
    expect(response.player.team).toBeFalsy();
    expect(response.nightVision).toBeNull();
  }
  const seat = page.getByTestId('player-list').locator('li').filter({ hasText: offline.name });
  await seat.getByRole('button', { name: 'Remove player' }).click();
  await seat.getByRole('button', { name: 'Confirm removal' }).click();
  await expect(seat).toHaveCount(0);
  if (file) {
    await page.screenshot({ path: `${file}-lobby.png`, fullPage: true, animations: 'disabled', scale: 'css' });
    writeFileSync(`${file}.json`, JSON.stringify({ ...result, sameInvite: true, checkedLobbyViews: online.length, cancelledWithoutEnding: true, offlineSeatRemovedOnConfirmation: true }, null, 2) + '\n');
  }
});
