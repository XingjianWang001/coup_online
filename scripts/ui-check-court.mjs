// 宫廷：点座位偷窃，对手用队长阻挡，放过后从六人局进入双人残局。
// pnpm ui-check scripts/ui-check-court.mjs [截图目录]
export const serverEnv = { STARTING_PLAYER_RANDOM: '0.99' };

export default async function courtScenario(ui) {
  const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
  await ui.goto('/');
  await ui.waitFor('.entry-hand');
  await ui.click('^(设置|Settings)$', '.entry-form');
  await ui.waitFor('input[value=court]');
  await ui.evaluate("document.querySelector('input[value=court]').click()");
  await ui.click('^(关闭|Close)', '.settings-panel');
  const bots = [];
  let roomCode;
  for (const name of ['Mia', 'Leo', 'Ada', 'Ray', 'Zoe']) {
    const bot = ui.bot();
    bot.intent(roomCode ? { type: 'joinRoom', name, roomCode } : { type: 'createRoom', name });
    roomCode = (await bot.next('joined')).roomCode;
    bots.push(bot);
  }
  const [host, target] = bots;
  await ui.joinAs('Me', roomCode);
  host.intent({ type: 'startGame' });
  await ui.waitFor('.showcase-overlay');
  const unlit = await ui.evaluate(`['.showcase .big-card', '.showcase .card-back'].every(selector =>
    getComputedStyle(document.querySelector(selector), '::after').display === 'none')`);
  if (!unlit) throw new Error('宫廷发牌时正面和牌背都不应有反光层');
  await ui.evaluate("document.querySelector('.showcase-overlay').click()");
  await ui.waitFor('.controls-body:not([inert]) #action-heading');
  await ui.click('^(偷窃|Steal)$', '.controls');
  await ui.waitFor('.opponent .seat-pick');
  await pause(380);
  const spot = await ui.evaluate(`(() => {
    if (document.querySelectorAll('.seat-pick').length !== 5 || document.querySelector('.self .seat-pick')) throw new Error('可选座位不符');
    const seat = [...document.querySelectorAll('.opponent')].find(el => el.querySelector('.name').textContent === 'Leo');
    const r = seat.querySelector('.card-back').getBoundingClientRect();
    return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
  })()`);
  await ui.shot('targets');
  if (process.env.MOBILE) {
    await ui.cdp('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [spot] });
    await ui.cdp('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  } else {
    for (const type of ['mousePressed', 'mouseReleased']) {
      await ui.cdp('Input.dispatchMouseEvent', { type, ...spot, button: 'left', clickCount: 1 });
    }
  }
  await ui.waitFor('.seat.targeted');
  const until = async predicate => {
    for (let i = 0; i < 100; i++) {
      if (predicate(host.state.pub)) return;
      await pause(50);
    }
    throw new Error('牌局没有进入预期阶段，当前为 ' + host.state.pub.phase);
  };
  await until(s => s.phase === 'awaitingChallenge');
  if (host.state.pub.pending.targetId !== target.state.playerId) throw new Error('偷窃目标错误');
  for (const bot of bots) bot.intent({ type: 'passChallenge' });
  await until(s => s.phase === 'awaitingBlock');
  target.intent({ type: 'block', role: 'captain' });
  await ui.waitFor('.controls-body:not([inert]) #challenge-heading');
  const prompt = await ui.evaluate("document.querySelector('#challenge-heading').textContent");
  if (!prompt.includes('Leo') || !/队长|Captain/.test(prompt)) throw new Error('质疑对象错误 ' + prompt);
  await ui.waitFor('.narration .prior-action');
  await ui.shot('block-claim');
  await ui.click('^(不质疑|Do not challenge)$', '.controls');
  for (const bot of bots) if (bot !== target) bot.intent({ type: 'passChallenge' });
  await until(s => s.phase === 'choosingAction');
  for (const bot of bots.slice(1)) bot.intent({ type: 'leaveRoom' });
  await ui.waitFor('[data-duel] .opponent.dead');
  await pause(1100);
  const visible = await ui.evaluate(`(() => {
    const dead = [...document.querySelectorAll('.opponent.dead')];
    const rival = document.querySelector('.opponent:not(.dead)').getBoundingClientRect();
    return dead.length === 4 && dead.every(el => el.getBoundingClientRect().bottom <= rival.top && el.querySelectorAll('.card.unavailable').length === 2)
      && rival.bottom <= document.querySelector('.narration').getBoundingClientRect().top + 1;
  })()`);
  if (!visible) throw new Error('残局明牌缺失或座位重叠');
  await ui.shot('duel');
}
