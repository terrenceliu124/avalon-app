import { expect, test } from '@playwright/test';
import { writeFileSync } from 'node:fs';

async function record(page, browserName, label, data) {
  const stage = process.env.TABLE_INVITE_EVIDENCE;
  if (!['before', 'after'].includes(stage)) return;
  const prefix = `../artifacts/AV-027/${stage}-${browserName}-${label}`;
  await page.screenshot({ path: `${prefix}.png`, animations: 'disabled', scale: 'css' });
  writeFileSync(`${prefix}.json`, JSON.stringify({ browserName, viewport: page.viewportSize(), ...data }, null, 2) + '\n');
}

test('AV-027 the same copyable invite is available from the lobby and room panel without native sharing', async ({ browser, browserName }) => {
  const host = await browser.newPage();
  await host.addInitScript(() => {
    for (const name of ['share', 'canShare', 'clipboard']) {
      Object.defineProperty(navigator, name, { configurable: true, value: undefined });
    }
  });
  await host.goto('/');
  await host.getByPlaceholder('Enter your name').fill('Ada');
  await host.getByRole('button', { name: 'Create Room', exact: true }).last().click();
  const code = await host.locator('.room-code-value').innerText();
  const invite = new URL(`/?room=${code}`, host.url()).href;
  const fallback = scope => scope.getByRole('textbox', { name: 'Room invite link' });
  const share = scope => scope.getByRole('button', { name: 'Share Room Link', exact: true });
  await share(host).click();
  const lobbyShown = await fallback(host).isVisible();
  await record(host, browserName, 'lobby', { fallbackVisible: lobbyShown });
  await host.getByRole('button', { name: 'Game info' }).click();
  const panel = host.locator('.info-overlay-card');
  await share(panel).click();
  const panelShown = await fallback(panel).isVisible();
  await record(host, browserName, 'room', { fallbackVisible: panelShown });
  expect({ lobbyShown, panelShown }).toEqual({ lobbyShown: true, panelShown: true });
  await expect(fallback(panel)).toHaveValue(invite);
  await expect(fallback(panel)).toHaveAttribute('readonly', '');
  await fallback(panel).selectText();
  const selected = await fallback(panel).evaluate(input => input.value.slice(input.selectionStart, input.selectionEnd));
  expect(selected).toBe(invite);
  await host.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(panel).toHaveCount(0);
  await expect(fallback(host)).toHaveValue(invite);

  const guest = await browser.newPage();
  await guest.goto(invite);
  await expect(guest.getByPlaceholder('Enter room code')).toHaveValue(code);
  await guest.getByPlaceholder('Enter your name').fill('Ben');
  await guest.locator('form').getByRole('button', { name: 'Join Room' }).click();
  await expect(guest.getByTestId('room-code')).toBeVisible();
  await expect(host.getByTestId('player-list')).toContainText('Ben');
});
