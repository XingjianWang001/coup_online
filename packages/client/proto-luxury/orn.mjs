// PROTOTYPE, throwaway. Run: pnpm ui-check packages/client/proto-luxury/orn.mjs [out]（每个画面拍现状 -0 和 B 档材质 + 花纹 -orn）
// 花纹原型：在真实界面里注入 luxury-prototype.css，每个画面拍「现状」和「B 档材质 + 花纹」两张。
import { readFileSync } from 'node:fs';
import { icons } from './wall.mjs';
const ICONS = icons(0.06); // 墙面暗花：线描角色图标 6%

const CSS = readFileSync(new URL('../src/luxury-prototype.css', import.meta.url), 'utf8');
const a = 0.1; // B 档颗粒
const NOISE = `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='180' height='180'%3E%3Cfilter id='d'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.85' numOctaves='3' stitchTiles='stitch'/%3E%3CfeColorMatrix values='0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 ${2 * a} 0 0 0 ${-a}'/%3E%3C/filter%3E%3Cfilter id='l'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.85' numOctaves='3' stitchTiles='stitch'/%3E%3CfeColorMatrix values='0 0 0 0 1 0 0 0 0 1 0 0 0 0 1 ${-2 * a} 0 0 0 ${a}'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23d)'/%3E%3Crect width='100%25' height='100%25' filter='url(%23l)'/%3E%3C/svg%3E")`;

export default async (ui) => {
  const apply = (on) => ui.evaluate(`(() => {
    if (!document.getElementById('lux-css')) {
      const s = document.createElement('style'); s.id = 'lux-css'; s.textContent = ${JSON.stringify(CSS)}; document.head.append(s);
      document.body.insertAdjacentHTML('afterbegin', '<svg width="0" height="0" style="position:absolute"><linearGradient id="lux-brass" x1="0" y1="0" x2="0" y2="1"><stop class="hi" offset="0"/><stop class="mid" offset="0.5"/><stop class="lo" offset="1"/></linearGradient></svg>');
    }
    const r = document.documentElement;
    if (${on}) { r.dataset.lux = 'B'; r.dataset.orn = ''; r.style.setProperty('--lux-noise', ${JSON.stringify(NOISE)}); r.style.setProperty('--orn-icons', ${JSON.stringify(ICONS)}); }
    else { delete r.dataset.lux; delete r.dataset.orn; }
    return 1;
  })()`);
  const settle = () => ui.evaluate(`document.getAnimations().forEach((a) => a.finish())`);
  const pair = async (name) => {
    await settle();
    await apply(false);
    await ui.shot(`${name}-0`);
    await apply(true);
    await ui.shot(`${name}-orn`);
  };

  await ui.goto('/');
  await ui.waitFor('.entry-form');
  await new Promise((r) => setTimeout(r, 600));
  await pair('1-entry');
  await ui.click('^多人$');
  await ui.waitFor('.divider');
  await new Promise((r) => setTimeout(r, 600));
  await pair('1b-join');

  await ui.click('^规则$|^Rules$');
  await ui.waitFor('.panel.rules');
  await pair('2-rules');

  const host = ui.bot();
  const joined = host.next('joined');
  host.intent({ type: 'createRoom', name: 'Bot' });
  const { roomCode } = await joined;
  const seated = (async () => { while ((await host.next('lobby')).players.length < 2); })();
  await ui.joinAs('Me', roomCode);
  await seated;
  await pair('3-lobby');

  const started = host.next('publicState');
  host.intent({ type: 'startGame' });
  await started;
  await ui.waitFor('.showcase');
  await pair('4-deal');
  await ui.click('^确认$|^Confirm$');
  await new Promise((r) => setTimeout(r, 500));
  await pair('5-table');

  // 让机器人声称公爵征税，我来质疑，进对峙
  if (host.state.pub.currentPlayerId !== host.state.playerId) {
    const next = host.next('publicState');
    await ui.click('^收入');
    await next;
    while (host.state.pub.currentPlayerId !== host.state.playerId) await host.next('publicState');
  }
  const claimed = host.next('publicState');
  host.intent({ type: 'chooseAction', action: 'tax' });
  await claimed;
  await ui.waitFor('.controls button');
  await new Promise((r) => setTimeout(r, 300));
  await ui.click('^质疑$');
  await ui.waitFor('.stage-title');
  await new Promise((r) => setTimeout(r, 800));
  await pair('6-stage');

  while (host.state.pub.phase !== 'showdown') await host.next('publicState');
  host.intent({ type: 'revealShowdownCard', cardId: host.state.hand[0].id });
  // 印章淡入完成（不透明度到顶）就冻结
  for (let i = 0; i < 100; i++) {
    if (await ui.evaluate(`(() => { const v = document.querySelector('.stage-verdict'); return !!v && +getComputedStyle(v).opacity > 0.97; })()`)) break;
    await new Promise((r) => setTimeout(r, 50));
  }
  // 印章还在台上时冻结动画，两张拍同一帧
  await ui.evaluate(`document.getAnimations().forEach((a) => a.pause())`);
  await apply(false);
  await ui.shot('7-verdict-0');
  await apply(true);
  await ui.shot('7-verdict-orn');
};
