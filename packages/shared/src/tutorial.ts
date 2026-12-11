import type { ActionType, Role } from '@coup/engine';

// 教程的剧本（ADR 0018）。服务器照它推进牌局；客户端照它放开唯一可按的那个按钮，按步骤 id 取中英讲解。
// 教程分两课（第一夜教规则，第二夜教读声称），每课一份剧本；两份首尾相接成 TUTORIAL_STEPS，服务器只发全表里的步骤下标，
// 所以消息的形状和只有一课时一样，只会开第一课的旧客户端照常能用。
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

const ada = (move: TutorialMove) => ({ seat: 1, move }) as const;
const alan = (move: TutorialMove) => ({ seat: 2, move }) as const;
const alanPassesThenIncome = [alan({ type: 'passChallenge' }), alan({ type: 'chooseAction', action: 'income' })];

// 第一夜：全部基础规则。金币（你 / Ada / Alan）写在每步后面，开局各 2。
// 对手只有 4 点影响力，放不下大纲里的五次失去影响力（质疑成功 1、质疑失败 1、一次丢两点 2、政变 1），
// 所以「质疑失败、对质、洗回补摸」并进「一次丢两点」：Ada 质疑你的刺客，你翻开刺客、洗回、补到大使
const LESSON_ONE = [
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

// 第二夜：读声称。没把握就放过（Ada 的公爵）；当众没挡之后又声称能挡的角色是矛盾（Alan 的大使）；
// 3 张刺客都有了下落，再有人声称刺客就是确定的诈唬（Ada 的刺客）；没证据就质疑要付代价（Alan 质疑你的刺客）。
// 你两张都是刺客，Alan 被抓时亮出第三张。金币（你 / Ada / Alan）写在每步后面，开局各 2
const LESSON_TWO = [
  { id: 'nightTwoDeal', computers: [] },
  { id: 'foreignAidRead', you: { type: 'chooseAction', action: 'foreignAid' } },
  { id: 'adaBlocksAid', computers: [ada({ type: 'block', role: 'duke' })] },
  { id: 'trustAdaDuke', you: { type: 'passChallenge' } }, // 外援被挡：2/2/2
  { id: 'adaStealsAlan', computers: [alan({ type: 'passChallenge' }), ada({ type: 'chooseAction', action: 'steal', target: 2 })] },
  { id: 'watchSteal', you: { type: 'passChallenge' } },
  { id: 'alanLetsSteal', computers: [alan({ type: 'passChallenge' }), alan({ type: 'passBlock' }), alan({ type: 'chooseAction', action: 'exchange' })] }, // 2/4/0
  { id: 'challengeAmbassador', you: { type: 'challenge' } },
  { id: 'alanCaughtLying', computers: [alan({ type: 'revealShowdownCard', role: 'assassin' })] }, // Alan 亮出第三张刺客，只剩女伯爵
  { id: 'countAssassins', you: { type: 'chooseAction', action: 'income' } }, // 3/4/0
  { id: 'adaAssassinates', computers: [ada({ type: 'chooseAction', action: 'assassinate', target: 0 })] }, // 3/1/0
  { id: 'challengeCertain', you: { type: 'challenge' } },
  { id: 'adaCaughtLying', computers: [ada({ type: 'revealShowdownCard', role: 'captain' }), alan({ type: 'chooseAction', action: 'income' })] }, // 暗杀作废、退还：3/4/1
  { id: 'finishAda', you: { type: 'chooseAction', action: 'assassinate', target: 1 } }, // 0/4/1
  { id: 'alanChallengesYou', computers: [alan({ type: 'challenge' })] },
  { id: 'revealForAlan', you: { type: 'revealShowdownCard', role: 'assassin' } }, // 刺客洗回，补到大使
  { id: 'bothOut', computers: [alan({ type: 'resolveLoss', role: 'contessa' }), ada({ type: 'passBlock' }), ada({ type: 'resolveLoss', role: 'duke' })] },
  { id: 'nightTwoWon', end: true },
] as const satisfies readonly TutorialStep[];

// 每一课的起手牌（按座位）、牌堆顶上依次摸到的角色（放回的牌垫在牌堆底），和它在 TUTORIAL_STEPS 里从第几步开始
export const TUTORIAL_LESSONS = [
  // 第一夜：对质赢了补摸大使，交换摸到刺客和公爵
  { hands: [['duke', 'assassin'], ['captain', 'ambassador'], ['contessa', 'assassin']], deck: ['ambassador', 'assassin', 'duke'], first: 0 },
  // 第二夜：只有你赢下 Alan 的质疑时补摸一张
  { hands: [['assassin', 'assassin'], ['captain', 'duke'], ['assassin', 'contessa']], deck: ['ambassador'], first: LESSON_ONE.length },
] as const satisfies readonly { hands: readonly (readonly Role[])[]; deck: readonly Role[]; first: number }[];
export type TutorialLesson = 0 | 1;

export const TUTORIAL_STEPS = [...LESSON_ONE, ...LESSON_TWO] as const;

export type TutorialStepId = (typeof TUTORIAL_STEPS)[number]['id'];
