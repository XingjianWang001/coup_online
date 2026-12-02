import type { ActionType, Role } from '@coup/engine';

// 教程的剧本（ADR 0018）。服务器照它推进牌局；客户端照它放开唯一可按的那个按钮，按步骤 id 取中英讲解。
// 座位按入座顺序，也是行动顺序：0 是你，1 是 Ada，2 是 Alan；你先手
export type TutorialSeat = 0 | 1 | 2;

// 剧本里的一个决定。牌只写角色、目标只写座位：同一角色是哪一张、玩家 ID 是什么，开局后才知道
export type TutorialMove =
  | { type: 'chooseAction'; action: ActionType; target?: TutorialSeat }
  | { type: 'challenge' | 'passChallenge' | 'passBlock' }
  | { type: 'block'; role: Role }
  | { type: 'revealShowdownCard' | 'resolveLoss'; role: Role }
  | { type: 'resolveExchange'; keep: readonly Role[] };

// 一步：轮到你作的那一个决定；或者等你按「继续」，之后电脑玩家依次出这些招（可以一招没有）；或者剧本走完
export type TutorialStep =
  | { id: string; you: TutorialMove }
  | { id: string; computers: readonly { seat: 1 | 2; move: TutorialMove }[] }
  | { id: string; end: true };

// 起手牌，按座位
export const TUTORIAL_HANDS: readonly (readonly Role[])[] = [
  ['duke', 'assassin'],
  ['captain', 'ambassador'],
  ['contessa', 'assassin'],
];
// 牌堆顶上依次是这几张：对质赢了补摸大使，交换摸到刺客和公爵。放回的牌垫在牌堆底
export const TUTORIAL_DECK: readonly Role[] = ['ambassador', 'assassin', 'duke'];

const ada = (move: TutorialMove) => ({ seat: 1, move }) as const;
const alan = (move: TutorialMove) => ({ seat: 2, move }) as const;
const alanPassesThenIncome = [alan({ type: 'passChallenge' }), alan({ type: 'chooseAction', action: 'income' })];

// 金币（你 / Ada / Alan）写在每步后面，开局各 2。
// 对手只有 4 点影响力，放不下大纲里的五次失去影响力（质疑成功 1、质疑失败 1、一次丢两点 2、政变 1），
// 所以「质疑失败、对质、洗回补摸」并进「一次丢两点」：Ada 质疑你的刺客，你翻开刺客、洗回、补到大使
export const TUTORIAL_STEPS = [
  { id: 'deal', computers: [] },
  { id: 'income', you: { type: 'chooseAction', action: 'income' } }, // 3/2/2
  { id: 'adaForeignAid', computers: [ada({ type: 'chooseAction', action: 'foreignAid' })] },
  { id: 'blockForeignAid', you: { type: 'block', role: 'duke' } },
  { id: 'blockStands', computers: [ada({ type: 'passChallenge' }), alan({ type: 'passChallenge' }), alan({ type: 'chooseAction', action: 'tax' })] },
  { id: 'challengeAlan', you: { type: 'challenge' } },
  { id: 'alanCaught', computers: [alan({ type: 'revealShowdownCard', role: 'contessa' })] }, // Alan 没有公爵，失去女伯爵
  { id: 'assassinateAda', you: { type: 'chooseAction', action: 'assassinate', target: 1 } }, // 0/2/2
  { id: 'adaChallenges', computers: [ada({ type: 'challenge' })] },
  { id: 'revealAssassin', you: { type: 'revealShowdownCard', role: 'assassin' } }, // 刺客洗回，补到大使
  {
    id: 'adaLosesTwo',
    computers: [ada({ type: 'resolveLoss', role: 'captain' }), ada({ type: 'passBlock' }), ada({ type: 'resolveLoss', role: 'ambassador' }), alan({ type: 'chooseAction', action: 'income' })],
  }, // Ada 出局；0/-/3
  { id: 'exchange', you: { type: 'chooseAction', action: 'exchange' } },
  { id: 'exchangeAllowed', computers: [alan({ type: 'passChallenge' })] },
  { id: 'keepCards', you: { type: 'resolveExchange', keep: ['duke', 'assassin'] } }, // 摸到刺客和公爵，大使和一张公爵放回
  { id: 'alanIncome', computers: [alan({ type: 'chooseAction', action: 'income' })] }, // 0/-/4
  { id: 'stealBluff', you: { type: 'chooseAction', action: 'steal', target: 2 } },
  { id: 'alanChallengesSteal', computers: [alan({ type: 'challenge' })] },
  { id: 'bluffCaught', you: { type: 'revealShowdownCard', role: 'assassin' } }, // 你没有队长，失去刺客，只剩公爵
  { id: 'alanAssassinates', computers: [alan({ type: 'chooseAction', action: 'assassinate', target: 0 })] }, // 0/-/1
  { id: 'allowAssassination', you: { type: 'passChallenge' } },
  { id: 'contessaBluff', you: { type: 'block', role: 'contessa' } },
  { id: 'bluffStands', computers: [alan({ type: 'passChallenge' })] },
  { id: 'tax', you: { type: 'chooseAction', action: 'tax' } }, // 3/-/1
  { id: 'taxAllowed', computers: alanPassesThenIncome }, // 3/-/2
  { id: 'taxAgain', you: { type: 'chooseAction', action: 'tax' } }, // 6/-/2
  { id: 'taxAgainAllowed', computers: alanPassesThenIncome }, // 6/-/3
  { id: 'taxForCoup', you: { type: 'chooseAction', action: 'tax' } }, // 9/-/3
  { id: 'taxForCoupAllowed', computers: alanPassesThenIncome }, // 9/-/4
  { id: 'coup', you: { type: 'chooseAction', action: 'coup', target: 2 } }, // 2/-/4
  { id: 'alanOut', computers: [alan({ type: 'resolveLoss', role: 'assassin' })] },
  { id: 'won', end: true },
] as const satisfies readonly TutorialStep[];

export type TutorialStepId = (typeof TUTORIAL_STEPS)[number]['id'];
