// ui-check 场景：教程（ADR 0018）。入口菜单有「教程」；规则中心只在还没进房间时给教程入口，点了先弹剧情铺垫；
// 角色速查、七种行动、阻挡、声称、质疑的规则说明各在剧本上的一步弹一次；
// 教程里没有表态面板和决策倒计时，Ada、Alan 标为电脑玩家；走完控制区只有「返回菜单」，切成英文时你的座位叫 You；
// 离开不弹确认。页面自己走完剧本：每一步等焦点落到唯一可按的金色按钮上，按 Enter 触发它（继续或剧本上的那个选择）。
// 每一步断言讲解（#131）：舞台或发牌展示开着时在里面，否则在控制区顶部；只有一个可按的金色按钮；
// 手机布局下讲解随底部行动栏、不超过 3 行。
// NIGHT=2 走第二夜：剧情铺垫里先选「第二夜」，这一课没有规则说明；走到你获胜就结束，不再测切语言和中途离开。
// 用法：pnpm ui-check scripts/ui-check-tutorial.mjs [截图目录]；手机布局加 MOBILE=1 W=390 H=844；第二夜加 NIGHT=2。不要给 LOCALE
import { TUTORIAL_LESSONS, TUTORIAL_STEPS } from '../packages/shared/src/tutorial.ts';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const MOBILE = process.env.MOBILE === '1';
const NIGHT = process.env.NIGHT === '2' ? 2 : 1;
// 这一课在全表里的第一步和最后一步（终局）
const FIRST = TUTORIAL_LESSONS[NIGHT - 1].first;
const LAST = NIGHT === 1 ? TUTORIAL_LESSONS[1].first - 1 : TUTORIAL_STEPS.length - 1;

function check(ok, what) {
  if (!ok) throw new Error(`断言失败：${what}`);
  console.log('✔', what);
}

// 页面上眼下的讲解和金色按钮。被 inert 盖住的（收起的讲解、刚换内容的控制区）不算可按
const READ_LESSON = `(() => {
  const live = (el) => !el.closest('[inert]');
  const gold = [...document.querySelectorAll('button.primary:not(:disabled)')].filter(live);
  const stage = document.querySelector('dialog[open]');
  const lesson = [...document.querySelectorAll('.lesson')].find(live);
  const controls = document.querySelector('.controls');
  const text = lesson?.querySelector('.lesson-text');
  const lineHeight = text ? parseFloat(getComputedStyle(text).lineHeight) : 0;
  return JSON.stringify({
    text: text?.textContent ?? null,
    gold: gold.map((b) => b.textContent.trim()),
    focused: gold.length === 1 && document.activeElement === gold[0],
    stage: !!stage,
    inStage: !!stage && !!lesson && stage.contains(lesson) && stage.contains(gold[0] ?? null),
    atTop: !!lesson && controls?.firstElementChild?.contains(lesson) && controls.firstElementChild.classList.contains('open'),
    politeLive: text?.getAttribute('aria-live') === 'polite',
    // 和舞台一起出现的讲解不算「变化」，aria-live 不读：焦点落到金色按钮上时由 aria-describedby 读出
    describedBy: !!text?.id && gold.length === 1 && gold[0].getAttribute('aria-describedby') === text.id,
    lines: text ? Math.round(text.getBoundingClientRect().height / lineHeight) : 0,
    barGap: controls ? Math.round(innerHeight - controls.getBoundingClientRect().bottom) : null,
    ghost: !!document.querySelector(".seat-ghost"),
  });
})()`;

export default async function tutorialScenario(ui) {
  const count = (selector) => ui.evaluate(`document.querySelectorAll(${JSON.stringify(selector)}).length`);
  const read = async () => JSON.parse(await ui.evaluate(READ_LESSON));
  const enter = async () => {
    for (const type of ['keyDown', 'keyUp']) {
      await ui.cdp('Input.dispatchKeyEvent', { type, key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, ...(type === 'keyDown' && { text: '\r' }) });
    }
  };

  // 先用中文，终局前切成英文；所以别给 LOCALE（它在每次加载时覆盖语言）
  await ui.goto('/');
  await ui.waitFor('.entry-form');
  await ui.evaluate(`localStorage.setItem('coup.locale', 'zh-CN')`);
  await ui.goto('/');
  await sleep(300);
  await ui.waitFor('.entry-form');
  await sleep(1200); // 入口的点灯动画
  check(await ui.evaluate(`[...document.querySelectorAll('.entry-form button')].some((b) => /^(教程|Tutorial)$/.test(b.textContent.trim()))`), '入口菜单有「教程」');
  await ui.shot('entry-menu');

  await ui.click('^(规则|Rules)$', '.header');
  await ui.waitFor('.rules-tutorial');
  await sleep(800); // 对话框淡入
  await ui.shot('rules-entry');
  await ui.click('^(开始教程|Start tutorial)$', '.rules-tutorial');

  // 剧情铺垫叠在规则中心上，「开始」才进教程
  await ui.waitFor('.tutorial-dialog');
  await sleep(600);
  check(await ui.evaluate(`!!document.querySelector('.rules-overlay') && document.activeElement.textContent.trim() === '开始'`), '剧情铺垫叠在规则中心上，焦点在「开始」');
  if (NIGHT === 2) {
    await ui.click('^第二夜', '.tutorial-dialog');
    check(await ui.evaluate(`(() => { const d = document.querySelector('dialog[open]:has(.tutorial-nights)'); return d.getAttribute('aria-label') === '第二夜' && d.querySelector('.tutorial-story p').textContent.startsWith('你拿下了宫廷'); })()`), '选了第二夜，对话框名字和开场白跟着换');
    await sleep(300); // 分段按钮的选中态过渡
  }
  await ui.shot('tutorial-intro');
  await ui.click('^开始$', '.tutorial-dialog');

  await ui.waitFor('.showcase .lesson');
  check(!(await ui.evaluate(`!!document.querySelector('.rules-overlay')`)), '进教程时规则中心已关上');
  check((await count('.seat.opponent .computer-badge')) === 2, 'Ada 和 Alan 都标为电脑玩家');
  check((await count('.board section.reaction')) === 0, '没有表态面板');
  check((await count('[role="timer"]')) === 0, '没有决策倒计时');

  // 页面自己走完剧本：讲解每换一次就是下一步
  const shots = NIGHT === 1
    ? { deal: 'lesson-deal', income: 'lesson-controls', blockForeignAid: 'lesson-block', alanCaught: 'lesson-stage-watch', revealAssassin: 'lesson-stage-reveal', keepCards: 'lesson-stage-exchange', stealBluff: 'lesson-target', taxAgainAllowed: 'lesson-continue' }
    : { nightTwoDeal: 'night2-deal', trustAdaDuke: 'night2-trust', challengeAmbassador: 'night2-contradiction', challengeCertain: 'night2-count', revealForAlan: 'night2-reveal', nightTwoWon: 'night2-won' };
  let step = FIRST - 1;
  let lastText = null;
  let lastGold = null;
  let maxLines = 0;
  // 规则说明：每条弹一次，焦点在「知道了」上，按 Enter 关掉后焦点回到讲解的金色按钮
  const tips = [];
  for (;;) {
    // 等到画面稳定：有讲解、恰好一个可按的金色按钮且焦点在它上面，并且和上一次按的不同
    let view;
    for (let i = 0, prev = ''; ; i++) {
      if (i > 150) throw new Error(`第 ${step} 步之后停住了：${JSON.stringify(view)}`);
      await sleep(100);
      const tip = JSON.parse(await ui.evaluate(`JSON.stringify((() => {
        const h2 = document.querySelector('dialog[open] .tutorial-dialog h2');
        const otherGold = [...document.querySelectorAll('button.primary:not(:disabled)')].filter((b) => !b.closest('.tutorial-dialog'));
        return h2 && { title: h2.textContent, focused: document.activeElement?.textContent.trim() === '知道了', otherGold: otherGold.length };
      })())`));
      if (tip) {
        if (!tips.includes(tip.title)) {
          check(tip.focused, `规则说明「${tip.title}」的焦点在「知道了」`);
          check(tip.otherGold === 0, `规则说明「${tip.title}」关掉之前，讲解没有「继续」，剧本上的选择也不能按`);
          tips.push(tip.title);
          await sleep(500);
          // 声称的背后灵会短暂撑宽手机页面，散了再截
          while (await ui.evaluate(`!!document.querySelector('.seat-ghost')`)) await sleep(100);
          check(await ui.evaluate(`document.querySelector('dialog[open] .tutorial-dialog').getBoundingClientRect().right <= innerWidth`), `规则说明「${tip.title}」没有超出视口`);
          await ui.shot(`tip-${tips.length}`);
          await enter();
        }
        continue;
      }
      view = await read();
      const key = JSON.stringify(view);
      const changed = view.text !== lastText || view.gold[0] !== lastGold;
      // 声称的背后灵飘出右侧座位时会短暂撑宽手机页面，等它散了再量
      if (view.text && view.gold.length === 1 && view.focused && !view.ghost && changed && key === prev) break;
      prev = key;
    }
    if (view.text !== lastText) step += 1;
    const s = TUTORIAL_STEPS[step];
    const where = `第 ${step} 步（${s.id}）`;
    check(view.politeLive, `${where} 讲解是 aria-live="polite"`);
    check(view.stage ? view.inStage : view.atTop, `${where} 讲解${view.stage ? '在舞台里，金色按钮也在' : '在控制区顶部'}`);
    check(view.gold.length === 1, `${where} 只有一个可按的金色按钮「${view.gold[0]}」`);
    check(view.describedBy, `${where} 金色按钮以讲解为描述`);
    check(s.end ? view.gold[0] === '返回菜单' : ('computers' in s) === (view.gold[0] === '继续'), `${where} ${'computers' in s ? '不用你决定，金色的是「继续」' : '金色的是剧本上的那个选择'}`);
    if (MOBILE) {
      maxLines = Math.max(maxLines, view.lines);
      check(view.lines <= 3, `${where} 讲解 ${view.lines} 行，不超过 3 行`);
      if (!view.stage) check(Math.abs(view.barGap) < 2, `${where} 讲解随底部行动栏贴在视口底边（差 ${view.barGap}px）`);
    }
    if (view.text !== lastText && shots[s.id]) {
      await sleep(s.id === 'deal' || s.id === 'nightTwoDeal' ? 1500 : 400); // 等牌翻开、控制区高度过渡播完
      await ui.shot(shots[s.id]);
    }
    if (s.end) break;
    lastText = view.text;
    lastGold = view.gold[0];
    await enter();
  }
  check(step === LAST, `每一步都换了一条讲解（${step - FIRST + 1} 条）`);
  const expectedTips = NIGHT === 1 ? ['角色与金币', '七种行动', '阻挡', '声称', '质疑', '政变'] : [];
  check(JSON.stringify(tips) === JSON.stringify(expectedTips), `规则说明依次弹出（${tips.join('、') || '无'}）`);
  check(await ui.evaluate(`document.querySelector('.seat.winner')?.classList.contains('self')`), '剧本走到你获胜');
  check(await ui.evaluate(`!!document.querySelector('.lesson .role-name.role--duke, .log .role-name.role--duke')`), '角色名按角色色加粗');
  if (MOBILE) console.log(`讲解最多 ${maxLines} 行`);
  check((await count('.post-game-reveal')) === 0 && !(await ui.evaluate(`document.querySelector('.controls .waiting')?.textContent ?? ''`)), '教程终局没有赛后揭晓：牌不可点，也没有揭晓提示');
  if (NIGHT === 2) return;

  // 切成英文刷新：页面凭同一凭证重连回终局，讲解跟着换成英文
  await ui.evaluate(`localStorage.setItem('coup.locale', 'en')`);
  await ui.goto('/');
  await ui.waitFor('.seat.winner');
  await sleep(1500);
  const buttons = await ui.evaluate(`[...document.querySelectorAll('.controls button')].map((b) => b.textContent.trim())`);
  check(JSON.stringify(buttons) === '["Back to menu"]', `终局控制区只有 Back to menu（实际 ${JSON.stringify(buttons)}）`);
  check(await ui.evaluate(`document.querySelector('.seat.self .name').textContent.includes('You')`), '英文界面里你的座位叫 You');
  check(/^You are the only player/.test(await ui.evaluate(`document.querySelector('.lesson-text').textContent`)), '讲解换成英文');
  await ui.shot('tutorial-over-en');
  await ui.click('^Back to menu$', '.controls');
  await ui.waitFor('.entry-form');
  check((await count('.entry-form button.primary')) === 1 && (await ui.evaluate(`document.querySelector('.entry-form button.primary').textContent.trim()`)) === 'Solo', '回到入口菜单');

  // 牌局中途离开：不弹确认，直接回入口菜单
  await ui.click('^Tutorial$', '.entry-form');
  await ui.waitFor('.tutorial-dialog');
  await ui.click('^Start$', '.tutorial-dialog');
  await ui.waitFor('.showcase');
  await ui.evaluate(`document.querySelector('.showcase-overlay').click()`);
  await ui.waitFor('.table');
  // 牌没翻开就收起了发牌展示：角色速查改在牌桌上弹
  await ui.waitFor('.tutorial-dialog');
  await ui.click('^Got it$', '.tutorial-dialog');
  await sleep(600);
  check(await ui.evaluate(`document.querySelector('.controls > .lesson-region.open .lesson-text')?.textContent.startsWith('Your hidden cards')`), '收起发牌展示后讲解回到控制区');

  // 按过发牌那步的「继续」再离开、重开：新一局同一步的「继续」不能当成已经按过
  await ui.click('^Continue$', '.controls');
  await sleep(1500);
  await ui.click('^Leave game$', '.header');
  await ui.waitFor('.entry-form');
  await ui.click('^Tutorial$', '.entry-form');
  await ui.waitFor('.tutorial-dialog');
  await ui.click('^Start$', '.tutorial-dialog');
  await ui.waitFor('.showcase-overlay .tutorial-dialog');
  await ui.click('^Got it$', '.tutorial-dialog');
  await sleep(600);
  check(await ui.evaluate(`document.querySelector('.showcase .lesson button.primary')?.disabled === false`), '重开教程后发牌那步的「继续」可以按');
  await ui.evaluate(`document.querySelector('.showcase-overlay').click()`);
  await ui.waitFor('.table');
  await sleep(600);
  await ui.click('^Leave game$', '.header');
  await ui.waitFor('.entry-form');
  check((await count('dialog[open]')) === 0, '离开教程不弹确认');
  await sleep(600);
  await ui.shot('tutorial-left');
}
