// ui-check 场景：只观战（#210）。真人 Me（页面）建房当房主，AI 玩家入座后 Me 改成只观战，AI 离开；加两个电脑，机器人 Bot 加入，开局。
// 断言：没有 AI 玩家时名单上没有「入座 / 只观战」，AI 走后只观战的人还有；名单人数只数入座的人；Me 不发牌、没有发牌展示，看得到牌桌；Bot 看到 Me 只观战。
// Bot 离开后座位上没有真人，Me 可以再来一局；打完一局回到大厅 Me 仍只观战，再点「入座」占回座位。
// 服务端 COMPUTER_DELAY_MS=200：电脑很快打完一局
// 用法：pnpm ui-check scripts/ui-check-watch-only.mjs [截图目录]；英文加 LOCALE=en，手机宽度加 MOBILE=1 W=393 H=780
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';

const { resolve } = createRequire(new URL('../packages/server/package.json', import.meta.url));
const { Client, StreamableHTTPClientTransport } = await import(pathToFileURL(resolve('@modelcontextprotocol/client')).href);

export const serverEnv = { COMPUTER_DELAY_MS: '200' };

export default async function watchOnlyScenario(ui) {
  const assert = (ok, message) => { if (!ok) throw new Error(message); };
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const until = async (expr, message, ms = 10_000) => {
    for (const end = Date.now() + ms; Date.now() < end; await sleep(100)) if (await ui.evaluate(expr)) return;
    throw new Error(message);
  };
  const rows = `document.querySelectorAll('.playerlist li:not([data-leaving])').length`;
  const heading = () => ui.evaluate(`document.querySelector('.roster-head h3').textContent`);
  const REMATCH = '^(Rematch|再来一局)$';

  await ui.goto('/');
  await ui.waitFor('.entry-stage button');
  await ui.click('^(多人|Multiplayer)$', '.entry-form');
  await ui.waitFor('input');
  await ui.type('input', 'Me');
  await ui.click('Create room|创建房间');
  await ui.waitFor('.roomcode');
  const roomCode = await ui.evaluate(`document.querySelector('.roomcode b').textContent.trim()`);
  const hasSwitch = `!!document.querySelector('.playerlist .segmented')`;
  assert(!(await ui.evaluate(hasSwitch)), '没有 AI 玩家时不该有「入座 / 只观战」');
  const ai = new Client({ name: 'ui-check', version: '1' });
  await ai.connect(new StreamableHTTPClientTransport(new URL('/mcp', ui.url)));
  const call = async (name, args) => JSON.parse((await ai.callTool({ name, arguments: args })).content[0].text);
  const { ticket } = await call('join_room', { room_code: roomCode, name: 'Opus', model: 'test-model' });
  await until(hasSwitch, 'AI 玩家入座后应出现「入座 / 只观战」');
  await ui.click('^(Watch|只观战)$', '.playerlist');
  await until(`/1\\/6/.test(document.querySelector('.roster-head h3').textContent)`, '只观战后应只剩 AI 一位入座');
  await call('leave_room', { ticket });
  await until(`${rows} === 1`, 'AI 离开后应只剩 Me');
  assert(await ui.evaluate(hasSwitch), 'AI 走后，只观战的人应还能改回入座');
  await until(`!!document.querySelector('.start-game:disabled') && /0\\/6/.test(document.querySelector('.roster-head h3').textContent)`, '只观战后名单人数应是 0/6，不能开局');
  for (const n of [2, 3]) {
    await ui.evaluate(`document.querySelector('.roster-head button.icon-button').click()`);
    await until(`${rows} === ${n}`, `名单应有 ${n} 行`);
  }
  const bot = ui.bot();
  let botRoster = [];
  bot.socket.on('lobby', (m) => (botRoster = m.players));
  bot.intent({ type: 'joinRoom', roomCode, name: 'Bot' });
  await until(`${rows} === 4`, 'Bot 没进名单');
  assert(/3\/6/.test(await heading()), `只数入座的人：${await heading()}`);
  await sleep(400);
  assert(botRoster.find((p) => p.name === 'Me')?.watching, 'Bot 的名单上 Me 没标只观战');
  await ui.shot('watch-lobby');

  await ui.click('Start game|开始游戏');
  await ui.waitFor('.board');
  await sleep(1_200);
  assert(!(await ui.evaluate(`!!document.querySelector('.showcase, .seat.self')`)), '只观战不该有发牌展示和自己的座位');
  assert(bot.state.pub.players.length === 3, `牌局应是 3 人：${bot.state.pub.players.length}`);
  const tip = await ui.evaluate(`document.querySelector('.waiting .spectating')?.title`);
  assert(/^(You're watching|你在观战)$/.test(tip ?? ''), `等待行的眼睛说明不对：${tip}`);
  assert(!(await ui.evaluate(`!!document.querySelector('.controls-body button')`)), '座位上还有真人时没有再来一局');
  await ui.shot('watch-table');

  bot.intent({ type: 'leaveRoom' });
  await until(`[...document.querySelectorAll('.controls-body button')].some((b) => /${REMATCH}/.test(b.textContent.trim()))`, '座位上没有真人时，房主应能再来一局');
  await ui.waitFor('.seat.winner', 60_000);
  await sleep(1_500);
  await ui.click(REMATCH, '.controls-body');
  await ui.waitFor('.playerlist');
  assert(/2\/6/.test(await heading()), `Me 应仍只观战：${await heading()}`);
  await sleep(400);
  await ui.shot('watch-after');
  await ui.click('^(Play|入座)$', '.playerlist');
  await until(`/3\\/6/.test(document.querySelector('.roster-head h3').textContent)`, '入座后应是 3/6');
  assert(!(await ui.evaluate(`!!document.querySelector('.playerlist li:first-child .segmented')`)), '没有 AI 玩家，入座后开关应消失');
  console.log('✔ 只观战不占座位、不发牌，跨局保持');
}
