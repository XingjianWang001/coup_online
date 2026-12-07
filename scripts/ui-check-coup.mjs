// ui-check 场景：政变的纹章玫瑰。Bot、Van（机器人）和真人 Me 同桌，牌和先手固定。
// - Me 的回合：政变气泡里币 7 旁有一朵金色玫瑰，别的行动气泡没有；
// - Bot 征税两次攒够金币后对 Me 政变：Bot 的座位上出现玫瑰背后灵，播完之前 Me 的选牌界面不开，Me 的座位没有效果；
// - Me 选一张、确认：牌上滴漆、盖印，印留在牌上；停一下后弃掉的就是选的那张。
// 截图用 ui.frames 定格动画中间帧。
// 用法：pnpm ui-check scripts/ui-check-coup.mjs [截图目录]；手机加 MOBILE=1 W=390 H=844，减少动态加 REDUCED=1
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';

export const serverEnv = {
  STARTING_PLAYER_RANDOM: '0',
  HANDS: JSON.stringify([['duke', 'captain'], ['ambassador', 'assassin'], ['duke', 'contessa']]),
};

export default async function coupScenario(ui) {
  const MOBILE = !!process.env.MOBILE;
  const REDUCED = !!process.env.REDUCED;
  const assert = (ok, message) => { if (!ok) throw new Error(message); };
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const until = async (what, check, tries = 100) => {
    for (let i = 0; i < tries; i += 1) {
      const value = await check();
      if (value) return value;
      await sleep(100);
    }
    throw new Error(`超时：${what}`);
  };
  const has = (sel) => ui.evaluate(`!!document.querySelector(${JSON.stringify(sel)})`);
  // 控制区换内容后有短暂 inert（CONTROLS_ARM_MS）：按钮没反应就再点
  const press = (pattern) => ui.evaluate(`(() => {
    const b = [...document.querySelectorAll('.controls button:not(:disabled)')].find((b) => new RegExp(${JSON.stringify(pattern)}).test(b.textContent.trim()));
    b?.click();
    return !!b;
  })()`);

  const host = ui.bot();
  host.intent({ type: 'createRoom', name: 'Bot' });
  const { roomCode } = await host.next('joined');
  const van = ui.bot();
  van.intent({ type: 'joinRoom', roomCode, name: 'Van' });
  await van.next('joined');
  await ui.joinAs('Me', roomCode);
  host.intent({ type: 'startGame' });
  await ui.waitFor('.showcase');
  await ui.evaluate(`document.querySelector('.showcase-overlay').click()`);
  await ui.waitFor('.seat.self .nameplate');

  const pub = () => host.state.pub;
  const me = await until('Me 的座位', () => pub()?.players.find((p) => p.name === 'Me'));
  const turnOf = (id) => until(`轮到 ${id}`, () => pub().phase === 'choosingAction' && pub().currentPlayerId === id);
  // 问询窗口：机器人都放弃；Me 若有按钮也放弃
  const everyonePasses = async (startedTurn) => {
    for (let i = 0; i < 100 && pub().currentPlayerId === startedTurn && pub().phase !== 'choosingAction'; i += 1) {
      for (const b of [host, van]) b.intent({ type: 'passChallenge' });
      await press('^(Do not challenge|不质疑)$');
      await sleep(150);
    }
  };
  // 一轮：Bot 征税，Van 收入，然后轮到 Me
  const round = async () => {
    await turnOf(host.state.playerId);
    host.intent({ type: 'chooseAction', action: 'tax' });
    await until('Bot 征税的问询', () => pub().phase !== 'choosingAction');
    await everyonePasses(host.state.playerId);
    await turnOf(van.state.playerId);
    van.intent({ type: 'chooseAction', action: 'income' });
    await turnOf(me.id);
  };

  // ---- 政变气泡：金币不够、按钮置灰时也能看 ----
  await round();
  await until('行动按钮', () => has('.controls .action-tip-anchor'));
  await sleep(700); // 控制区入场动画和 inert
  const coupAnchor = `[...document.querySelectorAll('.action-tip-anchor')].find((a) => /^(Coup|政变)/.test(a.querySelector('button').textContent.trim()))`;
  const at = await ui.evaluate(`(() => { const r = ${coupAnchor}.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
  if (MOBILE) await ui.cdp('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [at] });
  else await ui.cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: at.x, y: at.y });
  await sleep(700);
  assert(await ui.evaluate(`!!${coupAnchor}.querySelector('.action-tip .rose')`), '政变气泡里没有玫瑰');
  assert(!(await ui.evaluate(`[...document.querySelectorAll('.action-tip-anchor')].some((a) => a !== ${coupAnchor} && a.querySelector('.rose'))`)), '别的行动气泡里不该有玫瑰');
  await ui.shot('coup-tip');
  const tip = await ui.evaluate(`(() => { const r = ${coupAnchor}.querySelector('.action-tip').getBoundingClientRect(); return { x: r.left - 40, y: r.top - 16, width: r.width + 80, height: r.height + 80 }; })()`);
  const { data } = await ui.cdp('Page.captureScreenshot', { format: 'png', clip: { ...tip, scale: 3 } });
  writeFileSync(join(ui.out, 'coup-tip-zoom.png'), Buffer.from(data, 'base64'));
  if (MOBILE) await ui.cdp('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  else await ui.cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 5, y: 5 });
  await until('Me 收入', () => press('^(Income|收入)'));

  // ---- Bot 对 Me 政变：背后灵播完才开选牌界面 ----
  await round();
  await until('Me 再收入', () => press('^(Income|收入)'));
  await turnOf(host.state.playerId);
  host.intent({ type: 'chooseAction', action: 'coup', targetId: me.id });
  await until('Bot 座位上的玫瑰背后灵', () => has(`[data-seat="${host.state.playerId}"] .seat-ghost--coup`));
  assert(!(await has('dialog.stage-overlay')), '背后灵还在播，选牌界面不该打开');
  assert(!(await has('.seat.self .seat-ghost')), '目标座位不该有效果');
  await ui.frames('coup-ghost', REDUCED ? [100, 340, 700] : [60, 300, 700, 1100]);
  await ui.waitFor('dialog.stage-overlay');
  await sleep(500);
  await ui.shot('coup-loss-open');

  // ---- 落印：选中没有额外效果；确认后滴漆、盖印，弃掉的是选的那张 ----
  await ui.evaluate(`document.querySelectorAll('dialog.stage-overlay .stage-slot')[1].click()`);
  await sleep(450);
  assert((await ui.evaluate(`[...document.querySelectorAll('.stage-seal > *')].every((el) => getComputedStyle(el).opacity === '0')`)), '确认之前漆印不该看得见');
  await ui.shot('coup-loss-picked');
  // 确认后动画立刻开始：同一段脚本里点击并暂停，再逐帧定位
  await ui.evaluate(`(async () => { [...document.querySelectorAll('dialog.stage-overlay button.primary')].at(-1).click(); await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))); document.getAnimations().forEach((a) => a.pause()); })()`);
  await ui.frames('coup-seal', REDUCED ? [120, 240] : [150, 430, 600, 700, 1040]);
  await until('选牌界面收起', async () => !(await has('dialog.stage-overlay')));
  const revealed = pub().players.find((p) => p.id === me.id).revealed;
  assert(revealed.length === 1 && revealed[0] === 'contessa', `弃掉的应是选中的女伯爵，实际 ${JSON.stringify(revealed)}`);
  await sleep(600);
  await ui.shot('coup-after');
}
