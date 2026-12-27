// ui-check 场景：控制区吸底时的抽屉。机器人 Bot 建房，真人 Me 加入，Me 先手。
// 吸住时（手机布局一直吸底）：标题行末端有箭头；点控制区上沿收起，只剩标题行；再点展开；在标题行上下滑开合，滑不到门槛弹回原样；
// 收着时照样能出手（等同快捷键按到藏起来的按钮）；Bot 征税，质疑窗口到来时抽屉是展开的；放过后再轮到我（和收起时同一个键），也是展开的。
// 没吸住时（桌面高视口）：不出现箭头，作对照。截图：展开、收起、新决定到来、再轮到我。
// 用法：MOBILE=1 W=390 H=844 pnpm ui-check scripts/ui-check-drawer.mjs [截图目录]；横屏手机 MOBILE=1 W=844 H=390；不加环境变量是桌面对照
export const serverEnv = { STARTING_PLAYER_RANDOM: '0.99' };

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const assert = (ok, message) => { if (!ok) throw new Error(message); };

export default async function drawerScenario(ui) {
  const host = ui.bot();
  host.intent({ type: 'createRoom', name: 'Bot' });
  const { roomCode } = await host.next('joined');
  await ui.joinAs('Me', roomCode);
  host.intent({ type: 'startGame' });
  await ui.waitFor('.showcase-overlay');
  await ui.evaluate("document.querySelector('.showcase-overlay').click()");
  await ui.waitFor('.controls .actions button');
  await sleep(700); // 控制区换内容后的 inert

  const touch = !!process.env.MOBILE;
  const state = () => ui.evaluate(`(() => {
    const controls = document.querySelector('.controls');
    const toggle = controls.querySelector('.drawer-toggle');
    const r = controls.getBoundingClientRect();
    return {
      shown: !!toggle && getComputedStyle(toggle).display !== 'none',
      expanded: toggle?.getAttribute('aria-expanded'),
      buttons: [...controls.querySelectorAll('.controls-body button:not(.drawer-toggle, .reaction-toggle)')].filter((b) => b.getClientRects().length).length,
      canReact: !!controls.querySelector('.reaction-toggle')?.getClientRects().length,
      top: Math.round(r.top), left: Math.round(r.left), height: Math.round(r.height), bottom: Math.round(r.bottom),
      translate: getComputedStyle(controls).translate,
      stuck: controls.hasAttribute('data-stuck'),
      acted: !!controls.querySelector('.waiting'),
      phone: innerWidth < 720,
      vh: innerHeight,
    };
  })()`);
  // 从 (x, y) 往下拖 dy（负数往上），分几步走，像手指一样
  const drag = async (x, y, dy) => {
    const steps = 6;
    if (touch) {
      await ui.cdp('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y, radiusX: 12, radiusY: 12 }] });
      for (let i = 1; i <= steps; i++) {
        await ui.cdp('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y: y + (dy * i) / steps, radiusX: 12, radiusY: 12 }] });
        await sleep(16);
      }
      await ui.cdp('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    } else {
      await ui.cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y });
      await ui.cdp('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', buttons: 1, clickCount: 1 });
      for (let i = 1; i <= steps; i++) {
        await ui.cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y: y + (dy * i) / steps, button: 'left', buttons: 1 });
        await sleep(16);
      }
      await ui.cdp('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y: y + dy, button: 'left', buttons: 0, clickCount: 1 });
    }
    await sleep(450); // 高度过渡 280ms + 回位
  };
  // 点控制区上沿内边距里靠左的一点：点击区要铺满整个标题行，不只是那个小箭头
  const tapEdge = async () => {
    const s = await state();
    await drag(s.left + 24, s.top + 6, 0);
  };

  let s;
  const open = await state();
  if (!open.shown) {
    assert(!open.stuck && !open.phone, `吸住时应有箭头 ${JSON.stringify(open)}`);
    await ui.shot('drawer-unstuck');
    console.log('没吸住，不出现箭头', JSON.stringify(open));
    return;
  }
  assert(open.expanded === 'true' && open.buttons >= 7, `轮到我时抽屉应展开 ${JSON.stringify(open)}`);
  await ui.shot('drawer-open');

  await tapEdge();
  const closed = await state();
  assert(closed.expanded === 'false' && closed.buttons === 0 && closed.canReact && closed.height < 72, `点上沿应收起成一行并保留表态 ${JSON.stringify(closed)}`);
  // 手机底栏收起后仍贴着底边；宽屏收短了原位放得下，就落回原位（不在吸住、没吸住之间来回跳）
  if (open.phone) assert(closed.bottom === open.bottom, `收起后仍贴着底边 ${JSON.stringify(closed)}`);
  await ui.shot('drawer-collapsed');

  await tapEdge();
  assert((await state()).expanded === 'true', '再点应展开');

  // 手指（半径 12px）点在标题行下沿，紧挨着第一排行动：只开合，不能被修正成点了下面的按钮
  const heading = await ui.evaluate(`(() => { const r = document.querySelector('.controls .decision-heading').getBoundingClientRect(); return { x: r.left + 40, y: Math.round(r.bottom) }; })()`);
  await drag(heading.x, heading.y, 0);
  s = await state();
  assert(s.expanded === 'false' && !s.acted, `点标题行下沿应收起且不出手 ${JSON.stringify(s)}`);
  await tapEdge();

  s = await state();
  await drag(s.left + 40, s.top + 24, 80);
  s = await state();
  assert(s.expanded === 'false' && s.translate === 'none', `下滑应收起并回到原位 ${JSON.stringify(s)}`);

  await drag(s.left + 40, s.top + 24, -12);
  s = await state();
  assert(s.expanded === 'false' && s.translate === 'none', `滑不到门槛应弹回不变 ${JSON.stringify(s)}`);

  await drag(s.left + 40, s.top + 24, -80);
  s = await state();
  assert(s.expanded === 'true' && s.buttons >= 7 && s.translate === 'none' && !s.acted, `上滑应展开、全程没出手 ${JSON.stringify(s)}`);

  // 收着出手：快捷键会按到藏起来的按钮，这里直接点它
  await tapEdge();
  assert((await state()).expanded === 'false', '收起');
  await ui.click('^(收入|Income)$', '.controls');
  await ui.waitFor('.controls .waiting');
  host.intent({ type: 'chooseAction', action: 'tax' });
  await ui.waitFor('#challenge-heading');
  await sleep(500);
  s = await state();
  assert(s.expanded === 'true' && s.buttons === 2, `新的决定应展开着来 ${JSON.stringify(s)}`);
  await ui.shot('drawer-new-decision');

  // 再轮到我：和上次收起时是同一个键（action:<我>::），也要展开着来
  await ui.click('^(不质疑|Do not challenge)$', '.controls');
  await ui.waitFor('.controls .actions button');
  await sleep(700);
  s = await state();
  await ui.shot('drawer-next-turn');
  assert(s.expanded === 'true' && s.buttons >= 7, `再轮到我时抽屉应展开 ${JSON.stringify(s)}`);
  console.log('抽屉：点按、下滑、上滑、弹回、新决定展开都对', JSON.stringify({ open: open.height, closed: closed.height }));
}
