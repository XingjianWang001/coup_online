// ui-check 场景：刺杀的落刀和淘汰（动效第二批 PR A）。两个机器人（Bot、Van）和真人 Me 同桌，按座位顺序 Bot → Van → Me，
// Bot 攒够 3 枚就暗杀 Me，Me 不质疑、不阻挡，在选牌舞台里选一张失去：
// - 第一次 Me 有两张牌：确认那一刻弃牌意图已发出（机器人收到的公开状态里 Me 已翻开那张），选牌舞台还留着播落刀；
//   落刀途中另一张牌不动；落到一半（约 800ms）时 Van 立刻征税，问询窗口要 Me 回应：舞台立刻收起让路，「不质疑」点得到。
// - 第二次 Me 只剩一张：落刀整段播完舞台才收起；落刀途中 Me 的座位还不算出局，收起后才下沉、出现「出局」。
// 关闭档：没有匕首，舞台随牌局状态立刻收起，座位立刻出局（同 origin/dev）。
// 截图按确认那一刻起真实经过的毫秒标（拍之前读的时间，截图本身还要几十毫秒）。
// 用法：LEVEL=full|lite|off pnpm ui-check scripts/ui-check-motion-stab.mjs [截图目录]；手机加 MOBILE=1 W=390 H=844。
// BEFORE=1：在 origin/dev 上只走流程、截同样的图，不断言新行为（拍改前用）
export default async function motionStabScenario(ui) {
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
  const press = (pattern) => ui.evaluate(`(() => {
    const b = [...document.querySelectorAll('.controls button:not(:disabled)')].find((b) => new RegExp(${JSON.stringify(pattern)}).test(b.textContent.trim()));
    b?.click();
    return !!b;
  })()`);
  const stageOpen = () => has('dialog.stage-overlay[open]');

  await ui.goto('/');
  await ui.waitFor('.entry-hand');
  if (!BEFORE) await ui.evaluate(`localStorage.setItem('coup.motion', ${JSON.stringify(LEVEL)})`);
  const host = ui.bot();
  host.intent({ type: 'createRoom', name: 'Bot' });
  const { roomCode } = await host.next('joined');
  const van = ui.bot();
  van.intent({ type: 'joinRoom', roomCode, name: 'Van' });
  await van.next('joined');
  await ui.joinAs('Me', roomCode);
  if (!BEFORE) assert((await ui.evaluate('document.documentElement.dataset.motion')) === LEVEL, `档位没挂上：${LEVEL}`);
  host.intent({ type: 'startGame' });
  await ui.waitFor('.showcase');
  await ui.evaluate(`document.querySelector('.showcase-overlay').click()`);
  await ui.waitFor('.seat.self .nameplate');
  await ui.evaluate(`(() => {
    window.__kris = 0;
    new MutationObserver((list) => { for (const m of list) for (const n of m.addedNodes) if (n.classList?.contains('fx-kris')) window.__kris += 1; })
      .observe(document.body, { childList: true, subtree: true });
  })()`);

  const pub = () => host.state.pub;
  const me = await until('Me 的座位', () => pub()?.players.find((p) => p.name === 'Me'));
  const player = (id) => pub().players.find((p) => p.id === id);
  const waitTurn = () => until('下一位行动', () => (pub()?.phase === 'choosingAction' ? pub().currentPlayerId : pub()?.phase === 'gameOver' ? 'over' : null), 300);
  const moved = (from) => until('轮到下一位', () => pub().phase === 'gameOver' || (pub().phase === 'choosingAction' && pub().currentPlayerId !== from), 300);
  const elapsed = () => ui.evaluate('Math.round(performance.now() - window.__t0)');
  const shoot = async (label) => ui.shot(`${label}-${String(await elapsed()).padStart(4, '0')}`);

  // Bot 暗杀 Me：Me 不质疑、不阻挡，等选牌舞台打开
  async function assassinateMe() {
    host.intent({ type: 'chooseAction', action: 'assassinate', targetId: me.id });
    await until('Me 的选牌舞台', async () => {
      if (pub().phase === 'awaitingChallenge') van.intent({ type: 'passChallenge' });
      await press('^(Do not challenge|Do not block|不质疑|不阻挡)$');
      return has('dialog.stage-overlay[open] .stage-slot');
    });
    await sleep(800);
  }
  // 选第一张、确认；从确认那一刻计时。返回确认前另一张牌的位置
  async function confirm(label) {
    await ui.shot(`${label}-choosing`);
    await ui.evaluate(`document.querySelector('.stage-slot').click()`);
    await sleep(150);
    const before = player(me.id).revealed.length;
    await ui.evaluate(`(() => {
      window.__t0 = performance.now();
      [...document.querySelectorAll('.stage-actions button')].find((b) => !b.disabled).click();
    })()`);
    // 弃牌意图立刻发出：别的玩家收到的公开状态里 Me 已翻开这张
    await until('弃牌生效', () => player(me.id).revealed.length > before, 40, 25);
    const sentAt = await elapsed();
    const open = await stageOpen();
    console.log(`${label}：确认后 ${sentAt}ms 别人已看到弃牌，此时选牌舞台${open ? '还开着' : '已收起'}`);
    if (plays) assert(open && sentAt < 1000, `${label}：弃牌应在落刀播完前就生效（${sentAt}ms，舞台${open ? '开着' : '已收起'}）`);
  }

  let step = 'yield';
  for (let turn = 0; turn < 40 && step !== 'done'; turn += 1) {
    const current = await waitTurn();
    if (current === 'over') break;
    if (current === me.id) {
      await until('Me 的行动按钮', () => press('^(Income|收入)'));
      await moved(current);
      continue;
    }
    const bot = current === host.state.playerId ? host : van;
    if (bot === host && player(current).coins >= 3) {
      await assassinateMe();
      if (step === 'yield') {
        // 第一次：两张牌。落刀途中另一张牌不动，到一半时 Van 立刻征税，要 Me 回应
        await ui.evaluate(`(() => {
          const other = document.querySelector('.stage-cell:nth-child(2) .stage-card');
          const start = other.getBoundingClientRect();
          window.__still = new Promise((done) => {
            let max = 0;
            const t = performance.now();
            const read = () => {
              const r = other.isConnected ? other.getBoundingClientRect() : start;
              max = Math.max(max, Math.abs(r.left - start.left), Math.abs(r.top - start.top));
              if (performance.now() - t < 700) requestAnimationFrame(read); else done(+max.toFixed(2));
            };
            requestAnimationFrame(read);
          });
        })()`);
        await confirm('two');
        while ((await elapsed()) < 700) await shoot('two');
        const still = await ui.evaluate('window.__still');
        console.log(`另一张牌在落刀的前 700ms 里最多移动 ${still}px`);
        if (plays) assert(still < 0.5, `落刀途中另一张牌动了 ${still}px`);
        await until('轮到 Van', () => pub().phase === 'choosingAction' && pub().currentPlayerId === van.state.playerId);
        while ((await elapsed()) < 800) await sleep(20);
        const stillOpen = await stageOpen();
        van.intent({ type: 'chooseAction', action: 'tax' });
        const asked = Date.now();
        await until('选牌舞台让路', async () => !(await stageOpen()), 40, 25);
        const gone = Date.now() - asked;
        console.log(`Van 征税：落刀第 800ms 时舞台${stillOpen ? '还开着' : '已收起'}；之后 ${gone}ms 内舞台收起`);
        if (plays) assert(stillOpen, '落刀到 800ms 时选牌舞台应还开着');
        assert(gone < 1000, `要 Me 回应时选牌舞台应立刻让路（用了 ${gone}ms）`);
        await until('「不质疑」点得到', () => press('^(Do not challenge|不质疑)$'), 30);
        await ui.shot('two-yielded');
        host.intent({ type: 'passChallenge' });
        await moved(van.state.playerId);
        step = 'eliminate';
      } else {
        // 第二次：只剩一张，这一刀让 Me 出局。落刀整段播完舞台才收起，座位在那之后才出局
        await confirm('one');
        let checkedSeat = false;
        while ((await elapsed()) < 1700) {
          await shoot('one');
          if (!checkedSeat && (await elapsed()) > 900) {
            checkedSeat = true;
            const dead = await has('.seat.self.dead');
            console.log(`落刀到 900ms 时：舞台${(await stageOpen()) ? '开着' : '已收起'}，Me 的座位${dead ? '已' : '还没'}出局`);
            if (plays) assert(!dead && (await stageOpen()), '落刀播着时 Me 的座位不该先出局、舞台不该收起');
          }
        }
        await until('落刀播完、舞台收起', async () => !(await stageOpen()), 30);
        const closedAt = await elapsed();
        console.log(`舞台在确认后 ${closedAt}ms 收起，出过 ${await ui.evaluate('window.__kris')} 把匕首`);
        if (plays) assert(closedAt >= 1800 && closedAt < 2600, `只剩一张时舞台应在落刀播完（约 1910ms）后收起，实际 ${closedAt}ms`);
        while ((await elapsed()) < closedAt + 1300) await shoot('one-after');
        assert(await has('.seat.self.dead'), '舞台收起后 Me 的座位应出局');
        assert(await has('.seat.self .seat-out'), '出局的座位应显示「出局」');
        step = 'done';
      }
      continue;
    }
    bot.intent({ type: 'chooseAction', action: 'income' });
    await moved(current);
  }
  assert(step === 'done', `没演完：停在 ${step}`);
  const daggers = await ui.evaluate('window.__kris');
  if (!BEFORE) assert(daggers === (plays ? 2 : 0), `应出现 ${plays ? 2 : 0} 把匕首（每次落刀一把），实际 ${daggers}`);
}
