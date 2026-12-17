// 粒子和震屏，只在完整档播（motion.ts 的档位）。
// 统一画法：DOM 小块 + WAAPI，不加图片；材质靠颜色、形状和运动区分，每种的数量有上限。
// 粒子挂在独立的图层上、只用屏幕坐标，所以跨组件按选择器找锚点：座位或舞台换了内容、卸载了，粒子照样播完再连图层一起拿掉；
// 锚点已经不在页面上就不播
import { EASE_IN, EASE_OUT, motionFull } from './motion.ts';

export const FX_CAP = { coin: 6, shards: 12, petals: 5, dust: 6, foil: 40, foilNarrow: 24 } as const;

type Point = { x: number; y: number };
const rand = (a: number, b: number) => a + Math.random() * (b - a);
export const centerOf = (el: Element): Point => {
  const r = el.getBoundingClientRect();
  return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
};

// 锚点在模态 <dialog> 里就挂进那个 dialog：top layer 会盖住页面里的一切
function layer(anchor?: Element | null): HTMLElement {
  const el = document.createElement('div');
  el.className = 'fx-layer';
  (anchor?.closest('dialog[open]') ?? document.body).append(el);
  return el;
}

function piece(host: HTMLElement, cls: string, at: Point, w: number, h = w): HTMLElement {
  const p = document.createElement('i');
  p.className = `fx ${cls}`;
  Object.assign(p.style, { left: `${at.x}px`, top: `${at.y}px`, width: `${w}px`, height: `${h}px` });
  host.append(p);
  return p;
}

// 一批粒子播完就连同图层一起拿掉
function settle(host: HTMLElement, runs: Animation[]) {
  Promise.all(runs.map((a) => a.finished)).then(() => host.remove(), () => host.remove());
}

const move = (dx: number, dy: number, extra = '') => `translate(${dx}px, ${dy}px) ${extra}`;

/** 金币入账：几点金色碎光从钱币上往上溅，很短 */
export function coinSparks(anchor: Element, n = 3) {
  if (!motionFull() || !anchor.isConnected) return;
  const host = layer(anchor);
  const at = centerOf(anchor);
  const runs = Array.from({ length: Math.min(n, FX_CAP.coin) }, (_, i) => {
    const angle = (-150 + (120 * (i + rand(0.2, 0.8))) / n) * (Math.PI / 180);
    const r = rand(14, 26);
    const p = piece(host, 'fx-spark', at, rand(2.5, 4));
    return p.animate([
      { opacity: 1, transform: move(0, 0, 'rotate(45deg)') },
      { opacity: 0, transform: move(Math.cos(angle) * r, Math.sin(angle) * r, 'rotate(45deg) scale(0.4)') },
    ], { duration: rand(380, 520), easing: EASE_OUT, fill: 'both' });
  });
  settle(host, runs);
}

/** 被揭穿的牌：暗红碎屑，往外迸开再往下掉，边落边转 */
export function shards(card: Element) {
  if (!motionFull() || !card.isConnected) return;
  const host = layer(card);
  const r = card.getBoundingClientRect();
  const at = centerOf(card);
  const runs = Array.from({ length: FX_CAP.shards }, (_, i) => {
    const angle = ((i + rand(0, 1)) / FX_CAP.shards) * 2 * Math.PI;
    const from = { x: at.x + Math.cos(angle) * r.width * 0.3, y: at.y + Math.sin(angle) * r.height * 0.3 };
    const p = piece(host, 'fx-shard', from, rand(7, 12), rand(5, 9));
    const dx = Math.cos(angle) * rand(30, 70);
    const lift = rand(20, 45);
    const fall = rand(70, 130);
    const spin = rand(180, 540) * (i % 2 ? 1 : -1);
    return p.animate([
      { opacity: 1, transform: move(0, 0, 'rotate(0deg)'), easing: 'cubic-bezier(0.2, 0.6, 0.4, 1)' },
      { opacity: 1, transform: move(dx * 0.6, -lift, `rotate(${spin * 0.4}deg)`), offset: 0.3, easing: EASE_IN },
      { opacity: 0, transform: move(dx, fall, `rotate(${spin}deg)`) },
    ], { duration: rand(700, 950), fill: 'both' });
  });
  settle(host, runs);
}

/** 政变落印：单弧飞出，减速过渡到飘落。 */
export function petals(anchor: Element, scale = 1) {
  if (!motionFull() || !anchor.isConnected) return;
  const host = layer(anchor);
  const at = centerOf(anchor);
  const spin0 = rand(0, 72);
  const runs = Array.from({ length: FX_CAP.petals }, (_, i) => {
    const deg = spin0 + i * 72 + rand(-12, 12);
    const angle = (deg - 90) * (Math.PI / 180);
    const p = piece(host, 'fx-petal', at, rand(9, 12) * scale, rand(13, 17) * scale);
    const r = rand(40, 64) * scale;
    const out = { x: Math.cos(angle) * r, y: Math.sin(angle) * r };
    const bend = rand(0.14, 0.24) * (Math.random() < 0.5 ? -1 : 1);
    const { x, y } = out;
    // 弧线末段已经开始下落，转动仍有余速，避免悬在空中定格。
    const drift = Math.sign(x + 4 * bend * y) * rand(4, 13) * scale;
    const fall = rand(36, 60) * scale;
    const frames: Keyframe[] = Array.from({ length: 31 }, (_, k) => {
      const t = k / 30;
      const u = 1 - Math.max(0, 1 - t / 0.47) ** 2;
      const bow = 4 * bend * u * (1 - u);
      const d = Math.max(0, (t - 0.34) / 0.66);
      const drop = d * d;
      const spin = deg + 30 * u + 30 * t + 100 * drop;
      return {
        opacity: u * (1 - drop * (3 - 2 * d)),
        transform: move(x * u - y * bow + drift * drop, y * u + x * bow + fall * drop,
          `rotate(${spin}deg) scale(${0.4 + 0.6 * u - 0.15 * drop})`),
      };
    });
    return p.animate(frames, { duration: rand(820, 1000), fill: 'both' });
  });
  settle(host, runs);
}

/** 翻开、落定的牌：几粒浮尘从牌边扬起，很淡 */
export function dust(card: Element) {
  if (!motionFull() || !card.isConnected) return;
  const host = layer(card);
  const r = card.getBoundingClientRect();
  const runs = Array.from({ length: FX_CAP.dust }, (_, i) => {
    const at = { x: r.left + r.width * ((i + rand(0.2, 0.8)) / FX_CAP.dust), y: r.bottom - rand(0, 4) };
    const p = piece(host, 'fx-dust', at, rand(2, 3.5));
    return p.animate([
      { opacity: 0, transform: move(0, 0) },
      { opacity: 0.8, transform: move(rand(-4, 4), -rand(6, 10)), offset: 0.3 },
      { opacity: 0, transform: move(rand(-10, 10), -rand(18, 30)) },
    ], { duration: rand(650, 900), delay: rand(0, 120), easing: 'ease-out', fill: 'both' });
  });
  settle(host, runs);
}

/** 胜利：金箔从屏幕上沿飘落，边落边翻（翻到侧面时暗一下，像箔片反光） */
export function foil() {
  if (!motionFull()) return;
  const host = layer();
  const n = innerWidth < 600 ? FX_CAP.foilNarrow : FX_CAP.foil;
  const runs = Array.from({ length: n }, (_, i) => {
    const x = ((i + rand(0.1, 0.9)) / n) * innerWidth;
    const p = piece(host, 'fx-foil', { x, y: -20 }, rand(6, 10), rand(10, 15));
    const fall = innerHeight + 40;
    const sway = rand(20, 50) * (i % 2 ? 1 : -1);
    const turn = rand(2, 4) * 180;
    const spin = rand(-160, 160);
    return p.animate([
      { transform: move(0, 0, `rotate(${spin * 0}deg) rotateX(0deg)`), filter: 'brightness(1.15)' },
      { transform: move(sway, fall * 0.33, `rotate(${spin * 0.4}deg) rotateX(${turn * 0.33}deg)`), filter: 'brightness(0.7)', offset: 0.33 },
      { transform: move(-sway * 0.6, fall * 0.66, `rotate(${spin * 0.75}deg) rotateX(${turn * 0.66}deg)`), filter: 'brightness(1.2)', offset: 0.66 },
      { transform: move(sway * 0.4, fall, `rotate(${spin}deg) rotateX(${turn}deg)`), filter: 'brightness(0.8)' },
    ], { duration: rand(2600, 3600), delay: rand(0, 900), easing: 'linear', fill: 'both' });
  });
  settle(host, runs);
}

/** 震屏：只给政变和刺杀成功，幅度 3px 左右，约 120ms */
export function shake(el: Element, ms = 120, px = 3) {
  if (!motionFull() || !el.isConnected) return;
  el.animate([
    { translate: '0 0' },
    { translate: `${-px}px ${px * 0.6}px` },
    { translate: `${px * 0.8}px ${-px * 0.4}px` },
    { translate: `${-px * 0.4}px ${px * 0.2}px` },
    { translate: '0 0' },
  ], { duration: ms, easing: 'linear' });
}

/** 政变的一击：一朵小金玫瑰从发起者座位飞到目标座位，落下时目标座位闪一圈、溅金屑和花瓣、牌桌震一下 */
export async function strike(from: Element, to: Element, rose: Element, onLand: () => void) {
  if (!motionFull() || !from.isConnected || !to.isConnected) return;
  const host = layer(from);
  const a = centerOf(from);
  const b = centerOf(to);
  const flier = document.createElement('i');
  flier.className = 'fx fx-rose';
  flier.append(rose.cloneNode(true));
  Object.assign(flier.style, { left: `${a.x}px`, top: `${a.y}px` });
  host.append(flier);
  const lift = Math.min(80, Math.abs(b.x - a.x) * 0.25 + 30);
  // 抛物线取七个点：横向匀速，纵向先抬后落；整段先缓后急，砸下去
  const frames = [0, 1 / 6, 2 / 6, 3 / 6, 4 / 6, 5 / 6, 1].map((t) => ({
    opacity: t === 0 ? 0 : 1,
    transform: move((b.x - a.x) * t, (b.y - a.y) * t - 4 * lift * t * (1 - t), `scale(${0.7 + 0.5 * Math.sin(Math.PI * t)}) rotate(${-200 * t}deg)`),
  }));
  await flier.animate(frames, { duration: 460, easing: 'cubic-bezier(0.4, 0, 0.75, 0.9)', fill: 'both' }).finished.catch(() => {});
  flier.remove();
  // 飞的这一段里目标座位没了（牌局结束、离开房间）：不落了
  if (!to.isConnected) {
    host.remove();
    return;
  }
  const ring = piece(host, 'fx-ring', b, to.getBoundingClientRect().height * 1.1);
  const ringRun = ring.animate([
    { opacity: 0.9, transform: 'scale(0.5)' },
    { opacity: 0, transform: 'scale(1.4)' },
  ], { duration: 380, easing: EASE_OUT, fill: 'both' });
  const sparks = Array.from({ length: 9 }, (_, i) => {
    const angle = ((i + rand(-0.3, 0.3)) / 9) * 2 * Math.PI;
    const r = rand(26, 48);
    const p = piece(host, 'fx-spark', b, rand(2.5, 4));
    return p.animate([
      { opacity: 1, transform: move(0, 0, 'rotate(45deg)') },
      { opacity: 0, transform: move(Math.cos(angle) * r, Math.sin(angle) * r, 'rotate(45deg) scale(0.4)') },
    ], { duration: rand(380, 520), easing: EASE_OUT, fill: 'both' });
  });
  settle(host, [ringRun, ...sparks]);
  petals(to, 0.8);
  onLand();
}
