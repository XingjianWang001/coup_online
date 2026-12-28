// ui-check 场景：没有原座位时，离线创建再返回会取消请求；有原座位时，恢复期间创建按钮一直禁用。
// 连不上用 CDP 拦截 socket.io 的请求（页面本身照常加载，和断网刷新时服务器没回应一样）。
// 用法：pnpm ui-check scripts/ui-check-ux-rejoin.mjs [截图目录]；手机布局加 MOBILE=1 W=390 H=844；英文加 LOCALE=en
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function check(ok, what) {
  if (!ok) throw new Error(`断言失败：${what}`);
  console.log('✔', what);
}

export default async function uxRejoinScenario(ui) {
  await ui.cdp('Network.enable');
  const block = (on) => ui.cdp('Network.setBlockedURLs', { urls: on ? ['*socket.io*'] : [] });
  const text = (selector) => ui.evaluate(`document.querySelector(${JSON.stringify(selector)})?.textContent ?? ''`);

  await block(true);
  await ui.goto();
  await ui.waitFor('.offline-notice .transient-message');
  await ui.click('^(多人|Multiplayer)$', '.entry-form');
  await ui.waitFor('input');
  await ui.type('input', 'Me');
  // 多人页的主按钮是「加入」（#223），「创建房间」是分隔线后的第一个按钮
  await ui.waitFor('.entry-form .divider + button:enabled');
  await ui.click('^(创建房间|Create room)$', '.entry-form');
  await ui.waitFor('.entry-form .divider + button:disabled');
  await ui.click('^(返回|Back)$', '.entry-form');
  await ui.waitFor('.entry-links');
  await block(false);
  await ui.waitFor('body:not(:has(.offline-notice:not(.exiting))) .entry-links', 20_000);
  check(!(await text('.roomcode')), '没有原座位，离线创建后返回，重连仍在入口');

  const host = ui.bot();
  host.intent({ type: 'createRoom', name: 'Bot' });
  const { roomCode } = await host.next('joined');
  await ui.joinAs('Me', roomCode);
  check((await text('.roomcode')).includes(roomCode), '玩家在原房间里');

  await block(true);
  await ui.cdp('Page.reload');
  await ui.waitFor('.entry-form');
  await sleep(1500); // 入口的点灯动画
  await ui.click('^(多人|Multiplayer)$', '.entry-form');
  await ui.waitFor('input');
  await ui.type('input', 'Me');
  check(await ui.evaluate(`[...document.querySelectorAll('.entry-form button')].some(b => /^(创建房间|Create room)$/.test(b.textContent.trim()) && b.disabled)`), '有原座位，恢复前不能创建房间');
  await ui.click('^(返回|Back)$', '.entry-form');
  await ui.waitFor('.entry-form');
  await ui.shot('rejoin-offline-entry');

  await block(false);
  await ui.waitFor('.roomcode', 20_000);
  await sleep(1500); // 过期的创建若被补发，新房间和错误提示这时已经到了
  check((await text('.roomcode')).includes(roomCode), '重新连上后回到原房间，没有多出新房间');
  check(!(await text('.error-region')).trim(), '重新连上后没有「无效请求」之类的错误提示');
  await ui.shot('rejoin-restored');
}
