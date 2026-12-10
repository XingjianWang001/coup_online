// ui-check 场景：键盘快捷键。机器人 Bot 建房，真人 Me（页面）加入，Me 先手。全程 Me 只按键，不点按钮。
// Me：S 选偷窃、Esc 取消、再 S、1 偷 Bot；Bot 放过。Bot 诈称公爵征税，Me 按 C 质疑，Bot 翻出队长，质疑成功。
// Me 收入（I）；Bot 偷 Me，Me 按 P 不质疑，再按 A 用大使阻挡。
// 断言：每一步 Bot 都收到了对应的事件。截图：悬浮在征税上的气泡（带键帽 T），规则中心的「键盘快捷键」一节。
// 在 origin/dev 上跑（没有快捷键）只截气泡那张，作对照。
// 用法：pnpm ui-check scripts/ui-check-keyboard.mjs [截图目录]；英文加 LOCALE=en
export const serverEnv = {
  STARTING_PLAYER_RANDOM: '0.99',
  HANDS: JSON.stringify([['captain', 'ambassador'], ['contessa', 'assassin']]),
};

export default async function keyboardScenario(ui) {
  const assert = (ok, message) => { if (!ok) throw new Error(message); };
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const until = async (what, ok) => {
    for (let i = 0; i < 100; i += 1) {
      if (await ok()) return;
      await sleep(100);
    }
    throw new Error(`超时：${what}`);
  };
  const seen = [];
  const bot = ui.bot();
  bot.socket.on('events', (m) => seen.push(...m.events));
  const event = (type, match = () => true) => until(`Bot 收到 ${type}`, () => seen.some((e) => e.type === type && match(e)));
  // 控制区换内容后 500 ms 内不收输入（RoomView 的 CONTROLS_ARM_MS）
  const press = async (key) => {
    await sleep(600);
    await ui.key(key);
  };

  bot.intent({ type: 'createRoom', name: 'Bot' });
  const { roomCode } = await bot.next('joined');
  await ui.joinAs('Me', roomCode);
  bot.intent({ type: 'startGame' });
  await ui.waitFor('.showcase');
  await ui.evaluate(`document.querySelector('.showcase-overlay').click()`);
  const me = () => bot.state.pub?.players.find((p) => p.name === 'Me');
  await until('Me 的回合', () => bot.state.pub?.phase === 'choosingAction' && bot.state.pub.currentPlayerId === me()?.id);
  await ui.waitFor('.controls .actions');
  await ui.evaluate(`document.getAnimations().forEach((a) => a.finish())`);

  // 悬浮在征税上看气泡
  const box = await ui.evaluate(`(() => { const r = [...document.querySelectorAll('.actions button')].find((b) => /^(Tax|征税)$/.test(b.textContent.trim())).getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
  await ui.cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: box.x, y: box.y });
  await sleep(300);
  await ui.shot('tax-tip');
  const key = await ui.evaluate(`document.querySelector('.action-tip-anchor:hover .action-tip-key')?.textContent ?? null`);
  if (key === null) return console.log('气泡里没有键帽（dev），只截气泡那张');
  assert(key === 'T', `征税的键应是 T：${key}`);
  await ui.cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 1, y: 1 });

  await press('s');
  await ui.waitFor('#target-heading');
  await press('Escape');
  await until('回到行动', async () => !(await ui.evaluate(`!!document.querySelector('#target-heading')`)));
  await press('s');
  await ui.waitFor('#target-heading');
  await press('1');
  await event('actionChosen', (e) => e.action === 'steal' && e.targetId === bot.state.playerId);
  bot.intent({ type: 'passChallenge' });
  await until('阻挡窗口', () => bot.state.pub?.phase === 'awaitingBlock');
  bot.intent({ type: 'passBlock' });

  await until('Bot 的回合', () => bot.state.pub?.phase === 'choosingAction' && bot.state.pub.currentPlayerId === bot.state.playerId);
  bot.intent({ type: 'chooseAction', action: 'tax' });
  await until('问询窗口', () => bot.state.pub?.phase === 'awaitingChallenge');
  await press('c');
  await event('challenged', (e) => e.challengerId === me().id);
  bot.intent({ type: 'revealShowdownCard', cardId: bot.state.hand[0].id });
  await event('challengeResolved', (e) => !e.truth);

  await until('Me 的回合', () => bot.state.pub?.phase === 'choosingAction' && bot.state.pub.currentPlayerId === me().id);
  await sleep(6_500); // 对质揭晓的动画播完，舞台收起
  await press('i');
  await event('actionChosen', (e) => e.action === 'income' && e.actorId === me().id);

  await until('Bot 的回合', () => bot.state.pub?.phase === 'choosingAction' && bot.state.pub.currentPlayerId === bot.state.playerId);
  bot.intent({ type: 'chooseAction', action: 'steal', targetId: me().id });
  await until('问询窗口', () => bot.state.pub?.phase === 'awaitingChallenge');
  await press('p');
  await until('阻挡窗口', () => bot.state.pub?.phase === 'awaitingBlock');
  await press('a');
  await event('blocked', (e) => e.blockerId === me().id && e.role === 'ambassador');
  console.log('全程按键：S Esc S 1 · C · I · P A');

  await ui.click('^(Rules|规则)$', 'header');
  await ui.waitFor('.rules');
  await ui.evaluate(`document.getAnimations().forEach((a) => a.finish())`);
  await ui.evaluate(`[...document.querySelectorAll('.rules h3')].find((h) => /键盘快捷键|Keyboard shortcuts/.test(h.textContent)).scrollIntoView({ block: 'start' })`);
  await sleep(200);
  await ui.shot('rules-keyboard');
}
