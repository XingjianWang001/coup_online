import { describe, expect, it } from 'vitest';
import type { GameEvent, PublicState } from '@coup/shared';
import * as narration from './narration.ts';
import { awaitingMe, describeCountdown, describeWaiting, estimateServerOffset, remainingSinceReceipt, segmentsText, type LogEntry, type Segment } from './narration.ts';

it('按入房顺序区分同名玩家，不和已有昵称冲突，也不改变行动顺序和原始名字', () => {
  const players = [{ id: 'b', name: '阿岚' }, { id: 'a', name: '阿岚' }, { id: 'c', name: '阿岚①' }];
  const shown = narration.numberedPlayers(players, ['a', 'b', 'c']);
  expect(shown.map(p => [p.id, p.name])).toEqual([['b', '阿岚③'], ['a', '阿岚②'], ['c', '阿岚①']]);
  expect(players[0].name).toBe('阿岚');
  expect(narration.numberedPlayers(shown)).toBe(shown);
});

// 叙述与记录返回带角色标记的分段；文案断言比对拼起来的文字，上色另有一条断言
const text = (segments: Segment[] | null) => (segments ? segmentsText(segments) : null);
const describePending = (...args: Parameters<typeof narration.describePending>) => text(narration.describePending(...args));
const describeEvent = (...args: Parameters<typeof narration.describeEvent>) => text(narration.describeEvent(...args));
const describeAction = (...args: Parameters<typeof narration.describeAction>) => segmentsText(narration.describeAction(...args));
const groupLog = (...args: Parameters<typeof narration.groupLog>) =>
  narration.groupLog(...args).map((g) => ({ ...g, action: segmentsText(g.action), entries: g.entries.map((e) => ({ ...e, text: segmentsText(e.text) })) }));

function state(overrides: Partial<PublicState>): PublicState {
  return {
    phase: 'choosingAction',
    players: [
      { id: 'a', name: '张三', coins: 2, handCount: 2, revealed: [], alive: true, postGameRevealed: [] },
      { id: 'b', name: '李四', coins: 2, handCount: 2, revealed: [], alive: true, postGameRevealed: [] },
    ],
    currentPlayerId: 'a',
    pending: null,
    challengeSubject: null,
    showdown: null,
    lossPlayerId: null,
    exchangeKeepCount: null,
    passed: [],
    winnerId: null,
    ...overrides,
  };
}

describe('describePending', () => {
  it('无待处理行动时返回 null', () => {
    expect(describePending(state({ pending: null }))).toBeNull();
  });

  it('描述声称角色的行动', () => {
    const s = state({
      phase: 'awaitingChallenge',
      challengeSubject: 'action',
      pending: { action: 'tax', actorId: 'a', claimedRole: 'duke' },
    });
    expect(describePending(s)).toBe('张三 声称公爵发动征税');
  });

  it('描述带目标的行动', () => {
    const s = state({
      pending: { action: 'assassinate', actorId: 'a', targetId: 'b', claimedRole: 'assassin' },
    });
    expect(describePending(s)).toBe('张三 声称刺客发动暗杀，目标 李四');
  });

  it('角色名单独成段，界面按角色上色', () => {
    const s = state({ pending: { action: 'steal', actorId: 'a', targetId: 'b', claimedRole: 'captain', blockById: 'b', blockRole: 'ambassador' } });
    const roles = narration.describePending(s)!.filter((x) => typeof x !== 'string');
    expect(roles).toEqual([{ text: '队长', role: 'captain' }, { text: '大使', role: 'ambassador' }]);
  });

  it('描述外援（不声称角色）', () => {
    const s = state({
      phase: 'awaitingBlock',
      pending: { action: 'foreignAid', actorId: 'a' },
    });
    expect(describePending(s)).toBe('张三 拿外援');
  });

  it('描述阻挡', () => {
    const s = state({
      phase: 'awaitingChallenge',
      challengeSubject: 'block',
      pending: {
        action: 'foreignAid',
        actorId: 'a',
        blockById: 'b',
        blockRole: 'duke',
      },
    });
    expect(describePending(s)).toBe('张三 拿外援；李四 用公爵阻挡');
    expect(describePending(s, 'en')).toBe('张三 takes Foreign Aid; 李四 blocks with Duke');
  });
});

describe('describeCountdown', () => {
  it('服务器期限已到时不再显示客户端滞后的 4 秒', () => {
    expect(describeCountdown(4000, 60_000, 60_000)).toBeNull();
  });

  it('消息延迟抵达后按服务器期限显示剩余时间', () => {
    expect(describeCountdown(8000, 60_000, 56_000)).toBe('4s');
  });

  it('浏览器暂停回调后按实际经过时间追上倒计时', () => {
    expect(remainingSinceReceipt(10_000, 1000, 7000)).toBe(4000);
  });

  it('两个本地时钟相差 30 秒的玩家仍看到相同倒计时', () => {
    const aOffset = estimateServerOffset(2000, 2100, 102_050);
    const bOffset = estimateServerOffset(32_000, 32_100, 102_050);
    expect(describeCountdown(9000, 110_000, 6000 + aOffset)).toBe('4s');
    expect(describeCountdown(9000, 110_000, 36_000 + bOffset)).toBe('4s');
  });

  it('null 返回 null', () => {
    expect(describeCountdown(null)).toBeNull();
  });

  it('0 或负数返回 null', () => {
    expect(describeCountdown(0)).toBeNull();
    expect(describeCountdown(-500)).toBeNull();
  });

  it('向上取整为秒', () => {
    expect(describeCountdown(20000)).toBe('20s');
    expect(describeCountdown(19999)).toBe('20s');
    expect(describeCountdown(1100)).toBe('2s');
  });
});

describe('describeEvent', () => {
  const s = state({});

  it('描述质疑', () => {
    expect(describeEvent({ type: 'challenged', challengerId: 'b', targetId: 'a' }, s)).toBe('李四 质疑 张三');
  });

  it('描述质疑失败（声称者确实有该角色）', () => {
    expect(describeEvent({ type: 'challengeResolved', truth: true, loserId: 'b', claimantId: 'a', role: 'duke', slot: 0 }, s)).toBe(
      '张三 出示公爵，质疑失败，李四 失去影响力',
    );
    expect(describeEvent({ type: 'challengeResolved', truth: true, loserId: 'b', claimantId: 'a', role: 'duke', slot: 0 }, s, 'en')).toBe(
      '张三 shows Duke; the challenge fails and 李四 loses influence',
    );
  });

  it('描述质疑成功（声称者在撒谎）', () => {
    expect(describeEvent({ type: 'challengeResolved', truth: false, loserId: 'a', claimantId: 'a', role: 'duke', slot: 0 }, s)).toBe(
      '质疑成功，张三 失去影响力',
    );
  });

  it('描述阻挡', () => {
    expect(describeEvent({ type: 'blocked', blockerId: 'b', role: 'duke' }, s)).toBe('李四 用公爵阻挡');
  });

  it('描述翻开明牌与淘汰', () => {
    expect(describeEvent({ type: 'influenceLost', playerId: 'a', role: 'assassin' }, s)).toBe('张三 翻开刺客');
    expect(describeEvent({ type: 'eliminated', playerId: 'a' }, s)).toBe('张三 被淘汰');
  });

  it('描述游戏结束', () => {
    expect(describeEvent({ type: 'gameOver', winnerId: 'a' }, s)).toBe('张三 获胜');
  });

  it('跳过回合流转等不展示的事件', () => {
    expect(describeEvent({ type: 'turnChanged', playerId: 'a' }, s)).toBeNull();
    expect(describeEvent({ type: 'started', turnOrder: ['a', 'b'] }, s)).toBeNull();
  });

  it('描述金币变化与抽牌', () => {
    expect(describeEvent({ type: 'coinsChanged', playerId: 'a', coins: 5 }, s)).toBe('张三 现有 5 金币');
    expect(describeEvent({ type: 'exchangeDrew', playerId: 'a', count: 2 }, s)).toBe('张三 抽取 2 张牌');
  });
});

describe('describeAction', () => {
  const s = state({});

  it('描述声称角色的行动', () => {
    expect(describeAction({ type: 'actionChosen', actorId: 'a', action: 'tax', claimedRole: 'duke' }, s)).toBe(
      '张三 声称公爵发动征税',
    );
  });

  it('描述带目标的行动', () => {
    expect(
      describeAction({ type: 'actionChosen', actorId: 'a', action: 'assassinate', targetId: 'b', claimedRole: 'assassin' }, s),
    ).toBe('张三 声称刺客发动暗杀，目标 李四');
  });

  it('描述收入与外援（无声称）', () => {
    expect(describeAction({ type: 'actionChosen', actorId: 'a', action: 'income' }, s)).toBe('张三 拿收入');
    expect(describeAction({ type: 'actionChosen', actorId: 'a', action: 'foreignAid' }, s)).toBe('张三 拿外援');
  });
});

describe('groupLog', () => {
  const s = state({});

  it('按行动分组：质疑/结果/翻牌归入该行动', () => {
    const groups = groupLog(
      [
        { id: 0, event: { type: 'actionChosen', actorId: 'a', action: 'tax', claimedRole: 'duke' } },
        { id: 1, event: { type: 'challenged', challengerId: 'b', targetId: 'a' } },
        { id: 2, event: { type: 'challengeResolved', truth: false, loserId: 'a', claimantId: 'a', role: 'duke', slot: 0 } },
        { id: 3, event: { type: 'influenceLost', playerId: 'a', role: 'assassin' } },
        { id: 4, event: { type: 'turnChanged', playerId: 'b' } },
      ],
      s,
    );
    expect(groups).toHaveLength(1);
    expect(groups[0].action).toBe('张三 声称公爵发动征税');
    expect(groups[0].entries.map((x) => x.text)).toEqual([
      '李四 质疑 张三',
      '质疑成功，张三 失去影响力',
      '张三 翻开刺客',
    ]);
  });

  it('收入组含金币变化', () => {
    const groups = groupLog(
      [
        { id: 0, event: { type: 'actionChosen', actorId: 'a', action: 'income' } },
        { id: 1, event: { type: 'coinsChanged', playerId: 'a', coins: 3 } },
        { id: 2, event: { type: 'turnChanged', playerId: 'b' } },
      ],
      s,
    );
    expect(groups).toHaveLength(1);
    expect(groups[0].entries.map((x) => x.text)).toEqual(['张三 现有 3 金币']);
  });

  it('gameOver 不进记录（胜者写在桌心），turnChanged 不产生条目', () => {
    const groups = groupLog(
      [
        { id: 0, event: { type: 'gameOver', winnerId: 'a' } },
        { id: 1, event: { type: 'turnChanged', playerId: 'b' } },
      ],
      s,
    );
    expect(groups).toEqual([]);
  });

  it('行动还没结算完（没等到 turnChanged）的那一组标为 open，记录先不显示它', () => {
    const tax = { id: 0, event: { type: 'actionChosen', actorId: 'a', action: 'tax', claimedRole: 'duke' } } as const;
    expect(groupLog([tax], s).map((g) => g.open)).toEqual([true]);
    expect(groupLog([tax, { id: 1, event: { type: 'turnChanged', playerId: 'b' } }], s).map((g) => g.open)).toEqual([undefined]);
  });

  it('收入和外援写「拿」', () => {
    expect(groupLog([{ id: 0, event: { type: 'actionChosen', actorId: 'a', action: 'income' } }], s)[0].action).toBe('张三 拿收入');
    expect(groupLog([{ id: 0, event: { type: 'actionChosen', actorId: 'a', action: 'foreignAid' } }], s, 'en')[0].action).toBe('张三 takes Foreign Aid');
  });

  it('中文里自己叫「你」，英文照旧用昵称', () => {
    const income = { id: 0, event: { type: 'actionChosen', actorId: 'a', action: 'income' } } as const;
    expect(groupLog([income], narration.selfAsYou(s, 'a', 'zh-CN'))[0].action).toBe('你 拿收入');
    expect(groupLog([income], narration.selfAsYou(s, 'a', 'en'), 'en')[0].action).toBe('张三 takes Income');
  });

  it('puts each Post-game Reveal on its own line after the win, in either locale', () => {
    const events: LogEntry[] = [
      { id: 0, event: { type: 'gameOver', winnerId: 'a' } },
      { id: 1, event: { type: 'postGameRevealed', playerId: 'a', role: 'duke', slot: 1 } },
      { id: 2, event: { type: 'postGameRevealed', playerId: 'a', role: 'contessa', slot: 0 } },
    ];
    expect(groupLog(events, s, 'zh-CN').map((g) => g.action)).toEqual(['张三 揭晓公爵', '张三 揭晓女伯爵']);
    expect(groupLog(events, s, 'en').map((g) => g.action)).toEqual(['张三 unveils Duke', '张三 unveils Contessa']);
  });

  it('renders the same raw events in either locale without mutating them', () => {
    const events: { id: number; event: GameEvent }[] = [
      { id: 0, event: { type: 'actionChosen', actorId: 'a', action: 'assassinate', targetId: 'b', claimedRole: 'assassin' } },
      { id: 1, event: { type: 'challenged', challengerId: 'b', targetId: 'a' } },
      { id: 2, event: { type: 'challengeResolved', truth: true, loserId: 'b', claimantId: 'a', role: 'duke', slot: 0 } },
      { id: 3, event: { type: 'blocked', blockerId: 'b', role: 'contessa' } },
      { id: 4, event: { type: 'influenceLost', playerId: 'b', role: 'duke' } },
      { id: 5, event: { type: 'eliminated', playerId: 'b' } },
      { id: 6, event: { type: 'exchangeDrew', playerId: 'a', count: 2 } },
      { id: 7, event: { type: 'gameOver', winnerId: 'a' } },
    ];
    const snapshot = structuredClone(events);

    const chinese = groupLog(events, s, 'zh-CN');
    const english = groupLog(events, s, 'en');

    expect(chinese[0].action).toBe('张三 声称刺客发动暗杀，目标 李四');
    expect(english[0].action).toBe('张三 claims Assassin to Assassinate, targeting 李四');
    expect(english.flatMap((group) => [group.action, ...group.entries.map((entry) => entry.text)])).toEqual(
      expect.arrayContaining([
        '李四 challenges 张三',
        '张三 shows Duke; the challenge fails and 李四 loses influence',
        '李四 blocks with Contessa',
        '李四 reveals Duke',
        '李四 is eliminated',
        '张三 draws 2 cards',
      ]),
    );
    expect(events).toEqual(snapshot);
  });
});

describe('awaitingMe', () => {
  const tax = { action: 'tax' as const, actorId: 'a', claimedRole: 'duke' as const };
  const assassinate = { action: 'assassinate' as const, actorId: 'a', targetId: 'b', claimedRole: 'assassin' as const };
  const foreignAid = { action: 'foreignAid' as const, actorId: 'a' };

  it('轮到自己选行动、质疑、阻挡、翻牌、失去影响力或交换', () => {
    expect(awaitingMe(state({}), 'a')).toBe(true);
    expect(awaitingMe(state({ phase: 'awaitingChallenge', challengeSubject: 'action', pending: tax }), 'b')).toBe(true);
    expect(awaitingMe(state({ phase: 'awaitingChallenge', challengeSubject: 'block', pending: { ...assassinate, blockById: 'b', blockRole: 'contessa' } }), 'a')).toBe(true);
    expect(awaitingMe(state({ phase: 'awaitingBlock', pending: assassinate }), 'b')).toBe(true);
    expect(awaitingMe(state({ phase: 'awaitingBlock', pending: foreignAid }), 'b')).toBe(true);
    expect(awaitingMe(state({ phase: 'showdown', showdown: { challengerId: 'b', claimantId: 'a', role: 'duke' } }), 'a')).toBe(true);
    expect(awaitingMe(state({ phase: 'choosingLoss', lossPlayerId: 'b' }), 'b')).toBe(true);
    expect(awaitingMe(state({ phase: 'choosingExchange', pending: { action: 'exchange', actorId: 'a', claimedRole: 'ambassador' } }), 'a')).toBe(true);
  });

  it('等的是别人、自己已放弃、已出局或牌局结束时不算', () => {
    const out = state({}).players.map((p) => (p.id === 'b' ? { ...p, alive: false, handCount: 0 } : p));
    expect(awaitingMe(state({}), 'b')).toBe(false);
    expect(awaitingMe(state({ phase: 'awaitingChallenge', challengeSubject: 'action', pending: tax }), 'a')).toBe(false);
    expect(awaitingMe(state({ phase: 'awaitingChallenge', challengeSubject: 'action', pending: tax, passed: ['b'] }), 'b')).toBe(false);
    expect(awaitingMe(state({ phase: 'awaitingBlock', pending: assassinate }), 'a')).toBe(false);
    expect(awaitingMe(state({ phase: 'awaitingBlock', pending: foreignAid }), 'a')).toBe(false);
    expect(awaitingMe(state({ phase: 'awaitingBlock', pending: foreignAid, passed: ['b'] }), 'b')).toBe(false);
    expect(awaitingMe(state({ phase: 'awaitingBlock', pending: foreignAid }), 'spectator')).toBe(false);
    expect(awaitingMe(state({ phase: 'showdown', showdown: { challengerId: 'b', claimantId: 'a', role: 'duke' } }), 'b')).toBe(false);
    expect(awaitingMe(state({ players: out, phase: 'awaitingBlock', pending: foreignAid }), 'b')).toBe(false);
    expect(awaitingMe(state({ phase: 'gameOver', currentPlayerId: null, winnerId: 'a' }), 'a')).toBe(false);
  });
});

describe('describeWaiting', () => {
  const tax = { action: 'tax' as const, actorId: 'a', claimedRole: 'duke' as const };

  it('轮到自己表态时不显示等待', () => {
    expect(describeWaiting(state({}), 'a')).toBeNull();
    expect(describeWaiting(state({ phase: 'awaitingChallenge', challengeSubject: 'action', pending: tax }), 'b')).toBeNull();
    expect(describeWaiting(state({ phase: 'choosingLoss', lossPlayerId: 'b' }), 'b')).toBeNull();
  });

  it('说出正在等谁、等什么', () => {
    expect(describeWaiting(state({}), 'b')).toBe('张三 正在选择行动');
    expect(describeWaiting(state({ phase: 'choosingLoss', lossPlayerId: 'b' }), 'a')).toBe('李四 正在选择要失去的影响力');
    expect(describeWaiting(state({ phase: 'showdown', showdown: { challengerId: 'b', claimantId: 'a', role: 'duke' } }), 'b')).toBe('张三 正在选择翻开哪张牌');
    expect(describeWaiting(state({ phase: 'choosingExchange', pending: { action: 'exchange', actorId: 'a', claimedRole: 'ambassador' } }), 'b')).toBe('张三 正在交换手牌');
  });

  it('英文界面同样说出谁在选失去的影响力、谁在交换', () => {
    expect(describeWaiting(state({ phase: 'choosingLoss', lossPlayerId: 'b' }), 'a', 'en')).toBe('李四 is choosing an influence to lose');
    expect(describeWaiting(state({ phase: 'choosingExchange', pending: { action: 'exchange', actorId: 'a', claimedRole: 'ambassador' } }), 'b', 'en')).toBe('张三 is exchanging cards');
  });

  it('声称者本人或已放弃的玩家等其他人决定是否质疑', () => {
    const s = state({ phase: 'awaitingChallenge', challengeSubject: 'action', pending: tax, passed: ['b'] });
    expect(describeWaiting(s, 'a')).toBe('其他玩家正在考虑是否质疑');
    expect(describeWaiting(s, 'b')).toBe('其他玩家正在考虑是否质疑');
  });

  it('阻挡窗口：暗杀等目标，外援等其他玩家', () => {
    const assassinate = { action: 'assassinate' as const, actorId: 'a', targetId: 'b', claimedRole: 'assassin' as const };
    expect(describeWaiting(state({ phase: 'awaitingBlock', pending: assassinate }), 'a')).toBe('李四 正在考虑是否阻挡');
    expect(describeWaiting(state({ phase: 'awaitingBlock', pending: assassinate }), 'b')).toBeNull();
    expect(describeWaiting(state({ phase: 'awaitingBlock', pending: { action: 'foreignAid', actorId: 'a' } }), 'a')).toBe('其他玩家正在考虑是否阻挡');
  });

  it('出局的玩家和观战的人也看得到在等谁', () => {
    const players = state({}).players.map((p) => (p.id === 'b' ? { ...p, alive: false, handCount: 0 } : p));
    expect(describeWaiting(state({ players }), 'b')).toBe('张三 正在选择行动');
    expect(describeWaiting(state({ players, phase: 'awaitingBlock', pending: { action: 'foreignAid', actorId: 'a' } }), 'b')).toBe('其他玩家正在考虑是否阻挡');
    expect(describeWaiting(state({}), 'spectator')).toBe('张三 正在选择行动');
  });
});
