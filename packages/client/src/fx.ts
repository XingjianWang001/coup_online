// 粒子和震屏，只在完整档播（motion.ts 的档位）；刺杀的落刀完整和精简都播。
// 统一画法：DOM 小块 + WAAPI，不加图片；材质靠颜色、形状和运动区分，每种的数量有上限。
// 粒子挂在独立的图层上、只用屏幕坐标，所以跨组件按选择器找锚点：座位或舞台换了内容、卸载了，粒子照样播完再连图层一起拿掉；
// 锚点已经不在页面上就不播
import { EASE_IN, EASE_OUT, motionFull, motionOff } from './motion.ts';

export const FX_CAP = { coin: 6, shards: 12, petals: 5, dust: 6, foil: 40, foilNarrow: 24, ash: 12 } as const;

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

/** 淘汰：灰烬从出局者翻开的牌上升起、飘散，灰白为主，约三分之一带一点将熄的暗红；不带金色 */
export function ash(row: Element) {
  if (!motionFull() || !row.isConnected) return;
  const host = layer(row);
  const r = row.getBoundingClientRect();
  const runs = Array.from({ length: FX_CAP.ash }, (_, i) => {
    const at = { x: r.left + r.width * ((i + rand(0.1, 0.9)) / FX_CAP.ash), y: r.top + r.height * rand(0.25, 0.9) };
    const p = piece(host, i % 3 ? 'fx-ash' : 'fx-ash fx-ash--ember', at, rand(3, 6), rand(2.5, 4.5));
    const rise = rand(40, 75);
    const sway = rand(8, 20) * (i % 2 ? 1 : -1);
    const spin = rand(90, 270) * (i % 2 ? -1 : 1);
    return p.animate([
      { opacity: 0, transform: move(0, 0, 'rotate(0deg)') },
      { opacity: 0.85, transform: move(sway * 0.3, -rise * 0.25, `rotate(${spin * 0.25}deg)`), offset: 0.2 },
      { opacity: 0.5, transform: move(-sway * 0.4, -rise * 0.65, `rotate(${spin * 0.65}deg)`), offset: 0.6 },
      { opacity: 0, transform: move(sway, -rise, `rotate(${spin}deg) scale(0.5)`) },
    ], { duration: rand(1300, 1800), delay: rand(0, 300), easing: 'cubic-bezier(0.25, 0.6, 0.4, 1)', fill: 'both' });
  });
  settle(host, runs);
}

// 刺客的匕首：以刺客图标为底，刀尖朝下，宽高 40:104。宽刃双刃（刃长约为刃宽的 3.5 倍）、切角刀尖、中央血槽，
// 厚护手带菱形雕纹，短握柄，红色实心柄首中央镂空。刺客暖红的三档分面，柄、护手近黑带红描边，刃口一道细亮边。不用金色。
// swap：左右两片刃面明暗对调，扭转到一半时叠上来
const KRIS = {
  ink: 'oklch(0.17 0.03 22)', // 握柄、护手的底，柄首的镂空
  rim: 'oklch(0.66 0.19 22)', // 描边、雕纹、柄首（= --assassin）
  wrap: 'oklch(0.42 0.13 22)', // 握柄缠绳
  dark: 'oklch(0.4 0.13 22)',
  mid: 'oklch(0.53 0.17 22)',
  light: 'oklch(0.66 0.19 22)',
  groove: 'oklch(0.22 0.06 22)', // 血槽、刀身轮廓
  edge: 'oklch(0.88 0.07 35)', // 刃口亮边
};
function daggerFront(swap = false) {
  const [left, right] = swap ? [KRIS.light, KRIS.dark] : [KRIS.dark, KRIS.light];
  return `<svg viewBox="0 0 40 104" aria-hidden="true">
  <path d="M20 38 H10.9 L11.4 84 L20 90 Z" fill="${left}"/>
  <path d="M20 38 H29.1 L28.6 84 L20 90 Z" fill="${right}"/>
  <path d="M11.4 84 L20 90 V102 Z" fill="${KRIS.mid}"/>
  <path d="M28.6 84 L20 90 V102 Z" fill="${KRIS.mid}" opacity="0.8"/>
  <path d="M20 43 V79" stroke="${KRIS.groove}" stroke-width="3" stroke-linecap="round"/>
  <path d="M28.9 39.5 L28.4 84 L20.4 100.4" fill="none" stroke="${KRIS.edge}" stroke-width="0.8" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M10.9 38 H29.1 L28.6 84 L20 102 L11.4 84 Z" fill="none" stroke="${KRIS.groove}" stroke-width="0.8" stroke-linejoin="round"/>
  <rect x="16.3" y="13.5" width="7.4" height="17" rx="2" fill="${KRIS.ink}" stroke="${KRIS.rim}" stroke-width="1.2"/>
  <path d="M16.8 17.5 L23.2 20.5 M16.8 22 L23.2 25 M16.8 26.5 L23.2 29.5" stroke="${KRIS.wrap}" stroke-width="1.1" stroke-linecap="round"/>
  <path d="M2.5 34 L8.5 29.5 H31.5 L37.5 34 L31.5 38.5 H8.5 Z" fill="${KRIS.ink}" stroke="${KRIS.rim}" stroke-width="1.3" stroke-linejoin="round"/>
  <path d="M20 30.6 L23.4 34 L20 37.4 L16.6 34 Z" fill="${KRIS.rim}"/>
  <path d="M8.6 34 H13.6 M26.4 34 H31.4" stroke="${KRIS.rim}" stroke-width="0.9" stroke-linecap="round"/>
  <circle cx="20" cy="7.5" r="6.3" fill="${KRIS.rim}"/>
  <circle cx="20" cy="7.5" r="2.6" fill="${KRIS.ink}"/>
</svg>`;
}
// 侧面（转过 90° 后朝向观者）：刀身是一道薄楔，中间一条脊；护手是厚块；柄首从侧面看是一片窄椭圆
const DAGGER_SIDE = `<svg viewBox="0 0 40 104" aria-hidden="true">
  <path d="M17.2 38 H22.8 L22.2 84 L20 102 L17.8 84 Z" fill="${KRIS.mid}" stroke="${KRIS.groove}" stroke-width="0.8" stroke-linejoin="round"/>
  <path d="M20 38 V100" stroke="${KRIS.light}" stroke-width="0.9"/>
  <path d="M20 38 H22.8 L22.2 84 L20 102 Z" fill="${KRIS.dark}" opacity="0.55"/>
  <rect x="16.3" y="13.5" width="7.4" height="17" rx="2" fill="${KRIS.ink}" stroke="${KRIS.rim}" stroke-width="1.2"/>
  <rect x="15" y="29.5" width="10" height="9" rx="2" fill="${KRIS.ink}" stroke="${KRIS.rim}" stroke-width="1.3"/>
  <ellipse cx="20" cy="7.5" rx="3.2" ry="6.3" fill="${KRIS.rim}"/>
</svg>`;

// 刺杀的落刀（被刺杀的人自己的选牌界面里）。各段从刀开始落算：
// 0–300 一路加速落下碰到牌面；300–540 刺入、减速停住；540–660 停住；660–1310 缓慢发力绕刀身纵轴扭转 90°，
// 牌逐渐变暗，牌和刀用同一组偏移细微震动（完整档）；1310–1610 震动衰减，牌彻底失去颜色；1610–1790 和牌一起退场
export const STAB_MS = 1790;
export const STAB_EXIT_MS = 1610;
const TOUCH_MS = 300;
const SINK_MS = 540;
const TWIST_MS = [660, 1310] as const;
const SHAKE_STEP_MS = 40;

/**
 * 匕首钉进 card（选牌界面里那张大牌）。弃牌意图在调用方那里已经发出，这里只是客户端自己播；关闭档不播（返回 null）。
 * 返回 cancel：来了要自己回应的新决定时，调用方马上收掉。退场时那张牌由调用方跟着选牌界面一起淡出
 */
export function stab(card: HTMLElement): { cancel: () => void } | null {
  if (motionOff() || !card.isConnected) return null;
  const full = motionFull();
  const host = layer(card);
  const r = card.getBoundingClientRect();
  // 刺入点：牌的中心偏上。刀长按牌高取，露在牌上沿以外的刀柄很短，不压标题
  const at = { x: r.left + r.width / 2, y: r.top + r.height * 0.42 };
  const len = r.height * 0.72;
  const wide = len * (40 / 104);
  const sink = len * 0.2;
  const t = (ms: number) => ms / STAB_MS;
  const options = { duration: STAB_MS, fill: 'both' } as const;

  // 外层管上下位移和「没入」（刀尖那头按没入的长度裁掉），里层在 3D 里绕刀身纵轴转：正面、换面、侧面三片
  const blade = document.createElement('div');
  blade.className = 'fx-kris';
  Object.assign(blade.style, { left: `${at.x}px`, top: `${at.y}px`, width: `${wide}px`, height: `${len}px` });
  blade.innerHTML = `<div class="fx-kris-rotor">
    <div class="fx-kris-face">${daggerFront()}</div>
    <div class="fx-kris-face fx-kris-swap">${daggerFront(true)}</div>
    <div class="fx-kris-side">${DAGGER_SIDE}</div>
  </div>`;
  const rotor = blade.querySelector<HTMLElement>('.fx-kris-rotor')!;
  // 伤口只是刀尖接触处一条细暗缝，不随扭转张开
  const wound = piece(host, 'fx-wound', at, wide * 0.42, 1.5);
  host.append(blade);
  const pos = (y: number, opacity = 1) => ({ transform: `translateY(${y}px)`, clipPath: `inset(0 0 ${Math.max(0, y)}px 0)`, opacity });
  const runs: Animation[] = [
    // 落下只用一条缓动，碰到牌面前一路加速；刺进去之后才减速停住
    blade.animate([
      { ...pos(-r.height * 1.3), easing: 'cubic-bezier(0.5, 0, 0.9, 0.6)' },
      { ...pos(0), offset: t(TOUCH_MS), easing: 'cubic-bezier(0.15, 0.7, 0.3, 1)' },
      { ...pos(sink), offset: t(SINK_MS) },
      { ...pos(sink), offset: t(STAB_EXIT_MS), easing: 'ease-in' },
      pos(sink, 0),
    ], options),
    rotor.animate([
      { transform: 'rotateY(0deg)' },
      { transform: 'rotateY(0deg)', offset: t(TWIST_MS[0]), easing: 'cubic-bezier(0.55, 0, 0.45, 1)' },
      { transform: 'rotateY(90deg)', offset: t(TWIST_MS[1]) },
      { transform: 'rotateY(90deg)' },
    ], options),
    // 刀身始终是实体：正面一直不透明、转向侧面时变暗；换面的那一片叠在上面，转到一半时显出来；侧面跟着转进光里
    blade.querySelector('.fx-kris-face')!.animate([{ filter: 'brightness(1)' }, { filter: 'brightness(1)', offset: t(660) }, { filter: 'brightness(0.6)', offset: t(1000) }, { filter: 'brightness(0.6)' }], options),
    blade.querySelector('.fx-kris-swap')!.animate([{ opacity: 0 }, { opacity: 0, offset: t(860) }, { opacity: 1, filter: 'brightness(0.75)', offset: t(1000) }, { opacity: 1, filter: 'brightness(0.5)', offset: t(1310) }, { opacity: 1, filter: 'brightness(0.5)' }], options),
    blade.querySelector('.fx-kris-side')!.animate([{ filter: 'brightness(0.55)' }, { filter: 'brightness(0.55)', offset: t(660) }, { filter: 'brightness(1)', offset: t(1310) }, { filter: 'brightness(1)' }], options),
    // 显形：一段 50ms 的淡入叠在位移上（建在位移之后才盖得住它的不透明度），不打断下落的速度曲线
    blade.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 50, fill: 'backwards' }),
    wound.animate([{ opacity: 0 }, { opacity: 0, offset: t(TOUCH_MS) }, { opacity: 0.7, offset: t(TOUCH_MS + 40) }, { opacity: 0.7, offset: t(STAB_EXIT_MS) }, { opacity: 0 }], options),
  ];

  // 牌：刀尖碰到时轻微下沉、留在那里；扭转起逐渐变暗，到 1610 彻底失去颜色。
  // 扭转时完整档还细微震动（1–2px、带一点不规则的角度，后 300ms 衰减），刀插在牌里，用同一组偏移一起抖
  const sunk = 'translateY(3px) scale(0.975)';
  const frames: Keyframe[] = [
    { offset: 0, transform: 'none', filter: 'saturate(1) brightness(1)' },
    { offset: t(TOUCH_MS), transform: 'none', easing: 'cubic-bezier(0.2, 0.9, 0.3, 1)' },
    { offset: t(TOUCH_MS + 140), transform: sunk },
    { offset: t(TWIST_MS[0]), transform: sunk, filter: 'saturate(1) brightness(1)' },
  ];
  if (full) {
    const shudder: Keyframe[] = [{ offset: 0, translate: '0 0', rotate: '0deg' }, { offset: t(TWIST_MS[0]), translate: '0 0', rotate: '0deg' }];
    for (let ms = TWIST_MS[0] + SHAKE_STEP_MS; ms < STAB_EXIT_MS; ms += SHAKE_STEP_MS) {
      const fade = ms <= TWIST_MS[1] ? 1 : (STAB_EXIT_MS - ms) / (STAB_EXIT_MS - TWIST_MS[1]);
      const k = (ms - TWIST_MS[0]) / (STAB_EXIT_MS - TWIST_MS[0]);
      const [dx, dy, turn] = [rand(-1.6, 1.6) * fade, rand(-1.2, 1.2) * fade, rand(-0.7, 0.7) * fade];
      frames.push({ offset: t(ms), transform: `translate(${dx}px, ${3 + dy}px) rotate(${turn}deg) scale(0.975)`, filter: `saturate(${1 - 0.9 * k}) brightness(${1 - 0.5 * k})` });
      shudder.push({ offset: t(ms), translate: `${dx}px ${dy}px`, rotate: `${turn}deg` });
    }
    shudder.push({ offset: t(STAB_EXIT_MS), translate: '0 0', rotate: '0deg' }, { offset: 1, translate: '0 0', rotate: '0deg' });
    runs.push(rotor.animate(shudder, options));
  }
  frames.push({ offset: t(STAB_EXIT_MS), transform: sunk, filter: 'saturate(0.1) brightness(0.5)' }, { offset: 1, transform: sunk, filter: 'saturate(0.1) brightness(0.5)' });
  const cardRun = card.animate(frames, options);
  settle(host, runs);
  return {
    cancel: () => {
      runs.forEach((a) => a.cancel());
      cardRun.cancel();
      host.remove();
    },
  };
}
