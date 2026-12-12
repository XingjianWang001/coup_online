// pnpm ui-check scripts/ui-check-timeout.mjs
// 真人不回应外援。服务器超时后，暂扣发给页面的消息，旧按钮不能重新可点。
export const serverEnv = { STARTING_PLAYER_RANDOM: '0' };

export default async function timeoutScenario(ui) {
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  await ui.cdp('Page.enable');
  await ui.cdp('Page.addScriptToEvaluateOnNewDocument', { source: `
    window.WebSocket = class extends WebSocket {
      constructor(...args) {
        super(...args);
        this.addEventListener('message', (event) => {
          if (!window.deferred) return;
          event.stopImmediatePropagation();
          window.deferred.push(() => this.dispatchEvent(new MessageEvent('message', { data: event.data })));
        });
      }
    };
  ` });
  const bot = ui.bot();
  bot.intent({ type: 'createRoom', name: 'Bot' });
  const { roomCode } = await bot.next('joined');
  await ui.joinAs('Me', roomCode);
  bot.intent({ type: 'startGame' });
  await ui.waitFor('.showcase-overlay');
  await ui.evaluate("document.querySelector('.showcase-overlay').click()");
  bot.intent({ type: 'chooseAction', action: 'foreignAid' });
  await ui.waitFor('.controls .role-btn');
  await ui.evaluate('window.deferred = []');
  for (let i = 0; i < 240 && bot.state.pub.phase === 'awaitingBlock'; i++) await sleep(100);
  if (bot.state.pub.phase !== 'choosingAction') throw new Error('外援未超时结算');
  await sleep(1000);
  await ui.shot('timeout');
  if (!await ui.evaluate("!!document.querySelector('.controls-body[inert] .timeout-pick')")) throw new Error('超时后旧按钮应保持锁定和高亮');
  await ui.evaluate('(() => { const pending = window.deferred; window.deferred = null; pending.forEach(send => send()); })()');
  await ui.waitFor('.controls-body:not([inert]) .actions');
}
