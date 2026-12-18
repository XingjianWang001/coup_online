// ui-check 场景：动效档位下的牌局效果（金币逐枚、偷窃、质疑属实和不实、政变、胜利）。两个机器人（Bot、Van）和真人 Me 同桌，
// 机器人按目标行动，一局里依次演到：Me 收入；机器人偷 Me；机器人真声称、Me 质疑失败并选一张失去（角色色光晕）；
// 机器人攒够 7 枚政变另一个机器人（玫瑰飞向目标）；机器人诈唬被 Me 质疑（暗红碎屑、浮尘），直到都出局，Me 赢（金箔）。
// 断言：每一步结束后钱数和服务器一致，途中显示过的数也都在这一步前后的范围里；金币声的次数（完整、精简：每枚一次，被偷那边不响；关闭：每笔一次）；
// 各档播与不播的粒子（完整全有；精简只有飞的金币；关闭什么都没有）。
// 用法：LEVEL=full|lite|off pnpm ui-check scripts/ui-check-motion-effects.mjs [截图目录]；手机加 MOBILE=1 W=390 H=844。
// BEFORE=1：在没有档位的旧版上只截图、不断言档位相关的东西（拍改前用）
export default async function motionEffectsScenario(ui) {
  const LEVEL = process.env.LEVEL ?? 'full';
  const BEFORE = !!process.env.BEFORE;
  const assert = (ok, message) => { if (!ok) throw new Error(message); };
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const until = async (what, check, tries = 150) => {
    for (let i = 0; i < tries; i += 1) {
      const value = await check();
      if (value) return value;
      await sleep(100);
    }
    throw new Error(`超时：${what}`);
  };
  const has = (sel) => ui.evaluate(`!!document.querySelector(${JSON.stringify(sel)})`);
  const press = (pattern) => ui.evaluate(`(() => {
    const b = [...document.querySelectorAll('.controls button:not(:disabled)')].find((b) => new RegExp(${JSON.stringify(pattern)}).test(b.textContent.trim()));
    b?.click();
    return !!b;
  })()`);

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

  // 真点一下页面放行音频，再数金币声：金币音效的音量 0.26，和发牌、翻牌的不同；同时记下出现过的粒子种类
  const box = await ui.evaluate(`(() => { const r = document.querySelector('.header').getBoundingClientRect(); return { x: r.left + 10, y: r.top + r.height / 2 }; })()`);
  for (const type of ['mousePressed', 'mouseReleased']) await ui.cdp('Input.dispatchMouseEvent', { type, ...box, button: 'left', clickCount: 1 });
  await sleep(1500);
  await ui.evaluate(`(() => {
    window.__coins = 0;
    const connect = AudioBufferSourceNode.prototype.connect;
    AudioBufferSourceNode.prototype.connect = function (dest, ...rest) { if (dest instanceof GainNode) this.__gain = dest.gain.value; return connect.call(this, dest, ...rest); };
    const start = AudioBufferSourceNode.prototype.start;
    AudioBufferSourceNode.prototype.start = function (...a) { if (Math.abs((this.__gain ?? 0) - 0.26) < 1e-3) window.__coins += 1; return start.apply(this, a); };
    window.__fx = new Set();
    new MutationObserver((list) => { for (const m of list) for (const n of m.addedNodes) if (n.classList?.contains('fx')) n.classList.forEach((c) => window.__fx.add(c)); })
      .observe(document.body, { childList: true, subtree: true });
    // 每个座位显示过的钱数：逐枚计数的途中也不该越出这一步前后的范围
    window.__shown = {};
    setInterval(() => document.querySelectorAll('[data-seat]').forEach((el) => {
      const text = el.querySelector('.coin-count')?.textContent;
      if (text != null) (window.__shown[el.dataset.seat] ??= new Set()).add(Number(text));
    }), 30);
  })()`);
  const coinSounds = () => ui.evaluate('window.__coins');
  const audioOn = await ui.evaluate(`(() => { const a = new AudioContext(); const s = a.state; a.close(); return s; })()`);

  const pub = () => host.state.pub;
  const bots = new Map([[host.state.playerId, host], [van.state.playerId, van]]);
  const me = await until('Me 的座位', () => pub()?.players.find((p) => p.name === 'Me'));
  const player = (id) => pub().players.find((p) => p.id === id);
  const seat = (id) => `[data-seat="${id}"]`;
  const waitTurn = () => until('下一位行动', () => (pub()?.phase === 'choosingAction' ? pub().currentPlayerId : pub()?.phase === 'gameOver' ? 'over' : null), 300);
  const passAll = async (startedTurn) => {
    for (let i = 0; i < 100 && pub().currentPlayerId === startedTurn && ['awaitingChallenge', 'awaitingBlock'].includes(pub().phase); i += 1) {
      for (const b of bots.values()) b.intent({ type: pub().phase === 'awaitingBlock' ? 'passBlock' : 'passChallenge' });
      await press('^(Do not challenge|Do not block|不质疑|不阻挡)$');
      await sleep(150);
    }
  };
  // 这一手彻底结算完（轮到下一位，或牌局结束）才算数：质疑失败后行动还要过阻挡那一问，钱要到那时才动
  const turnOver = async (startedTurn) => {
    for (let i = 0; i < 200 && pub().phase !== 'gameOver' && !(pub().phase === 'choosingAction' && pub().currentPlayerId !== startedTurn); i += 1) {
      if (['awaitingChallenge', 'awaitingBlock'].includes(pub().phase)) {
        for (const b of bots.values()) b.intent({ type: pub().phase === 'awaitingBlock' ? 'passBlock' : 'passChallenge' });
        await press('^(Do not challenge|Do not block|不质疑|不阻挡)$');
      }
      await sleep(150);
    }
  };
  const stageGone = () => until('舞台收起', async () => !(await has('.stage-overlay[open]')), 200);
  // 钱数等座位动效播完后和服务器一致；金币声按档位核对
  const settle = async (what, before, { stolen = false } = {}) => {
    await stageGone();
    await sleep(1600);
    for (const p of pub().players.filter((p) => p.alive)) {
      const shown = await ui.evaluate(`document.querySelector('${seat(p.id)} .coin-count')?.textContent`);
      assert(Number(shown) === p.coins, `${what}：${p.name} 显示 ${shown}，服务器是 ${p.coins}`);
      const was = before.get(p.id) ?? p.coins;
      const passed = await ui.evaluate(`[...(window.__shown[${JSON.stringify(p.id)}] ?? [])]`);
      const stray = passed.filter((n) => n < Math.min(was, p.coins) || n > Math.max(was, p.coins));
      assert(!stray.length, `${what}：${p.name} 从 ${was} 到 ${p.coins}，途中却显示过 ${stray.join('、')}`);
    }
    await ui.evaluate('window.__shown = {}');
    if (BEFORE || audioOn !== 'running') return;
    const deltas = pub().players.map((p) => p.coins - (before.get(p.id) ?? p.coins)).filter((d) => d !== 0);
    const expected = LEVEL === 'off' ? (deltas.length ? 1 : 0) : deltas.reduce((n, d) => n + (d > 0 ? d : stolen ? 0 : -d), 0);
    const heard = (await coinSounds()) - sounds;
    sounds += heard;
    assert(heard === expected, `${what}：金币声应 ${expected} 次（${LEVEL}），实际 ${heard}`);
    console.log(`  ${what}：金币声 ${heard} 次`);
  };
  let sounds = 0;
  const coinsNow = () => new Map(pub().players.map((p) => [p.id, p.coins]));

  const done = { income: false, steal: false, truth: false, coup: false };
  // 机器人诈唬：挑一个自己手里没有的角色
  const bluff = (bot) => {
    const roles = bot.state.hand.map((c) => c.role);
    if (!roles.includes('duke')) return { type: 'chooseAction', action: 'tax' };
    if (!roles.includes('ambassador')) return { type: 'chooseAction', action: 'exchange' };
    return { type: 'chooseAction', action: 'steal', targetId: me.id };
  };
  // Me 质疑；被质疑的机器人翻牌（真声称翻那张，诈唬随便翻一张）
  const challengeAndReveal = async (bot, role, shot) => {
    await until('Me 能质疑', () => press('^(Challenge|质疑)$'));
    await until('进入对质', () => pub().phase === 'showdown');
    await ui.waitFor('.stage-overlay[open]');
    const card = bot.state.hand.find((c) => c.role === role) ?? bot.state.hand[0];
    bot.intent({ type: 'revealShowdownCard', cardId: card.id });
    // 关闭档翻牌是瞬时的，没有翻转中的那一刻：等过悬念段直接截
    if (LEVEL === 'off') {
      await sleep(2400);
      await ui.shot(shot);
      return;
    }
    await until('翻牌', () => has('.stage-flipper.flipping'), 100);
    await ui.frames(shot, [200, 600, 1000]);
  };

  for (let turn = 0; turn < 40; turn += 1) {
    const current = await waitTurn();
    if (current === 'over') break;
    const before = coinsNow();
    const bot = bots.get(current);
    if (!bot) {
      await until('Me 收入', () => press('^(Income|收入)$'));
      if (!done.income) {
        await until('金币飞', () => has(`${seat(me.id)} .coin-count.bump`));
        if (LEVEL !== 'off') await ui.frames('income', [0, 250, 450]);
      }
      await settle('收入', before);
      done.income = true;
      continue;
    }
    const roles = bot.state.hand.map((c) => c.role);
    const other = [...bots.keys()].find((id) => id !== current && player(id).alive);
    if (!done.steal && player(me.id).coins > 0) {
      bot.intent({ type: 'chooseAction', action: 'steal', targetId: me.id });
      await until('偷窃问询', () => pub().phase !== 'choosingAction');
      await passAll(current);
      await until('偷窃结算', () => has(`${seat(me.id)} .coin-delta.loss`));
      await ui.frames('steal', [0, 200, 400]);
      await settle('偷窃', before, { stolen: true });
      done.steal = true;
    } else if (!done.truth && (roles.includes('duke') || roles.includes('captain'))) {
      const role = roles.includes('duke') ? 'duke' : 'captain';
      bot.intent(role === 'duke' ? { type: 'chooseAction', action: 'tax' } : { type: 'chooseAction', action: 'steal', targetId: me.id });
      await challengeAndReveal(bot, role, 'challenge-truth');
      // Me 质疑失败：自己选一张失去
      await ui.waitFor('.stage-overlay[open] button.stage-slot[aria-disabled="false"]', 15_000);
      await ui.evaluate(`document.querySelector('.stage-overlay button.stage-slot[aria-disabled="false"]').click()`);
      await until('确认弃牌', () => ui.evaluate(`(() => { const b = document.querySelector('.stage-overlay .stage-actions button.primary:not(:disabled)'); b?.click(); return !!b; })()`));
      await turnOver(current);
      await settle('质疑属实', before, { stolen: role === 'captain' });
      done.truth = true;
    } else if (!done.coup && other && bot.state.hand.length && player(current).coins >= 7) {
      bot.intent({ type: 'chooseAction', action: 'coup', targetId: other });
      // 玫瑰 600ms 起飞、约 1060ms 落下：按真实时间截（起飞靠计时器，定格截不到）
      await until('政变', () => has(`${seat(current)} .seat-ghost--coup`));
      const t0 = Date.now();
      for (const ms of [800, 1100, 1350]) {
        await sleep(ms - (Date.now() - t0));
        await ui.shot(`coup-${ms}`);
      }
      const victim = bots.get(other);
      await until('被政变者选牌', () => pub().phase === 'choosingLoss');
      victim.intent({ type: 'resolveLoss', cardId: victim.state.hand[0].id });
      await settle('政变', before);
      done.coup = true;
    } else if (!done.coup && other && player(current).coins < 7) {
      bot.intent({ type: 'chooseAction', action: 'tax' });
      await until('征税问询', () => pub().phase !== 'choosingAction');
      await passAll(current);
      await settle('征税', before);
    } else {
      bot.intent(bluff(bot));
      await challengeAndReveal(bot, null, 'challenge-lie');
      await settle('质疑不实', before);
    }
  }
  await until('牌局结束', () => pub().phase === 'gameOver', 300);
  assert(pub().winnerId === me.id, '这一局应由 Me 赢');
  await sleep(400);
  await ui.frames('victory', [300, 1200, 2400]);
  await sleep(1500);
  await ui.shot('victory-end');
  assert(done.income && done.steal && done.coup, `没演到：${JSON.stringify(done)}`);
  if (!done.truth) console.log('  ⚠️ 两个机器人手里都没有公爵和队长，没演到质疑属实');

  if (BEFORE) return;
  const seen = await ui.evaluate('[...window.__fx]');
  // 两个机器人都出局：完整档还有淘汰的灰烬（第二批）
  const expectSeen = { full: ['fx-coin', 'fx-spark', 'fx-rose', 'fx-ring', 'fx-petal', 'fx-shard', 'fx-dust', 'fx-foil', 'fx-ash', 'fx-ash--ember'], lite: ['fx-coin'], off: [] }[LEVEL];
  const allowed = new Set(['fx', ...expectSeen]);
  for (const c of expectSeen) assert(seen.includes(c), `${LEVEL} 档应出现 ${c}，出现过：${seen.join(' ')}`);
  for (const c of seen) assert(allowed.has(c), `${LEVEL} 档不该出现 ${c}`);
  console.log(`  档位 ${LEVEL}：出现过的粒子 ${seen.join(' ') || '（无）'}；音频 ${audioOn}`);
}
