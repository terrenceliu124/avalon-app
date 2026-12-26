import { expect, test } from '@playwright/test';
import { lobby } from './lobby.js';

test.use({ viewport: { width: 375, height: 568 } });

async function swipeUp(session, body) {
  const { x, y, width, height } = await body.boundingBox();
  const send = (type, offset) => session.send('Input.dispatchTouchEvent', {
    type,
    touchPoints: type === 'touchEnd' ? [] : [{ x: x + width / 2, y: y + height * offset }],
  });
  await send('touchStart', 0.9);
  for (const offset of [0.7, 0.5, 0.3, 0.1]) await send('touchMove', offset);
  await send('touchEnd');
}

test('small-screen game info scrolls independently and keeps tabs and close accessible', async ({ browser }) => {
  const [{ page }] = await lobby(browser);
  await page.getByTestId('start-game-btn').tap();
  await expect(page.getByText('Role Reveal', { exact: true })).toBeVisible();

  const body = page.locator('body');
  const initialOverflow = await body.evaluate(el => getComputedStyle(el).overflowY);
  await page.getByRole('button', { name: 'Game info' }).tap();
  await expect(body).toHaveCSS('overflow-y', 'hidden');
  const room = page.getByRole('button', { name: 'Room', exact: true });
  const close = page.getByRole('button', { name: 'Close', exact: true });
  await room.tap();
  const panel = page.locator('.info-panel-body');
  const last = panel.locator('.player-list li').last();
  await expect(last).toBeAttached();
  await expect(last).not.toBeInViewport();
  const initialY = await page.evaluate(() => window.scrollY);
  const session = await page.context().newCDPSession(page);
  for (let i = 0; i < 3; i++) await swipeUp(session, panel);
  await expect(last).toBeInViewport({ ratio: 1 });
  await expect(close).toBeInViewport({ ratio: 1 });
  await expect(room).toBeInViewport({ ratio: 1 });
  expect(await page.evaluate(() => window.scrollY)).toBe(initialY);

  await page.getByRole('button', { name: 'History' }).tap();
  await expect(panel.getByText('No deeds recorded yet.')).toBeInViewport();
  await room.tap();
  await expect(panel.getByText('Room Code')).toBeInViewport();
  await close.tap();
  await expect(panel).not.toBeAttached();
  await expect(body).toHaveCSS('overflow-y', initialOverflow);
});
