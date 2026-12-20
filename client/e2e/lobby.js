import { expect } from '@playwright/test';

const names = ['Ada', 'Ben', 'Cam', 'Dan', 'Eve'];

// Capture both Engine.IO transports, including polling before the WebSocket upgrade.
async function seat(browser, name, code, { intercept } = {}) {
  const page = await browser.newPage();
  const events = [];
  if (intercept) await intercept(page, name);
  function capture(body) {
    for (const packet of String(body).split('\x1e')) {
      if (packet.startsWith('42[')) {
        const [event, data] = JSON.parse(packet.slice(2));
        events.push({ event, ...data });
      }
    }
  }
  page.on('websocket', ws => {
    if (ws.url().includes('/socket.io/')) ws.on('framereceived', f => capture(f.payload));
  });
  page.on('response', async res => {
    if (res.url().includes('/socket.io/') && res.request().method() === 'GET') {
      capture(await res.text().catch(() => ''));
    }
  });
  await page.goto(code ? '/?room=' + code : '/');
  await page.getByPlaceholder('Enter your name').fill(name);
  await page.locator('form button').click();
  await expect(page.getByTestId('room-code')).toBeVisible();
  return { page, name, events };
}

export async function lobby(browser, options = {}) {
  const host = await seat(browser, names[0], null, options);
  const code = await host.page.locator('.room-code-value').innerText();
  const seats = [host, ...await Promise.all(names.slice(1).map(n => seat(browser, n, code, options)))];
  return seats;
}
