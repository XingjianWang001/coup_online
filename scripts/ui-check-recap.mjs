// ui-check 场景：本局战报。机器人 Bea 建房，真人 Me（页面）和机器人 Cal 加入，入座顺序 Bea、Me、Cal，Bea 先手。
// Bea 真有公爵征税，Cal 质疑输了；Me 收入；Cal 诈称公爵征税，Me 质疑抓到，Cal 出局；Bea 离开房间弃权，Me 获胜。
// 断言：牌局结束后记录最上面的战报按名次列出 Me、Bea、Cal，两列是「被抓到诈唬 / 声称」「质疑成功 / 质疑」，没有的写短横；Me 那行是自己。
// 提示条放完后把记录滚进视口截图。CAL=<昵称> 换掉 Cal 的名字，看长昵称在手机宽度下排不排得下
// 用法：pnpm ui-check scripts/ui-check-recap.mjs [截图目录]；英文加 LOCALE=en，手机加 MOBILE=1 W=375 H=812
export const serverEnv = {
  STARTING_PLAYER_RANDOM: '0',
  HANDS: JSON.stringify([['duke', 'captain'], ['contessa', 'assassin'], ['ambassador', 'captain']]),
};

export default async function recapScenario(ui) {
  const assert = (ok, message) => { if (!ok) throw new Error(message); };
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const until = async (what, ok) => {
    for (let i = 0; i < 150; i += 1) {
      if (await ok()) return;
      await sleep(100);
    }
    throw new Error(`超时：${what}`);
  };
  const clickIf = (pattern) => ui.evaluate(`(() => { const b = [...document.querySelectorAll('.controls-body button:not(:disabled)')].find((b) => /${pattern}/.test(b.textContent.trim())); b?.click(); return !!b; })()`);

  const bea = ui.bot();
  bea.intent({ type: 'createRoom', name: 'Bea' });
  const { roomCode } = await bea.next('joined');
  let seated = 0;
  bea.socket.on('lobby', (m) => (seated = m.players.length));
  await ui.joinAs('Me', roomCode);
  const cal = ui.bot();
  cal.intent({ type: 'joinRoom', roomCode, name: process.env.CAL ?? 'Cal' });
  await cal.next('joined');
  await until('三人入座', () => seated === 3);
  bea.intent({ type: 'startGame' });
  await ui.waitFor('.showcase');
  await ui.evaluate(`document.querySelector('.showcase-overlay').click()`);
  const phase = () => bea.state.pub?.phase;

  // Bea 征税，Cal 质疑，Bea 翻出公爵，Cal 丢一张
  await until('Bea 的回合', () => phase() === 'choosingAction');
  bea.intent({ type: 'chooseAction', action: 'tax' });
  await until('问询窗口', () => phase() === 'awaitingChallenge');
  cal.intent({ type: 'challenge' });
  await until('对质', () => phase() === 'showdown');
  bea.intent({ type: 'revealShowdownCard', cardId: bea.state.hand.find((c) => c.role === 'duke').id });
  await until('Cal 选牌', () => phase() === 'choosingLoss');
  cal.intent({ type: 'resolveLoss', cardId: cal.state.hand[0].id });

  // Me 收入
  await until('Me 的回合', () => phase() === 'choosingAction' && bea.state.pub.currentPlayerId === bea.state.pub.players[1].id);
  await ui.evaluate(`document.getAnimations().forEach((a) => a.finish())`);
  await until('收入按钮', () => clickIf('^(Income|收入)$'));

  // Cal 诈称公爵征税，Me 质疑，Cal 翻开手里那张，出局
  await until('Cal 的回合', () => phase() === 'choosingAction' && bea.state.pub.currentPlayerId === cal.state.playerId);
  cal.intent({ type: 'chooseAction', action: 'tax' });
  await until('质疑按钮', () => clickIf('^(Challenge|质疑)$'));
  await until('对质', () => phase() === 'showdown');
  cal.intent({ type: 'revealShowdownCard', cardId: cal.state.hand[0].id });
  await until('Cal 出局', () => bea.state.pub.players[2].alive === false);

  // Bea 离开，Me 获胜
  bea.intent({ type: 'leaveRoom' });
  await until('牌局结束', async () => (await ui.evaluate(`!!document.querySelector('.seat.self.winner')`)));
  await sleep(7_000); // 对质舞台的揭晓播完
  for (let quiet = 0; quiet < 3; quiet = (await ui.evaluate(`!!document.querySelector('.notice')`)) ? 0 : quiet + 1) await sleep(1_000); // 提示条放完
  const rows = await ui.evaluate(`[...document.querySelectorAll('.log .recap tbody tr')].map((tr) => [...tr.children].map((c) => c.textContent))`);
  const calName = process.env.CAL ?? 'Cal';
  assert(JSON.stringify(rows) === JSON.stringify([['1Me', '–', '1/1'], ['2Bea', '0/1', '–'], [`3${calName}`, '1/1', '0/1']]), `战报不对：${JSON.stringify(rows)}`);
  assert(await ui.evaluate(`document.querySelector('.log .recap tr.self')?.textContent.startsWith('1Me')`), '自己那行应是 Me');
  await ui.evaluate(`document.querySelector('.log').scrollIntoView({ block: 'end' })`);
  await sleep(200);
  await ui.shot('game-over');
}
