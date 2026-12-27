// pnpm ui-check scripts/ui-check-open-table.mjs [截图目录]
// 同名玩家从大厅到牌桌保留编号。点第二人的座位，等他阻挡时打开表态，质疑窗口应自动拿回焦点。
import { strict as assert } from 'node:assert';
import { setTimeout as sleep } from 'node:timers/promises';

export const serverEnv = { STARTING_PLAYER_RANDOM: '0' };

export default async function openTable(ui) {
  const click = selector => ui.evaluate(`document.querySelector('${selector}').click()`);
  await ui.goto('/');
  await ui.waitFor('.entry-form');
  await ui.click('^(多人|Multiplayer)', '.entry-form');
  await ui.waitFor('.multiplayer input');
  await ui.type('.multiplayer input', 'Me');
  await ui.click('^(创建房间|Create room)$', '.multiplayer');
  await ui.waitFor('.roomcode b');
  const roomCode = await ui.evaluate("document.querySelector('.roomcode b').textContent");
  const bots = [];
  for (const name of ['MoonlightFox', 'MoonlightFox', 'Mia', 'Van', 'Ray']) {
    const bot = ui.bot();
    bot.intent({ type: 'joinRoom', roomCode, name });
    await bot.next('joined');
    bots.push(bot);
  }
  await ui.waitFor('.playerlist li:nth-child(6)');
  await click('.roster-controls .icon-button');
  await ui.waitFor('.confirm-remove');
  await click('.roster-controls button.ghost:not(.icon-button)');
  assert.match(await ui.evaluate("document.querySelector('.playerlist').textContent"), /MoonlightFox①.*MoonlightFox②/);
  await click('.start-game');
  await ui.waitFor('.showcase-overlay');
  await click('.showcase-overlay');
  await ui.waitFor('body:not(:has(.showcase-overlay)) .controls-body:not([inert]) #action-heading');
  await ui.click('^(偷窃|Steal)$', '.controls');
  const second = '.seat-pick[title="MoonlightFox②"]';
  await ui.waitFor(second);
  await sleep(400);
  assert.deepEqual(await ui.evaluate(`[...document.querySelectorAll('.actions .numbered-name')].map(el => el.textContent)`),
    ['MoonlightFox①', 'MoonlightFox②']);
  await ui.shot('same-name');
  await click(second);
  await ui.waitFor('.controls-body:not([inert]) .waiting .reaction-toggle');
  const target = bots[1];
  assert.equal(target.state.pub.pending.targetId, target.state.playerId);
  await click('.reaction-toggle');
  await ui.waitFor('.reaction-tray[open]');
  for (const bot of bots) bot.intent({ type: 'passChallenge' });
  for (let i = 0; i < 100 && target.state.pub.phase !== 'awaitingBlock'; i++) await sleep(50);
  assert.equal(target.state.pub.phase, 'awaitingBlock');
  target.intent({ type: 'block', role: 'captain' });
  await ui.waitFor('.controls-body:not([inert]) #challenge-heading');
  assert.equal(await ui.evaluate("!!document.querySelector('.reaction-tray[open]')"), false);
  const prompt = await ui.evaluate("document.querySelector('#challenge-heading').textContent");
  assert.match(prompt, /MoonlightFox②/);
  assert.match(prompt, /队长|Captain/);
  await ui.shot('challenge');
}
