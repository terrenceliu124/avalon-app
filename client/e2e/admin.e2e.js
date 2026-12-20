import { test, expect } from '@playwright/test';
import { lobby } from './lobby.js';

test.use({ trace: 'off' });

test('admin dashboard relocks after a network interruption during a five-player session', async ({ browser }) => {
  const [{ page: host }] = await lobby(browser);
  const code = await host.locator('.room-code-value').innerText();
  const admin = await browser.newPage();
  await admin.goto('/admin');
  const input = admin.getByPlaceholder('Enter passkey');
  const unlock = async value => {
    await input.fill(value);
    await admin.getByRole('button', { name: 'Unlock', exact: true }).click();
  };
  await unlock('incorrect-fixture');
  await expect(admin.getByText('Incorrect passkey.')).toBeVisible();
  await unlock(process.env.AVALON_E2E_KEY);
  const room = admin.locator('.player-list li').filter({ hasText: code });
  await expect(room).toContainText('5 players');
  await admin.evaluate(async () => {
    const { default: socket } = await import('/src/socket.js');
    await new Promise(resolve => {
      socket.once('connect', () => resolve());
      socket.io.engine.close();
    });
  });
  await expect(input).toBeVisible();
  await expect(room).toHaveCount(0);
  await unlock(process.env.AVALON_E2E_KEY);
  await expect(room).toContainText('5 players');
});
