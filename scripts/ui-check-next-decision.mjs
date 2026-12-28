// ui-check 场景：同人同阶段的下一个决定（#225）。机器人甲偷乙，真人在质疑窗口点开表态面板、不回应，等 20 秒窗口超时；
// 乙随即用船长阻挡，真人进到对阻挡的质疑窗口。两个窗口都是 challenge:<甲>:<甲>:，靠截止时刻分开。
// 断言：表态面板在新窗口收起，不挡「质疑」；上个窗口超时亮起的「不质疑」不带进新窗口，控制区解除 inert。
// 用法：pnpm ui-check scripts/ui-check-next-decision.mjs [截图目录]（要等一个 20 秒的窗口）
export default async function nextDecisionScenario(ui) {
  const assert = (ok, message) => { if (!ok) throw new Error(message); };
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const ann = ui.bot();
  ann.intent({ type: 'createRoom', name: 'Ann' });
  const { roomCode } = await ann.next('joined');
  const bob = ui.bot();
  bob.intent({ type: 'joinRoom', roomCode, name: 'Bob' });
  await bob.next('joined');
  await ui.joinAs('Me', roomCode);
  ann.intent({ type: 'startGame' });
  await ui.waitFor('.showcase');
  await ui.evaluate(`document.querySelector('.showcase-overlay').click()`);
  await ui.waitFor('body:not(:has(.showcase-overlay))');

  const pub = () => ann.state.pub;
  while (!pub()) await ann.next('publicState');
  const id = (name) => pub().players.find((p) => p.name === name).id;
  // 开局先轮到真人时收入一次，等到机器人的回合
  if (pub().currentPlayerId === id('Me')) {
    await ui.waitFor('.controls-body:not([inert]) .actions button');
    await ui.click('^(Income|收入)');
    while (pub().currentPlayerId === id('Me')) await ann.next('publicState');
  }
  const bots = { [id('Ann')]: ann, [id('Bob')]: bob };
  const actorId = pub().currentPlayerId;
  const targetId = actorId === id('Ann') ? id('Bob') : id('Ann');
  const blocker = actorId === id('Ann') ? 'Bob' : 'Ann';
  bots[actorId].intent({ type: 'chooseAction', action: 'steal', targetId });

  await ui.waitFor('.controls-body:not([inert]) #challenge-heading .reaction-toggle');
  await ui.evaluate(`document.querySelector('#challenge-heading .reaction-toggle').click()`);
  await ui.waitFor('.reaction-tray[open]');
  bots[targetId].intent({ type: 'passChallenge' });
  while (pub().phase !== 'awaitingBlock') await ann.next('publicState', 30_000);
  // 等待阻挡时面板照常开着（等待时可以继续挑表态）
  assert(await ui.evaluate(`!!document.querySelector('.reaction-tray[open]')`), '等待阻挡时表态面板应仍开着');
  // 服务器超时后马上阻挡：上个窗口亮起的「不质疑」还在 800ms 的保留里
  bots[targetId].intent({ type: 'block', role: 'captain' });
  while (pub().phase !== 'awaitingChallenge') await ann.next('publicState');
  await sleep(1500);
  const state = await ui.evaluate(`({
    tray: !!document.querySelector('.reaction-tray[open]'),
    inert: document.querySelector('#controls-body').inert,
    lit: !!document.querySelector('.timeout-pick'),
    heading: document.querySelector('#challenge-heading')?.textContent,
  })`);
  await ui.shot('block-window');
  assert(state.heading?.includes(blocker), `应在对 ${blocker} 阻挡的质疑窗口：${state.heading}`);
  assert(!state.tray, '表态面板挡住了对阻挡的质疑');
  assert(!state.inert && !state.lit, `上个窗口超时亮起的按钮带进了新窗口：${JSON.stringify(state)}`);
}
