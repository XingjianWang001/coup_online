// 快速加入（CONTEXT.md）和房主移出玩家：
// 1. 机器人 Hal 快速加入，开出公开房间 X；别人开的普通房间不分人进去。
// 2. 真人玩家快速加入进了 X，被 Hal 移出：回到入口、弹提示；再点快速加入不会被分回 X，自己开出 Y 当房主。
// 3. 两个机器人凭房间码进 Y，房主把其中一个移出；开局后快速加入的人被分到还在等人的 X，不进 Y。
// 截入口、被移出后的入口、房主看到的名单。
// 用法：pnpm ui-check scripts/ui-check-quick-join.mjs [截图目录]（手机宽度加 MOBILE=1 W=393 H=780）
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export default async function (ui) {
  const stranger = ui.bot();
  stranger.intent({ type: 'createRoom', name: 'Cal' });
  const { roomCode: closedCode } = await stranger.next('joined');

  const hal = ui.bot();
  let halLobby = [];
  hal.socket.on('lobby', (m) => (halLobby = m.players));
  hal.intent({ type: 'quickJoin', name: 'Hal' });
  const { roomCode: x } = await hal.next('joined');
  if (x === closedCode) throw new Error('快速加入进了别人开的普通房间');

  await ui.goto('/');
  await ui.waitFor('.entry-form button');
  await ui.click('^多人$|^Multiplayer$');
  await ui.waitFor('input');
  await ui.type('input', 'Me');
  // 入口换页走视图过渡，等它放完再截
  await ui.evaluate(`Promise.all(document.getAnimations().map((a) => a.finished))`);
  await sleep(300);
  await ui.shot('entry');
  const quickJoin = async () => {
    await ui.click('^快速加入$|^Quick join$');
    await ui.waitFor('.roomcode b');
    return ui.evaluate(`document.querySelector('.roomcode b').textContent`);
  };
  if ((await quickJoin()) !== x) throw new Error('快速加入没进正在等人的公开房间');

  // Hal 是房主，把我移出
  await sleep(300);
  const me = halLobby.find((p) => p.name === 'Me');
  if (!me) throw new Error('Hal 的名单里没有我');
  hal.intent({ type: 'kickPlayer', playerId: me.id });
  await ui.waitFor('.entry-form');
  for (let i = 0; i < 30 && !(await ui.evaluate(`document.body.innerText.includes('房主把你移出了房间')`)); i++) await sleep(100);
  await ui.evaluate(`Promise.all(document.getAnimations().filter((a) => a.effect?.getTiming().iterations !== Infinity).map((a) => a.finished))`);
  await ui.shot('kicked');
  if (!(await ui.evaluate(`document.body.innerText.includes('房主把你移出了房间')`))) throw new Error('被移出后没有提示');
  if (halLobby.some((p) => p.name === 'Me')) throw new Error('移出后 Hal 的名单里还有我');

  const y = await quickJoin();
  if (y === x || y === closedCode) throw new Error(`被移出后又被分回了 ${y}`);

  // 我是 Y 的房主：别人的座位上有移出按钮，自己的没有
  const ada = ui.bot();
  const bea = ui.bot();
  for (const [bot, name] of [[ada, 'Ada'], [bea, 'Bea']]) {
    bot.intent({ type: 'joinRoom', roomCode: y, name });
    await bot.next('joined');
  }
  await sleep(600);
  await ui.shot('host-roster');
  const buttons = await ui.evaluate(`[...document.querySelectorAll('.playerlist li')].map((li) => li.querySelector('.roster-controls button')?.getAttribute('aria-label') ?? null)`);
  console.log('名单上的移出按钮', JSON.stringify(buttons));
  if (buttons[0] !== null || !buttons[1]?.includes('Ada') || !buttons[2]?.includes('Bea')) throw new Error('移出按钮不对');
  const adaLeft = ada.next('left');
  await ui.evaluate(`document.querySelector('.playerlist li:nth-child(2) .roster-controls button').click()`);
  if ((await adaLeft).reason !== 'kicked') throw new Error('Ada 收到的离开原因不是被移出');
  await sleep(300);
  const names = await ui.evaluate(`[...document.querySelectorAll('.playerlist li')].map((li) => li.textContent.trim())`);
  if (JSON.stringify(names) !== JSON.stringify(['Me', 'Bea'])) throw new Error(`移出 Ada 后名单是 ${names}`);

  // 开局后不再分人进来：下一位快速加入的人进了还在等人的 X
  await ui.evaluate(`document.querySelector('.start-game').click()`);
  await ui.waitFor('.showcase');
  const late = ui.bot();
  late.intent({ type: 'quickJoin', name: 'Dan' });
  if ((await late.next('joined')).roomCode !== x) throw new Error('开局后快速加入的人没去还在等人的房间');
  console.log('✔ 快速加入与移出：只分进等人的公开房间，被移出的不再分回去，房主能移出别的真人');
}
