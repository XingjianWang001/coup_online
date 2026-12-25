import { describe, expect, it } from 'vitest';
import type { PublicPlayerView, Role } from '@coup/engine';
import { inferHands, unseenRoles, type Evidence } from './belief.ts';

const rival = (id: string): PublicPlayerView => ({ id, name: id, coins: 2, handCount: 2, revealed: [], alive: true, postGameRevealed: [] });
const infer = (evidence: Evidence[], known: Partial<Record<Role, number>> = {}) =>
  inferHands(evidence, ['a', 'b', 'c'].map(rival), unseenRoles((role) => known[role] ?? 0), () => 0.2);
const claim = (id: string, role: Role, repeat = false): Evidence => ({ id, kind: 'claim', role, repeat });

describe('推测手牌', () => {
  it('没有证据时只看牌还剩几张：3 张都看见了的角色谁也没有', () => {
    const holds = infer([], { duke: 3, captain: 2 });
    expect(holds('a', 'duke')).toBe(0);
    expect(holds('a', 'captain')).toBeLessThan(holds('a', 'contessa'));
  });

  it('声称让人更相信，接着声称同一个角色几乎不再加分；别人也声称同一个角色则降低可信度', () => {
    const before = infer([])('a', 'duke');
    const once = infer([claim('a', 'duke')])('a', 'duke');
    expect(once).toBeGreaterThan(before + 0.25);
    expect(infer([claim('a', 'duke'), claim('a', 'duke', true)])('a', 'duke') - once).toBeLessThan(0.05);
    expect(infer([claim('a', 'duke'), claim('b', 'duke'), claim('c', 'duke')])('a', 'duke')).toBeLessThan(once);
  });

  it('不这么说就输的声称不算证据', () => {
    expect(infer([{ id: 'a', kind: 'claim', role: 'captain', repeat: false, forced: true }])('a', 'captain')).toBeCloseTo(infer([])('a', 'captain'));
  });

  it('没挡偷窃的人多半没有队长和大使；交换过就从头猜', () => {
    const passed: Evidence = { id: 'a', kind: 'noBlock', roles: ['captain', 'ambassador'], action: 'steal' };
    const before = infer([])('a', 'captain');
    expect(infer([passed])('a', 'captain')).toBeLessThan(before / 2);
    expect(infer([passed, { id: 'a', kind: 'exchanged' }])('a', 'captain')).toBeCloseTo(before);
  });

  it('对质证明过的牌已换走，另一张的推测留着；失去一张后只猜剩下的那张', () => {
    const claims = [claim('a', 'duke'), claim('a', 'captain')];
    const holds = infer([...claims, { id: 'a', kind: 'proven', role: 'duke' }]);
    expect(holds('a', 'duke')).toBeLessThan(0.5);
    expect(holds('a', 'captain')).toBeGreaterThan(infer([])('a', 'captain') + 0.25);
    const left = infer([...claims, { id: 'a', kind: 'lost', role: 'duke' }], { duke: 1 });
    expect(left('a', 'captain')).toBeGreaterThan(0.5);
    expect((['duke', 'assassin', 'captain', 'ambassador', 'contessa'] as const).reduce((sum, r) => sum + left('a', r), 0)).toBeCloseTo(1);
  });
});
