// ui-check 场景：房内断线（F4 F8）。房主在大厅里和一位玩家同桌，立刻断网：
// 需要服务器接收的操作（开局、加电脑、移出、公开度、表态、行动、对话框里的选择、快捷键）当场停用，
// 「正在重连」提示当场出现（文案不带省略号）；规则、设置、离开房间照常可用；
// 网络恢复、服务器重新给出房间状态后，才解除停用，开局可以继续。
// 用法：pnpm ui-check scripts/ui-check-ux-offline.mjs [截图目录]；英文加 LOCALE=en，手机布局加 MOBILE=1 W=390 H=844
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function check(ok, what) {
  if (!ok) throw new Error(`断言失败：${what}`);
  console.log('✔', what);
}

const NOTICE = '.offline-notice:not(.exiting) .transient-message';

// 一次跑完桌面中文和手机英文（视口、语言由场景自己切，不靠环境变量）
const VARIANTS = [
  { tag: 'desktop-zh', locale: 'zh-CN', width: 1280, height: 800, mobile: false },
  { tag: 'mobile-en', locale: 'en', width: 390, height: 844, mobile: true },
];

export default async function uxOfflineScenario(ui) {
  for (const v of VARIANTS) {
    console.log(`— ${v.tag}`);
    await ui.cdp('Emulation.setDeviceMetricsOverride', { width: v.width, height: v.height, deviceScaleFactor: v.mobile ? 2 : 1, mobile: v.mobile });
    await ui.cdp('Emulation.setTouchEmulationEnabled', { enabled: v.mobile });
    await ui.goto(ui.url.replace('//localhost', '//127.0.0.1')); // 语言键写在跑场景用的同一个源上
    await ui.waitFor('body');
    await ui.evaluate(`localStorage.clear()`); // 上一轮的座位不带到这一轮
    await ui.evaluate(`localStorage.setItem('coup.locale', ${JSON.stringify(v.locale)})`);
    await flow(ui, v.tag);
  }
}

async function flow(ui, tag) {
  const offline = (on) => ui.cdp('Network.emulateNetworkConditions', { offline: on, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
  const gone = async (selector) => { for (let i = 0; i < 100 && (await ui.evaluate(`!!document.querySelector(${JSON.stringify(selector)})`)); i++) await sleep(100); };
  await ui.cdp('Network.enable');

  // 房主是页面里的真人；engine.io 只在主机名不是 localhost 时听浏览器的 offline 事件
  await ui.goto(ui.url.replace('//localhost', '//127.0.0.1'));
  await ui.waitFor('.entry-stage button');
  await ui.click('^多人|^Multiplayer');
  await ui.waitFor('input');
  await ui.type('input', 'Me');
  await ui.click('Create room|创建房间');
  await ui.waitFor('.roomcode');
  // 第二位玩家是电脑：房主断线时没有别的在线真人，开局权留在原房主手里
  await ui.waitFor('.roster-head button.icon-button:not(:disabled)');
  await sleep(500);
  await ui.evaluate(`document.querySelector('.roster-head button.icon-button').click()`);
  await ui.waitFor('.start-game:not(:disabled)');
  await sleep(500);

  await offline(true);
  await sleep(300); // 远短于旧的 2 秒延迟
  const noticeText = await ui.evaluate(`document.querySelector(${JSON.stringify(NOTICE)})?.textContent ?? null`);
  check(noticeText !== null, '断线当场出现重连提示');
  check(!/…|\.\.\./.test(noticeText), `重连提示不带省略号（${noticeText}）`);
  check(await ui.evaluate(`document.querySelector('.start-game').disabled`), '断线当场「开始游戏」停用');
  check(await ui.evaluate(`[...document.querySelectorAll('.roster-head button, .roster-controls button')].every((b) => b.disabled)`), '加电脑、公开度、移出玩家同样停用');
  check(await ui.evaluate(`!document.querySelector('.header-actions').textContent.includes('undefined') && [...document.querySelectorAll('.header-actions button')].every((b) => !b.disabled)`), '规则、设置、离开房间不受影响');
  await ui.shot(`ux-offline-${tag}-lobby`);

  await offline(false);
  await gone('.offline-notice');
  check(await ui.evaluate(`!document.querySelector('.start-game').disabled`), '房间状态恢复后「开始游戏」重新可用');
  await ui.click('Start game|开始游戏');
  await ui.waitFor('.showcase');
  await ui.evaluate(`document.querySelector('.showcase-overlay').click()`);
  await ui.waitFor('.table');
  for (let i = 0; i < 80 && (await ui.evaluate(`!!document.querySelector('.board > .notice-region')`)); i++) await sleep(100);
  await sleep(700); // 控制区入场后的短暂 inert

  // 牌局中再断一次：控制区停用，开着的表态面板当场收起、按钮停用
  await ui.evaluate(`document.querySelector('.reaction-toggle').click()`);
  await ui.waitFor('.reaction-tray[open]');
  await offline(true);
  await sleep(300);
  check(await ui.evaluate(`!!document.querySelector(${JSON.stringify(NOTICE)})`), '牌局中断线当场出现重连提示');
  check(await ui.evaluate(`document.querySelector('.controls-body').inert`), '牌局中控制区停用');
  check(await ui.evaluate(`!document.querySelector('.reaction-tray[open]') && document.querySelector('.reaction-toggle')?.disabled === true`), '表态面板收起，表态按钮停用');
  await ui.shot(`ux-offline-${tag}-game`);
  await offline(false);
  await gone('.offline-notice');
  for (let i = 0; i < 30 && (await ui.evaluate(`document.querySelector('.controls-body').inert`)); i++) await sleep(100);
  check(await ui.evaluate(`!document.querySelector('.controls-body').inert`), '重新拿到牌局状态后控制区恢复');
}
