// ui-check 场景：动效第二批 PR B 的过渡——大厅名单、开局、入口大牌的倾斜。
// 大厅：Bot 建房、Me 加入；Bot 加一个电脑（那一行从 0 高展开）；Van 加入后断线（名字退色、断线图标淡入）；
//   Bot 移除电脑（那一行留在原位收起）；Bot 离开（房主换成 Me，离开的那一行保持原样、没有房主按钮，Me 的房主按钮淡入）。
// 开局：Me 加电脑、开局：牌桌淡入；发牌展示点「确定」后两张大牌飞回座位上的牌，落定才关。
// 入口：点开大牌，按真机的样子造一串带抖动的倾斜读数：光点每帧的跳动很小、大牌跟着微倾。
// 关闭档：以上都没有（名单一帧增减、展示立刻关、不读倾斜），同 origin/dev。截图按真实经过的毫秒标。
// 用法：LEVEL=full|lite|off pnpm ui-check scripts/ui-check-motion-transitions.mjs [截图目录]；手机加 MOBILE=1 W=390 H=844。
// BEFORE=1：在 origin/dev 上只走流程、截同样的图，不断言新行为（拍改前用）
export default async function motionTransitionsScenario(ui) {
  const LEVEL = process.env.LEVEL ?? 'full';
  const BEFORE = !!process.env.BEFORE;
  const plays = !BEFORE && LEVEL !== 'off';
  const assert = (ok, message) => { if (!ok) throw new Error(message); };
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const until = async (what, check, tries = 150, every = 100) => {
    for (let i = 0; i < tries; i += 1) {
      const value = await check();
      if (value) return value;
      await sleep(every);
    }
    throw new Error(`超时：${what}`);
  };
  const has = (sel) => ui.evaluate(`!!document.querySelector(${JSON.stringify(sel)})`);
  const mark = () => ui.evaluate('window.__t0 = performance.now()');
  const shoot = async (label) => ui.shot(`${label}-${String(await ui.evaluate('Math.round(performance.now() - window.__t0)')).padStart(4, '0')}`);
  const rows = () => ui.evaluate(`document.querySelectorAll('.playerlist > li').length`);
  // 名单里这一行有没有在播的动画（展开、收起）
  const rowMoving = (name) => ui.evaluate(`[...document.querySelectorAll('.playerlist > li')].some((li) => li.textContent.includes(${JSON.stringify(name)}) && li.getAnimations().length > 0)`);
  const check = (ok, message) => { if (plays) assert(ok, message); else if (!BEFORE) assert(!ok, `关闭档不该有：${message}`); };

  await ui.goto('/');
  await ui.waitFor('.entry-hand');
  if (!BEFORE) await ui.evaluate(`localStorage.setItem('coup.motion', ${JSON.stringify(LEVEL)})`);
  const host = ui.bot();
  host.intent({ type: 'createRoom', name: 'Bot' });
  const { roomCode } = await host.next('joined');
  // 房主收到的大厅名单（找电脑的 id 用）
  let lobby = [];
  host.socket.on('lobby', (m) => (lobby = m.players));
  await ui.joinAs('Me', roomCode);
  if (!BEFORE) assert((await ui.evaluate('document.documentElement.dataset.motion')) === LEVEL, `档位没挂上：${LEVEL}`);
  await until('名单两行', async () => (await rows()) === 2);
  await sleep(500);

  // 有人进来：那一行展开
  await mark();
  host.intent({ type: 'addComputer' });
  await until('电脑那一行', async () => (await rows()) === 3, 50, 20);
  const growing = await rowMoving('');
  await shoot('join');
  await sleep(80);
  await shoot('join');
  console.log(`电脑进来：新的一行${growing ? '在展开' : '一帧出现'}`);
  check(growing, '进来的一行应展开');
  await sleep(600);

  // 有人断线：名字退色、断线图标淡入
  const van = ui.bot();
  van.intent({ type: 'joinRoom', roomCode, name: 'Van' });
  await van.next('joined');
  await until('Van 那一行', async () => (await rows()) === 4);
  await sleep(600);
  await mark();
  van.socket.disconnect();
  await until('Van 断线', () => has('.playerlist .offline-badge'), 80, 25);
  const fading = await ui.evaluate(`document.querySelector('.playerlist .offline-badge').getAnimations().length > 0`);
  await shoot('offline');
  console.log(`Van 断线：断线图标${fading ? '在淡入' : '一帧出现'}`);
  check(fading, '断线图标应淡入');
  await sleep(600);

  // 有人离开：那一行留在原位收起
  const computer = await until('电脑的 id', () => lobby.find((p) => p.isComputer)?.id);
  await mark();
  host.intent({ type: 'removeComputer', playerId: computer });
  await sleep(60);
  const collapsing = await ui.evaluate(`!!document.querySelector('.playerlist > li[data-leaving]')`);
  await shoot('leave');
  await sleep(90);
  await shoot('leave');
  console.log(`移除电脑：那一行${collapsing ? '在收起' : '一帧消失'}`);
  check(collapsing, '离开的一行应收起');
  await until('电脑那一行拿掉', async () => (await rows()) === 3, 40, 25);
  await sleep(400);

  // 两个人先后离开（两条消息，相隔 80ms）：两行都在原位收起，收起途中名单顺序不变
  host.intent({ type: 'addComputer' });
  await until('第一个电脑', () => lobby.filter((p) => p.isComputer).length === 1);
  host.intent({ type: 'addComputer' });
  await until('第二个电脑', () => lobby.filter((p) => p.isComputer).length === 2);
  await until('名单五行', async () => (await rows()) === 5);
  await sleep(500);
  const names = () => ui.evaluate(`[...document.querySelectorAll('.playerlist > li')].map((li) => li.textContent.trim())`);
  const order = await names();
  const [first, second] = lobby.filter((p) => p.isComputer);
  await mark();
  host.intent({ type: 'removeComputer', playerId: first.id });
  await sleep(80);
  host.intent({ type: 'removeComputer', playerId: second.id });
  await sleep(60);
  const during = await names();
  await shoot('leave-two');
  console.log(`两人先后离开：之前 ${order.join(' / ')}；收起途中 ${during.join(' / ')}`);
  if (plays) assert(during.join('|') === order.join('|'), '先后离开的两行收起途中顺序不该变');
  await until('两行都拿掉', async () => (await rows()) === 3, 40, 25);
  await sleep(400);

  // 房主离开：房主换成 Me。离开的那一行保持原样（Me 那时不是房主，所以没有按钮），Me 的房主按钮淡入
  await mark();
  host.intent({ type: 'leaveRoom' });
  await until('Me 当上房主', () => has('.roster-head .segmented'), 80, 25);
  const frozen = await ui.evaluate(`(() => { const li = document.querySelector('.playerlist > li[data-leaving]'); return li ? !li.querySelector('.roster-controls') : null; })()`);
  const controlsIn = await ui.evaluate(`document.querySelector('.roster-head .segmented').getAnimations().length > 0`);
  await shoot('host');
  await sleep(150);
  await shoot('host');
  console.log(`房主交接：离开的那一行${frozen === null ? '已不在' : frozen ? '保持原样、没有按钮' : '多出了按钮'}；Me 的房主按钮${controlsIn ? '在淡入' : '一帧出现'}`);
  if (plays) assert(frozen === true, '房主交接时离开的那一行应保持原样');
  check(controlsIn, '当上房主时的按钮应淡入');
  await sleep(500);

  // 开局：牌桌淡入；发牌展示收起时大牌飞回座位
  await ui.evaluate(`document.querySelector('.roster-head .icon-button').click()`);
  await until('电脑进来', async () => (await rows()) >= 3);
  await sleep(400);
  await mark();
  await ui.evaluate(`document.querySelector('.start-game').click()`);
  await until('牌桌', () => has('.board'), 80, 20);
  const boardIn = await ui.evaluate(`document.querySelector('.board').getAnimations().length > 0`);
  await shoot('board');
  console.log(`开局：牌桌${boardIn ? '在淡入' : '一帧出现'}`);
  check(boardIn, '大厅换成牌桌时牌桌应淡入');
  await ui.waitFor('.showcase');
  await sleep(2600);
  await ui.shot('showcase');
  await mark();
  // 每帧量第一张牌：飞行的大牌和座位上那张牌里看得见的那个，不透明度有没有掉下去（落定时不该有空档）
  const landings = await ui.evaluate(`(() => {
    const slot = document.querySelector('.showcase-slot');
    const home = document.querySelector('.seat.self .cards-row > *');
    window.__gap = new Promise((done) => {
      let low = 1;
      const t = performance.now();
      const read = () => {
        const a = slot.isConnected ? +getComputedStyle(slot).opacity : 0;
        const b = +getComputedStyle(home).opacity;
        low = Math.min(low, Math.max(a, b));
        if (performance.now() - t < 900) requestAnimationFrame(read); else done(+low.toFixed(2));
      };
      requestAnimationFrame(read);
    });
    document.querySelector('.showcase-actions button').click();
    // 首帧绘制前暂时定位到终帧，比较两张牌的轮廓和倾角，再恢复原时间继续测交接。
    const homes = document.querySelectorAll('.seat.self .cards-row > *');
    return [...document.querySelectorAll('.showcase-slot')].map((s, i) => {
      const [flight] = s.getAnimations();
      if (!flight) return null;
      const time = flight.currentTime;
      flight.currentTime = flight.effect.getComputedTiming().endTime;
      const a = s.getBoundingClientRect();
      const b = homes[i].getBoundingClientRect();
      const matrix = new DOMMatrix(getComputedStyle(s).transform);
      const angle = Math.atan2(matrix.b, matrix.a) * 180 / Math.PI;
      const tilt = parseFloat(getComputedStyle(homes[i]).rotate) || 0;
      flight.currentTime = time;
      return {
        edge: Math.max(...['left', 'top', 'right', 'bottom'].map(k => Math.abs(a[k] - b[k]))),
        angle: Math.abs(angle - tilt),
      };
    });
  })()`);
  if (plays) assert(landings.length === 2 && landings.every(d => d && d.edge < 1 && d.angle < 0.1),
    `大牌落定时应贴合两张手牌：${JSON.stringify(landings)}`);
  await sleep(120);
  const flying = await ui.evaluate(`!!document.querySelector('dialog.showcase-overlay[open]') && [...document.querySelectorAll('.showcase-slot')].some((s) => s.getAnimations().length > 0)`);
  for (let i = 0; i < 3 && (await has('dialog.showcase-overlay[open]')); i += 1) await shoot('fly');
  await until('展示收起', async () => !(await has('dialog.showcase-overlay[open]')), 60, 25);
  const closedAt = await ui.evaluate('Math.round(performance.now() - window.__t0)');
  await shoot('fly-landed');
  const gap = await ui.evaluate('window.__gap');
  console.log(`发牌展示：点「确定」后大牌${flying ? '飞回座位' : '直接消失'}，${closedAt}ms 收起；第一张牌最暗时不透明度 ${gap}`);
  if (plays) assert(gap >= 0.9, `大牌落定时座位上的牌应已露出（最暗 ${gap}）`);
  check(flying, '收起展示时大牌应飞回座位');
  if (plays) assert(closedAt >= 400 && closedAt < 1200, `大牌约 520ms 落定才收起，实际 ${closedAt}ms`);

  // 入口：点开大牌，造一串带抖动的倾斜读数（30Hz，慢慢来回晃，每个读数抖 ±1.5°，偶尔跳 3°），每帧量光点的跳动
  await ui.goto('/');
  // 清掉记下的身份和房间（只留档位），回到入口
  await ui.evaluate(`(() => { const level = localStorage.getItem('coup.motion'); localStorage.clear(); sessionStorage.clear(); if (level) localStorage.setItem('coup.motion', level); })()`);
  await ui.goto('/');
  await until('入口', () => has('.entry-slot'));
  await sleep(1800);
  await ui.evaluate(`document.querySelectorAll('.entry-slot')[2].click()`);
  await sleep(250);
  await ui.evaluate(`document.querySelectorAll('.entry-slot')[2].click()`);
  await until('大牌', () => has('.entry-spotlight .big-card'));
  await sleep(700);
  const tilt = await ui.evaluate(`new Promise((done) => {
    const card = document.querySelector('.entry-spotlight .big-card');
    const t0 = performance.now();
    const feed = setInterval(() => {
      const t = (performance.now() - t0) / 1000;
      const noise = () => (Math.random() * 2 - 1) * 1.5 + (Math.random() < 0.06 ? (Math.random() < 0.5 ? -3 : 3) : 0);
      dispatchEvent(new DeviceOrientationEvent('deviceorientation', { alpha: 0, beta: 40 + 14 * Math.sin(t * 1.7) + noise(), gamma: 18 * Math.sin(t * 1.1) + noise() }));
    }, 33);
    const xs = [];
    const read = () => {
      xs.push([+card.style.getPropertyValue('--px'), +card.style.getPropertyValue('--py')]);
      if (xs.length < 120) requestAnimationFrame(read);
      else {
        clearInterval(feed);
        const steps = xs.slice(1).map((p, i) => Math.hypot(p[0] - xs[i][0], p[1] - xs[i][1]));
        // 量渲染出来的倾斜，不读代码自己写的行内值：动画结束后留着的 fill 会盖过行内样式，写了也看不到
        done({ max: +Math.max(...steps).toFixed(4), moved: +Math.max(...xs.map((p) => Math.hypot(p[0] - xs[0][0], p[1] - xs[0][1]))).toFixed(4), transform: getComputedStyle(card).transform });
      }
    };
    setTimeout(() => requestAnimationFrame(read), 300);
  })`);
  await ui.shot('entry-card');
  console.log(`入口大牌：光点每帧最大跳动 ${tilt.max}（牌宽的比例），总共移动 ${tilt.moved}；牌的倾斜 ${tilt.transform}`);
  if (plays) assert(tilt.moved > 0.02 && tilt.max < 0.02 && /^matrix3d/.test(tilt.transform), '倾斜时光应平滑地追着读数走、大牌应微倾');
  if (!BEFORE && LEVEL === 'off') assert(tilt.moved === 0 && tilt.transform === 'none', '关闭档不读倾斜');
}
