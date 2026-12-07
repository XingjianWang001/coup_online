// ui-check 场景：教程里断线时按下的「继续」被 send 丢弃（#137 定的），连接恢复后「继续」要能再按，教程不卡住。
// 用 CDP 模拟断网：浏览器的 offline 事件让 socket.io 断开，按下的「继续」不发出；恢复后自动重新加入。
// 用法：pnpm ui-check scripts/ui-check-tutorial-offline.mjs [截图目录]
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function check(ok, what) {
  if (!ok) throw new Error(`断言失败：${what}`);
  console.log('✔', what);
}

const CONTINUE = `[...document.querySelectorAll('.lesson button.primary')].find((b) => /^(继续|Continue)$/.test(b.textContent.trim()))`;

export default async function tutorialOfflineScenario(ui) {
  const offline = (on) => ui.cdp('Network.emulateNetworkConditions', { offline: on, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
  await ui.cdp('Network.enable');
  // engine.io 只在主机名不是 localhost 时听浏览器的 offline 事件断开连接
  await ui.goto(ui.url.replace('//localhost', '//127.0.0.1'));
  await ui.waitFor('.entry-form');
  await sleep(1200); // 入口的点灯动画
  await ui.click('^(教程|Tutorial)$', '.entry-form');
  await ui.waitFor('.tutorial-dialog');
  await sleep(600);
  await ui.click('^(开始|Start)$', '.tutorial-dialog');
  await ui.waitFor('.showcase .lesson');
  // 发牌这一步先弹角色速查的规则说明，关掉之后才能按「继续」
  await ui.waitFor('.tutorial-dialog');
  await sleep(600);
  await ui.click('^(知道了|Got it)$', '.tutorial-dialog');
  await sleep(600);
  check(await ui.evaluate(`!!${CONTINUE} && !${CONTINUE}.disabled`), '发牌那一步可以按「继续」');

  const text = () => ui.evaluate(`document.querySelector('.lesson .lesson-text')?.textContent ?? ''`);
  const dealText = await text();
  await offline(true);
  await sleep(300);
  await ui.evaluate(`${CONTINUE}.click()`);
  await sleep(1500);
  check((await text()) === dealText, '断线时按下的「继续」没有发出，仍停在发牌那一步');
  await offline(false);
  await sleep(6000); // socket.io 重连的退避，加上自动重新加入
  await ui.shot('after-reconnect');
  check(await ui.evaluate(`!!${CONTINUE} && !${CONTINUE}.disabled`), '连接恢复后「继续」可以再按');
  await ui.evaluate(`${CONTINUE}.click()`);
  await sleep(1500);
  check((await text()) !== dealText, '再按「继续」后教程走到下一步');
}
