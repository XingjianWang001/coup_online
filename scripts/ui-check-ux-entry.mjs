// ui-check 场景：入口里房间码填错的处理。
// 1) 手机 375x667、页面滚到底时填错房间码：错误就地显示在房间码下面（读屏能念、在视口内），不再弹顶部提示条，改正房间码后消失，改对后能进房；
// 2) 加入链接带来的房间码无效：房间码变成可改的六格，昵称原样保留，不用退回菜单；改对后能进房；
// 3) 对照：有效的加入链接照常直接进房。
// 用法：pnpm ui-check scripts/ui-check-ux-entry.mjs [截图目录]；中英文各跑一次：LOCALE=zh-CN / LOCALE=en
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function check(ok, what) {
  if (!ok) throw new Error(`断言失败：${what}`);
  console.log('✔', what);
}

const CODE = '.code-cells input';
const NAME = '.entry-form > label:first-of-type input';
const ERROR = '#room-code-error';
const JOIN = '^(Join room|加入房间)$';
const TOAST = '.error-region .transient-message';

export default async function uxEntryScenario(ui) {
  await ui.cdp('Emulation.setDeviceMetricsOverride', { width: 375, height: 667, deviceScaleFactor: 2, mobile: true });
  await ui.cdp('Emulation.setTouchEmulationEnabled', { enabled: true });
  // 界面语言经界面自己的持久化键切换（ui-check 的 LOCALE 环境变量只能定一种），中英文各跑一遍
  await ui.cdp('Page.enable');
  for (const locale of ['zh-CN', 'en']) {
    const { identifier } = await ui.cdp('Page.addScriptToEvaluateOnNewDocument', { source: `localStorage.setItem('coup.locale', ${JSON.stringify(locale)})` });
    console.log(`— ${locale}`);
    await pass(ui, true);
    // 上一遍留在房间里的身份和房间码不能带进下一遍
    await ui.evaluate(`localStorage.clear()`);
    await ui.cdp('Page.removeScriptToEvaluateOnNewDocument', { identifier });
  }
  // 桌面视口：同样的错误就地提示
  await ui.cdp('Emulation.setDeviceMetricsOverride', { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false });
  console.log('— desktop');
  await pass(ui, false);
}

// online=false：只验错误提示。服务器每分钟只让同一地址建 5 个房间，进房的几步只在手机那两遍里做
async function pass(ui, online) {
  const has = (selector) => ui.evaluate(`!!document.querySelector(${JSON.stringify(selector)})`);
  const inViewport = (selector) => ui.evaluate(`(() => {
    const r = document.querySelector(${JSON.stringify(selector)})?.getBoundingClientRect();
    return !!r && r.height > 0 && r.top >= 0 && r.bottom <= innerHeight;
  })()`);
  const waitGone = async (selector) => {
    for (let i = 0; i < 30 && (await has(selector)); i++) await sleep(100);
  };
  const joinedAs = async (host, name) => {
    await ui.waitFor('.roomcode');
    check(await ui.evaluate(`document.body.textContent.includes(${JSON.stringify(name)})`), `进了房间，座位上是昵称 ${name}`);
    host.socket.close();
  };

  // ① 普通入口：滚到底后填错房间码
  const host = online ? ui.bot() : null;
  host?.intent({ type: 'createRoom', name: 'Bot' });
  const roomCode = online ? (await host.next('joined')).roomCode : null;
  await ui.goto('/');
  await ui.waitFor('.entry-form');
  await ui.click('^(多人|Multiplayer)$', '.entry-form');
  await ui.waitFor(CODE);
  await ui.type(NAME, 'Me');
  await ui.type(CODE, 'ZZZZZZ');
  await ui.evaluate(`window.scrollTo(0, document.documentElement.scrollHeight)`);
  await ui.click(JOIN, '.entry-form');
  await ui.waitFor(ERROR);
  await sleep(400);
  check(/找不到|not found/i.test(await ui.evaluate(`document.querySelector(${JSON.stringify(ERROR)}).textContent`)), '房间码下面就地显示「找不到房间」');
  check(await inViewport(ERROR), '手机滚到底时这条错误仍在视口内');
  check(await ui.evaluate(`document.querySelector(${JSON.stringify(ERROR)}).getAttribute('role') === 'alert'`), '错误是 role=alert，读屏会念');
  check(await ui.evaluate(`(() => { const i = document.querySelector(${JSON.stringify(CODE)}); return i.getAttribute('aria-invalid') === 'true' && i.getAttribute('aria-describedby') === 'room-code-error'; })()`), '房间码输入框标了 aria-invalid，并指向这条错误');
  check(!(await has(TOAST)), '没有再弹顶部提示条（不重复）');
  await ui.shot('wrong-code-inline');
  await ui.type(CODE, 'ZZZZZ');
  await waitGone(ERROR);
  check(!(await has(ERROR)), '改动房间码后错误消失');
  check(await ui.evaluate(`!document.querySelector(${JSON.stringify(CODE)}).hasAttribute('aria-invalid')`), '错误消失后 aria-invalid 也去掉');
  // 改回同一个错码：错误已被改动清掉，不能因为码与上次相同又冒出来
  await ui.type(CODE, 'ZZZZZZ');
  await sleep(300);
  check(!(await has(ERROR)), '改动后重新输回同一个错码，错误不会自己回来');
  if (online) {
    await ui.type(CODE, roomCode);
    await ui.click(JOIN, '.entry-form');
    await joinedAs(host, 'Me');
  }

  // ② 加入链接里的房间码无效：改成可编辑，昵称保留
  const host2 = online ? ui.bot() : null;
  host2?.intent({ type: 'createRoom', name: 'Bot' });
  const room2 = online ? (await host2.next('joined')).roomCode : null;
  await ui.goto('/?room=ZZZZZZ');
  await ui.waitFor('.entry-invite');
  check(!(await has(CODE)), '加入链接进来时房间码只读，没有输入框');
  await ui.type('input', 'Me');
  await ui.click(JOIN, '.entry-form');
  await ui.waitFor(ERROR);
  await sleep(400);
  check(!(await has(TOAST)), '无效邀请：没有顶部提示条');
  check(await has(CODE), '无效邀请：房间码变成可编辑的六格');
  check(await ui.evaluate(`document.querySelector(${JSON.stringify(NAME)}).value === 'Me'`), '无效邀请：昵称原样保留');
  check(!(await ui.evaluate(`[...document.querySelectorAll('.entry-form button')].some((b) => /^(单人|Solo)/.test(b.textContent.trim()))`)), '没有退回菜单');
  check(await inViewport(ERROR), '无效邀请：错误在视口内');
  await ui.shot('invalid-invite-retry');
  if (!online) return;
  await ui.type(CODE, room2);
  await ui.click(JOIN, '.entry-form');
  await joinedAs(host2, 'Me');

  // ③ 对照：有效的加入链接照常进房
  // 服务器每分钟只让同一地址建 5 个房间，所以复用 ② 的房间，换个昵称、清掉上一位玩家的身份
  const host3 = ui.bot();
  host3.intent({ type: 'joinRoom', roomCode: room2, name: 'Bot2' });
  await host3.next('joined');
  await ui.evaluate(`localStorage.clear()`);
  await ui.joinAs('Me2', room2);
  await joinedAs(host3, 'Me2');
}
