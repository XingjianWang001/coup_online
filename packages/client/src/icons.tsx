import { useId, type PointerEvent, type ReactNode } from 'react';
import type { Role, Strength } from '@coup/shared';
import { roleName, ROLES } from './rules.ts';
import { COMPUTER_LABEL, translate, type Locale } from './localization.ts';

// 角色图标：24 格几何，.f 为实心块，.d 为镂空细节（见 Glyph）。战绩图（poster.tsx）也画它
export const ROLE_GLYPHS: Record<Role, ReactNode> = {
  // 权杖
  duke: (
    <>
      <path className="f" d="M12 1 L13.4 3.2 L12 5.4 L10.6 3.2 Z" />
      <circle className="f" cx="12" cy="7.6" r="2.3" />
      <line x1="8.6" y1="11" x2="15.4" y2="11" />
      <line x1="12" y1="11" x2="12" y2="21" />
      <line x1="10.4" y1="15.5" x2="13.6" y2="15.5" />
      <line x1="10.6" y1="21.4" x2="13.4" y2="21.4" />
    </>
  ),
  // 匕首
  assassin: (
    <g transform="rotate(45 12 12)">
      <path className="f" d="M12 1.5 L14 5 V14 H10 V5 Z" />
      <line className="d" x1="12" y1="5" x2="12" y2="12.5" />
      <line x1="7.5" y1="14.5" x2="16.5" y2="14.5" />
      <line x1="12" y1="15" x2="12" y2="19.5" />
      <circle className="f" cx="12" cy="21" r="1.5" />
    </g>
  ),
  // 船锚
  captain: (
    <>
      <circle cx="12" cy="4.3" r="2" />
      <line x1="12" y1="6.3" x2="12" y2="21" />
      <line x1="8" y1="9.5" x2="16" y2="9.5" />
      <path d="M4 14 Q4.5 21 12 21 Q19.5 21 20 14" />
      <path d="M2.5 16 L4 13 L6.5 15" />
      <path d="M21.5 16 L20 13 L17.5 15" />
    </>
  ),
  // 卷轴
  ambassador: (
    <>
      <rect className="f" x="5.5" y="6.5" width="13" height="11" />
      <rect className="f" x="2.5" y="4.5" width="3.5" height="15" rx="1.75" />
      <rect className="f" x="18" y="4.5" width="3.5" height="15" rx="1.75" />
      <line className="d" x1="8.5" y1="9.5" x2="15.5" y2="9.5" />
      <line className="d" x1="8.5" y1="12" x2="15.5" y2="12" />
      <line className="d" x1="8.5" y1="14.5" x2="13" y2="14.5" />
    </>
  ),
  // 折扇
  contessa: (
    <g transform="translate(0 -2.5)">
      <path className="f" d="M12 20 L3.5 11.5 A12 12 0 0 1 20.5 11.5 Z" />
      <line className="d" x1="12" y1="20" x2="7.4" y2="8.9" />
      <line className="d" x1="12" y1="20" x2="12" y2="8" />
      <line className="d" x1="12" y1="20" x2="16.6" y2="8.9" />
      <path className="d" d="M8.5 16.5 A5 5 0 0 1 15.5 16.5" />
      <circle className="f" cx="12" cy="20" r="1.2" />
    </g>
  ),
};

export function Glyph({ children, size, className = '' }: { children: ReactNode; size?: number; className?: string }) {
  return (
    <svg className={`glyph ${className}`} width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
      {children}
    </svg>
  );
}

export function RoleIcon({ role }: { role: Role }) {
  return <Glyph>{ROLE_GLYPHS[role]}</Glyph>;
}

// 纹章玫瑰（政变的标记）：单层五瓣、瓣间五片萼叶、实心花蕊。从零手写的几何，五份都由同一条路径旋转而来
const PETALS = [0, 72, 144, 216, 288];

export function RoseIcon() {
  return (
    <Glyph className="rose">
      <g transform="translate(12 12)">
        {PETALS.map((a) => <path key={a} className="f" transform={`rotate(${a + 36})`} d="M0 -11.8L0.9 -10.4L0 -9.3L-0.9 -10.4Z" />)}
        {PETALS.map((a) => (
          <path key={a} className="f" transform={`rotate(${a})`} d="M-1.7 -3.4L-4.4 -7.1C-5.3 -8.4 -4.7 -10.1 -2.9 -10.1C-1.9 -10.1 -0.9 -9.8 0 -9.3C0.9 -9.8 1.9 -10.1 2.9 -10.1C4.7 -10.1 5.3 -8.4 4.4 -7.1L1.7 -3.4Z" />
        ))}
        <circle className="f" r="2" />
      </g>
    </Glyph>
  );
}

// 墙面暗花：5×5 个 80px 菱格一循环，每个整菱形中心一枚线描角色图标，按 (列 + 2×行) mod 5 轮换，
// 任一图标周围 8 格都没有同一种。线描是大牌纹章的画法（.f 不填充、.d 当普通线）：实心剪影的墨量相差三倍，
// 镂空又是用底色描的，铺到墙上会斑驳。金币图标的黄铜渐变也放在这个 svg 里（见 style.css）
const WALL_CELLS = Array.from({ length: 25 }, (_, n) => ({ col: n % 5, row: Math.floor(n / 5) }));

export function Wallpaper() {
  return (
    <svg className="wallpaper" aria-hidden="true">
      <defs>
        <linearGradient id="brass" x1="0" y1="0" x2="0" y2="1">
          <stop className="hi" offset="0" />
          <stop className="mid" offset="0.5" />
          <stop className="lo" offset="1" />
        </linearGradient>
        <pattern id="wallpaper" x="50%" width="400" height="400" patternUnits="userSpaceOnUse" fill="none" stroke="currentColor">
          <g className="wallpaper-lattice">
            {WALL_CELLS.map(({ col, row }) => (
              <path key={`${col}-${row}`} d="M40 0L80 40L40 80L0 40Z" transform={`translate(${col * 80} ${row * 80})`} />
            ))}
          </g>
          <g className="wallpaper-roles" strokeWidth={1.25} strokeLinecap="round" strokeLinejoin="round">
            {WALL_CELLS.map(({ col, row }) => (
              <g key={`${col}-${row}`} transform={`translate(${col * 80 + 27} ${row * 80 + 27}) scale(${26 / 24})`}>
                {ROLE_GLYPHS[ROLES[(col + 2 * row) % ROLES.length]]}
              </g>
            ))}
          </g>
        </pattern>
      </defs>
      <rect width="100%" height="100%" fill="url(#wallpaper)" />
    </svg>
  );
}

// 高光跟指针走：把指针在元素里的位置写成 --px / --py（0–1），大牌的光团据此定位（见 style.css 的 .big-card::after），
// 线条的点光源也移到指针正上方。offsetX/Y 相对事件目标、且已换算进它的变换，所以元素里面的东西都不能接指针。触屏没有悬停，不跟
export function followPointer(e: PointerEvent<HTMLElement>) {
  if (e.pointerType === 'touch') return;
  const el = e.currentTarget;
  const { offsetX, offsetY } = e.nativeEvent;
  // offset 包含祖先的 CSS zoom，clientWidth 和 clientHeight 不含。
  const zoom = el.currentCSSZoom ?? 1;
  const clamp = (v: number) => Math.min(1, Math.max(0, v));
  shineAt(el, clamp(offsetX / zoom / el.clientWidth), clamp(offsetY / zoom / el.clientHeight));
}

// 把光团和线条的点光源移到牌面上的 (x, y)（0–1）。指针和入口大牌的设备方向都走这里
export function shineAt(el: HTMLElement, x: number, y: number) {
  el.style.setProperty('--px', String(x));
  el.style.setProperty('--py', String(y));
  aimLight(el, [x * el.clientWidth, y * el.clientHeight, el.clientWidth * 0.45], 150);
}

// 指针离开：光团在原地淡出（CSS），线条的灯回到顶灯的位置
export function leavePointer(e: PointerEvent<HTMLElement>) {
  if (e.pointerType !== 'touch') aimLight(e.currentTarget, LIGHT_HOME, 400);
}

// 大牌线条的点光源，坐标是牌面上的 CSS 像素。平时在牌左上方的高处，大小牌都是左上来光；
// 每次都缓动过去，跟手又不会跳。线条落的影子背着灯，灯越低影子越长，最多 1.5px
const LIGHT_HOME = [-20, -80, 160];
const AXES = ['x', 'y', 'z'];
const lightMoves = new WeakMap<Element, number>();

function aimLight(el: HTMLElement, to: number[], ms: number) {
  const lit = el.querySelector<HTMLElement>('.big-card-lit');
  const lights = el.querySelectorAll('fePointLight');
  const shadow = el.querySelector('feOffset');
  if (!lit || !lights.length || !shadow) return;
  cancelAnimationFrame(lightMoves.get(el) ?? 0);
  const from = AXES.map((a) => Number(lights[0].getAttribute(a)));
  const start = performance.now();
  const frame = (now: number) => {
    const t = Math.min(1, (now - start) / ms);
    const [x, y, z] = t < 1 ? from.map((f, i) => f + (to[i] - f) * (1 - (1 - t) ** 3)) : to;
    for (const light of lights) AXES.forEach((a, i) => light.setAttribute(a, String([x, y, z][i])));
    const cast = (d: number) => String(Math.min(1.5, Math.max(-1.5, (d / z) * 1.2)));
    shadow.setAttribute('dx', cast(lit.clientWidth / 2 - x));
    shadow.setAttribute('dy', cast(lit.clientHeight / 2 - y));
    if (t < 1) lightMoves.set(el, requestAnimationFrame(frame));
  };
  lightMoves.set(el, requestAnimationFrame(frame));
}

// 线条的立体光：牌面原样不动，悬停时叠一层同样的线条（.big-card-lit，读屏不读）。
// 这层由 SVG 滤镜打光：线条的不透明度糊开一点当高度，成一道圆脊；漫反射乘到线条本色上，迎光的半边亮、背光的半边暗
// （k2 是底光，离灯远的线也不发黑）；镜面高光只留在线条上、带一点线条本色，再朝背光方向落一道淡影。
// 这层右下角标的 180° 转在图形里：转元素的话，滤镜的光照会跟着转反
export function BigCard({ role, locale, className = '' }: { role: Role; locale: Locale; className?: string }) {
  const relief = `relief${useId().replace(/:/g, '')}`;
  const lines = (lit: boolean) => (
    <>
      <Glyph className="pip tl">{ROLE_GLYPHS[role]}</Glyph>
      <span className="medallion"><Glyph>{ROLE_GLYPHS[role]}</Glyph></span>
      <span className="big-card-name">{roleName(locale, role)}</span>
      <Glyph className="pip br">{lit ? <g transform="rotate(180 12 12)">{ROLE_GLYPHS[role]}</g> : ROLE_GLYPHS[role]}</Glyph>
    </>
  );
  return (
    <span className={`big-card card--${role} ${className}`} onPointerMove={followPointer} onPointerLeave={leavePointer}>
      {lines(false)}
      <span className="big-card-lit" style={{ filter: `url(#${relief})` }} aria-hidden="true">{lines(true)}</span>
      <svg className="big-card-light" aria-hidden="true">
        <filter id={relief} x="-5%" y="-5%" width="110%" height="110%" colorInterpolationFilters="sRGB">
          <feGaussianBlur in="SourceAlpha" stdDeviation="0.7" result="height" />
          <feDiffuseLighting in="height" surfaceScale="3" result="diffuse">
            <fePointLight x={LIGHT_HOME[0]} y={LIGHT_HOME[1]} z={LIGHT_HOME[2]} />
          </feDiffuseLighting>
          <feComposite in="SourceGraphic" in2="diffuse" operator="arithmetic" k1="0.6" k2="0.5" result="shaded" />
          <feSpecularLighting in="height" surfaceScale="3" specularConstant="0.9" specularExponent="14" result="specular">
            <fePointLight x={LIGHT_HOME[0]} y={LIGHT_HOME[1]} z={LIGHT_HOME[2]} />
          </feSpecularLighting>
          <feComposite in="specular" in2="SourceAlpha" operator="in" result="glint" />
          <feComposite in="shaded" in2="glint" operator="arithmetic" k2="1" k3="0.85" result="lines" />
          <feOffset in="SourceAlpha" dx="0.8" dy="1.4" />
          <feGaussianBlur stdDeviation="0.8" />
          <feColorMatrix values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 0.6 0" />
          <feMerge>
            <feMergeNode />
            <feMergeNode in="lines" />
          </feMerge>
        </filter>
      </svg>
    </span>
  );
}

// 沙漏
export function HourglassIcon() {
  return (
    <Glyph size={16} className="inline-icon">
      <line x1="6" y1="2.5" x2="18" y2="2.5" />
      <line x1="6" y1="21.5" x2="18" y2="21.5" />
      <path className="f" d="M7.5 3 H16.5 Q16.5 8.5 12 12 Q7.5 8.5 7.5 3 Z" />
      <path d="M12 12 Q16.5 15.5 16.5 21 H7.5 Q7.5 15.5 12 12 Z" />
    </Glyph>
  );
}

// 银元
export function CoinIcon() {
  return (
    <Glyph size={16} className="inline-icon coin-icon">
      <circle className="f" cx="12" cy="12" r="9.5" />
      <circle className="d" cx="12" cy="12" r="6.2" />
      <path className="coin-stamp" display="none" d="M12 6.8 15.5 12 12 17.2 8.5 12Z" />
    </Glyph>
  );
}

// 电脑玩家的徽标：各档同一个图形，进阶电脑换成淡金色，推理电脑再把脸填实；可访问名称随语言。战绩图也画它
export const ROBOT_GLYPH = (
  <>
    <line x1="12" y1="2.5" x2="12" y2="6" />
    <rect x="4" y="6" width="16" height="13" rx="3" />
    <circle className="f" cx="9" cy="12" r="1.6" />
    <circle className="f" cx="15" cy="12" r="1.6" />
    <line className="mouth" x1="9" y1="16" x2="15" y2="16" />
  </>
);

export function ComputerBadge({ strength, locale }: { strength: Strength; locale: Locale }) {
  const label = translate(locale, COMPUTER_LABEL[strength]);
  return (
    <span className={`computer-badge ${strength}`} role="img" aria-label={label} title={label}>
      <Glyph size={16} className="inline-icon">
        {ROBOT_GLYPH}
      </Glyph>{' '}
    </span>
  );
}

// AI 玩家的徽标：一大一小两颗四角星，和电脑玩家的机器人分开。悬浮看它自报的模型名
export function AiBadge({ model, locale }: { model: string; locale: Locale }) {
  const label = translate(locale, 'aiPlayer', { model });
  return (
    <span className="ai-badge" role="img" aria-label={label} title={label}>
      <Glyph size={16} className="inline-icon">
        <path className="f" d="M10 3.5 Q11 12 18.5 13 Q11 14 10 22 Q9 14 1.5 13 Q9 12 10 3.5 Z" />
        <path className="f" d="M19 1.5 Q19.4 5 22.5 5.5 Q19.4 6 19 9.5 Q18.6 6 15.5 5.5 Q18.6 5 19 1.5 Z" />
      </Glyph>{' '}
    </span>
  );
}

// 离线：三道信号弧被一道斜线划断；可访问名称随语言
export function OfflineBadge({ locale }: { locale: Locale }) {
  const label = translate(locale, 'offline');
  return (
    <span className="offline-badge" role="img" aria-label={label} title={label}>
      <Glyph size={16} className="inline-icon">
        <path d="M2.5 9.5a14 14 0 0 1 19 0" />
        <path d="M6 13a9 9 0 0 1 12 0" />
        <path d="M9.4 16.5a4 4 0 0 1 5.2 0" />
        <circle className="f" cx="12" cy="20" r="1.4" />
        <line x1="4" y1="3" x2="20" y2="21" />
      </Glyph>
    </span>
  );
}

// 添加电脑玩家：缩小的普通徽标，右下角一个＋，两者不相交
export function AddComputerIcon() {
  return (
    <Glyph size={22} className="robot-glyph">
      <line x1="8.5" y1="3" x2="8.5" y2="6" />
      <rect x="2" y="6" width="13" height="11" rx="2.6" />
      <circle className="f" cx="6.2" cy="11" r="1.3" />
      <circle className="f" cx="10.8" cy="11" r="1.3" />
      <line x1="6.5" y1="14.2" x2="10.5" y2="14.2" />
      <line x1="19.5" y1="16" x2="19.5" y2="23" />
      <line x1="16" y1="19.5" x2="23" y2="19.5" />
    </Glyph>
  );
}

// 房间二维码：三个定位角，右下一组散点。点是零长线段，靠圆头画成圆点
export function QrCodeIcon() {
  return (
    <Glyph size={22}>
      <rect x="3" y="3" width="7" height="7" rx="1" />
      <rect x="14" y="3" width="7" height="7" rx="1" />
      <rect x="3" y="14" width="7" height="7" rx="1" />
      <path strokeWidth={3} d="M6.5 6.5h0M17.5 6.5h0M6.5 17.5h0M14.5 14.5h0M20.5 14.5h0M17.5 17.5h0M14.5 20.5h0M20.5 20.5h0" />
    </Glyph>
  );
}

// 眼睛：观战（控制区等待行开头）
export function EyeIcon() {
  return (
    <Glyph size={18} className="inline-icon">
      <path d="M2 12 Q12 3.5 22 12 Q12 20.5 2 12 Z" />
      <circle className="f" cx="12" cy="12" r="3.2" />
    </Glyph>
  );
}

// 一张牌（一点影响力）：「不阻挡」的后果气泡里和银元并列
export function CardIcon() {
  return (
    <Glyph size={16} className="inline-icon">
      <rect x="6" y="2.5" width="12" height="19" rx="2.2" />
    </Glyph>
  );
}

// 圈中问号：设置里一项旁边的说明入口。下面的点同二维码，是零长线段
export function HelpIcon() {
  return (
    <Glyph size={22}>
      <circle cx="12" cy="12" r="9.5" />
      <path d="M9.2 9.5a2.8 2.8 0 1 1 4 2.5c-.8.4-1.2 1-1.2 1.9v.4" />
      <path strokeWidth={3} d="M12 17.5h0" />
    </Glyph>
  );
}

// 皇冠：下移 1.5 使视觉居中。战绩图也画它
export const CROWN_GLYPH = (
  <g transform="translate(0 1.5)">
    <path className="f" d="M4.5 18.5 L3 8 L8.5 12 L12 5 L15.5 12 L21 8 L19.5 18.5 Z" />
    <circle className="f" cx="3" cy="7" r="1.6" />
    <circle className="f" cx="12" cy="4" r="1.6" />
    <circle className="f" cx="21" cy="7" r="1.6" />
    <line className="d" x1="6.5" y1="15.5" x2="17.5" y2="15.5" />
  </g>
);

export function CrownIcon() {
  return (
    <Glyph size={22} className="inline-icon">
      {CROWN_GLYPH}
    </Glyph>
  );
}

// 喇叭：静音或音量为 0 时用一道斜线划断声波
export function SpeakerIcon({ muted }: { muted: boolean }) {
  return (
    <Glyph size={22} className="inline-icon">
      <path className="f" d="M3 9.5 H7 L12.5 5 V19 L7 14.5 H3 Z" />
      {muted ? (
        <line x1="2.5" y1="3.5" x2="21.5" y2="20.5" />
      ) : (
        <>
          <path d="M15.5 9 a4.2 4.2 0 0 1 0 6" />
          <path d="M18 6.5 a7.8 7.8 0 0 1 0 11" />
        </>
      )}
    </Glyph>
  );
}
