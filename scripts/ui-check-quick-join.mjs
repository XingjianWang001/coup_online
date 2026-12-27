// 快速加入（CONTEXT.md）、公开房间的可见度和房主移出玩家：
// 1. 机器人 Cal 创建房间 C（默认公开）后改成私密，Hal 快速加入，没进 C，开出公开房间 X。入口的「多人」和「快速加入」上都写着 1 个公开房间在等人。
// 2. 真人玩家快速加入进了 X（不是房主，看不到可见度开关），被 Hal 移出：回到入口、弹提示；再点快速加入不会被分回 X，自己开出 Y 当房主。
// 3. 两个机器人凭房间码进 Y，房主把其中一个移出；第三个机器人断线后被移出，重连时带着旧身份也坐不回来。Y 默认公开；房主点「私密」后，Cal 把 C 改成公开，
//    下一位快速加入的人进了 C，不进真人更多的 Y。房主改回公开并开局，再下一位也不进 Y。
// 截入口、被移出后的入口、房主看到的名单。
// 用法：pnpm ui-check scripts/ui-check-quick-join.mjs [截图目录]（手机宽度加 MOBILE=1 W=393 H=780）
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export default async function (ui) {
  const stranger = ui.bot();
  stranger.intent({ type: 'createRoom', name: 'Cal' });
  const { roomCode: closedCode } = await stranger.next('joined');
  const closed = new Promise((r) => stranger.socket.on('lobby', (m) => m.open || r()));
  stranger.intent({ type: 'setRoomOpen', open: false });
  await closed;

  const hal = ui.bot();
  let halLobby = [];
  hal.socket.on('lobby', (m) => (halLobby = m.players));
  hal.intent({ type: 'quickJoin', name: 'Hal' });
  const { roomCode: x } = await hal.next('joined');
  if (x === closedCode) throw new Error('快速加入进了别人开的私密房间');

  await ui.goto('/');
  await ui.waitFor('.entry-form button');
  // 私密的 C 不算
  const counted = async (button) => {
    await ui.waitFor('.open-rooms');
    const text = await ui.evaluate(`document.querySelector('.open-rooms').parentElement.textContent`);
    if (!/^(多人|快速加入) 1 个公开房间在等人$|^(Multiplayer|Quick join) 1 open room waiting$/.test(text)) throw new Error(`${button}上写的是「${text}」`);
  };
  await counted('多人');
  await ui.shot('menu');
  await ui.click('^多人|^Multiplayer');
  await ui.waitFor('input');
  await ui.type('input', 'Me');
  await counted('快速加入');
  // 入口换页走视图过渡，等它放完再截
  await ui.evaluate(`Promise.all(document.getAnimations().map((a) => a.finished))`);
  await sleep(300);
  await ui.shot('entry');
  const quickJoin = async () => {
    await ui.click('^快速加入|^Quick join');
    await ui.waitFor('.roomcode b');
    return ui.evaluate(`document.querySelector('.roomcode b').textContent`);
  };
  if ((await quickJoin()) !== x) throw new Error('快速加入没进正在等人的公开房间');
  if (await ui.evaluate(`!!document.querySelector('.roster-head .segmented')`)) throw new Error('不是房主也看到了可见度开关');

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
  const names = await ui.evaluate(`[...document.querySelectorAll('.playerlist li')].map((li) => li.querySelector('span').textContent.trim())`);
  if (JSON.stringify(names) !== JSON.stringify(['Me', 'Bea'])) throw new Error(`移出 Ada 后名单是 ${names}`);

  // 离线时被移出：Cy 断线后房主移出他，他的页面重连时带着旧身份进房，收到被移出，不再坐回来
  const cy = ui.bot();
  cy.intent({ type: 'joinRoom', roomCode: y, name: 'Cy' });
  const cySeat = await cy.next('joined');
  cy.socket.disconnect();
  await sleep(300);
  await ui.evaluate(`document.querySelector('.playerlist li:nth-child(3) .roster-controls button').click()`);
  await sleep(300);
  cy.socket.connect();
  const cyLeft = cy.next('left');
  cy.intent({ type: 'joinRoom', roomCode: y, name: 'Cy', playerId: cySeat.playerId, secret: cySeat.secret });
  if ((await cyLeft).reason !== 'kicked') throw new Error('离线被移出的 Cy 重连时没收到被移出');
  await sleep(300);
  const after = await ui.evaluate(`[...document.querySelectorAll('.playerlist li')].map((li) => li.querySelector('span').textContent.trim())`);
  if (JSON.stringify(after) !== JSON.stringify(['Me', 'Bea'])) throw new Error(`Cy 重连后名单是 ${after}`);

  // 可见度：Y 是快速加入开的，默认公开；房主改成私密
  const visibility = () => ui.evaluate(`[...document.querySelectorAll('.roster-head .segmented button')].map((b) => b.textContent + (b.getAttribute('aria-pressed') === 'true' ? '*' : '')).join('|')`);
  if ((await visibility()) !== '私密|公开*') throw new Error(`Y 的可见度是 ${await visibility()}`);
  await ui.click('^私密$');
  for (let i = 0; i < 30 && (await visibility()) !== '私密*|公开'; i++) await sleep(100);
  if ((await visibility()) !== '私密*|公开') throw new Error('点了私密，开关没跟着变');

  // C 改回公开后可以被分进去；私密的 Y 真人更多也不分
  const opened = stranger.next('lobby');
  stranger.intent({ type: 'setRoomOpen', open: true });
  if (!(await opened).open) throw new Error('C 改成公开后推来的大厅不是公开的');
  const dan = ui.bot();
  dan.intent({ type: 'quickJoin', name: 'Dan' });
  if ((await dan.next('joined')).roomCode !== closedCode) throw new Error('快速加入没进改成公开的 C');

  // 开局后不再分人进来：Y 改回公开、开局，下一位快速加入的人不进 Y
  await ui.click('^公开$');
  for (let i = 0; i < 30 && (await visibility()) !== '私密|公开*'; i++) await sleep(100);
  await ui.evaluate(`document.querySelector('.start-game').click()`);
  await ui.waitFor('.showcase');
  const late = ui.bot();
  late.intent({ type: 'quickJoin', name: 'Eve' });
  if ((await late.next('joined')).roomCode === y) throw new Error('开局后快速加入的人还被分进了 Y');
  console.log('✔ 快速加入、可见度与移出：只分进等人的公开房间，房主能改可见度、能移出别的真人，被移出的不再分回去');
}
