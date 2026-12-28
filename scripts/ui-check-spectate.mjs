// ui-check 场景：观战（CONTEXT.md）。机器人 Host 建房，机器人 Pat 加入，Host 开局；真人 Me（页面）凭加入链接在牌局中进房。
// 断言：Me 观战：牌桌上两个座位、没有自己的座位，控制区标着在观战并照常显示等待行和倒计时，没有表态面板；Pat 离开、Host 获胜后 Host 再来一局，Me 在大厅名单里。
// 接着 Host 开下一局（Me 在打），机器人 Xia 牌局中进房：Me 看到「Xia 进来观战」的提示条。
// 截图：观战的牌桌、再来一局后的大厅、提示条。在 origin/dev 上跑只截加入时的报错（那时牌局中进不了房）。
// 用法：pnpm ui-check scripts/ui-check-spectate.mjs [截图目录]；英文加 LOCALE=en；手机加 MOBILE=1 W=375 H=812
export const serverEnv = { STARTING_PLAYER_RANDOM: '0' };

export default async function spectateScenario(ui) {
  const assert = (ok, message) => { if (!ok) throw new Error(message); };
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const until = async (what, ok, tries = 100) => {
    for (let i = 0; i < tries; i += 1) {
      if (await ok()) return;
      await sleep(100);
    }
    throw new Error(`超时：${what}`);
  };
  const count = (sel) => ui.evaluate(`document.querySelectorAll(${JSON.stringify(sel)}).length`);
  const text = (sel) => ui.evaluate(`document.querySelector(${JSON.stringify(sel)})?.textContent ?? ''`);

  const host = ui.bot();
  let seated = 0;
  host.socket.on('lobby', (m) => (seated = m.players.length));
  host.intent({ type: 'createRoom', name: 'Host' });
  const { roomCode } = await host.next('joined');
  const pat = ui.bot();
  pat.intent({ type: 'joinRoom', roomCode, name: 'Pat' });
  await pat.next('joined');
  await until('两人入座', () => seated === 2);
  host.intent({ type: 'startGame' });
  await until('开局', () => !!host.state.pub);

  // 牌局中凭加入链接进房
  await ui.goto(`/?room=${roomCode}`);
  await ui.waitFor('input');
  await ui.type('input', 'Me');
  await ui.click('Join|加入');
  await until('进了牌桌或报错', async () => (await count('.table')) > 0 || (await count('.error')) > 0);
  if (await count('.error')) {
    await ui.shot('join-error');
    return console.log('牌局中进不了房（dev）：', await text('.error'));
  }
  await ui.evaluate(`document.getAnimations().forEach((a) => a.finish())`);
  await sleep(300);
  assert((await count('.seat.opponent')) === 2 && (await count('.seat.self')) === 0, '观战时应只有两个对手座位、没有自己的座位');
  // 控制区的等待行开头是眼睛图标（可访问名称是那句「在观战」），后面照常是在等谁、还剩几秒
  const spectating = await ui.evaluate(`document.querySelector('.controls-body .spectating')?.getAttribute('aria-label') ?? ''`);
  assert(/观战|watching/.test(spectating), `控制区应标着在观战：${spectating}`);
  assert((await count('.controls-body [role="timer"]')) === 1, '观战时也应看到在等谁的倒计时');
  assert((await count('.reaction-toggle')) === 0, '观战时不该有表态按钮');
  await ui.shot('spectator');

  // Pat 离开，Host 获胜；Host 再来一局，Me 入座
  pat.intent({ type: 'leaveRoom' });
  await until('牌局结束', () => host.state.pub?.phase === 'gameOver');
  host.intent({ type: 'rematch' });
  await until('回到大厅', async () => (await count('.playerlist li')) > 0);
  const roster = await ui.evaluate(`[...document.querySelectorAll('.playerlist li')].map((li) => li.textContent.trim())`);
  assert(roster.some((name) => /^Me/.test(name)), `再来一局后 Me 应在名单里：${roster}`);
  await ui.shot('lobby-after-rematch');

  // 下一局 Me 在打，Xia 牌局中进来观战
  host.intent({ type: 'startGame' });
  await ui.waitFor('.showcase');
  await ui.evaluate(`document.querySelector('.showcase-overlay').click()`);
  for (let quiet = 0; quiet < 2; quiet = (await count('.notice')) ? 0 : quiet + 1) await sleep(1_000); // 「牌局开始」放完
  const xia = ui.bot();
  xia.intent({ type: 'joinRoom', roomCode, name: 'Xia' });
  await xia.next('joined');
  await until('提示条', async () => /Xia/.test(await text('.notice')), 50);
  await sleep(400);
  await ui.shot('spectator-notice');
  console.log('提示条：', await text('.notice'));
}
