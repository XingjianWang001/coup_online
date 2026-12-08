import { describe, expect, it } from 'vitest';
import { COUP_SEAL_MS, REVEAL_MS } from '@coup/shared';
import { REVEAL_STEPS_MS as step, SEAL_STEPS_MS as seal } from './motion.ts';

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
