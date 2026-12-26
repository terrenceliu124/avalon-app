import { expect, test } from '@playwright/test';
import { writeFileSync } from 'node:fs';
import { lobby, skipNightCeremony } from './lobby.js';

async function playToFiveRejections(browser) {
  const seats = await lobby(browser);
  const [host] = seats;
  await host.page.getByTestId('start-game-btn').click();
  await host.page.getByText('Begin the Night').click();
  await skipNightCeremony(host.page);

  for (let i = 0; i < 5; i++) {
    let leader;
    await expect.poll(async () => {
      const canPropose = await Promise.all(seats.map(({ page }) =>
        page.getByText(/Send Proposal/).isVisible()));
      leader = seats[canPropose.indexOf(true)];
      return canPropose.filter(Boolean).length;
    }).toBe(1);
    for (const name of ['Ada', 'Ben']) {
      await leader.page.locator('.player-card-name').filter({ hasText: name }).click();
    }
    await leader.page.getByText(/Send Proposal/).click();
    await Promise.all(seats.map(seat => seat.page.getByAltText('Reject', { exact: true }).click()));
  }
  await Promise.all(seats.map(({ page }) =>
    expect(page.getByRole('heading', { name: 'Darkness Triumphs!' })).toBeVisible()));
  return seats;
}

async function capture(page, browserName, data) {
  const stage = process.env.TABLE_PRIVACY_EVIDENCE;
  if (!['before', 'after'].includes(stage)) return;
  const prefix = `../artifacts/AV-026/${stage}-${browserName}`;
  await page.screenshot({ path: `${prefix}.png`, fullPage: true, animations: 'disabled', scale: 'css' });
  writeFileSync(`${prefix}.json`, JSON.stringify({ browserName, viewport: page.viewportSize(), ...data }, null, 2) + '\n');
}

test('AV-026 results keep the five identities covered until each viewer reveals them', async ({ browser, browserName }) => {
  const [host, guest, ...others] = await playToFiveRejections(browser);
  const seats = [host, guest, ...others];
  const roleNames = /^(Merlin|Assassin|LoyalServant|Minion)$/;
  const roles = page => page.getByText(roleNames);
  const counts = await Promise.all(seats.map(({ page }) => roles(page).count()));
  await capture(host.page, browserName, { visibleRolesBySeat: counts });
  expect(counts).toEqual([0, 0, 0, 0, 0]);

  await guest.page.getByRole('button', { name: 'Reveal roles', exact: true }).click();
  await expect(roles(guest.page)).toHaveCount(5);
  for (const { page } of [host, ...others]) await expect(roles(page)).toHaveCount(0);
  await guest.page.evaluate(() => {
    window.dispatchEvent(new PageTransitionEvent('pagehide', { persisted: true }));
    window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }));
  });
  await expect(roles(guest.page)).toHaveCount(0);
  await expect(guest.page.getByRole('button', { name: 'Reveal roles', exact: true })).toBeVisible();
  await guest.page.getByRole('button', { name: 'Reveal roles', exact: true }).click();
  await expect(roles(guest.page)).toHaveCount(5);
  await guest.page.getByRole('button', { name: 'Hide roles', exact: true }).click();
  await expect(roles(guest.page)).toHaveCount(0);
});
