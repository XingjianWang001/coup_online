import { useEffect, useLayoutEffect, useRef, type DependencyList, type RefObject } from 'react';
import type { LocaleStorage } from './localization.ts';

export const EASE_OUT = 'cubic-bezier(0.16, 1, 0.3, 1)';
export const EASE_IN = 'cubic-bezier(0.7, 0, 0.84, 0)';

// 从大牌的原始槽位飞到座位。旋转后的外接矩形只用来取中心，缩放要按旋转前的牌宽高算。
export function cardLanding(slot: HTMLElement, home: HTMLElement): string {
  const from = slot.getBoundingClientRect();
  const to = home.getBoundingClientRect();
  const dx = to.left + to.width / 2 - (from.left + from.width / 2);
  const dy = to.top + to.height / 2 - (from.top + from.height / 2);
  const style = getComputedStyle(home);
  const rotate = style.rotate === 'none' ? '0deg' : style.rotate;
  const zoom = (home as HTMLElement & { currentCSSZoom?: number }).currentCSSZoom ?? 1;
  const sx = parseFloat(style.width) * zoom / from.width;
  const sy = parseFloat(style.height) * zoom / from.height;
  return `translate(${dx}px, ${dy}px) rotate(${rotate}) scale(${sx}, ${sy})`;
}

// 对质揭晓的串行步骤（毫秒）：悬念 → 快翻 → 判定停留 → 属实时证明牌飞走、新牌发回、停一下、淡出；不属实时牌缩回座位。
// 服务器按 REVEAL_MS 顺延下一段计时，motion.test.ts 守着最长的那条路不超过它
export const REVEAL_STEPS_MS = {
  suspense: 1900, // 四周已暗，牌静止，只有牌框升温
  flip: 340,
  verdict: 1300,
  toss: 420,
  deal: 620,
  settle: 1000,
  fade: 300,
  shrink: 650,
} as const;

// 被政变者确认弃牌后的落印，串行（毫秒）：漆滴落到牌面 → 漆摊开 → 印落到漆上（溅金屑、整个界面震一下）→ 牌原地褪色 → 停住看印。
// 服务器按 COUP_SEAL_MS 给选牌时限多留一段，motion.test.ts 守着这里不超过它
export const SEAL_STEPS_MS = {
  drop: 200,
  spread: 280,
  stamp: 110,
  fade: 450,
  hold: 500,
} as const;

/**
 * deps 变化（元素里换了内容）时，让元素高度从旧值平滑过渡到新值。
 * 旧高度由 ResizeObserver 持续记录：它在 layout 之后才回调，所以 useLayoutEffect 里读到的还是换内容之前的高度；
 * 窗口缩放后不会拿到过期值，动画中途再切换也从屏幕上的当前高度起步。
 * 过渡期间 overflow: hidden，会暂时裁掉溢出元素外的气泡（如行动提示），只持续动画那几百毫秒。
 */
export function useSmoothHeight(
  ref: RefObject<HTMLElement>,
  deps: DependencyList,
  { enabled = true, fade = false }: { enabled?: boolean; fade?: boolean } = {},
): void {
  const last = useRef<number | null>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([entry]) => { last.current = entry.borderBoxSize[0].blockSize; });
    ro.observe(el);
    return () => ro.disconnect();
  }, [ref]);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    // 先停掉上一段过渡，量到的才是新内容的自然高度
    el.getAnimations().forEach((a) => a.cancel());
    const next = el.getBoundingClientRect().height;
    const prev = last.current;
    if (prev == null) {
      last.current = next;
      return;
    }
    if (!enabled || Math.abs(prev - next) < 1 || motionOff()) return;
    el.animate(
      [{ height: `${prev}px`, overflow: 'hidden' }, { height: `${next}px`, overflow: 'hidden' }],
      { duration: 280, easing: EASE_OUT },
    );
    if (fade) el.animate([{ opacity: 0.2 }, { opacity: 1 }], { duration: 200, easing: 'ease-out' });
  }, deps); // 由调用方声明「什么算换了内容」
}

// 动效档位（CONTEXT.md）：完整 full、精简 lite、关闭 off。精简不叫 reduced：代码里的 reduced 一向指系统的减少动态，对应的是关闭。
// 没选过就跟系统的「减少动态效果」（开着落在关闭），选过听玩家的。
// 档位挂在 <html data-motion>，style.css 和 motionOff() 都只认它；App 在首次渲染前就挂上，入口的开场不会先按错的档播
export const MOTION_LEVELS = ['full', 'lite', 'off'] as const;
export type MotionLevel = (typeof MOTION_LEVELS)[number];
const MOTION_KEY = 'coup.motion';

export function loadMotionLevel(storage: LocaleStorage | null, systemReduced: boolean): MotionLevel {
  try {
    const saved = storage?.getItem(MOTION_KEY);
    if ((MOTION_LEVELS as readonly (string | null | undefined)[]).includes(saved)) return saved as MotionLevel;
  } catch {
    // 读不出就当没选过
  }
  return systemReduced ? 'off' : 'full';
}

export function persistMotionLevel(storage: LocaleStorage | null, level: MotionLevel): void {
  try {
    storage?.setItem(MOTION_KEY, level);
  } catch {
    // 存不进就只在这个页面生效
  }
}

export const applyMotionLevel = (level: MotionLevel) => {
  document.documentElement.dataset.motion = level;
};
export const motionOff = () => document.documentElement.dataset.motion === 'off';
// 只有完整档才播的：粒子、震屏、玫瑰飞向目标（精简只留过渡、座位明暗、金币逐枚和角色色光晕）
export const motionFull = () => !['lite', 'off'].includes(document.documentElement.dataset.motion ?? '');

export const animate = (el: Element, frames: Keyframe[], options: KeyframeAnimationOptions) =>
  el.animate(frames, { fill: 'forwards', ...options }).finished;
