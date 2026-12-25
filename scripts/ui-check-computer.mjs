// ui-check 场景：电脑玩家。真人独自建房，用标题行的图标按钮加三个电脑（一律普通），第二个切成进阶、第三个切成推理，开局。
// 断言：加人前后添加按钮不挪位置；名单和座位名字旁的电脑徽标按强度有不同的无障碍名称（自己座位没有）；名单行不横向溢出；开局后电脑玩家在时限内自己行动（记录里出现它的行动）。
// 真人先手时电脑要等真人行动，所以轮到真人就点「收入」。
// 用法：pnpm ui-check scripts/ui-check-computer.mjs [截图目录]；英文加 LOCALE=en，手机加 MOBILE=1 W=375 H=812
export default async function computerScenario(ui) {
  const assert = (ok, message) => { if (!ok) throw new Error(message); };
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const count = (sel) => ui.evaluate(`document.querySelectorAll(${JSON.stringify(sel)}).length`);
  const BADGE = '.computer-badge[role=img]';
  const ADD = '.roster-head button.icon-button';
  const labels = (sel) => ui.evaluate(`[...document.querySelectorAll(${JSON.stringify(`${sel} ${BADGE}`)})].map((e) => e.getAttribute('aria-label'))`);
  const addTop = () => ui.evaluate(`document.querySelector(${JSON.stringify(ADD)}).getBoundingClientRect().top`);

  await ui.goto('/');
  await ui.waitFor('.entry-stage button');
  await ui.click('^(多人|Multiplayer)$', '.entry-form');
  await ui.waitFor('input');
  await ui.type('input', 'Me');
  await ui.click('Create room|创建房间');
  await ui.waitFor(ADD);
  const top = await addTop();
  for (const n of [2, 3, 4]) {
    await ui.evaluate(`document.querySelector(${JSON.stringify(ADD)}).click()`);
    for (let i = 0; i < 50 && (await count('.playerlist li')) < n; i += 1) await sleep(100);
  }
  assert((await count('.playerlist li')) === 4, '名单应有 4 位玩家');
  assert((await addTop()) === top, '加人后添加按钮挪了位置');
  const fresh = await labels('.playerlist');
  assert(fresh.length === 3 && fresh.every((l) => /^(Computer player|电脑玩家)$/.test(l)), `新加的电脑应都是普通：${fresh}`);

  // 强度是下拉：改值再发 change，等于用户选了一项
  for (const [row, strength] of [[3, 'strong'], [4, 'deductive']]) {
    await ui.evaluate(`(() => { const s = document.querySelector('.playerlist li:nth-child(${row}) select'); s.value = '${strength}'; s.dispatchEvent(new Event('change', { bubbles: true })); })()`);
  }
  for (let i = 0; i < 50 && new Set(await labels('.playerlist')).size < 3; i += 1) await sleep(100);
  const lobbyLabels = await labels('.playerlist');
  assert(/^(Computer player|电脑玩家)$/.test(lobbyLabels[0]) && /^(Advanced computer player|进阶电脑玩家)$/.test(lobbyLabels[1]) && /^(Deductive computer player|推理电脑玩家)$/.test(lobbyLabels[2]), `名单徽标不对：${lobbyLabels}`);
  const chosen = await ui.evaluate(`[...document.querySelectorAll('.playerlist .roster-controls select')].map((s) => s.value)`);
  assert(chosen.join() === 'standard,strong,deductive', `强度下拉的选中项不对：${chosen}`);
  const overflow = await ui.evaluate(`[...document.querySelectorAll('.playerlist li')].some((li) => li.scrollWidth > li.clientWidth)`);
  assert(!overflow, '名单行横向溢出');
  await ui.shot('computer-lobby');

  await ui.click('Start game|开始游戏');
  await ui.waitFor('.showcase');
  await ui.evaluate(`document.querySelector('.showcase-overlay').click()`);
  await ui.waitFor('.seat.opponent .name');
  const seatLabels = await labels('.seat.opponent .name');
  assert(seatLabels.length === 3 && new Set(seatLabels).size === 3, `三个对手座位的名字旁应有普通、进阶、推理三种电脑徽标：${seatLabels}`);
  assert((await count(`.seat.self ${BADGE}`)) === 0, '自己座位不应有电脑徽标');
  const computers = await ui.evaluate(`[...document.querySelectorAll('.seat.opponent .name')].map((e) => e.textContent.trim())`);

  // 发牌第一步电脑多等 3 s，再加 2–6 s 行动延迟：给 20 s。记录只收结算完的行动，所以别人的声称一律放过
  const acted = `[...document.querySelectorAll('.log-header')].map((e) => e.textContent).find((t) => ${JSON.stringify(computers)}.some((n) => t.replace(/^▸/, '').startsWith(n)))`;
  let action = null;
  for (let i = 0; i < 200 && !action; i += 1) {
    await ui.evaluate(`[...document.querySelectorAll('.controls button:not(:disabled)')].find((b) => /^(Income|收入|Do not challenge|不质疑|Do not block|不阻挡)$/.test(b.textContent.trim()))?.click()`);
    action = await ui.evaluate(acted);
    if (!action) await sleep(100);
  }
  assert(action, `20 s 内没看到电脑玩家（${computers.join('、')}）行动`);
  await ui.evaluate(`document.getAnimations().forEach((a) => a.finish())`);
  await ui.shot('computer-acted');
  console.log('电脑玩家：', computers.join('、'), '| 徽标：', lobbyLabels.join('、'), '| 行动：', action);
}
