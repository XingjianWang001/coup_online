// ui-check 场景：断线时舞台里的对话框（F4）。showModal 的 <dialog> 在 top layer 里，
// inert 加在它的祖先上点击照样穿透，所以要加在 <dialog> 自己身上。
// 房主（机器人）质疑我的公爵征税声称，对质舞台打开；这时断网，点舞台里的牌：
// 对话框 inert，确认按钮不会亮。语言无关：只按结构选元素，按钮文字用中英正则。
// 用法：pnpm ui-check scripts/ui-check-ux-modal.mjs
export const serverEnv = { STARTING_PLAYER_RANDOM: '0.99', HANDS: JSON.stringify([['captain', 'ambassador'], ['duke', 'assassin']]) };

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function check(ok, what) {
  if (!ok) throw new Error(`断言失败：${what}`);
  console.log('✔', what);
}

export default async function uxModalScenario(ui) {
  const offline = (on) => ui.cdp('Network.emulateNetworkConditions', { offline: on, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
  const bot = ui.bot();
  bot.intent({ type: 'createRoom', name: 'Host' });
  const { roomCode } = await bot.next('joined');
  await ui.cdp('Network.enable');
  await ui.cdp('Page.enable');
  await ui.cdp('Page.addScriptToEvaluateOnNewDocument', { source: "localStorage.setItem('coup.shortcuts','on')" });
  // engine.io 只在主机名不是 localhost 时听浏览器的 offline 事件
  await ui.goto(`${ui.url.replace('localhost', '127.0.0.1')}/?room=${roomCode}`);
  await ui.waitFor('input');
  await ui.type('input', 'Me');
  await ui.click('Join room|加入房间');
  await ui.waitFor('.roomcode');
  bot.intent({ type: 'startGame' });
  await ui.waitFor('.showcase');
  await ui.evaluate(`document.querySelector('.showcase-overlay').click()`);
  await ui.waitFor('button[aria-keyshortcuts="T"]');
  await sleep(950);

  // 先让网络断开期间的快捷键不生效（控制区 inert）
  await offline(true);
  await sleep(400);
  await ui.key('s');
  await sleep(400);
  check(await ui.evaluate(`!!document.querySelector('button[aria-keyshortcuts=T]')`), '断线时快捷键不生效');
  await offline(false);
  await ui.waitFor('.controls-body:not([inert]) button[aria-keyshortcuts="T"]', 15000);
  await sleep(750);

  // 快捷键 T 发动征税（我手里有公爵）：机器人质疑它，对质舞台为我打开
  await ui.key('t');
  await sleep(600);
  bot.intent({ type: 'challenge' });
  await ui.waitFor('dialog button.stage-slot');
  await sleep(600);

  await offline(true);
  await sleep(800);
  await ui.shot('ux-modal-offline');
  check(await ui.evaluate(`document.querySelector('dialog.stage-overlay').inert`), '断线时对质舞台的 <dialog> 自己是 inert');
  const point = await ui.evaluate(`(() => { const r = document.querySelector('dialog button.stage-slot').getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
  for (const type of ['mousePressed', 'mouseReleased']) await ui.cdp('Input.dispatchMouseEvent', { type, ...point, button: 'left', clickCount: 1 });
  await sleep(300);
  check(!(await ui.evaluate(`!!document.querySelector('dialog.stage-overlay button.primary:enabled')`)), '断线时点舞台里的牌不会点亮确认按钮');
}
