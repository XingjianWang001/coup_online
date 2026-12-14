// ui-check 场景：键盘快捷键。机器人 Bot 建房，真人 Me（页面）加入，Me 先手。全程 Me 只按键，不点按钮。
// 大厅里先看设置：「键盘」一栏的「快捷键」默认不勾；旁边的问号打开规则中心并滚到快捷键一节。
// 开局后 Me 按 I 没反应、气泡里没有键帽；回设置打开快捷键，接着：
// Me：S 选偷窃、Esc 取消、再 S、1 偷 Bot；Bot 放过。Bot 诈称公爵征税，Me 按 C 质疑，Bot 翻出队长，质疑成功。
// Me 收入（I）；Bot 偷 Me，Me 按 P 不质疑，再按 A 用大使阻挡。
// 断言：每一步 Bot 都收到了对应的事件。截图：设置的键盘一栏、从设置打开的规则中心、悬浮在征税上的气泡（带键帽 T），规则中心的「键盘快捷键」一节。
// 在 origin/dev 上跑（没有快捷键）只截设置那张，作对照。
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

  // on 为 null 时只读不改
  const settingsShortcuts = (on = null) => ui.evaluate(`(() => {
    const box = [...document.querySelectorAll('.settings-panel input[type=checkbox]')].find((i) => /^(快捷键|Shortcuts)$/.test(i.labels[0].textContent.trim()));
    if (box && ${on} !== null && box.checked !== ${on}) box.click();
    return box ? box.checked : null;
  })()`);
  const openSettings = async () => {
    await ui.click('^(Settings|设置)$', 'header');
    await ui.waitFor('.settings-panel');
    await ui.evaluate(`document.getAnimations().forEach((a) => a.finish())`);
  };
  const closeRules = () => ui.evaluate(`document.querySelector('.rules-heading-actions button').click()`);
  const closeSettings = () => ui.evaluate(`document.querySelector('.settings-panel .panel-heading button').click()`);

  bot.intent({ type: 'createRoom', name: 'Bot' });
  const { roomCode } = await bot.next('joined');
  await ui.joinAs('Me', roomCode);

  // 设置：快捷键默认关，问号直达规则中心的快捷键一节
  await openSettings();
  await ui.evaluate(`(() => { const p = document.querySelector('.settings-body'); p.scrollTop = p.scrollHeight; })()`);
  await ui.shot('settings-keyboard');
  const initially = await settingsShortcuts();
  if (initially === null) return console.log('设置里没有快捷键（dev），只截设置那张');
  assert(initially === false, '快捷键应默认关');
  // 问号紧跟「快捷键」、落在这一行里，开关和别的开关在行尾对齐
  const fit = await ui.evaluate(`(() => {
    const row = document.querySelector('.shortcut-option').getBoundingClientRect();
    const name = document.querySelector('.shortcut-option label').getBoundingClientRect();
    const help = document.querySelector('.shortcut-option button').getBoundingClientRect();
    const right = (el) => el.getBoundingClientRect().right;
    const [other] = [...document.querySelectorAll('.settings-switch')];
    return { gap: help.left - name.right, aligned: Math.abs(right(document.querySelector('.shortcut-option .settings-switch')) - right(other)), inside: help.top >= row.top && help.bottom <= row.bottom };
  })()`);
  assert(fit.gap >= 0 && fit.gap < 16 && fit.aligned < 1 && fit.inside, `问号应紧跟名字、开关和别的开关对齐：${JSON.stringify(fit)}`);
  // 焦点顺序和画面一致：问号在前，按 Tab 走到开关；先截问号的焦点框
  await ui.evaluate(`document.querySelector('.shortcut-option button').focus()`);
  await ui.shot('settings-help-focus');
  for (const type of ['rawKeyDown', 'keyUp']) await ui.cdp('Input.dispatchKeyEvent', { type, key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 });
  assert(await ui.evaluate(`document.activeElement === document.querySelector('.shortcut-option input')`), 'Tab 应从问号走到开关');
  await ui.evaluate(`document.querySelector('.shortcut-option button').click()`);
  await ui.waitFor('.rules');
  await sleep(500);
  const inView = await ui.evaluate(`(() => { const body = document.querySelector('.rules-body').getBoundingClientRect(); const h = document.querySelector('#rule-keyboard').getBoundingClientRect(); return h.top >= body.top - 1 && h.bottom <= body.bottom; })()`);
  assert(inView, '从设置打开的规则中心应滚到快捷键一节');
  await ui.shot('settings-to-rules');
  await closeRules();
  await until('规则中心关上', async () => !(await ui.evaluate(`!!document.querySelector('.rules')`)));
  await closeSettings();

  bot.intent({ type: 'startGame' });
  await ui.waitFor('.showcase');
  await ui.evaluate(`document.querySelector('.showcase-overlay').click()`);
  const me = () => bot.state.pub?.players.find((p) => p.name === 'Me');
  await until('Me 的回合', () => bot.state.pub?.phase === 'choosingAction' && bot.state.pub.currentPlayerId === me()?.id);
  await ui.waitFor('.controls .actions');
  await ui.evaluate(`document.getAnimations().forEach((a) => a.finish())`);

  // 悬浮在征税上看气泡
  const hoverTax = async () => {
    const box = await ui.evaluate(`(() => { const r = [...document.querySelectorAll('.actions button')].find((b) => /^(Tax|征税)$/.test(b.textContent.trim())).getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
    await ui.cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: box.x, y: box.y });
    await sleep(300);
    const key = await ui.evaluate(`document.querySelector('.action-tip-anchor:hover .action-tip-key')?.textContent ?? null`);
    await ui.cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 1, y: 1 });
    return key;
  };

  // 关着：按 I 没反应，气泡里没有键帽
  assert((await hoverTax()) === null, '快捷键关着时气泡里不该有键帽');
  await press('i');
  await sleep(1_200);
  assert(!seen.some((e) => e.type === 'actionChosen'), '快捷键关着时按 I 不该收入');
  await openSettings();
  assert((await settingsShortcuts(true)) === true, '快捷键应能打开');
  await closeSettings();
  await until('设置关上', async () => !(await ui.evaluate(`!!document.querySelector('dialog[open]')`)));

  const box = await ui.evaluate(`(() => { const r = [...document.querySelectorAll('.actions button')].find((b) => /^(Tax|征税)$/.test(b.textContent.trim())).getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
  await ui.cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: box.x, y: box.y });
  await sleep(300);
  await ui.shot('tax-tip');
  assert((await hoverTax()) === 'T', '征税的键应是 T');

  await press('s');
  await ui.waitFor('#target-heading');
  await sleep(250);
  assert(await ui.evaluate(`document.activeElement.matches(':focus-visible') && !!document.querySelector('[data-seat="${bot.state.playerId}"] .seat-aim.active')`), '键盘选目标时首个座位应保持瞄准');
  await press('Escape');
  await until('回到行动', async () => !(await ui.evaluate(`!!document.querySelector('#target-heading')`)));
  assert(await ui.evaluate(`/^(Steal|偷窃)$/.test(document.activeElement.textContent.trim())`), 'Esc 取消后焦点应回到偷窃');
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
  await ui.waitFor('.stage-overlay[data-revealing]');
  const space = (type) => ui.cdp('Input.dispatchKeyEvent', { type, key: ' ', code: 'Space', windowsVirtualKeyCode: 32 });
  const rateIs = (rate) => ui.evaluate(`document.getAnimations().some(a => a.id === 'showdown-reveal' && a.playState === 'running' && a.playbackRate === ${rate})`);
  await space('rawKeyDown');
  await until('空格快进', () => rateIs(3));
  await space('keyUp');
  await until('松开恢复原速', () => rateIs(1));
  await space('rawKeyDown');
  await until('再次快进', () => rateIs(3));
  await ui.evaluate("window.dispatchEvent(new Event('blur'))");
  await until('切出窗口恢复原速', () => rateIs(1));
  await space('keyUp');
  await until('揭晓结束', async () => !(await ui.evaluate("!!document.querySelector('.stage-overlay')")));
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
