// ui-check 场景：规则中心和设置里的决策倒计时（CONTEXT.md「决策倒计时」）。Bot 先手：轮到它选行动时打开规则中心，标题行里没有倒计时；
// Bot 声称公爵征税、等真人质疑时再打开，标题行里有倒计时并且在走；设置里同样有。
// 用法：pnpm ui-check scripts/ui-check-panel-clock.mjs [截图目录]；手机布局加 MOBILE=1 W=390 H=844
export const serverEnv = { STARTING_PLAYER_RANDOM: '0' };

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function check(ok, what) {
  if (!ok) throw new Error(`断言失败：${what}`);
  console.log('✔', what);
}

export default async function panelClockScenario(ui) {
  const timer = (panel) => ui.evaluate(`document.querySelector(${JSON.stringify(`${panel} .panel-heading [role="timer"]`)})?.textContent ?? null`);
  const host = ui.bot();
  host.intent({ type: 'createRoom', name: 'Bot' });
  const { roomCode } = await host.next('joined');
  // 第三人不回应，让真人放弃后仍处于同一个问询窗口。
  const other = ui.bot();
  other.intent({ type: 'joinRoom', roomCode, name: 'Other' });
  await other.next('joined');
  await ui.joinAs('Me', roomCode);
  host.intent({ type: 'startGame' });
  await ui.waitFor('.showcase');
  await ui.evaluate(`document.querySelector('.showcase-overlay').click()`);
  await ui.waitFor('.table');

  await ui.click('^(规则|Rules)$', '.header');
  await ui.waitFor('.rules');
  check((await timer('.rules')) === null, '等 Bot 选行动时，规则中心里没有倒计时');
  await ui.click('^(关闭|Close)', '.rules');

  host.intent({ type: 'chooseAction', action: 'tax' });
  await ui.waitFor('.controls #challenge-heading [role="timer"]');
  await ui.click('^(规则|Rules)$', '.header');
  await ui.waitFor('.rules .panel-heading [role="timer"]');
  const first = await timer('.rules');
  check(/^\d+s$/.test(first), `等自己质疑时，规则中心的标题行里有倒计时（${first}）`);
  await sleep(600); // 面板的入场动画
  await ui.shot('panel-clock-rules');
  await sleep(1500);
  check(parseInt(await timer('.rules'), 10) < parseInt(first, 10), '倒计时在走');
  await ui.click('^(关闭|Close)', '.rules');

  await ui.click('^(设置|Settings)$', '.header');
  await ui.waitFor('.settings-panel');
  check(/^\d+s$/.test(await timer('.settings-panel')), '设置的标题行里也有倒计时');
  await sleep(600);
  await ui.shot('panel-clock-settings');
  await ui.click('^(关闭|Close)', '.settings-panel');
  await ui.click('^(不质疑|Do not challenge)$', '.controls');
  await ui.waitFor('.controls .waiting [role="timer"]');
  await ui.click('^(规则|Rules)$', '.header');
  await ui.waitFor('.rules');
  check(host.state.pub.phase === 'awaitingChallenge' && (await timer('.rules')) === null, '自己已放弃，控制区等别人质疑，规则中心不再显示倒计时');
}
