// ui-check 场景：从容节奏。真人 Me（页面）建房当房主，机器人 Bot 加入。
// 断言：房主在名单下看到节奏切换（标准选中）和标准的时限说明；点「从容」后 Bot 收到的 lobby 是从容，说明换成翻倍的时限。
// 开局后 Me 先手，控制区的决策倒计时从 120 秒起走。截图：标准、从容两种大厅，和开局时的倒计时。
// 在 origin/dev 上跑（没有节奏切换）只截标准那张，作对照。
// 用法：pnpm ui-check scripts/ui-check-pace.mjs [截图目录]；英文加 LOCALE=en
export const serverEnv = { STARTING_PLAYER_RANDOM: '0' };

export default async function paceScenario(ui) {
  const assert = (ok, message) => { if (!ok) throw new Error(message); };
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const until = async (what, ok) => {
    for (let i = 0; i < 100; i += 1) {
      if (await ok()) return;
      await sleep(100);
    }
    throw new Error(`超时：${what}`);
  };
  const note = () => ui.evaluate(`document.querySelector('.pace-note')?.textContent ?? null`);

  await ui.goto('/');
  await ui.waitFor('.entry-form');
  await ui.click('^(多人|Multiplayer)$', '.entry-form');
  await ui.waitFor('input');
  await ui.type('input', 'Me');
  await ui.click('Create room|创建房间');
  await ui.waitFor('.roomcode');
  const roomCode = await ui.evaluate(`document.querySelector('.roomcode b').textContent.trim()`);
  const bot = ui.bot();
  let pace = null;
  bot.socket.on('lobby', (m) => (pace = m.pace));
  bot.intent({ type: 'joinRoom', roomCode, name: 'Bot' });
  await bot.next('joined');
  await until('Bot 入座', async () => (await ui.evaluate(`document.querySelectorAll('.playerlist li').length`)) === 2);
  await ui.evaluate(`document.getAnimations().forEach((a) => a.finish())`);
  await ui.shot('lobby-standard');
  if (!(await ui.evaluate(`!!document.querySelector('.pace')`))) return console.log('没有节奏切换（dev），只截标准那张');

  assert(await ui.evaluate(`document.querySelector('.pace button.selected')?.textContent === (document.documentElement.lang === 'en' ? 'Standard' : '标准')`), '标准应是选中的');
  assert(/60.*20/.test(await note()), `标准的时限说明不对：${await note()}`);
  await ui.click('^(Relaxed|从容)$', '.pace');
  await until('Bot 收到从容', () => pace === 'relaxed');
  await until('说明换成从容', async () => /120.*40/.test(await note()));
  await ui.shot('lobby-relaxed');

  await ui.evaluate(`document.querySelector('.start-game').click()`);
  await ui.waitFor('.showcase');
  await ui.evaluate(`document.querySelector('.showcase-overlay').click()`);
  await ui.waitFor('.controls [role="timer"]');
  const seconds = Number((await ui.evaluate(`document.querySelector('.controls [role="timer"]').textContent`)).replace(/\D/g, ''));
  assert(seconds > 100 && seconds <= 120, `开局倒计时应从 120 秒起走：${seconds}`);
  await ui.evaluate(`document.getAnimations().forEach((a) => a.finish())`);
  await ui.shot('game-clock');
}
