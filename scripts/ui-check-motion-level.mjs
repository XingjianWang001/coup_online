// ui-check 场景：动效档位。设置里有「动效」三档；没选过时跟系统（REDUCED=1 时是关闭），选过听玩家的，刷新后还在，
// 而且在第一次渲染前就挂上（入口开场按选的档播）。截下设置面板。
// 用法：pnpm ui-check scripts/ui-check-motion-level.mjs [截图目录]；系统减少动态加 REDUCED=1，手机加 MOBILE=1 W=390 H=844
export default async function motionLevelScenario(ui) {
  const REDUCED = !!process.env.REDUCED;
  const assert = (ok, message) => { if (!ok) throw new Error(message); };
  const level = () => ui.evaluate('document.documentElement.dataset.motion');
  const openSettings = async () => {
    await ui.waitFor('.header');
    await ui.click('^(设置|Settings)$', '.entry-form');
    await ui.waitFor('.settings-panel');
    await ui.evaluate('document.getAnimations().forEach((a) => a.finish())');
  };
  const checked = () => ui.evaluate(`document.querySelector('input[name="motionLevel"]:checked')?.value`);

  await ui.goto('/');
  await ui.evaluate(`localStorage.removeItem('coup.motion')`);
  await ui.goto('/');
  await openSettings();
  const system = REDUCED ? 'off' : 'full';
  assert((await level()) === system, `没选过时应跟系统：${system}，实际 ${await level()}`);
  assert((await checked()) === system, `设置里选中的应是 ${system}，实际 ${await checked()}`);
  await ui.shot('settings');

  // 选一个和系统不同的档：刷新后还在，开场前就挂上
  const pick = REDUCED ? 'full' : 'off';
  await ui.evaluate(`document.querySelector('input[name="motionLevel"][value="${pick}"]').click()`);
  assert((await level()) === pick, `选了 ${pick} 没有马上生效`);
  await ui.goto('/');
  await ui.waitFor('.entry-hand');
  const atStart = await ui.evaluate(`(() => { const h = document.querySelector('.entry-hand'); return { motion: document.documentElement.dataset.motion, hand: h && getComputedStyle(h).animationName }; })()`);
  assert(atStart.motion === pick, `刷新后应保持 ${pick}，实际 ${atStart.motion}`);
  // 关闭档：摊牌只淡入；完整档：摊牌动画
  assert(pick === 'off' ? atStart.hand.includes('fade-in') : !atStart.hand.includes('fade-in'), `入口开场没按 ${pick} 播：${atStart.hand}`);
  await openSettings();
  assert((await checked()) === pick, '设置里没有选中刚才的档');
  await ui.shot(`settings-${pick}`);
  await ui.evaluate(`localStorage.removeItem('coup.motion')`);
}
