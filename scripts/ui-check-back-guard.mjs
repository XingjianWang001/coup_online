// 返回键防误退（CONTEXT.md「离开房间」）：牌局进行中按返回不离开页面，先弹离开确认；取消后再按照样拦得住，
// 确认就离开房间回到入口。牌局一结束就不再拦，垫的那条历史记录也退掉。截按返回后弹出的确认。
// 用法：pnpm ui-check scripts/ui-check-back-guard.mjs [截图目录]（手机宽度加 MOBILE=1 W=393 H=780）
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function startDuel(ui, hostName) {
  const host = ui.bot();
  host.intent({ type: 'createRoom', name: hostName });
  const { roomCode } = await host.next('joined');
  await ui.joinAs('Me', roomCode);
  host.intent({ type: 'startGame' });
  await ui.waitFor('.showcase');
  await ui.evaluate(`document.querySelector('.showcase-overlay').click()`);
  await ui.waitFor('.table');
  return host;
}

export default async function (ui) {
  const confirm = `document.querySelector('dialog[role="alertdialog"][open]')`;
  const guarded = () => ui.evaluate(`!!history.state?.coupGuard`);
  const back = async () => {
    await ui.evaluate(`history.back()`);
    await sleep(500);
  };

  await startDuel(ui, 'Ada');
  if (!(await guarded())) throw new Error('牌局开始后没有垫历史记录');
  await back();
  await ui.shot('back-in-game');
  if (!(await ui.evaluate(`!!${confirm}`))) throw new Error(`按返回没有弹离开确认，页面在 ${await ui.evaluate('location.href')}`);

  // 取消：还在牌局里，再按返回照样拦得住
  await ui.click('^取消$|^Cancel$', 'dialog[open]');
  await sleep(300);
  if (await ui.evaluate(`!!${confirm}`)) throw new Error('取消后确认没关');
  if (!(await ui.evaluate(`!!document.querySelector('.table')`)) || !(await guarded())) throw new Error('取消后不在牌局里了，或没有再垫回去');
  await back();
  if (!(await ui.evaluate(`!!${confirm}`))) throw new Error('第二次按返回没拦住');

  // 确认：离开房间回到入口，垫的那条退掉
  await ui.click('^确认离开$|^Leave', 'dialog[open]');
  await ui.waitFor('.entry-form');
  await sleep(500);
  if (await guarded()) throw new Error('离开房间后垫的那条还在');

  // 牌局结束：对手离开，我获胜，不再拦
  const bea = await startDuel(ui, 'Bea');
  if (!(await guarded())) throw new Error('第二局没有垫历史记录');
  bea.intent({ type: 'leaveRoom' });
  await ui.waitFor('.seat.winner');
  await sleep(500);
  if (await guarded()) throw new Error('牌局结束后垫的那条还在');
  console.log('✔ 返回键：牌局中先弹离开确认，取消后照样拦，确认后离开；牌局结束不再拦');
}
