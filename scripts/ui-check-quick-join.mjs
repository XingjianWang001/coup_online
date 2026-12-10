// 快速加入（CONTEXT.md）：没人在等时，真人玩家点「快速加入」开出一个公开房间；之后快速加入的机器人进的是这个房间，
// 不是别人开的普通房间；开局后的公开房间不再分人进来。截入口和公开房间的大厅。
// 用法：pnpm ui-check scripts/ui-check-quick-join.mjs [截图目录]（手机宽度加 MOBILE=1 W=393 H=780）
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export default async function (ui) {
  // 先有一个别人开的普通房间：快速加入不能把人分进去
  const stranger = ui.bot();
  stranger.intent({ type: 'createRoom', name: 'Cal' });
  const { roomCode: closedCode } = await stranger.next('joined');

  await ui.goto('/');
  await ui.waitFor('.entry-form button');
  await ui.click('^多人$|^Multiplayer$');
  await ui.waitFor('input');
  await ui.type('input', 'Me');
  // 入口换页走视图过渡，等它放完再截
  await ui.evaluate(`Promise.all(document.getAnimations().map((a) => a.finished))`);
  await sleep(300);
  await ui.shot('entry');
  await ui.click('^快速加入$|^Quick join$');
  await ui.waitFor('.roomcode b');
  const roomCode = await ui.evaluate(`document.querySelector('.roomcode b').textContent`);
  if (roomCode === closedCode) throw new Error('快速加入进了别人开的普通房间');
  if (!(await ui.evaluate(`!!document.querySelector('.quick-join-note')`))) throw new Error('公开房间没有说明');
  if (await ui.evaluate(`document.querySelector('.playerlist li').textContent.trim() !== 'Me'`)) throw new Error('开出公开房间的人不是房主');

  for (const name of ['Ada', 'Bea']) {
    const bot = ui.bot();
    bot.intent({ type: 'quickJoin', name });
    const joined = await bot.next('joined');
    if (joined.roomCode !== roomCode || joined.quickJoin !== true) throw new Error(`${name} 没被分进公开房间：${joined.roomCode}`);
  }
  await sleep(600);
  await ui.shot('open-room');
  console.log('名单', JSON.stringify(await ui.evaluate(`[...document.querySelectorAll('.playerlist li')].map((li) => li.textContent.trim())`)));

  // 开局后不再分人进来：下一位快速加入的人自己开一个新的公开房间
  await ui.evaluate(`document.querySelector('.start-game').click()`);
  await ui.waitFor('.showcase');
  const late = ui.bot();
  late.intent({ type: 'quickJoin', name: 'Dan' });
  const lateJoined = await late.next('joined');
  if (lateJoined.roomCode === roomCode || lateJoined.roomCode === closedCode) throw new Error('开局后的房间还在分人进来');
  console.log('✔ 快速加入：没人等时开公开房间，之后的人分进来，普通房间和开局后的房间都不分');
}
