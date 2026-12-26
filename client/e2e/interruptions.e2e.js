import { test, expect } from '@playwright/test';
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { lobby, skipNightCeremony, proposalLeader, beginNightCeremony, revealQuestCards, playSuccessCard } from './lobby.js';

test.use({ trace: 'off' });
const stage = process.env.INTERRUPTION_STAGE;
function path(issue, file) {
  return resolve(process.env.INTERRUPTION_DIR || '../artifacts', issue, file);
}
async function capture(page, issue, suffix = '') {
  if (['before','after'].includes(stage)) {
    await page.screenshot({ path:path(issue,stage + suffix + '.png'), animations:'disabled', fullPage:true });
  }
}
function record(issue, stats, suffix = '') {
  if (['before','after'].includes(stage)) {
    writeFileSync(path(issue,stage + suffix + '.json'), JSON.stringify(stats,null,2)+'\n');
  }
}

async function propose(seats) {
  const host = seats[0].page;
  await host.getByTestId('start-game-btn').click();
  await host.getByText('Begin the Night').click();
  await skipNightCeremony(host);
  const leader = await proposalLeader(seats);
  for (const {name} of seats.slice(0,2)) await leader.locator('.player-card-name').filter({hasText:name}).click();
  await leader.getByText('Send Proposal', {exact:false}).click();
}

for (const kind of ['vote','quest']) {
  test('lost ' + kind + ' request unlocks only after checking the server', async ({browser}) => {
    let dropped = false;
    const event = kind === 'vote' ? 'submit_vote' : 'submit_quest_card';
    const seats = await lobby(browser, {
      intercept: async (page, name) => {
        if (name !== 'Ben') return;
        await page.routeWebSocket('**/socket.io/**', ws => {
          const server = ws.connectToServer();
          ws.onMessage(msg => {
            if (!dropped && String(msg).includes('["'+event+'"')) {
              dropped = true;
              return;
            }
            server.send(msg);
          });
        });
      },
    });
    const [host, voter, observer] = seats;
    await propose(seats);
    const approve = s => s.page.getByAltText('Approve', {exact:true}).click();
    if (kind === 'quest') {
      await Promise.all(seats.map(approve));
      await revealQuestCards(voter.page);
    }
    const choice = voter.page.getByAltText(kind === 'vote' ? 'Reject' : 'Success', {exact:true});
    await choice.click();
    await expect.poll(() => dropped).toBe(true);
    const retry = voter.page.getByRole('alert').filter({hasText:/try again/i});
    const unlocked = await retry.waitFor({timeout:6500}).then(()=>true,()=>false);
    const suffix = kind === 'vote' ? '' : '-quest';
    await capture(voter.page,'AV-012',suffix);
    const stats = { dropped, unlocked, completed:false };
    if (unlocked) {
      await choice.click();
      if (kind === 'vote') {
        await expect(observer.page.getByText('1 of 5 have voted')).toBeVisible();
        await Promise.all(seats.filter(s=>s!==voter).map(approve));
        await expect(observer.page.getByText('Quest party:')).toBeVisible();
        expect(observer.events.find(e=>e.event==='vote_result').votes).toEqual({
          Ada:true, Ben:false, Cam:true, Dan:true, Eve:true,
        });
      } else {
        await expect(observer.page.getByText('1 of 2 cards played')).toBeVisible();
        await playSuccessCard(host.page);
        await expect(observer.page.getByText('Quest Proposal')).toBeVisible();
        expect(observer.events.filter(e=>e.event==='quest_result')).toHaveLength(1);
      }
      stats.completed = true;
    }
    record('AV-012',stats,suffix);
    expect(stats.completed).toBe(true);
  });
}

test('host resumes interrupted audio on step two after refresh', async ({browser}) => {
  const [host,guest] = await lobby(browser,{intercept:async page=>{
    await page.addInitScript(() => {
      const Original = window.Audio;
      window.Audio = class extends Original {
        constructor(...args) {
          super(...args);
          window.testAudio = this;
        }
      };
    });
  }});
  const page = host.page;
  await page.getByTestId('start-game-btn').click();
  await page.getByText('Begin the Night').click();
  await beginNightCeremony(page);
  const playingSecond = () => page.waitForFunction(() => {
    const audio = window.testAudio;
    return audio && audio.src.includes('02-minions-open') && !audio.paused && audio.currentTime > 0;
  },null,{timeout:15000});
  await playingSecond();
  await page.evaluate(()=>window.testAudio.pause());
  const resume = page.getByRole('button',{name:/Resume ceremony/i});
  const paused = await resume.waitFor({timeout:1600}).then(()=>true,()=>false);
  await capture(page,'AV-013');
  await page.reload();
  await page.getByText('Night Ceremony',{exact:true}).waitFor();
  const restored = await resume.isVisible() && await page.getByText('Step 2 of 7').isVisible();
  let advanced = false;
  if (restored) {
    await resume.click();
    await playingSecond();
    await expect(page.getByText('Step 3 of 7')).toBeVisible({timeout:15000});
    advanced = true;
  }
  await expect(guest.page.getByText('Night Phase')).toBeVisible();
  record('AV-013',{paused,restored,advanced});
  expect({paused,restored,advanced}).toEqual({paused:true,restored:true,advanced:true});
});

test('a lost receipt reconciles the original reject without a second submission', async ({browser}) => {
  let submissions = 0;
  let lostReceipt = false;
  const seats = await lobby(browser, {
    intercept: async (page,name) => {
      if (name !== 'Ben') return;
      await page.routeWebSocket('**/socket.io/**', ws => {
        const upstream = ws.connectToServer();
        let receipt;
        ws.onMessage(packet => {
          const match = String(packet).match(/^42(\d+)\["submit_vote"/);
          if (match) {
            submissions++;
            receipt = '43' + match[1] + '[';
          }
          upstream.send(packet);
        });
        upstream.onMessage(packet => {
          if (receipt && String(packet).startsWith(receipt)) {
            lostReceipt = true;
            receipt = null;
          } else ws.send(packet);
        });
      });
    },
  });
  const [, voter, observer] = seats;
  await propose(seats);
  await voter.page.getByAltText('Reject',{exact:true}).click();
  await expect.poll(()=>lostReceipt).toBe(true);
  await expect(voter.page.getByText(/Your vote is cast/)).toBeVisible({timeout:9000});
  await expect(voter.page.getByRole('alert')).toHaveCount(0);
  await Promise.all(seats.filter(s=>s!==voter).map(s=>s.page.getByAltText('Approve',{exact:true}).click()));
  await expect(observer.page.getByText('Quest party:')).toBeVisible();
  const results = observer.events.filter(e=>e.event==='vote_result');
  expect(results).toHaveLength(1);
  expect(results[0].votes.Ben).toBe(false);
  expect(submissions).toBe(1);
  record('AV-012',{lostReceipt,submissions,rejectPreserved:true,finalVotes:Object.keys(results[0].votes).length},'-receipt');
});
