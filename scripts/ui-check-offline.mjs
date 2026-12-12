// ui-check 场景：掉线提示（CONTEXT.md）。真人玩家在牌局里断网：约 2 秒后屏幕上沿出现「正在重连…」，
// 打开规则中心它仍盖在上面，网络恢复、自动回到原座位后收起。页面刚打开和连着的时候不弹。
// 用 CDP 模拟断网（同 tutorial-offline）：浏览器的 offline 事件让 socket.io 断开。
// 用法：pnpm ui-check scripts/ui-check-offline.mjs [截图目录]；手机布局加 MOBILE=1 W=390 H=844
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function check(ok, what) {
  if (!ok) throw new Error(`断言失败：${what}`);
  console.log('✔', what);
}

const NOTICE = '.offline-notice:not(.exiting) .transient-message';

export default async function offlineScenario(ui) {
  const offline = (on) => ui.cdp('Network.emulateNetworkConditions', { offline: on, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
  const shown = () => ui.evaluate(`!!document.querySelector(${JSON.stringify(NOTICE)})`);
  await ui.cdp('Network.enable');

  const host = ui.bot();
  host.intent({ type: 'createRoom', name: 'Bot' });
  const { roomCode } = await host.next('joined');
  // engine.io 只在主机名不是 localhost 时听浏览器的 offline 事件断开连接，所以不用 ui.joinAs
  await ui.goto(`${ui.url.replace('//localhost', '//127.0.0.1')}/?room=${roomCode}`);
  await ui.waitFor('input');
  await sleep(3000);
  check(!(await shown()), '页面打开、连上服务器后没有掉线提示');
  await ui.type('input', 'Me');
  await ui.click('Join|加入');
  await ui.waitFor('.roomcode');
  host.intent({ type: 'startGame' });
  await ui.waitFor('.showcase');
  await ui.evaluate(`document.querySelector('.showcase-overlay').click()`);
  await ui.waitFor('.table');
  // 开局的提示条放完再断网，截图里只有掉线提示
  await ui.waitFor('.board > .notice-region');
  for (let i = 0; i < 80 && (await ui.evaluate(`!!document.querySelector('.board > .notice-region')`)); i++) await sleep(100);

  await offline(true);
  await sleep(800);
  check(!(await shown()), '刚断线的一瞬间不弹');
  await ui.waitFor(NOTICE, 5000);
  await sleep(500);
  check(/正在重连|Reconnecting/.test(await ui.evaluate(`document.querySelector(${JSON.stringify(NOTICE)}).textContent`)), '断网约 2 秒后出现掉线提示');
  await ui.shot('offline-table');

  await ui.click('^(规则|Rules)$', '.header');
  await ui.waitFor('.rules');
  await sleep(500);
  check(await ui.evaluate(`document.querySelector('.top-layer').matches(':popover-open')`), '对话框开着时提示的宿主在 top layer 里');
  await ui.shot('offline-rules');
  await ui.click('^(关闭|Close)', '.rules');
  await sleep(300);

  await offline(false);
  // socket.io 重连的退避，加上自动重新加入
  for (let i = 0; i < 100 && (await ui.evaluate(`!!document.querySelector('.offline-notice')`)); i++) await sleep(100);
  check(!(await ui.evaluate(`!!document.querySelector('.offline-notice')`)), '重新连上后掉线提示收起');
  check(await ui.evaluate(`!!document.querySelector('.seat.self')`), '回到了原座位');
  await ui.shot('offline-reconnected');
}
