import { test, expect } from '@playwright/test';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { lobby, skipNightCeremony, proposalLeader, playSuccessCard } from './lobby.js';

test('five seats retain identities and sealed submissions across crashes and closed tabs', async ({ browser }) => {
  const dir = mkdtempSync(path.join(tmpdir(), 'avalon-restart-'));
  const port = Number(process.env.RESTART_API_PORT || 3196);
  const stage = process.env.RESTART_EVIDENCE;
  const prefix = path.resolve(process.env.RESTART_DIR || '../artifacts/AV-016', stage === 'before' ? 'before' : 'after');
  let child;
  async function stop() {
    if (!child || child.exitCode !== null || child.signalCode) return;
    const exited = once(child, 'exit');
    child.kill('SIGKILL');
    await exited;
  }
  async function boot() {
    child = spawn(process.execPath, ['../server/server.js'], {
      env: { ...process.env, PORT: String(port), AVALON_DATA_DIR: dir },
      stdio: ['ignore', 'ignore', 'inherit'],
    });
    await expect.poll(() => fetch('http://127.0.0.1:' + port + '/health').then(r => r.ok).catch(() => false)).toBe(true);
    expect(child.exitCode).toBeNull();
  }
  try {
    await boot();
    const seats = await lobby({newPage: async () => (await browser.newContext()).newPage()});
    const [host, partner, observer] = seats;
    const click = (s, name) => s.page.getByAltText(name, {exact:true}).click();
    await host.page.getByText('Game Options', { exact:true }).click();
    await host.page.getByRole('checkbox', {name:/Reveal vote history/}).click();
    await host.page.getByTestId('start-game-btn').click();
    await host.page.getByText('Begin the Night').click();
    await skipNightCeremony(host.page);
    const leader = await proposalLeader(seats);
    for (const s of [host, partner]) await leader.locator('.player-card-name').filter({hasText:s.name}).click();
    await leader.getByText('Send Proposal', {exact:false}).click();
    await click(host, 'Reject');
    await expect.poll(() => observer.events.some(e => e.event === 'vote_update' && e.voteCount === 1)).toBe(true);
    const identities = seats.map(s => s.events.find(e => e.event === 'role_assigned').player.role);
    const firstLeader = host.events.find(e => e.room?.phase === 'team_proposal').room.leaderIndex;
    const result = { voteRestart: 0, questRestart: null, nextProposal: false };
    async function crash(key) {
      const logs = seats.map(s => s.events.length);
      await stop();
      await boot();
      const fresh = i => seats[i].events.slice(logs[i]);
      await expect.poll(() => seats.every((_, i) => fresh(i).some(e => ['role_assigned','rejoin_failed'].includes(e.event))), {timeout:20000}).toBe(true);
      result[key] = seats.filter((s,i) => fresh(i).some(e => e.event === 'role_assigned' && e.player.name === s.name && e.player.role === identities[i])).length;
      if (key === 'voteRestart' && stage) {
        await host.page.screenshot({path:prefix+'.png',animations:'disabled'});
        writeFileSync(prefix+'.json', JSON.stringify(result,null,2));
      }
      expect(result[key]).toBe(5);
    }
    await crash('voteRestart');
    await expect(host.page.getByText(/Your vote is cast/)).toBeVisible();
    await expect(host.page.getByAltText('Approve', {exact:true})).toHaveCount(0);
    await Promise.all(seats.slice(1).map(s => click(s,'Approve')));
    await playSuccessCard(host.page);
    await expect.poll(() => observer.events.some(e => e.event === 'quest_update' && e.cardCount === 1)).toBe(true);
    await crash('questRestart');
    await expect(host.page.getByText(/Your card is played/)).toBeVisible();
    await expect(host.page.getByAltText('Success', {exact:true})).toHaveCount(0);
    await playSuccessCard(partner.page);
    for (const s of seats) {
      await expect(s.page.getByText('Quest Proposal')).toBeVisible();
      expect(s.events.find(e => e.event === 'vote_result')).not.toHaveProperty('votes');
      expect(s.events.find(e => e.event === 'quest_result').fails).toBe(0);
      for (const {room} of s.events) {
        if (!room) continue;
        expect(room).not.toHaveProperty('revealedPlayers');
        for (const p of room.players) {
          expect(p).not.toHaveProperty('role');
          expect(p).not.toHaveProperty('team');
        }
        for (const v of [...Object.values(room.votes),...Object.values(room.questCards)]) expect(v).toBeNull();
      }
    }
    result.nextProposal = true;
    // No open tabs or sessionStorage survive the final restart.
    const contexts = seats.map(s => s.page.context());
    await Promise.all(seats.map(s => s.page.close()));
    await stop();
    await boot();
    await Promise.all(contexts.map(async (context,i) => {
      const page = await context.newPage();
      await page.goto('/');
      await page.getByRole('button',{name:/Resume game/i}).tap();
      await expect(page.getByText('Quest Proposal')).toBeVisible();
      const snapshot = await page.evaluate(async roomCode => {
        const {default:socket} = await import('/src/socket.js');
        return socket.timeout(4000).emitWithAck('sync_room',{roomCode});
      },seats[i].events.find(e=>e.room).room.code);
      expect(snapshot.player.role).toBe(identities[i]);
      expect(snapshot.player.name).toBe(seats[i].name);
      expect(snapshot.room.missionResults).toEqual(['success']);
      expect(snapshot.room.leaderIndex).toBe((firstLeader + 1) % seats.length);
      expect(snapshot.room.history[0]).not.toHaveProperty('votes');
    }));
    result.closedTabsRestored = contexts.length;
    if (stage) writeFileSync(prefix+'.json', JSON.stringify(result,null,2));
  } finally {
    await stop();
    rmSync(dir, {recursive:true,force:true});
  }
});
