// ui-check 场景：震动提醒。页面开触屏模拟，navigator.vibrate 换成记录器（headless Chrome 没有马达）。
// 机器人 Bot 建房、先手，真人 Me（页面）加入。Bot 偷窃 Me，Me 不质疑、不阻挡；轮到 Me 征税（真有公爵），Bot 质疑，Me 翻出公爵。
// 断言：设置的「提醒」里有「震动」且默认勾上；依次各轻震一下：被指定为偷窃目标、轮到自己、征税被质疑要翻牌，
// 放弃质疑、放弃阻挡时不再震。截图：设置面板里的提醒一栏。
// 在 origin/dev 上跑（没有这一项）只截设置那张，作对照。
// 用法：pnpm ui-check scripts/ui-check-vibrate.mjs [截图目录]；英文加 LOCALE=en
export const serverEnv = {
  STARTING_PLAYER_RANDOM: '0',
  HANDS: JSON.stringify([['captain', 'ambassador'], ['duke', 'contessa']]),
};

export default async function vibrateScenario(ui) {
  const assert = (ok, message) => { if (!ok) throw new Error(message); };
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const until = async (what, ok) => {
    for (let i = 0; i < 100; i += 1) {
      if (await ok()) return;
      await sleep(100);
    }
    throw new Error(`超时：${what}`);
  };
  const clickIf = (pattern) => ui.evaluate(`(() => { const b = [...document.querySelectorAll('.controls-body button:not(:disabled)')].find((b) => /${pattern}/.test(b.textContent.trim())); b?.click(); return !!b; })()`);

  await ui.cdp('Emulation.setTouchEmulationEnabled', { enabled: true });
  await ui.cdp('Page.enable'); // 不开 Page 域，下面登记的脚本不会在新文档里执行
  await ui.cdp('Page.addScriptToEvaluateOnNewDocument', {
    source: `Object.defineProperty(Navigator.prototype, 'vibrate', { configurable: true, value(pattern) { (window.__buzz ||= []).push(JSON.stringify(pattern)); return true; } });`,
  });

  const bot = ui.bot();
  bot.intent({ type: 'createRoom', name: 'Bot' });
  const { roomCode } = await bot.next('joined');
  await ui.joinAs('Me', roomCode);

  await ui.click('^(Settings|设置)$', 'header');
  await ui.waitFor('.settings-panel');
  await ui.evaluate(`document.getAnimations().forEach((a) => a.finish())`);
  await ui.evaluate(`document.querySelector('.settings-panel fieldset:last-of-type').scrollIntoView({ block: 'end' })`);
  await ui.shot('settings');
  const option = await ui.evaluate(`[...document.querySelectorAll('.settings-panel input[type=checkbox]')].map((i) => [i.closest('fieldset').querySelector('legend').textContent, i.closest('label').textContent, i.checked])`);
  const vibrate = option.find(([, label]) => /^(震动|Vibration)$/.test(label));
  if (!vibrate) return console.log('设置里没有震动（dev），只截设置那张');
  assert(/^(提醒|Alerts)$/.test(vibrate[0]) && vibrate[2], `震动应在「提醒」里、默认勾上：${JSON.stringify(option)}`);
  await ui.evaluate(`document.querySelector('.settings-overlay').click()`);

  bot.intent({ type: 'startGame' });
  await ui.waitFor('.showcase');
  await ui.evaluate(`document.querySelector('.showcase-overlay').click()`);
  const me = () => bot.state.pub?.players.find((p) => p.name === 'Me');
  await until('Bot 的回合', () => bot.state.pub?.phase === 'choosingAction');
  bot.intent({ type: 'chooseAction', action: 'steal', targetId: me().id });
  await until('不质疑', () => clickIf('^(Do not challenge|不质疑)$'));
  await until('不阻挡', () => clickIf('^(Do not block|不阻挡)$'));
  await until('Me 的回合', () => bot.state.pub?.currentPlayerId === me().id);
  await ui.evaluate(`document.getAnimations().forEach((a) => a.finish())`);
  await until('征税', () => clickIf('^(Tax|征税)$'));
  await until('问询窗口', () => bot.state.pub?.phase === 'awaitingChallenge');
  bot.intent({ type: 'challenge' });
  await until('对质', () => bot.state.pub?.phase === 'showdown');
  await until('翻出公爵', () => ui.evaluate(`(() => {
    const slot = [...document.querySelectorAll('.stage-overlay button.stage-slot')].find((b) => /公爵|Duke/.test(b.textContent));
    if (!slot) return false;
    slot.click();
    setTimeout(() => document.querySelector('.stage-overlay button.primary')?.click(), 50);
    return true;
  })()`));
  await until('Bot 选失去哪张', () => bot.state.pub?.phase === 'choosingLoss');

  const buzz = await ui.evaluate(`window.__buzz ?? []`);
  assert(JSON.stringify(buzz) === JSON.stringify(['30', '30', '30']), `震动序列不对：${JSON.stringify(buzz)}`);
  console.log('震动：', buzz.join(' '));
}
