// ui-check 场景：刺杀的落刀和淘汰（动效第二批 PR A）。发牌固定（Bot 两张刺客），Bot 先手，Bot 攒够 3 枚就暗杀 Me，连开三局：
// 1. 两人局（Bot、Me）：Me 有两张，确认那一刻弃牌已生效（机器人收到的公开状态里 Me 已翻开那张），选牌舞台留着播落刀；
//    落刀途中另一张牌不动；落刀途中就轮到 Me 自己行动：舞台不让路、按快捷键 I 不会拿收入，落刀播完舞台才收起，之后按 I 才拿到。
// 2. 三人局（Bot、Van、Me）：Me 有两张，落刀到 800ms 时 Van 征税、要 Me 回应：舞台立刻让路，「不质疑」点得到。
// 3. 三人局：Me 质疑这次暗杀，Bot 真有刺客：Me 先为质疑弃一张（没有落刀，舞台照常立刻收起），再不阻挡、为暗杀弃最后一张（落刀）；
//    落刀途中 Me 的座位不算出局、「你被淘汰」不出现；落刀播完舞台收起，座位下沉、出现「出局」和提示。
// 关闭档：没有匕首，舞台随牌局状态立刻收起，座位和提示立刻出局（同 origin/dev）。截图按确认那一刻起真实经过的毫秒标。
// 用法：LEVEL=full|lite|off pnpm ui-check scripts/ui-check-motion-stab.mjs [截图目录]；手机加 MOBILE=1 W=390 H=844（手机没有快捷键，跳过那一段）。
// BEFORE=1：在 origin/dev 上只走流程、截同样的图，不断言新行为（拍改前用）
export const serverEnv = {
  STARTING_PLAYER_RANDOM: '0',
  HANDS: JSON.stringify([['assassin', 'assassin'], ['duke', 'captain'], ['ambassador', 'captain']]),
};

export default async function motionStabScenario(ui) {
  const LEVEL = process.env.LEVEL ?? 'full';
  const BEFORE = !!process.env.BEFORE;
  const MOBILE = !!process.env.MOBILE;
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
  const press = (pattern) => ui.evaluate(`(() => {
    const b = [...document.querySelectorAll('.controls button:not(:disabled)')].find((b) => new RegExp(${JSON.stringify(pattern)}).test(b.textContent.trim()));
    b?.click();
    return !!b;
  })()`);
  const stageOpen = () => has('dialog.stage-overlay[open]');
  // 选牌舞台（对质舞台也有 .stage-slot，按「弃掉这张」认）
  const lossStage = () => ui.evaluate(`[...document.querySelectorAll('dialog.stage-overlay[open] .stage-actions button')].some((b) => /弃掉这张|Discard this card/.test(b.textContent))`);
  const elapsed = () => ui.evaluate('Math.round(performance.now() - window.__t0)');
  const shoot = async (label) => ui.shot(`${label}-${String(await elapsed()).padStart(4, '0')}`);
  const noticeText = () => ui.evaluate(`[...document.querySelectorAll('.transient-message')].map((e) => e.textContent).join(' | ')`);
  const key = async (k) => {
    for (const type of ['keyDown', 'keyUp']) await ui.cdp('Input.dispatchKeyEvent', { type, key: k, code: `Key${k.toUpperCase()}`, text: type === 'keyDown' ? k : undefined });
  };

  // 开一局：清掉上一局记下的身份和房间，只留档位和快捷键
  let host;
  let van;
  let me;
  const pub = () => host.state.pub;
  const player = (id) => pub().players.find((p) => p.id === id);
  async function newGame(withVan) {
    await ui.goto('/');
    await ui.evaluate(`(() => {
      localStorage.clear();
      sessionStorage.clear();
      ${BEFORE ? '' : `localStorage.setItem('coup.motion', ${JSON.stringify(LEVEL)});`}
      localStorage.setItem('coup.shortcuts', 'on');
    })()`);
    await ui.goto('/');
    await ui.waitFor('.entry-hand');
    host = ui.bot();
    host.intent({ type: 'createRoom', name: 'Bot' });
    const { roomCode } = await host.next('joined');
    van = null;
    if (withVan) {
      van = ui.bot();
      van.intent({ type: 'joinRoom', roomCode, name: 'Van' });
      await van.next('joined');
    }
    await ui.joinAs('Me', roomCode);
    if (!BEFORE) assert((await ui.evaluate('document.documentElement.dataset.motion')) === LEVEL, `档位没挂上：${LEVEL}`);
    host.intent({ type: 'startGame' });
    await ui.waitFor('.showcase');
    await ui.evaluate(`document.querySelector('.showcase-overlay').click()`);
    await ui.waitFor('.seat.self .nameplate');
    me = await until('Me 的座位', () => pub()?.players.find((p) => p.name === 'Me'));
    await ui.evaluate(`(() => {
      window.__kris = 0;
      new MutationObserver((list) => { for (const m of list) for (const n of m.addedNodes) if (n.classList?.contains('fx-kris')) window.__kris += 1; })
        .observe(document.body, { childList: true, subtree: true });
    })()`);
  }
  // 各自收入，直到 Bot 攒够 3 枚、轮到它，暗杀 Me
  async function untilBotAssassinates() {
    for (let i = 0; i < 20; i += 1) {
      const current = await until('下一位行动', () => (pub()?.phase === 'choosingAction' ? pub().currentPlayerId : null), 300);
      if (current === host.state.playerId && player(current).coins >= 3) {
        host.intent({ type: 'chooseAction', action: 'assassinate', targetId: me.id });
        return;
      }
      if (current === me.id) await until('Me 的行动按钮', () => press('^(Income|收入)'));
      else (current === host.state.playerId ? host : van).intent({ type: 'chooseAction', action: 'income' });
      await until('轮到下一位', () => pub().phase !== 'choosingAction' || pub().currentPlayerId !== current, 300);
    }
    throw new Error('Bot 一直没暗杀');
  }
  // Me 不质疑、不阻挡，等选牌舞台打开
  async function passUntilLossStage() {
    await until('Me 的选牌舞台', async () => {
      if (pub().phase === 'awaitingChallenge') van?.intent({ type: 'passChallenge' });
      await press('^(Do not challenge|Do not block|不质疑|不阻挡)$');
      return lossStage();
    });
    await sleep(800);
  }
  // 选第一张、确认，从确认那一刻计时；断言弃牌已立刻生效，且这一刀只出一把匕首（或不出）
  async function confirm(label, stabs) {
    await ui.shot(`${label}-choosing`);
    await ui.evaluate(`document.querySelector('.stage-slot').click()`);
    await sleep(150);
    const before = player(me.id).revealed.length;
    await ui.evaluate(`(() => {
      window.__kris = 0;
      window.__t0 = performance.now();
      [...document.querySelectorAll('.stage-actions button')].find((b) => !b.disabled).click();
    })()`);
    await until('弃牌生效', () => player(me.id).revealed.length > before, 40, 25);
    const sentAt = await elapsed();
    const open = await stageOpen();
    console.log(`${label}：确认后 ${sentAt}ms 别人已看到弃牌，此时选牌舞台${open ? '还开着' : '已收起'}`);
    if (plays && stabs) assert(open && sentAt < 1000, `${label}：弃牌应在落刀播完前就生效（${sentAt}ms，舞台${open ? '开着' : '已收起'}）`);
    return async () => {
      const daggers = await ui.evaluate('window.__kris');
      console.log(`${label}：这一刀出了 ${daggers} 把匕首`);
      if (!BEFORE) assert(daggers === (plays && stabs ? 1 : 0), `${label}：这次弃牌应出 ${plays && stabs ? 1 : 0} 把匕首，实际 ${daggers}`);
    };
  }

  // 第一局：两人局，落刀途中轮到 Me 自己
  await newGame(false);
  await untilBotAssassinates();
  await passUntilLossStage();
  await ui.evaluate(`(() => {
    const other = document.querySelector('.stage-cell:nth-child(2) .stage-card');
    const start = other.getBoundingClientRect();
    window.__still = new Promise((done) => {
      let max = 0;
      const t = performance.now();
      const read = () => {
        const r = other.isConnected ? other.getBoundingClientRect() : start;
        max = Math.max(max, Math.abs(r.left - start.left), Math.abs(r.top - start.top));
        if (performance.now() - t < 1500) requestAnimationFrame(read); else done(+max.toFixed(2));
      };
      requestAnimationFrame(read);
    });
  })()`);
  const countOwn = await confirm('own', true);
  await until('轮到 Me', () => pub().phase === 'choosingAction' && pub().currentPlayerId === me.id);
  const coins = player(me.id).coins;
  if (!MOBILE) {
    await key('i');
    await sleep(300);
    const pressedAt = await elapsed();
    const stillMine = pub().phase === 'choosingAction' && pub().currentPlayerId === me.id && player(me.id).coins === coins;
    console.log(`落刀 ${pressedAt}ms 时按 I：${stillMine ? '没有拿收入' : '拿了收入'}，舞台${(await stageOpen()) ? '开着' : '已收起'}`);
    if (plays) assert(stillMine && (await stageOpen()), '落刀播着时按快捷键不该行动，自己的回合也不该让舞台收起');
  }
  while ((await elapsed()) < 1500) await shoot('own');
  const still = await ui.evaluate('window.__still');
  console.log(`另一张牌在落刀的前 1500ms 里最多移动 ${still}px`);
  if (plays) assert(still < 0.5, `落刀途中另一张牌动了 ${still}px`);
  await until('舞台收起', async () => !(await stageOpen()), 40, 25);
  const ownClosed = await elapsed();
  console.log(`自己的回合：舞台在确认后 ${ownClosed}ms 收起`);
  if (plays) assert(ownClosed >= 1800 && ownClosed < 2600, `轮到自己不该打断落刀，舞台应在约 1910ms 收起，实际 ${ownClosed}ms`);
  await countOwn();
  if (!MOBILE) {
    await sleep(400);
    await until('按 I 拿收入', async () => {
      await key('i');
      await sleep(150);
      return player(me.id).coins > coins;
    }, 20);
  }

  // 第二局：三人局，落刀到一半时要 Me 回应，舞台让路
  await newGame(true);
  await untilBotAssassinates();
  await passUntilLossStage();
  const countYield = await confirm('two', true);
  while ((await elapsed()) < 700) await shoot('two');
  await until('轮到 Van', () => pub().phase === 'choosingAction' && pub().currentPlayerId === van.state.playerId);
  while ((await elapsed()) < 800) await sleep(20);
  const openAt800 = await stageOpen();
  van.intent({ type: 'chooseAction', action: 'tax' });
  const asked = Date.now();
  await until('选牌舞台让路', async () => !(await stageOpen()), 40, 25);
  const gone = Date.now() - asked;
  console.log(`Van 征税：落刀第 800ms 时舞台${openAt800 ? '还开着' : '已收起'}；之后 ${gone}ms 内舞台收起`);
  if (plays) assert(openAt800, '落刀到 800ms 时选牌舞台应还开着');
  assert(gone < 1000, `要 Me 回应时选牌舞台应立刻让路（用了 ${gone}ms）`);
  await until('「不质疑」点得到', () => press('^(Do not challenge|不质疑)$'), 30);
  await ui.shot('two-yielded');
  await countYield();

  // 第三局：Me 质疑暗杀、Bot 真有刺客：先为质疑弃一张（不落刀），再为暗杀弃最后一张（落刀、出局）
  await newGame(true);
  await untilBotAssassinates();
  await until('Me 能质疑', async () => {
    if (pub().phase === 'awaitingChallenge') van.intent({ type: 'passChallenge' });
    return press('^(Challenge|质疑)$');
  });
  await until('进入对质', () => pub().phase === 'showdown');
  host.intent({ type: 'revealShowdownCard', cardId: host.state.hand.find((c) => c.role === 'assassin').id });
  await until('为质疑选牌的舞台', lossStage, 150);
  await sleep(800);
  const countChallenge = await confirm('challenge', false);
  await until('为质疑弃牌后舞台收起', async () => !(await stageOpen()), 40, 25);
  const challengeClosed = await elapsed();
  console.log(`为质疑弃牌：舞台在确认后 ${challengeClosed}ms 收起`);
  assert(challengeClosed < 1000, `为质疑弃牌不该落刀、不该多留舞台（${challengeClosed}ms）`);
  await countChallenge();
  await passUntilLossStage();
  const countLast = await confirm('one', true);
  let checked = false;
  while ((await elapsed()) < 1700) {
    await shoot('one');
    if (!checked && (await elapsed()) > 900) {
      checked = true;
      const dead = await has('.seat.self.dead');
      const notice = await noticeText();
      console.log(`落刀到 900ms 时：舞台${(await stageOpen()) ? '开着' : '已收起'}，Me 的座位${dead ? '已' : '还没'}出局，提示「${notice}」`);
      if (plays) assert(!dead && (await stageOpen()) && !/淘汰|eliminated/.test(notice), '落刀播着时座位不该先出局、舞台不该收起、「你被淘汰」不该出现');
    }
  }
  await until('落刀播完、舞台收起', async () => !(await stageOpen()), 40, 25);
  const closedAt = await elapsed();
  if (plays) assert(closedAt >= 1800 && closedAt < 2600, `只剩一张时舞台应在落刀播完（约 1910ms）后收起，实际 ${closedAt}ms`);
  await until('「你被淘汰」', async () => /淘汰|eliminated/.test(await noticeText()), 30);
  const noticeAt = await elapsed();
  console.log(`舞台在确认后 ${closedAt}ms 收起，「你被淘汰」在 ${noticeAt}ms 出现`);
  while ((await elapsed()) < closedAt + 1300) await shoot('one-after');
  assert(await has('.seat.self.dead'), '舞台收起后 Me 的座位应出局');
  assert(await has('.seat.self .seat-out'), '出局的座位应显示「出局」');
  await countLast();
}
