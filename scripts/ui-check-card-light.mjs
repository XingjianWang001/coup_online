// ui-check 场景：大牌的亚光反光和线条的立体光。指针悬在入口手牌、发牌展示、对质舞台的大牌上时，那张看得见的牌面要亮起高光；
// 打光的线条层平时透明、悬停时显出来（入口手牌只有外框），线条的点光源移到指针处、离开后回到顶灯；
// 翻起时先扫过牌背，转到正面再扫过牌面，翻转中不叠加带阴影的线条。Me 声称公爵征税、机器人质疑，Me 才能在舞台上看到自己的牌面。
// 用法：pnpm ui-check scripts/ui-check-card-light.mjs [截图目录]；减少动态加 REDUCED=1
export default async function cardLightScenario(ui) {
  const assert = (ok, message) => { if (!ok) throw new Error(message); };
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const until = async (what, check) => {
    for (let i = 0; i < 100; i += 1) {
      const value = await check();
      if (value) return value;
      await sleep(100);
    }
    throw new Error(`超时：${what}`);
  };
  const press = (pattern) => ui.evaluate(`(() => {
    const b = [...document.querySelectorAll('.controls button:not(:disabled)')].find((b) => new RegExp(${JSON.stringify(pattern)}).test(b.textContent.trim()));
    b?.click();
    return !!b;
  })()`);
  // 指针移到 target 的左上方，等高光渐显完，读 card 的高光强度（1 为全亮）
  const lit = async (target, card = target) => {
    const r = await ui.evaluate(`(() => { const r = document.querySelector(${JSON.stringify(target)}).getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; })()`);
    for (const f of [0.5, 0.3]) await ui.cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: r.x + r.w * f, y: r.y + r.h * f });
    await sleep(600);
    return ui.evaluate(`getComputedStyle(document.querySelector(${JSON.stringify(card)}), '::after').getPropertyValue('--glow')`);
  };

  await ui.goto('/');
  await ui.waitFor('.entry-hand');
  await ui.evaluate('document.getAnimations().forEach((a) => a.finish())');
  // 打光的线条层：平时透明，牌面和打光前一样；悬停时显出来
  const relief = (card) => ui.evaluate(`getComputedStyle(document.querySelector(${JSON.stringify(card)}).querySelector('.big-card-lit')).opacity`);
  assert((await relief('.entry-slot:nth-child(3)')) === '0', '入口：没悬停时手牌的线条就打了光');
  assert((await lit('.entry-slot:nth-child(3)', '.entry-slot:nth-child(3) .entry-card')) === '1', '入口：悬停的牌没有亮起高光');
  assert((await relief('.entry-slot:nth-child(3)')) === '1', '入口：悬停的牌外框没有打光');
  await ui.shot('card-light-entry');

  const host = ui.bot();
  host.intent({ type: 'createRoom', name: 'Bot' });
  const { roomCode } = await host.next('joined');
  await ui.joinAs('Me', roomCode);
  host.intent({ type: 'startGame' });
  await ui.waitFor('.showcase');
  const sweeps = await ui.evaluate(`document.getAnimations()
    .filter((a) => a.animationName === 'card-sheen')
    .map((a) => a.effect.target.classList.contains('card-back') ? 'back' : 'face').sort()`);
  assert(sweeps.join() === (process.env.REDUCED ? '' : 'back,back,face,face'), `发牌：每张牌正反各扫光一次，减少动态时不扫，实际 ${sweeps}`);
  const ringWidth = () => ui.evaluate(`getComputedStyle(document.querySelector('.showcase-face .medallion')).borderTopWidth`);
  let flippingWidth;
  if (!process.env.REDUCED) {
    const synced = await ui.evaluate(`[...document.querySelectorAll('.showcase-flipper')].every((slot) => {
      const flip = slot.getAnimations().find((a) => a.animationName === 'flip-up').effect.getTiming();
      const sheen = (selector) => slot.querySelector(selector).getAnimations({ subtree: true })
        .find((a) => a.animationName === 'card-sheen').effect.getTiming();
      const back = sheen('.card-back');
      return back.delay === flip.delay && Math.abs(back.delay + back.duration - sheen('.big-card').delay) < 1;
    })`);
    assert(synced, '牌背应从翻起时开始扫光，转到正面时接上牌面扫光');
    const seek = (name, fraction) => ui.evaluate(`(() => {
      const animations = document.querySelector('.showcase').getAnimations({ subtree: true });
      const { delay, duration } = animations.find((a) => a.animationName === '${name}').effect.getTiming();
      for (const a of animations) { a.pause(); a.currentTime = delay + duration * ${fraction}; }
    })()`);
    await seek('card-sheen', 0.5);
    await ui.shot('card-light-back');
    await seek('flip-up', 0.5);
    await ui.shot('card-light-flip');
    const face = await ui.evaluate(`(() => {
      const slot = document.querySelector('.showcase-flipper');
      const lines = getComputedStyle(slot.querySelector('.big-card-lit'));
      return {
        double: getComputedStyle(slot.querySelector('.showcase-face')).zoom === '2',
        single: lines.display === 'none' || lines.opacity === '0',
      };
    })()`);
    assert(face.single && face.double, '发牌翻转时应双倍绘制牌面，文字和图标只画一次');
    // 正面光带经过圆章时，检查角色图标、细框和文字的高光。
    await seek('flip-up', 0.68);
    await ui.shot('card-light-face');
    flippingWidth = await ringWidth();
  }
  await ui.evaluate('document.getAnimations().forEach((a) => a.finish())');
  await ui.cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 2, y: 2 });
  await sleep(500);
  if (flippingWidth) {
    const settledWidth = await ringWidth();
    assert(settledWidth === flippingWidth, `翻牌落定时圆章外圈线宽变化：${flippingWidth} → ${settledWidth}`);
  }
  assert((await relief('.showcase-slot')) === '0', '发牌展示：翻完以后线条没淡回原样');
  assert((await lit('.showcase-slot .big-card')) === '1', '发牌展示：悬停的牌没有亮起高光');
  assert((await relief('.showcase-slot')) === '1', '发牌展示：悬停的牌线条没有打光');
  await ui.shot('card-light-deal');
  // 线条的点光源：悬停时在指针上方（指针停在牌宽 30% 处），离开后回到左上方的顶灯
  const lamp = () => ui.evaluate(`(() => {
    const card = document.querySelector('.showcase-slot .big-card');
    const l = card.querySelector('fePointLight');
    return { x: +l.getAttribute('x'), y: +l.getAttribute('y'), w: card.clientWidth };
  })()`);
  const over = await lamp();
  assert(Math.abs(over.x - over.w * 0.3) < 3, `发牌展示：线条的灯没跟到指针处，x=${over.x}`);
  await ui.cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 2, y: 2 });
  await sleep(600);
  const home = await lamp();
  assert(home.x === -20 && home.y === -80, `发牌展示：指针离开后线条的灯没回到顶灯，(${home.x}, ${home.y})`);
  await ui.evaluate(`document.querySelector('.showcase-overlay').click()`);
  await ui.waitFor('.seat.self .nameplate');
  await until('发牌展示收起', () => ui.evaluate("!document.querySelector('.showcase')"));
  assert((await lit('.seat.opponent .card-back')) === '1', '座位：牌背没有跟随指针反光');

  // 轮到 Me 时征税；轮到机器人就让它收入
  const pub = () => host.state.pub;
  for (;;) {
    const current = await until('下一位行动', () => (pub()?.phase === 'choosingAction' ? pub().currentPlayerId : null));
    if (current !== host.state.playerId) break;
    host.intent({ type: 'chooseAction', action: 'income' });
    await until('轮到 Me', () => pub().currentPlayerId !== current);
  }
  await until('点征税', () => press('^(Tax|征税)'));
  await until('质疑窗口', () => pub().phase !== 'choosingAction');
  host.intent({ type: 'challenge' });
  await ui.waitFor('.stage-slot');
  // 翻开前朝外的是 .stage-down；背过去的 .stage-up 若接了指针，亮的就是看不见的那面
  assert((await lit('.stage-slot', '.stage-slot .stage-down .big-card')) === '1', '对质舞台：悬停的牌面没有亮起高光');
  await ui.shot('card-light-stage');
}
