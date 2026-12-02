// ui-check 场景：教程（ADR 0018）。入口菜单有「教程」；规则中心只在还没进房间时给教程入口；
// 教程里没有表态面板和决策倒计时，Ada、Alan 标为电脑玩家；走完控制区只有「返回菜单」，切成英文时你的座位叫 You；
// 离开不弹确认。讲解还没做（#131），剧本由机器人凭本机的重连凭证接管座位走完，页面刷新后凭同一凭证重连回来看终局。
// 用法：pnpm ui-check scripts/ui-check-tutorial.mjs [截图目录]；手机布局加 MOBILE=1 W=390 H=844。不要给 LOCALE
import { TUTORIAL_STEPS } from '../packages/shared/src/tutorial.ts';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function check(ok, what) {
  if (!ok) throw new Error(`断言失败：${what}`);
  console.log('✔', what);
}

// 剧本上的一步落成真正的意图：座位号换成玩家 id，角色换成手里那张牌的 id
function intentFor(move, pub, hand) {
  const cardId = (role) => hand.find((c) => c.role === role).id;
  switch (move.type) {
    case 'chooseAction':
      return { type: 'chooseAction', action: move.action, targetId: move.target == null ? undefined : pub.players[move.target].id };
    case 'block':
      return { type: 'block', role: move.role };
    case 'revealShowdownCard':
    case 'resolveLoss':
      return { type: move.type, cardId: cardId(move.role) };
    case 'resolveExchange': {
      const left = [...hand];
      return { type: 'resolveExchange', keepIds: move.keep.map((role) => left.splice(left.findIndex((c) => c.role === role), 1)[0].id) };
    }
    default:
      return { type: move.type };
  }
}

export default async function tutorialScenario(ui) {
  const count = (selector) => ui.evaluate(`document.querySelectorAll(${JSON.stringify(selector)}).length`);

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

  await ui.waitFor('.showcase');
  await sleep(1500);
  await ui.shot('tutorial-deal');
  await ui.evaluate(`document.querySelector('.showcase-overlay').click()`);
  await ui.waitFor('.table');
  await sleep(800);
  check(!(await ui.evaluate(`!!document.querySelector('.rules-overlay')`)), '进教程时规则中心已关上');
  check((await count('.seat.opponent .computer-badge')) === 2, 'Ada 和 Alan 都标为电脑玩家');
  check((await count('.board section.reaction')) === 0, '没有表态面板');
  check((await count('[role="timer"]')) === 0, '没有决策倒计时');
  await ui.shot('tutorial-board');

  await ui.click('^(规则|Rules)$', '.header');
  await ui.waitFor('.rules-overlay');
  check((await count('.rules-tutorial')) === 0, '房间里的规则中心没有教程入口');
  await ui.click('^(关闭规则|Close rules)$', '.header');

  // 机器人凭本机的凭证接管座位，照剧本走完
  const identity = JSON.parse(await ui.evaluate(`localStorage.getItem('coup_identity')`));
  const roomCode = await ui.evaluate(`localStorage.getItem('coup_room')`);
  const bot = ui.bot();
  let step = null;
  bot.socket.on('privateState', (m) => (step = m.tutorialStep));
  bot.intent({ type: 'joinRoom', roomCode, name: 'Me', playerId: identity.playerId, secret: identity.secret });
  await bot.next('joined');
  while (step === null) await sleep(50);
  while (!TUTORIAL_STEPS[step].end) {
    const at = step;
    const s = TUTORIAL_STEPS[at];
    bot.intent(s.you ? intentFor(s.you, bot.state.pub, bot.state.hand) : { type: 'continueTutorial' });
    for (let i = 0; step === at; i++) {
      if (i > 200) throw new Error(`剧本停在第 ${at} 步（${s.id}）`);
      await sleep(50);
    }
  }
  check(bot.state.pub.phase === 'gameOver' && bot.state.pub.winnerId === identity.playerId, '剧本走到你获胜');
  bot.socket.close();

  // 切成英文刷新：页面凭同一凭证重连回终局
  await ui.evaluate(`localStorage.setItem('coup.locale', 'en')`);
  await ui.goto('/');
  await ui.waitFor('.seat.winner');
  await sleep(1500);
  const buttons = await ui.evaluate(`[...document.querySelectorAll('.controls button')].map((b) => b.textContent.trim())`);
  check(JSON.stringify(buttons) === '["Back to menu"]', `终局控制区只有 Back to menu（实际 ${JSON.stringify(buttons)}）`);
  check(await ui.evaluate(`document.querySelector('.seat.self .name').textContent.includes('You')`), '英文界面里你的座位叫 You');
  await ui.shot('tutorial-over-en');
  await ui.click('^Back to menu$', '.controls');
  await ui.waitFor('.entry-form');
  check((await count('.entry-form button.primary')) === 1 && (await ui.evaluate(`document.querySelector('.entry-form button.primary').textContent.trim()`)) === 'Solo', '回到入口菜单');

  // 牌局中途离开：不弹确认，直接回入口菜单
  await ui.click('^Tutorial$', '.entry-form');
  await ui.waitFor('.showcase');
  await ui.evaluate(`document.querySelector('.showcase-overlay').click()`);
  await ui.waitFor('.table');
  await ui.click('^Leave game$', '.header');
  await ui.waitFor('.entry-form');
  check((await count('dialog[open]')) === 0, '离开教程不弹确认');
  await sleep(600);
  await ui.shot('tutorial-left');
}
