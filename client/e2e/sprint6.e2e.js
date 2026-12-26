import { expect, test } from '@playwright/test';
import { lobby, playSuccessCard } from './lobby.js';

const names = ['Rowan', 'Elin', 'Arthur', 'Maeve', 'Hugh'];
const evidence = process.env.SPRINT6_EVIDENCE;

async function capture(page, name, fullPage = false) {
  if (evidence) await page.screenshot({path: evidence + '/' + name + '-after.png', animations:'disabled', fullPage});
}

async function join(browser, name, code) {
  const context = await browser.newContext({
    viewport: {width:390,height:844}, hasTouch:true, isMobile:true,
  });
  const page = await context.newPage();
  await page.goto(code ? '/?room=' + code : '/');
  await page.getByPlaceholder('Enter your name').fill(name);
  await page.locator('form button').click();
  return page;
}

function command(page, event, data) {
  return page.evaluate(async ({event,data}) => {
    const {default: socket} = await import('/src/socket.js');
    return socket.timeout(4000).emitWithAck(event,data);
  }, {event,data});
}

async function openRoom(page) {
  await page.getByRole('button', {name:'Game info'}).click();
  await page.getByRole('button', {name:'Room',exact:true}).click();
  return page.locator('.info-panel-body');
}

test('five friends complete two games on one invite with a browser change and a closed tab', async ({browser}) => {
  test.setTimeout(120000);
  const host = await join(browser, names[0]);
  const code = await host.locator('.room-code-value').innerText();
  const invite = new URL('/?room=' + code, host.url()).href;
  const pages = [host];
  for (const name of names.slice(1)) {
    const page = await join(browser,name,code);
    await expect(page.locator('.room-code-value')).toHaveText(code);
    pages.push(page);
  }
  const sync = page => command(page,'sync_room',{roomCode:code});
  await expect(host.getByTestId('player-list').locator('li')).toHaveCount(names.length);
  const seatRow = (page, name) => page.getByTestId('player-list').locator('li').filter({hasText:name});
  const handle = seatRow(host, names[1]).getByText('⠿', {exact:true});
  await handle.hover();
  const source = await handle.boundingBox();
  const destination = await seatRow(host, names[0]).boundingBox();
  const dragX = source.x + source.width / 2;
  await host.mouse.move(dragX, source.y + source.height / 2);
  await host.mouse.down();
  await host.mouse.move(dragX, destination.y + destination.height / 2, {steps:10});
  await host.mouse.up();
  const physicalOrder = [names[1], names[0], ...names.slice(2)];
  await expect.poll(async () =>
    (await sync(host)).room.players.map(player => player.name)
  ).toEqual(physicalOrder);
  await Promise.all(pages.map(async page => {
    const rows = page.getByTestId('player-list').locator('li');
    for (const [index, name] of physicalOrder.entries()) {
      await expect(rows.nth(index)).toContainText(name);
    }
  }));
  // Finish the drop transition before using the next control. The sortable
  // sensor suppresses the synthetic click that follows a drag.
  await host.getByTestId('player-list').evaluate(async list => {
    await Promise.allSettled(list.getAnimations({subtree:true}).map(animation => animation.finished));
  });
  const checkbox = name => host.getByRole('checkbox').filter({has:host.getByText(name,{exact:true})});
  await checkbox('Percival').click();
  await expect(checkbox('Percival')).toBeChecked();
  await checkbox('Morgana').click();
  await expect(checkbox('Morgana')).toBeChecked();
  await host.evaluate(() => window.scrollTo(0, 0));
  await capture(host,'01-lobby',true);
  await host.getByTestId('start-game-btn').tap();
  await expect(host.getByText('0 of 5 have viewed their roles')).toBeVisible();
  await capture(host,'02-role-reveal');
  for (const page of pages) await page.locator('.role-card').getByText('Tap to reveal').click();
  await expect(host.getByText(/have viewed their roles/)).toHaveCount(0);
  const roles = await Promise.all(pages.map(page => sync(page).then(result => result.player.role)));
  const merlin = pages[roles.indexOf('Merlin')];
  const leaderAtDeal = (await sync(host)).room.leaderIndex;

  await host.getByText('Begin the Night',{exact:true}).click();
  const pause = host.getByRole('button',{name:'Pause',exact:true});
  await expect(pause).toBeVisible();
  await capture(host,'03-night');
  await pause.click();
  await host.getByText('Begin the Day',{exact:true}).click();

  async function propose(size) {
    const {room} = await sync(host);
    const leader = pages[names.indexOf(room.players[room.leaderIndex].name)];
    await expect(leader.getByText('Quest Proposal')).toBeVisible();
    for (const name of names.slice(0,size)) {
      await leader.locator('.player-card-name').filter({hasText:name}).click();
    }
    await leader.getByText('Send Proposal', {exact:false}).click();
  }
  await expect(host.getByText('Quest Proposal')).toBeVisible();
  expect((await sync(host)).room.leaderIndex).toBe(leaderAtDeal);
  await propose(2);
  await pages[1].getByAltText('Approve',{exact:true}).click();
  await expect(pages[1].getByText(/Your vote is cast/)).toBeVisible();
  await pages[1].close();
  await expect.poll(async () =>
    (await sync(host)).room.players.find(player => player.name === names[1]).connected
  ).toBe(false);
  const returning = await join(browser,names[1],code);
  const recovery = returning.getByTestId('recovery-code');
  await expect(recovery).toHaveText(/^\d{6}$/);
  if (evidence) {
    await expect(returning.locator('.role-card')).toHaveCount(0);
    const redacted = returning.getByTestId('recovery-code');
    await returning.screenshot({path:evidence+'/09-seat-request-after.png',mask:[redacted],animations:'disabled'});
  }
  const panel = await openRoom(host);
  const seat = panel.locator('.player-list li').filter({hasText:names[1]});
  await seat.getByRole('button',{name:'Verify player'}).click();
  await seat.getByRole('textbox',{name:'Recovery code'}).fill(await recovery.innerText());
  await seat.getByRole('button',{name:'Restore seat'}).click();
  await expect(returning.getByText(/Your vote is cast/)).toBeVisible();
  expect((await sync(returning)).player.role).toBe(roles[1]);
  pages[1] = returning;
  await host.getByRole('button',{name:'Close',exact:true}).click();
  await expect(host.locator('.info-overlay')).toHaveCount(0);
  await Promise.all(pages.filter((_, i)=>i!==1).map(page => page.getByAltText('Approve',{exact:true}).click()));
  await expect(host.getByText('Party approved · 5–0')).toBeVisible();
  await expect(host.getByRole('button', { name: 'Reveal cards', exact: true })).toBeVisible();
  await capture(host,'04-vote-result');

  const viewer = merlin.isClosed() ? returning : merlin;
  await viewer.getByRole('button',{name:'Game info'}).click();
  const drawer = viewer.locator('.info-panel-body');
  const role = viewer.getByRole('button',{name:'Role',exact:true});
  await expect(drawer.getByText('Mission 1 — Vote')).toBeVisible();
  await expect(drawer.getByAltText('Merlin',{exact:true})).toHaveCount(0);
  await capture(viewer,'05-info-history');
  await role.click();
  await expect(drawer.getByRole('button',{name:'Tap to reveal'})).toBeVisible();
  await capture(viewer,'06-info-role');
  await drawer.getByRole('button',{name:'Tap to reveal'}).click();
  await expect(drawer.getByAltText('Merlin',{exact:true})).toBeVisible();
  await viewer.getByRole('button',{name:'History',exact:true}).click();
  await role.click();
  await expect(drawer.getByAltText('Merlin',{exact:true})).toHaveCount(0);
  await viewer.getByRole('button',{name:'Close',exact:true}).click();
  await expect(drawer).toHaveCount(0);
  await Promise.all(pages.slice(0,2).map(playSuccessCard));
  await expect(host.getByText('Quest 1 succeeded · 0 Fails')).toBeVisible();

  for (const size of [3,2]) {
    await propose(size);
    await Promise.all(pages.map(page => page.getByAltText('Approve',{exact:true}).click()));
    await Promise.all(pages.slice(0,size).map(playSuccessCard));
    if (size === 3) await expect(host.getByText('Quest 2 succeeded · 0 Fails')).toBeVisible();
  }
  const assassin = pages[roles.indexOf('Assassin')];
  await assassin.getByRole('button', { name: 'View private action', exact: true }).click();
  await expect(assassin.locator('.player-card-name')).toHaveCount(3);
  await capture(assassin,'07-assassination');
  const target = (await assassin.locator('.player-card-name').allTextContents()).find(name=>name!==names[roles.indexOf('Merlin')]);
  await assassin.locator('.player-card-name').filter({hasText:target}).click();
  await assassin.getByRole('button',{name:'Assassinate '+target}).click();
  await expect(host.getByText('The Light Prevails!')).toBeVisible();
  await capture(host,'08-rematch',true);
  const original = (await sync(host)).room;

  const lateSeat = pages.length - 1;
  const originalContext = pages[lateSeat].context();
  await pages[lateSeat].close();
  await expect.poll(async () =>
    (await sync(host)).room.players.find(player => player.name === names[lateSeat]).connected
  ).toBe(false);
  await host.getByRole('button',{name:'Play Again',exact:true}).click();
  await expect(host.locator('.room-code-value')).toHaveText(code);
  const heldSeat = seatRow(host, names[lateSeat]);
  await expect(heldSeat.getByText('Offline',{exact:true})).toBeVisible();
  const lobbyBeforeDeal = (await sync(host)).room;
  expect(lobbyBeforeDeal.players.map(player => player.name)).toEqual(original.players.map(player => player.name));
  expect(lobbyBeforeDeal.history).toEqual([]);
  expect(lobbyBeforeDeal).not.toHaveProperty('revealedPlayers');

  pages[lateSeat] = await originalContext.newPage();
  await pages[lateSeat].goto(invite);
  await expect(pages[lateSeat].locator('.room-code-value')).toHaveText(code);
  await expect(heldSeat.getByText('Offline',{exact:true})).toHaveCount(0);
  const restoredInLobby = await sync(pages[lateSeat]);
  expect(restoredInLobby.player.name).toBe(names[lateSeat]);
  expect(restoredInLobby.player).not.toHaveProperty('role');
  expect(restoredInLobby.nightVision).toBeNull();

  await host.getByTestId('start-game-btn').click();
  await expect(host.getByText('Role Reveal',{exact:true})).toBeVisible();
  await Promise.all(pages.map(async page => {
    const card = page.locator('.role-card').getByText('Tap to reveal');
    await expect(card).toBeVisible();
    await expect(page).toHaveURL(invite);
    await card.click();
  }));
  const next = (await sync(host)).room;
  expect(next.players.map(player=>player.name)).toEqual(original.players.map(player=>player.name));
  expect(next.selectedRoles).toEqual(original.selectedRoles);
  expect(next.history).toEqual([]);
  expect(next.gameNumber).toBe(original.gameNumber + 1);
  expect(next).not.toHaveProperty('revealedPlayers');
  await host.getByText('Begin the Night',{exact:true}).click();
  await expect(pause).toBeVisible();
  await pause.click();
  await host.getByText('Begin the Day',{exact:true}).click();
  expect((await sync(host)).room.leaderIndex).toBe(next.leaderIndex);
  for (let attempt = 0; attempt < 5; attempt++) {
    await propose(2);
    await Promise.all(pages.map(page => page.getByAltText('Reject',{exact:true}).click()));
  }
  await Promise.all(pages.map(page => expect(page.getByText('Darkness Triumphs!')).toBeVisible()));
  const secondResult = (await sync(host)).room;
  expect(secondResult).toMatchObject({code, winner:'evil', gameNumber:next.gameNumber, rejectionCount:5});
  expect(secondResult.history).toHaveLength(5);
  expect(secondResult.history.every(record => record.type === 'vote' && !record.approved)).toBe(true);
});

test('finishing the night audio opens the first proposal for all five', async ({browser}) => {
  const seats = await lobby(browser, {intercept: async (page, name) => {
    if (name !== 'Ada') return;
    await page.addInitScript(() => {
      const Original = window.Audio;
      window.Audio = class extends Original {
        constructor(...args) {
          super(...args);
          this.addEventListener('loadedmetadata', () => { this.playbackRate = 12; });
        }
      };
    });
  }});
  const host = seats[0].page;
  await host.getByTestId('start-game-btn').click();
  await host.getByText('Begin the Night',{exact:true}).click();
  await expect(host.getByRole('button',{name:'Pause',exact:true})).toBeVisible();
  await Promise.all(seats.map(seat=>expect(seat.page.getByText('Quest Proposal')).toBeVisible({timeout:50000})));
});
