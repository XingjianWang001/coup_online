import { useEffect, useState, type CSSProperties } from 'react';
import { describeCountdown, effectiveRemainingMs, remainingSinceReceipt } from './narration.ts';
import type { CountdownSnapshot } from './session.ts';
import { translate, type Locale } from './localization.ts';
import { HourglassIcon } from './icons.tsx';

export interface Clock {
  snapshot: CountdownSnapshot | null;
  serverOffsetMs: number | null;
}

// 剩这么久时倒计时变红、呼吸，进度条变红
const URGENT_MS = 5_000;

// 眼下这个决定还剩多少毫秒（已同步服务器时按权威截止时刻）；没有计时窗口时为 null
export function remainingOf(clock: Clock | null): number | null {
  const snapshot = clock?.snapshot;
  if (!snapshot) return null;
  const remainingMs = remainingSinceReceipt(snapshot.remainingMs, snapshot.receivedAt, performance.now());
  const serverNow = clock?.serverOffsetMs == null ? null : Date.now() + clock.serverOffsetMs;
  return effectiveRemainingMs(remainingMs, snapshot.deadlineAt, serverNow);
}

// 进度条的长度：剩余 ÷ 本阶段的基础时限。揭晓、政变的宽限期里剩余比基础时限长，记满格，宽限用完才开始缩
export const barFraction = (remainingMs: number, totalMs: number): number => Math.min(1, remainingMs / totalMs);

// 只在显示倒计时的组件里 tick；浏览器暂停计时器后按实际经过时间重新计算，避免每次回调只减一秒造成滞后。
function useCountdown(clock: Clock | null): { remainingMs: number | null; urgent: boolean } {
  const snapshot = clock?.snapshot ?? null;
  const [, setTick] = useState(0);
  useEffect(() => {
    if (snapshot?.remainingMs == null) return;
    const interval = setInterval(() => setTick((value) => value + 1), 250);
    return () => clearInterval(interval);
  }, [snapshot]);
  const remainingMs = remainingOf(clock);
  return { remainingMs, urgent: remainingMs != null && remainingMs <= URGENT_MS };
}

export function DecisionTimer({ clock, locale }: { clock: Clock | null; locale: Locale }) {
  const { remainingMs, urgent } = useCountdown(clock);
  const countdown = describeCountdown(remainingMs);
  if (!countdown) return null;
  return (
    <span className={`decision-timer${urgent ? ' urgent' : ''}`} role="timer" aria-label={translate(locale, 'timeToAct', { time: countdown })}>
      <HourglassIcon />
      {countdown}
    </span>
  );
}

// 控制区上沿随时间缩短的一条（倒计时的数字照常在）。mine：自己的决定用金色、最后几秒变红；等别人时只是状态，不催
export function DecisionBar({ clock, totalMs, mine }: { clock: Clock | null; totalMs: number; mine: boolean }) {
  const { remainingMs, urgent } = useCountdown(clock);
  if (!remainingMs) return null;
  return (
    <span
      className={`decision-bar${mine ? ' mine' : ''}${mine && urgent ? ' urgent' : ''}`}
      aria-hidden="true"
      style={{ '--left': barFraction(remainingMs, totalMs) } as CSSProperties}
    />
  );
}
