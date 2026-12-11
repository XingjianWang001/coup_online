import { describe, expect, it } from 'vitest';
import type { MessageFlows, PublicState } from '@coup/shared';
import recorded from '@coup/shared/fixtures/message-flows.json';
import { posterRows } from './poster.tsx';

// 服务端真实推送的消息序列（见 session.test.ts）
const flows = recorded as unknown as MessageFlows;

// viewer 在 flow 里到 until 那一步为止收到的最后一份牌局状态
function stateAt(flow: keyof MessageFlows, viewer: string, until: string): PublicState {
  const steps = flows[flow];
  const states = steps.slice(0, steps.findIndex((s) => s.step === until) + 1).flatMap((s) => s.to[viewer] ?? []).flatMap((m) => (m.type === 'publicState' ? [m.state] : []));
  return states[states.length - 1];
}

describe('战绩图', () => {
  it('获胜者排第一，暗牌没揭晓的画牌背；别人按座位，画失去的明牌；电脑带上强度', () => {
    const state = stateAt('trio', 'c', 'a 翻开队长，出局');
    expect(state.winnerId).toBe('c');
    const rows = posterRows(state, new Map([['b', 'strong']]));
    expect(rows.map((r) => [r.id, r.winner, r.strength])).toEqual([['c', true, undefined], ['a', false, undefined], ['b', false, 'strong']]);
    expect(rows[0].cards).toEqual([null, { role: 'ambassador', lost: true }]); // 获胜者早先失去的那张也画上
    expect(rows[1].cards.every((card) => card?.lost)).toBe(true);
    expect(rows[1].cards).toHaveLength(2);
  });
});
