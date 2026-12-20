const { chromium, expect } = require('../../client/node_modules/@playwright/test');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const tag = process.argv[2];
if (!['before', 'after'].includes(tag)) throw Error('Pass before or after');
const dir = path.join(__dirname, tag);
fs.mkdirSync(dir, { recursive: true });
const api = 'http://127.0.0.1:3187';
const app = 'http://127.0.0.1:5187';
const services = [];
function run(args, env) {
  services.push(spawn(process.execPath, args, {
    cwd: path.resolve(__dirname, '../../client'), env: { ...process.env, ...env }, stdio: 'inherit',
  }));
}
async function main() {
  for (const url of [app, api]) {
    if (await fetch(url).catch(() => null)) throw Error('Occupied: ' + url);
  }
  run(['../server/server.js'], { PORT: '3187' });
  run(['node_modules/vite/bin/vite.js', '--host', '127.0.0.1', '--strictPort', '--port', '5187'], { SOCKET_PROXY_TARGET: api });
  for (const url of [app, api + '/health']) {
    await expect.poll(() => fetch(url).then(r => r.ok).catch(() => false)).toBe(true);
  }
  const browser = await chromium.launch({ channel: 'chrome' });
  try {
    const viewport = {width: 375, height: 667};
    const page = await browser.newPage({ viewport, hasTouch: true, isMobile: true });
    page.setDefaultTimeout(5000);
    await page.goto(app);
    await page.getByPlaceholder('Enter your name').fill('Ada');
    await page.locator('form button').tap();
    const code = await page.locator('.room-code-value').innerText();
    for (const name of ['Ben','Cam','Dan','Eve']) {
      const peer = await browser.newPage();
      await peer.goto(app+'/?room='+code);
      await peer.getByPlaceholder('Enter your name').fill(name);
      await peer.locator('form button').click();
      await peer.getByTestId('room-code').waitFor();
    }
    await page.getByTestId('start-game-btn').tap();
    await page.getByText('Tap to reveal').waitFor();
    const button = name => page.getByRole('button', { name, exact: true });
    await button('Game info').tap();
    await button('Room').tap();
    const body = page.locator('.info-panel-body');
    await expect(body.getByText('Players (5)')).toBeVisible();
    const result = {viewport, chrome: browser.version()};
    async function record(key) {
      await page.screenshot({path: path.join(dir,key+'.png'), animations:'disabled'});
      result[key] = await body.evaluate(el => ({
        top: el.scrollTop, range: el.scrollHeight - el.clientHeight,
        headerTop: document.querySelector('.info-panel-header').getBoundingClientRect().top,
        activeTab: document.querySelector('.tab-btn.active').textContent,
        background: document.body.style.overflow,
      }));
    }
    await record('top');
    const { x, y, height } = await body.boundingBox();
    const cdp = await page.context().newCDPSession(page);
    for (let i=0; i<4; i++) {
      const touch = (type, dy) => cdp.send('Input.dispatchTouchEvent', {
        type, touchPoints: dy ? [{ x:x+120, y:y+dy }] : [],
      });
      await touch('touchStart', height-35);
      for (let d=height-55; d>20; d-=20) await touch('touchMove', d);
      await touch('touchEnd');
    }
    await expect.poll(() => body.evaluate(el => el.scrollHeight-el.clientHeight-el.scrollTop)).toBeLessThan(2);
    await record('bottom');
    await button('History').tap();
    await record('history');
    await button('Close').tap();
    await expect(body).toHaveCount(0);
    result.closedOverflow = await page.evaluate(() => document.body.style.overflow);
    fs.writeFileSync(path.join(dir, 'metrics.json'), JSON.stringify(result,null,2)+'\n');
    console.log(result);
    expect(result.top.range).toBeGreaterThan(0);
    expect(result.top.headerTop).toEqual(result.bottom.headerTop);
    expect(result.history.activeTab).toBe('History');
    expect(result.closedOverflow).toBe('');
  } finally { await browser.close(); }
}
main().finally(() => services.forEach(s => s.kill())).catch(e => {console.error(e);process.exitCode=1;});
