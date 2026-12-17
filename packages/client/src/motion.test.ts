import { describe, expect, it } from 'vitest';
import { COUP_SEAL_MS, REVEAL_MS } from '@coup/shared';
import { loadMotionLevel, persistMotionLevel, REVEAL_STEPS_MS as step, SEAL_STEPS_MS as seal } from './motion.ts';
import type { LocaleStorage } from './localization.ts';

describe('showdown reveal timeline', () => {
  it('finishes before the server resumes the clock', () => {
    const truth = step.suspense + step.flip + step.verdict + step.toss + step.deal + step.settle + step.fade;
    const lie = step.suspense + step.flip + step.verdict + step.shrink;
    expect(Math.max(truth, lie)).toBeLessThanOrEqual(REVEAL_MS);
  });
});

describe('coup seal timeline', () => {
  it('finishes within the time the server leaves for it', () => {
    expect(seal.drop + seal.spread + seal.stamp + seal.fade + seal.hold).toBeLessThanOrEqual(COUP_SEAL_MS);
  });
});

describe('motion level', () => {
  const memory = (): LocaleStorage => {
    const values = new Map<string, string>();
    return { getItem: (key) => values.get(key) ?? null, setItem: (key, value) => values.set(key, value) };
  };

  it('follows the system until the player picks a level', () => {
    expect(loadMotionLevel(memory(), false)).toBe('full');
    expect(loadMotionLevel(memory(), true)).toBe('off');
  });

  it("keeps the player's pick over the system setting and ignores unknown values", () => {
    const storage = memory();
    persistMotionLevel(storage, 'reduced');
    expect(loadMotionLevel(storage, true)).toBe('reduced');
    persistMotionLevel(storage, 'full');
    expect(loadMotionLevel(storage, true)).toBe('full');
    storage.setItem('coup.motion', 'wild');
    expect(loadMotionLevel(storage, true)).toBe('off');
  });

  it('falls back to the system when storage is denied', () => {
    const denied: LocaleStorage = { getItem: () => { throw new Error('denied'); }, setItem: () => { throw new Error('denied'); } };
    expect(() => persistMotionLevel(denied, 'full')).not.toThrow();
    expect(loadMotionLevel(denied, false)).toBe('full');
    expect(loadMotionLevel(denied, true)).toBe('off');
  });
});
