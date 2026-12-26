import { test, expect } from '@playwright/test';
import { lobby, beginNightCeremony } from './lobby.js';

test.use({ trace: 'off' });

test('night host handoff stops the old speaker and resumes instruction two', async ({ browser }) => {
  const [ada, ben, cam] = await lobby(browser, {
    intercept: page => page.addInitScript(() => {
      const Original = window.Audio;
      window.Audio = class extends Original {
        constructor(...args) {
          super(...args);
          window.ceremonyAudio = this;
        }
      };
    }),
  });
  const second = page => page.waitForFunction(() => {
    const audio = window.ceremonyAudio;
    return audio?.src.includes('02-minions-open') && !audio.paused && audio.currentTime > 0;
  }, null, { timeout: 15000 });

  await ada.page.getByTestId('start-game-btn').click();
  await ada.page.getByText('Begin the Night').click();
  await beginNightCeremony(ada.page);
  await ada.page.getByRole('button', {name:'Game info'}).click();
  await ada.page.getByRole('button', {name:'Room',exact:true}).click();
  const transfer = ada.page.locator('.info-panel-body li').filter({hasText:'Ben'}).getByText('Make Host');
  await transfer.scrollIntoViewIfNeeded();
  await second(ada.page);
  await transfer.click();
  await expect(ada.page.getByText('Night Phase')).toBeVisible();
  const stopped = () => ada.page.evaluate(() => window.ceremonyAudio.paused && !window.ceremonyAudio.hasAttribute('src'));
  await expect.poll(stopped).toBe(true);
  await expect(ben.page.getByText('Step 2 of 7')).toBeVisible();
  await ben.page.getByRole('button', {name:'Resume ceremony'}).click();
  await second(ben.page);
  await expect(ben.page.getByText('Step 3 of 7')).toBeVisible({timeout:15000});
  expect(await stopped()).toBe(true);
  await expect(cam.page.getByText('Night Phase')).toBeVisible();
});
