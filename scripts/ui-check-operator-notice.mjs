// ui-check 场景：运营者通知（CONTEXT.md、ADR 0021）。入口页收到发给全体的一条；进房开局后，发牌展示这个模态舞台开着时
// 收到发给这个房间的一条，盖在舞台上面；点 ✕ 收起。最后打开控制台，从页面上把通知发给这个房间。
// 用法：pnpm ui-check scripts/ui-check-operator-notice.mjs [截图目录]；手机布局加 MOBILE=1 W=390 H=844
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function check(ok, what) {
  if (!ok) throw new Error(`断言失败：${what}`);
  console.log('✔', what);
}

const NOTICE = '.operator-notice:not(.exiting) .transient-message';

export default async (ui) => {
  // 场景跑在 Node 里，Origin 要自己带上，和控制台页面 fetch 时浏览器带的一样
  const post = async (body) => {
    const res = await fetch(new URL('/api/notice', ui.consoleUrl), {
      method: 'POST',
      headers: { Origin: new URL(ui.consoleUrl).origin, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    check(res.ok, `POST /api/notice ${JSON.stringify(body)} 成功`);
    return res.json();
  };
  const settle = () => ui.evaluate(`document.getAnimations().forEach((a) => a.finish())`);
  const noticeText = () => ui.evaluate(`document.querySelector(${JSON.stringify(NOTICE)})?.textContent ?? null`);

  await ui.goto('/');
  await ui.waitFor('.entry-stage');
  await sleep(1000); // 等连上：通知不保存，发出时没连着的看不到
  const update = '服务器 5 分钟后更新，请尽快结束对局 / Server update in 5 minutes, please finish your game';
  await post({ text: update });
  await ui.waitFor(NOTICE);
  await settle();
  check((await noticeText()).includes(update), '入口页显示发给全体的通知');
  await ui.shot('entry');

  const host = ui.bot();
  const joined = host.next('joined');
  host.intent({ type: 'createRoom', name: 'Bot' });
  const { roomCode } = await joined;
  const seated = (async () => { while ((await host.next('lobby')).players.length < 2); })();
  await ui.joinAs('Me', roomCode);
  await seated;
  const started = host.next('publicState');
  host.intent({ type: 'startGame' });
  await started;
  await ui.waitFor('.showcase');
  await settle();

  const toRoom = await post({ text: '这一桌请注意：服务器马上重启', room: roomCode });
  check(toRoom.sent === 2, '发给房间：真人和机器人两条连接');
  await ui.waitFor(NOTICE);
  await sleep(300);
  await settle();
  check((await noticeText()).includes('这一桌请注意'), '发牌展示开着时，房间通知照样显示');
  await ui.shot('over-showcase');

  await ui.evaluate(`document.querySelector('.operator-notice button').click()`);
  await sleep(800);
  check(!(await ui.evaluate(`!!document.querySelector('.operator-notice .transient-message')`)), '点 ✕ 收起');
  await ui.shot('closed');

  await ui.goto(ui.consoleUrl);
  await ui.waitFor('[data-notice-room]');
  await ui.evaluate(`(() => {
    document.getElementById('notice-text').value = '控制台页面发的';
    document.querySelector('details.room').open = true;
    document.querySelector('[data-notice-room]').click();
  })()`);
  await sleep(800);
  check((await ui.evaluate(`document.getElementById('notice-status').textContent`)).startsWith(`已发给房间 ${roomCode} 的`), '控制台页面能发通知（浏览器带的 Origin 通过检查）');
  await ui.shot('console');
};
