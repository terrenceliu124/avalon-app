import { expect, test } from '@playwright/test';
import { writeFileSync } from 'node:fs';
import { lobby, skipNightCeremony } from './lobby.js';

async function setPhysicalOrder(page, roomCode) {
  return page.evaluate(async roomCode => {
    const { default: socket } = await import('/src/socket.js');
    const sync = () => socket.timeout(3000).emitWithAck('sync_room', { roomCode });
    const { room } = await sync();
    const fromIndex = room.players.findIndex(p => p.name === 'Ben');
    socket.emit('reorder_players', { roomCode, fromIndex, toIndex: 0 });
    return (await sync()).room.players.map(p => p.name);
  }, roomCode);
}

test('AV-028 all players see the clockwise speaking order starting at the active leader', async ({ browser, browserName }) => {
  const seats = await lobby(browser);
  const [{ page }] = seats;
  const roomCode = await page.locator('.room-code-value').innerText();
  const order = await setPhysicalOrder(page, roomCode);
  expect(order.slice(0, 2)).toEqual(['Ben', 'Ada']);
  await page.getByTestId('start-game-btn').click();
  await page.getByText('Begin the Night').click();
  await skipNightCeremony(page);
  const leaderName = page => page.locator('p').filter({ hasText: 'Leader:' }).locator('strong');
  const first = await leaderName(page).innerText();
  const rotate = leader => {
    const index = order.indexOf(leader);
    return [...order.slice(index), ...order.slice(0, index)];
  };
  const list = p => p.getByRole('region', { name: 'Speaking order' }).getByRole('listitem');
  const firstOrder = rotate(first);
  const namesPerView = () => Promise.all(seats.map(({ page }) => list(page).allTextContents()));
  const stage = process.env.TABLE_SPEAKING_EVIDENCE;
  const file = ['before', 'after'].includes(stage) && `../artifacts/AV-028/${stage}-${browserName}`;
  const result = { browserName, viewport: page.viewportSize(), physicalSeats: order, initial: await namesPerView() };
  const save = async () => {
    if (!file) return;
    await page.screenshot({ path: `${file}.png`, fullPage: true, animations: 'disabled', scale: 'css' });
    writeFileSync(`${file}.json`, JSON.stringify(result, null, 2) + '\n');
  };
  await save();
  expect(result.initial).toEqual(seats.map(() => firstOrder));
  const active = seats.find(seat => seat.name === first).page;
  for (const name of order.slice(0, 2)) {
    await active.locator('.player-card-name').filter({ hasText: name }).click();
  }
  await active.getByText(/Send Proposal/).click();
  await Promise.all(seats.map(({ page }) => page.getByAltText('Reject', { exact: true }).click()));
  const second = firstOrder[1];
  await Promise.all(seats.map(({ page }) => expect(leaderName(page)).toHaveText(second)));
  result.afterRejection = await namesPerView();
  expect(result.afterRejection).toEqual(seats.map(() => rotate(second)));
  expect(result.afterRejection[0].at(-1)).toBe(first);
  await save();
});
