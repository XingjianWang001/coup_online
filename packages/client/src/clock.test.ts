import { describe, expect, it } from 'vitest';
import { barFraction } from './clock.tsx';

describe('决策倒计时的进度条', () => {
  it('按本阶段的基础时限缩短；宽限期里剩余比基础时限长时保持满格', () => {
    expect(barFraction(10_000, 20_000)).toBe(0.5);
    expect(barFraction(26_000, 20_000)).toBe(1);
    expect(barFraction(0, 60_000)).toBe(0);
  });
});
