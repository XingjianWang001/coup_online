// ui-check 场景：AI 玩家（#210、ADR 0022）。真人 Me（页面）建房；两个 AI 用官方 MCP 客户端从 /mcp 入座，Me 改成只观战，另有一个电脑。
// 断言：名单和座位标出 AI 和模型名；时限是放宽的 120 秒；AI 在打时再来一局先确认，确认后回到大厅、没有胜场；
// 第二局打到底，名单上获胜者有胜场（先加入的那位 AI 一直收入、攒够就政变，不质疑不阻挡）。
// 用法：pnpm ui-check scripts/ui-check-ai-player.mjs [截图目录]；中文加 LOCALE=zh-CN，手机宽度加 MOBILE=1 W=393 H=780
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';

export const serverEnv = { COMPUTER_DELAY_MS: '200' };

const { resolve } = createRequire(new URL('../packages/server/package.json', import.meta.url));
const { Client, StreamableHTTPClientTransport } = await import(pathToFileURL(resolve('@modelcontextprotocol/client')).href);

export default async function aiPlayerScenario(ui) {
  const assert = (ok, message) => { if (!ok) throw new Error(message); };
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const until = async (expr, message, ms = 10_000) => {
    for (const end = Date.now() + ms; Date.now() < end; await sleep(100)) if (await ui.evaluate(expr)) return;
    throw new Error(message);
  };
  const text = (selector) => ui.evaluate(`document.querySelector(${JSON.stringify(selector)})?.textContent ?? ''`);

  await ui.goto('/');
  await ui.waitFor('.entry-stage button');
  await ui.click('^(多人|Multiplayer)$', '.entry-form');
  await ui.waitFor('input');
  await ui.type('input', 'Me');
  await ui.click('Create room|创建房间');
  await ui.waitFor('.roomcode');
  const roomCode = await ui.evaluate(`document.querySelector('.roomcode b').textContent.trim()`);

  // 一位 AI 玩家：入座后一直等局面、出招。playing 为 false 时想着不出手
  let playing = false;
  let done = false;
  const aiPlayer = async (name, model) => {
    const client = new Client({ name: 'ui-check', version: '1' }, { versionNegotiation: { mode: { pin: '2026-07-28' } } });
    await client.connect(new StreamableHTTPClientTransport(new URL('/mcp', ui.url)));
    const call = async (tool, args) => {
      const { content, isError } = await client.callTool({ name: tool, arguments: args });
      if (isError) throw new Error(`${tool}：${content[0].text}`);
      return JSON.parse(content[0].text);
    };
    const { ticket } = await call('join_room', { room_code: roomCode, name, model });
    const play = async () => {
      while (!done) {
        const { decision } = await call('wait', { ticket });
        if (!decision) continue;
        while (!playing && !done) await sleep(100);
        const pick = ['coup', 'income', 'pass'].map((move) => decision.options.find((o) => o.move === move)).find(Boolean) ?? decision.options[0];
        await call('act', { ticket, decision: decision.id, ...pick }).catch((error) => { if (!/no longer open/.test(error.message)) throw error; });
      }
    };
    return play().catch((error) => { if (!done) console.error('✗ AI 玩家出错', name, error.message); });
  };
  void aiPlayer('Claude', 'claude-opus-5-5');
  void aiPlayer('Rival', 'another-vendor-model-9');
  await until(`document.querySelectorAll('.playerlist .ai-badge').length === 2`, '名单上应有两位 AI 玩家');
  assert(/claude-opus-5-5/.test(await text('.playerlist')), '名单上没写模型名');
  await ui.click('^(Watch|只观战)$', '.playerlist');
  await ui.evaluate(`document.querySelector('.roster-head button.icon-button').click()`);
  await until(`document.querySelectorAll('.playerlist .computer-badge').length === 1`, '电脑没进名单');
  await sleep(500);
  await ui.shot('ai-lobby');

  const start = async () => {
    await ui.click('Start game|开始游戏');
    await ui.waitFor('.board');
  };
  await start();
  await until(`document.querySelectorAll('.seat .ai-badge').length === 2`, '座位上没标 AI 玩家');
  assert(/another-vendor-model-9/.test(await text('.table')), '铭牌上没写模型名');
  assert(/^1[12]\d/.test((await text('.controls [role="timer"]')).trim()), `时限应从 120 秒数起：${await text('.controls [role="timer"]')}`);
  await sleep(1_000);
  await ui.shot('ai-table');

  const REMATCH = '^(Rematch|再来一局)$';
  await ui.click(REMATCH, '.controls-body');
  await ui.waitFor('dialog[role="alertdialog"][open]');
  await sleep(400);
  await ui.shot('ai-rematch-confirm');
  await ui.click('^(Cancel|取消)$', 'dialog[role="alertdialog"]');
  await until(`!document.querySelector('dialog[role="alertdialog"]')`, '取消后对话框没收起');
  assert(await ui.evaluate(`!!document.querySelector('.board')`), '取消后牌局应照旧');
  await ui.click(REMATCH, '.controls-body');
  await ui.waitFor('dialog[role="alertdialog"][open]');
  await ui.click('End it|结束并', 'dialog[role="alertdialog"]');
  await ui.waitFor('.playerlist');
  assert(!(await ui.evaluate(`!!document.querySelector('.roster-wins')`)), '中途结束的牌局不该有胜场');

  playing = true;
  await start();
  await ui.waitFor('.seat.winner', 60_000);
  await sleep(1_500);
  await ui.click(REMATCH, '.controls-body');
  await ui.waitFor('.playerlist');
  await until(`document.querySelectorAll('.roster-wins').length === 1`, '获胜者应有一场胜场');
  await sleep(400);
  await ui.shot('ai-wins');
  done = true;
  console.log('✔ AI 玩家经 /mcp 打完一局，标记、时限、确认、胜场都对');
}
