import { describe, expect, it } from 'vitest';
import type { MessageFlows, PublicState } from '@coup/shared';
import recorded from '@coup/shared/fixtures/message-flows.json';
import { buzzFor, loadVibrate } from './vibrate.ts';

// 服务端真实推送的消息序列（见 session.test.ts）
const flows = recorded as unknown as MessageFlows;

// viewer 依次收到的牌局状态里，哪几步该震
function buzzes(flow: keyof MessageFlows, viewer: string): string[] {
  let prev: PublicState | null = null;
  const out: string[] = [];
  for (const { step, to } of flows[flow]) {
    for (const msg of to[viewer] ?? []) {
      if (msg.type !== 'publicState') continue;
      if (buzzFor(prev, msg.state, viewer, msg.remainingMs)) out.push(step);
      prev = msg.state;
    }
  }
  return out;
}

describe('震动提醒', () => {
  it('只收到公开状态、还没收到手牌时，教程先手也不震', () => {
    expect(buzzes('tutorial', 'a')).toEqual([]);
  });

  it('被指定为暗杀目标时震；放弃质疑、放弃阻挡、选失去哪张都不再震；之后轮到自己再震', () => {
    expect(buzzes('bystander', 'b')).toEqual(['a 收入', 'a 暗杀 b', 'b 失去公爵']);
  });

  it('别人被暗杀、人人都能回应的问询窗口都不震', () => {
    expect(buzzes('bystander', 'c')).toEqual(['b 收入']);
  });

  it('被政变时直接选失去哪张，也震', () => {
    expect(buzzes('coup', 'b')).toEqual([
      'b 不质疑', 'b 第二次不质疑', 'a 政变 b', 'b 失去女伯爵', 'b 第三次不质疑', 'b 第四次不质疑', 'b 第五次不质疑', 'a 再政变 b',
    ]);
  });

  it('自己的声称被质疑、要在对质中翻牌时震；牌局结束后不震', () => {
    expect(buzzes('duel', 'a').slice(0, 2)).toEqual(['a 开局', 'b 质疑']);
    expect(buzzes('duel', 'b')).not.toContain('b 翻开女伯爵，出局');
  });

  it('设置默认开，存了 off 才关；读不了存储也当开', () => {
    expect(loadVibrate(null)).toBe(true);
    expect(loadVibrate({ getItem: () => 'off', setItem: () => {} })).toBe(false);
    expect(loadVibrate({ getItem: () => { throw new Error('blocked'); }, setItem: () => {} })).toBe(true);
  });
});
