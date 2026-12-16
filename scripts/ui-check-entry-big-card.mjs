// ui-check 场景：入口的大牌（#194）。点一张牌把它抽出来，牌面扫过一道光；再点一下它飞到屏幕中间变成大牌，一直亮着、光停在左上；
// 派发设备方向事件，光跟着走（减少动态时不动）；点一下收回，五张牌回到摊开的样子，哪张都不抽出。
// 截图用 ui.frames 定格飞出去的中间帧。
// 用法：pnpm ui-check scripts/ui-check-entry-big-card.mjs [截图目录]；手机加 MOBILE=1 W=390 H=844，减少动态加 REDUCED=1
export default async function entryBigCardScenario(ui) {
  const REDUCED = !!process.env.REDUCED;
  const assert = (ok, message) => { if (!ok) throw new Error(message); };
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const has = (sel) => ui.evaluate(`!!document.querySelector(${JSON.stringify(sel)})`);
  const light = () => ui.evaluate(`(() => {
    const card = document.querySelector('.entry-spotlight .big-card');
    return { x: Number(card.style.getPropertyValue('--px')), y: Number(card.style.getPropertyValue('--py')), glow: getComputedStyle(card, '::after').getPropertyValue('--glow') };
  })()`);
  const tilt = async (beta, gamma) => {
    await ui.evaluate(`dispatchEvent(new DeviceOrientationEvent('deviceorientation', { beta: ${beta}, gamma: ${gamma}, alpha: 0 }))`);
    await sleep(120); // 一帧之后才写样式
  };
  const slot = `document.querySelectorAll('.entry-slot')[2]`;

  await ui.goto('/');
  await ui.waitFor('.entry-hand');
  await ui.evaluate('document.getAnimations().forEach((a) => a.finish())');

  await ui.evaluate(`${slot}.click()`);
  await sleep(300);
  assert(await has('.entry-slot.picked'), '点一下没有把牌抽出来');
  assert(!(await has('.entry-spotlight')), '点一下就变成了大牌');
  const sheen = await ui.evaluate(`getComputedStyle(${slot}.querySelector('.entry-card'), '::after').animationName`);
  assert(sheen === (REDUCED ? 'none' : 'card-sheen'), `抽出来时牌面该扫过一道光（减少动态时不扫），实际 ${sheen}`);
  await ui.shot('entry-picked');

  // 再点一下：同一段脚本里点击并暂停，飞出去的中间帧才定得住
  await ui.evaluate(`(async () => { ${slot}.click(); await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))); document.getAnimations().forEach((a) => a.pause()); })()`);
  assert(await has('.entry-spotlight'), '再点一下没有变成大牌');
  assert(await ui.evaluate(`getComputedStyle(${slot}).visibility === 'hidden'`), '变成大牌时手里那张没有让出来');
  await ui.frames('entry-big-card-open', REDUCED ? [0, 160] : [0, 120, 460]);
  await sleep(500); // 光渐亮
  const rest = await light();
  assert(rest.glow === '1', `大牌没有亮：--glow 是 ${rest.glow}`);
  assert(rest.x > 0 && rest.x < 0.5 && rest.y > 0 && rest.y < 0.5, `光没停在左上：${JSON.stringify(rest)}`);
  await ui.shot('entry-big-card');

  // 竖着拿、往后仰 40° 时打开；上边抬起 10°、右边沉下 10°：光往上、往左走
  await tilt(40, 0);
  const base = await light();
  assert(Math.abs(base.x - rest.x) < 1e-6 && Math.abs(base.y - rest.y) < 1e-6, `第一次读数就是基准，光不该动：${JSON.stringify(base)}`);
  await tilt(50, 10);
  const moved = await light();
  if (REDUCED) {
    assert(moved.x === rest.x && moved.y === rest.y, `减少动态时光不该跟着设备走：${JSON.stringify(moved)}`);
  } else {
    assert(moved.x < rest.x && moved.y < rest.y, `光没有朝转向自己的边走：${JSON.stringify(moved)}`);
  }
  await sleep(200);
  await ui.shot('entry-big-card-tilted');

  await ui.evaluate(`document.querySelector('.entry-spotlight').click()`);
  for (let i = 0; i < 30 && (await has('.entry-spotlight')); i += 1) await sleep(100);
  assert(!(await has('.entry-spotlight')), '点一下没有收回大牌');
  assert(!(await has('.entry-slot.picked, .entry-slot.shown')), '收回后应回到五张牌摊开、哪张都不抽出');
  await sleep(700); // 落回手里
  await ui.shot('entry-big-card-closed');
}
