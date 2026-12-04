// PROTOTYPE, throwaway. Run: pnpm ui-check packages/client/proto-luxury/wall.mjs [out]（W=1920 H=1080；WALL=rosette|flower 换格心纹样）
// 墙面暗花原型：菱格 4% + 线描角色图标（隔格、轮换），拍入口和牌桌，图标透明度 6% / 8% 两档。
import { readFileSync } from 'node:fs';

const CSS = readFileSync(new URL('../src/luxury-prototype.css', import.meta.url), 'utf8');
const a = 0.1;
const NOISE = `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='180' height='180'%3E%3Cfilter id='d'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.85' numOctaves='3' stitchTiles='stitch'/%3E%3CfeColorMatrix values='0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 ${2 * a} 0 0 0 ${-a}'/%3E%3C/filter%3E%3Cfilter id='l'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.85' numOctaves='3' stitchTiles='stitch'/%3E%3CfeColorMatrix values='0 0 0 0 1 0 0 0 0 1 0 0 0 0 1 ${-2 * a} 0 0 0 ${a}'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23d)'/%3E%3Crect width='100%25' height='100%25' filter='url(%23l)'/%3E%3C/svg%3E")`;

// icons.tsx 的 ROLE_GLYPHS，线描版（大牌纹章的画法：.f 不填充，.d 当普通线）
const GLYPHS = {
  duke: `<path d="M12 1 L13.4 3.2 L12 5.4 L10.6 3.2 Z"/><circle cx="12" cy="7.6" r="2.3"/><line x1="8.6" y1="11" x2="15.4" y2="11"/><line x1="12" y1="11" x2="12" y2="21"/><line x1="10.4" y1="15.5" x2="13.6" y2="15.5"/><line x1="10.6" y1="21.4" x2="13.4" y2="21.4"/>`,
  assassin: `<g transform="rotate(45 12 12)"><path d="M12 1.5 L14 5 V14 H10 V5 Z"/><line x1="12" y1="5" x2="12" y2="12.5"/><line x1="7.5" y1="14.5" x2="16.5" y2="14.5"/><line x1="12" y1="15" x2="12" y2="19.5"/><circle cx="12" cy="21" r="1.5"/></g>`,
  captain: `<circle cx="12" cy="4.3" r="2"/><line x1="12" y1="6.3" x2="12" y2="21"/><line x1="8" y1="9.5" x2="16" y2="9.5"/><path d="M4 14 Q4.5 21 12 21 Q19.5 21 20 14"/><path d="M2.5 16 L4 13 L6.5 15"/><path d="M21.5 16 L20 13 L17.5 15"/>`,
  ambassador: `<rect x="5.5" y="6.5" width="13" height="11"/><rect x="2.5" y="4.5" width="3.5" height="15" rx="1.75"/><rect x="18" y="4.5" width="3.5" height="15" rx="1.75"/><line x1="8.5" y1="9.5" x2="15.5" y2="9.5"/><line x1="8.5" y1="12" x2="15.5" y2="12"/><line x1="8.5" y1="14.5" x2="13" y2="14.5"/>`,
  contessa: `<g transform="translate(0 -2.5)"><path d="M12 20 L3.5 11.5 A12 12 0 0 1 20.5 11.5 Z"/><line x1="12" y1="20" x2="7.4" y2="8.9"/><line x1="12" y1="20" x2="12" y2="8"/><line x1="12" y1="20" x2="16.6" y2="8.9"/><path d="M8.5 16.5 A5 5 0 0 1 15.5 16.5"/><circle cx="12" cy="20" r="1.2"/></g>`,
};
const ORDER = ['duke', 'assassin', 'captain', 'ambassador', 'contessa'];
const ROSETTE = (() => { let c = '<circle cx="12" cy="12" r="11.5"/>'; for (let k = 0; k < 10; k++) c += `<circle cx="17" cy="12" r="5" transform="rotate(${k * 36} 12 12)"/>`; return c; })();
// 第一版墙面的小花：3 个细长椭圆交叉，无外圈（原 80px 菱格里 12×4.5 的椭圆，换到 24 坐标里居中）
const FLOWER = '<g transform="translate(12 12)"><ellipse rx="12" ry="4.5"/><ellipse rx="12" ry="4.5" transform="rotate(60)"/><ellipse rx="12" ry="4.5" transform="rotate(120)"/></g>';
export const icons = (opacity) => {
  let g = '';
  for (let j = 0; j < 5; j++) for (let i = 0; i < 5; i++) {
    const role = ORDER[(i + 2 * j) % 5];
    const shape = process.env.WALL === 'rosette' ? ROSETTE : process.env.WALL === 'flower' ? FLOWER : GLYPHS[role];
    g += `<g transform="translate(${40 + 80 * i - 13} ${40 + 80 * j - 13}) scale(${26 / 24})">${shape}</g>`;
  }
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="400" height="400"><g fill="none" stroke="#fff" opacity="${opacity}" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round">${g}</g></svg>`;
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
};

export default async (ui) => {
  const W = process.env.W;
  const apply = (opacity) => ui.evaluate(`(() => {
    if (!document.getElementById('lux-css')) {
      const s = document.createElement('style'); s.id = 'lux-css'; s.textContent = ${JSON.stringify(CSS)}; document.head.append(s);
      document.body.insertAdjacentHTML('afterbegin', '<svg width="0" height="0" style="position:absolute"><linearGradient id="lux-brass" x1="0" y1="0" x2="0" y2="1"><stop class="hi" offset="0"/><stop class="mid" offset="0.5"/><stop class="lo" offset="1"/></linearGradient></svg>');
    }
    const r = document.documentElement;
    r.dataset.lux = 'B'; r.dataset.orn = '';
    r.style.setProperty('--lux-noise', ${JSON.stringify(NOISE)});
    r.style.setProperty('--orn-icons', ${JSON.stringify(icons(0.06))});
    if (${JSON.stringify(opacity)} === '8') r.style.setProperty('--orn-icons', ${JSON.stringify(icons(0.08))});
    return 1;
  })()`);
  const both = async (name) => {
    await ui.evaluate(`document.getAnimations().forEach((a) => a.finish())`);
    for (const o of ['6', '8']) { await apply(o); await ui.shot(`${W}-${name}-${o}${process.env.WALL ? '-' + process.env.WALL : ''}`); }
  };

  await ui.goto('/');
  await ui.waitFor('.entry-form');
  await new Promise((r) => setTimeout(r, 600));
  await both('entry');

  const host = ui.bot();
  const joined = host.next('joined');
  host.intent({ type: 'createRoom', name: 'Bot' });
  const { roomCode } = await joined;
  const seated = (async () => { while ((await host.next('lobby')).players.length < 2); })();
  await ui.joinAs('Me', roomCode);
  await seated;
  const started = host.next('publicState');
  host.intent({ type: 'startGame' });
  await started;
  await ui.waitFor('.showcase');
  await ui.evaluate(`document.getAnimations().forEach((a) => a.finish())`);
  await ui.click('^确认$|^Confirm$');
  await new Promise((r) => setTimeout(r, 500));
  await both('table');
};
