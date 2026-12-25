import {
  ASSASSINATE_COST,
  BLOCK_ROLES,
  COUP_COST,
  FORCED_COUP_COINS,
  ROLE_COPIES,
  ROLE_ORDER,
  STEAL_AMOUNT,
  type ActionType,
  type Card,
  type GameEvent,
  type PrivateState,
  type PublicPlayerView,
  type PublicState,
  type Role,
  type GameState,
  block,
  challenge,
  chooseAction,
  passBlock,
  passChallenge,
  privateState,
  publicState,
  resolveExchange,
  resolveLoss,
  revealPostGameCard,
  revealShowdownCard,
} from '@coup/engine';
import type { ClientIntent, Strength } from '@coup/shared';
import { inferHands, unseenRoles, type Evidence } from './belief.ts';

// 落到引擎上的意图；形状已由 parseClientIntent 在传输层检查过
export type GameIntent = Extract<
  ClientIntent,
  { type: 'chooseAction' | 'challenge' | 'passChallenge' | 'block' | 'passBlock' | 'revealShowdownCard' | 'revealPostGameCard' | 'resolveLoss' | 'resolveExchange' }
>;
// 电脑玩家能发的意图：赛后揭晓由 Room 按时机替获胜的电脑发，不经决策函数
export type ComputerIntent = Exclude<GameIntent, { type: 'revealPostGameCard' }>;

// 意图交给引擎里对应的函数：真人、电脑、教程剧本和赛后揭晓都走这里。对意图种类穷尽，漏一种时类型检查报错
export function applyIntent(g: GameState, playerId: string, intent: GameIntent): GameEvent[] {
  switch (intent.type) {
    case 'chooseAction':
      return chooseAction(g, playerId, intent.action, intent.targetId);
    case 'challenge':
      return challenge(g, playerId);
    case 'passChallenge':
      return passChallenge(g, playerId);
    case 'block':
      return block(g, playerId, intent.role);
    case 'passBlock':
      return passBlock(g, playerId);
    case 'revealShowdownCard':
      return revealShowdownCard(g, playerId, intent.cardId);
    case 'revealPostGameCard':
      return revealPostGameCard(g, playerId, intent.cardId);
    case 'resolveLoss':
      return resolveLoss(g, playerId, intent.cardId);
    case 'resolveExchange':
      return resolveExchange(g, playerId, intent.keepIds);
  }
}

// 性格：三项倾向各在 0 到 1 之间。每个电脑玩家每局开始时抽一次，不给任何人看
export interface Temperament {
  bluff: number; // 爱不爱诈唬
  suspicion: number; // 多疑程度
  aggression: number; // 攻击性
}


// 普通电脑的数值都是「像不像人」的手感参数：STANDARD 里的各项，以及函数里选目标的各项系数。
// 它们由自对弈检查（computer.test.ts）的区间和人工验收一起约束，调任何一个都要重跑自对弈检查。强电脑换一套数值（STRONG）
export const STANDARD = {
  // 一张牌对自己有多大用：失去影响力、对质翻牌、交换选牌时留下大的
  WORTH: { duke: 5, captain: 4, assassin: 3, contessa: 3, ambassador: 2 } as Record<Role, number>,
  // 眼前有暗杀或偷窃的威胁时，能挡住它的牌多值这么多。是倾向不是规则：别的牌更值钱时仍不留。
  // 例外是质疑冲着自己来的暗杀失败后丢牌：必留女伯爵（见 choosingLoss）
  THREAT: 1.5,
  // 冲着自己来的行动（或拦下自己行动的阻挡）有多疼：越疼越想质疑
  HARM: { foreignAid: 0.5, steal: 1, assassinate: 1.5 } as Partial<Record<ActionType, number>>,
  // 声称对自己没有切身代价时，质疑只做这么多比例：替别人出头的输赢都便宜了旁观的人
  BYSTANDER: 0.5,
  // 好感（结盟）：每点好感让冲着他来的声称多一份质疑的代价 GRATITUDE（像是冲着自己来的，只是轻些），选目标时少 ALLY 分
  GRATITUDE: 0.5,
  ALLY: 2,
  // 好感是相互的：对方对自己的好感每变 1 点（自己替他出头、自己对他发起行动），自己对他的好感跟着变这么多
  RECIPROCITY: 0.5,
  // 诈唬的意愿都要乘诈唬倾向。起一个新的诈唬：声称角色行动用 NEW_BLUFF，假装阻挡按被阻挡的行动用 FAKE_BLOCK；
  // 接着演声称过的角色用 REPEAT_BLUFF（乘完封顶为 1，即和手里真有一样）
  NEW_BLUFF: 0.5,
  FAKE_BLOCK: { foreignAid: 0.3, steal: 0.5, assassinate: 0.5 } as Partial<Record<ActionType, number>>,
  REPEAT_BLUFF: 2,
  // 故事（最近一次实际交换以来声称过的角色）加手里有的角色凑到这么多个，就不再起新的诈唬。
  // 诈唬倾向不低于 RECKLESS_BLUFF 的多放宽 1 个。故事比暗牌多是有意留下的破绽：别人能从自相矛盾里抓到它
  STORY_ROLES: 3,
  RECKLESS_BLUFF: 0.9,
  // 金币够政变（COUP_COST）但还没到规则强制政变的数目（FORCED_COUP_COINS）时，政变的概率
  COUP_EAGERNESS: 0.85,
  // 能偷、能暗杀的人都仍作数地声称过能挡它的角色、或有人仍作数地声称过公爵时外援，这个行动的权重乘这么多：他多半会挡，但可能是装的，偶尔还试
  GUARDED: 0.2,
  // 手里有公爵、还没仍作数地声称过它时，有这么大的概率藏着不挡外援，留着以后收税或设套。挡过一次就一直挡。
  // 偷窃、暗杀冲着自己来，不挡太疼，照旧必挡
  SLOWPLAY: 0.2,
  // 对方的声称自相矛盾时，质疑概率乘这么多：更想质疑，不是必然质疑。矛盾时诈唬的多半超过一半，质疑才划算，所以给得重
  CONTRADICTION: 5,
  // 对方的声称被证明为真过，质疑概率最多降到这个比例：CONTRADICTION 乘它仍大于 1，眼前的矛盾盖得过旧信用
  PROVEN_FLOOR: 0.6,
  // 两人对峙、自己只剩 1 点影响力、对手快要政变时会挣扎：暗杀和偷窃的权重最多乘到 1 + STRUGGLE；
  // 对手有声称可质疑时，质疑的代价最多加 COUP_HARM（和 HARM 同一把尺：政变挡不了，比暗杀更疼）
  STRUGGLE: 3,
  COUP_HARM: 2,
  // 反过来，两人对峙、对手只剩 1 点影响力、自己快要政变赢下来时求稳：诈唬和没有切身代价的质疑最多少做这么多比例
  RESTRAINT: 0.75,
  // 选行动的基础权重；偷窃、暗杀另按攻击性加 AGGRESSION_WEIGHT 倍的攻击性
  ACTION_WEIGHT: { income: 1, foreignAid: 3, tax: 5, steal: 2, assassinate: 3, exchange: 1.5 },
  AGGRESSION_WEIGHT: { steal: 2, assassinate: 4 },
  // 质疑概率的基调是 DOUBT_BASE + DOUBT_SLOPE × 多疑程度，乘上证据之后封顶 DOUBT_CAP
  DOUBT_BASE: 0.02,
  DOUBT_SLOPE: 0.065,
  DOUBT_CAP: 0.9,
  // 牌堆记忆：知道在牌堆里的牌（自己交换时放回的、对质证明为真洗回的），按还在里面的概率折算成张数时乘这么多。
  // 0 即不记：普通电脑不记，免得自对弈区间变了样
  DECK_MEMORY: 0,
  // 选目标的打分：每张暗牌、每枚金币、金币够政变、手里多半拿着值钱的角色（只有推测手牌的电脑看得到）、
  // 他用政变和暗杀打掉过的每点影响力、随机，各加多少分
  TARGET: { cards: 3, coins: 0.5, armed: 0, roles: 0, kills: 0, noise: 3 },
  // 推测手牌（belief.ts）：没有某角色却声称它的可能，相对有它时。0 即不推测，普通和进阶电脑照旧看仍作数的声称
  BLUFF_PRIOR: 0,
  // 以下几项只在推测手牌时用。对方多半在诈唬的把握超过 DOUBT_BAR 才想质疑，门槛两边各留 DOUBT_WIDTH 宽的一段随机，别人摸不准；
  // 声称冲着自己来时门槛降到 1 / (1 / DOUBT_BAR + 代价)：质疑赢了能免掉这份代价（HARM）。这次暗杀成了自己就出局时改用 DYING_BAR，
  // 不质疑就装女伯爵；BLOCK_FEAR：选目标时，他多半挡得住就少这么多分
  DOUBT_BAR: 0,
  DOUBT_WIDTH: 0,
  DYING_BAR: 0,
  BLOCK_FEAR: 0,
  // 每局开始时三项倾向各从这个区间里均匀抽
  TEMPERAMENT: { bluff: [0, 1], suspicion: [0, 1], aggression: [0, 1] } as Record<keyof Temperament, readonly [number, number]>,
};
export type Tuning = typeof STANDARD;

// 强电脑（ADR 0014）：同一套规则，参数是 tune-computer.mts 自对弈调参的输出，只求赢、不求像人，不要凭手感改，要改就重跑调参器。
// 调出来的倾向：几乎不起新的诈唬（NEW_BLUFF），但照旧假装阻挡、接着演声称过的角色；没有切身代价时几乎不替别人质疑（BYSTANDER），
// 没有依据的质疑也压得很低（DOUBT_*），要靠矛盾、被抓过、牌堆记忆这些证据才质疑；性格的诈唬倾向收窄到很小的区间。
// 牌堆记忆的权重（DECK_MEMORY）调参前后都在 1 左右：对普通电脑测不出它让胜率变化，留着是因为它是真人在这个座位上也能用的信息
export const STRONG: Tuning = {
  WORTH: { duke: 4.79, captain: 1.11, assassin: 5.98, contessa: 4.25, ambassador: 2.86 },
  THREAT: 2.33,
  HARM: { foreignAid: 0.23, steal: 0.065, assassinate: 3.86 },
  BYSTANDER: 0.021,
  GRATITUDE: 0.31,
  ALLY: 1.47,
  RECIPROCITY: 0.55,
  NEW_BLUFF: 0.001,
  FAKE_BLOCK: { foreignAid: 0.2, steal: 0.42, assassinate: 0.41 },
  REPEAT_BLUFF: 1.67,
  STORY_ROLES: 3,
  RECKLESS_BLUFF: 0.9,
  COUP_EAGERNESS: 0.93,
  GUARDED: 0.001,
  SLOWPLAY: 0.83,
  CONTRADICTION: 5.4,
  PROVEN_FLOOR: 0.29,
  STRUGGLE: 3.52,
  COUP_HARM: 1.45,
  RESTRAINT: 0.95,
  ACTION_WEIGHT: { income: 0.29, foreignAid: 2.51, tax: 6.1, steal: 4.02, assassinate: 6.12, exchange: 5.19 },
  AGGRESSION_WEIGHT: { steal: 3.99, assassinate: 1.38 },
  DOUBT_BASE: 0.009,
  DOUBT_SLOPE: 0.014,
  DOUBT_CAP: 0.52,
  DECK_MEMORY: 1.0,
  TARGET: STANDARD.TARGET,
  BLUFF_PRIOR: 0,
  DOUBT_BAR: 0,
  DOUBT_WIDTH: 0,
  DYING_BAR: 0,
  BLOCK_FEAR: 0,
  TEMPERAMENT: { bluff: [0.24, 0.33], suspicion: [0.43, 0.9], aggression: [0.48, 0.55] },
};

// 推理电脑（ADR 0023）：推测手牌，参数是 TARGET=deductive 自对弈调参的输出，同样不要凭手感改。
// 调参先保做派、再求胜率：诈唬和质疑的总量要落在普通电脑那样的区间里，免得被人读出规律。
// 只求胜率调出来的是几乎不诈唬、不质疑，两回合就把手牌说了出来
export const DEDUCTIVE: Tuning = {
  WORTH: { duke: 0.385, captain: 0.489, assassin: 6.44, contessa: 6.83, ambassador: 4.75 },
  THREAT: 1.39,
  HARM: { foreignAid: 1.13, steal: 0.542, assassinate: 3.13 },
  BYSTANDER: 0.137,
  GRATITUDE: 0.283,
  ALLY: 2.03,
  RECIPROCITY: 0.582,
  NEW_BLUFF: 0.573,
  FAKE_BLOCK: { foreignAid: 0.495, steal: 0.872, assassinate: 0.652 },
  REPEAT_BLUFF: 3.35,
  STORY_ROLES: 2,
  RECKLESS_BLUFF: 0.9,
  COUP_EAGERNESS: 0.969,
  GUARDED: 0.001,
  SLOWPLAY: 0.861,
  CONTRADICTION: 5.4,
  PROVEN_FLOOR: 0.29,
  STRUGGLE: 5.35,
  COUP_HARM: 1.2,
  RESTRAINT: 0.95,
  ACTION_WEIGHT: { income: 3.2, foreignAid: 2.8, tax: 4.8, steal: 0.993, assassinate: 3.23, exchange: 5.9 },
  AGGRESSION_WEIGHT: { steal: 7.03, assassinate: 0.112 },
  DOUBT_BASE: 0.009,
  DOUBT_SLOPE: 0.014,
  DOUBT_CAP: 0.946,
  DECK_MEMORY: 0.953,
  TARGET: { cards: 5.39, coins: 0.544, armed: 2.76, roles: 0.15, kills: 1.71, noise: 2.87 },
  BLUFF_PRIOR: 0.204,
  DOUBT_BAR: 0.921,
  DOUBT_WIDTH: 0.071,
  DYING_BAR: 0.394,
  BLOCK_FEAR: 9.1,
  TEMPERAMENT: { bluff: [0.582, 0.731], suspicion: [0.653, 0.866], aggression: [0.156, 0.8] },
};

export const TUNINGS: Record<Strength, Tuning> = { standard: STANDARD, strong: STRONG, deductive: DEDUCTIVE };

const within = ([low, high]: readonly [number, number], random: () => number) => low + random() * (high - low);
export const drawTemperament = (random: () => number, { TEMPERAMENT: t }: Tuning = STANDARD): Temperament => ({
  bluff: within(t.bluff, random),
  suspicion: within(t.suspicion, random),
  aggression: within(t.aggression, random),
});

function pickAction(weights: readonly (readonly [ActionType, number])[], random: () => number): ActionType {
  let roll = random() * weights.reduce((sum, [, weight]) => sum + weight, 0);
  for (const [action, weight] of weights) {
    roll -= weight;
    if (roll < 0) return action;
  }
  return weights[0][0];
}

// 局内记忆：只从本局的公开事件里得来，换一局事件清空，记忆也就没了
interface Memory {
  standing: Map<string, Set<Role>>; // 各玩家声称过、现在还作数的角色：被对质检验过、亮出来了或交换过牌就不再作数
  story: Set<Role>; // 自己的故事：最近一次实际交换以来声称过的全部角色，作数不作数都算
  caught: Map<string, number>; // 被抓到诈唬的次数
  proven: Map<string, number>; // 声称被对质证明为真的次数
  // 看起来没有的角色，换过牌（交换、对质证明后补牌）就不再算。一种是当众没挡的：外援、偷窃、暗杀照常生效了，有资格阻挡的人
  // 就像是没有能挡它的牌；有牌也可能不挡（电脑偶尔藏着公爵不挡外援，SLOWPLAY），所以只是像。记在自己身上无妨：只在手里没有时才看它。
  // 另一种是自己丢掉的：失去哪张牌是自己选的，丢了它、留下另一张，剩下的多半不是它。
  // ponytail: 手里两张同角色、丢一张的也算进来，只是更想质疑，不是必然质疑；超时代选的随机一张也当作自己选的
  lacking: Map<string, Set<Role>>;
  attacker?: string; // 最近打过自己的玩家
  // 好感：替自己出过头（质疑过冲着自己来的声称，成败都算）一次加 1，对自己发起行动（以自己为目标）一次减 1，最低到 0。
  // 反过来自己替他出头、对他发起行动，各按 RECIPROCITY 加减
  favor: Map<string, number>;
  // 牌堆里有某角色的把握：每条是一张知道放进了牌堆的牌和它还在里面的概率。自己交换时放回的牌在有人从牌堆摸牌之前一定在（p = 1）；
  // 对质证明为真的牌是公开洗回牌堆、紧接着补摸一张，一开始就不确定。之后每次有人摸牌都按摸走它的概率打折。
  // ponytail: 摸走的牌去了谁手里不追；自己交换时摸到的就是记着的那张，也只按概率打折
  deck: { role: Role; p: number }[];
  evidence: Evidence[]; // 推测手牌用的证据，按发生的先后
  hits: Map<string, number>; // 各玩家用政变和暗杀打掉过别人多少点影响力
}

// 电脑玩家自己交换时放回牌堆的角色。at：本局事件里自己那次 exchangeDrew 的下标。只有这个座位看得到，由 moveForSeat 记下
export interface Returned {
  at: number;
  roles: Role[];
}

// ponytail: 每次决定都把本局的事件（Room.gameEvents，一局内只增不减）从头数一遍。一局几百条事件、一次决定几微秒；
// 事件多到要紧时改成随事件增量更新
export function recall(events: readonly GameEvent[], me: string, ids: readonly string[], RECIPROCITY: number, returned: readonly Returned[]): Memory {
  const memory: Memory = { standing: new Map(), story: new Set(), caught: new Map(), proven: new Map(), lacking: new Map(), favor: new Map(), deck: [], evidence: [], hits: new Map() };
  // 牌堆张数整局不变：每人的暗牌加明牌总是 2 张（交换选牌的片刻除外）
  const deckSize = ROLE_ORDER.length * ROLE_COPIES - 2 * ids.length;
  const drawn = (survive: number) => memory.deck.forEach((card) => (card.p *= survive));
  const befriend = (id: string, by: number) => memory.favor.set(id, Math.max(0, (memory.favor.get(id) ?? 0) + by));
  let underChallenge: Role | undefined; // 最近一次声称的角色：对质检验的就是它
  // 最近一次声称冲着谁来：行动的目标，阻挡则是被拦下的行动者
  let actor: string | undefined;
  let aimedAt: string | undefined;
  let victim: string | undefined; // 最近一次行动的目标
  // 两人对峙、行动者只剩 1 张暗牌、对手已够政变：暗杀和偷窃是走投无路（见 rescue），谁都会这么声称
  const coins = new Map<string, number>();
  const lost = new Map<string, number>();
  const cornered = (id: string) => {
    const alive = ids.filter((p) => (lost.get(p) ?? 0) < 2);
    return alive.length === 2 && lost.get(id) === 1 && alive.some((p) => p !== id && (coins.get(p) ?? 0) >= COUP_COST);
  };
  const note = (id: string, role: Role, block?: ActionType, forced = false) => {
    underChallenge = role;
    memory.evidence.push({ id, kind: 'claim', role, repeat: memory.standing.get(id)?.has(role) ?? false, block, forced });
    if (id === me) memory.story.add(role);
    memory.standing.set(id, (memory.standing.get(id) ?? new Set()).add(role));
  };
  // 本回合的行动：它生效了而没人阻挡，有资格阻挡的人都算没挡。事件里没有「放弃阻挡」，只能从效果认出来
  let turn: { action: ActionType; actorId: string; targetId?: string } | undefined;
  let owing: string | undefined; // 对质输了、接下来那次失去影响力是在付这笔账的人：那次不是暗杀生效
  const lack = (id: string, role: Role) => {
    memory.lacking.set(id, (memory.lacking.get(id) ?? new Set()).add(role));
    memory.standing.get(id)?.delete(role); // 声称过也不再作数
  };
  const wave = () => {
    const { action, actorId, targetId } = turn!;
    turn = undefined;
    for (const id of action === 'foreignAid' ? ids.filter((id) => id !== actorId) : [targetId!]) {
      for (const r of BLOCK_ROLES[action]) lack(id, r);
      memory.evidence.push({ id, kind: 'noBlock', roles: BLOCK_ROLES[action], action });
    }
  };
  events.forEach((e, at) => {
    if (e.type === 'actionChosen') {
      turn = BLOCK_ROLES[e.action].length ? { action: e.action, actorId: e.actorId, targetId: e.targetId } : undefined;
      if (e.claimedRole) note(e.actorId, e.claimedRole, undefined, e.targetId !== undefined && cornered(e.actorId));
      else if (e.action !== 'coup') memory.evidence.push({ id: e.actorId, kind: 'plain' });
      if (e.targetId === me) {
        memory.attacker = e.actorId;
        befriend(e.actorId, -1);
      }
      if (e.actorId === me && e.targetId) befriend(e.targetId, -RECIPROCITY);
      actor = e.actorId;
      aimedAt = victim = e.targetId;
    } else if (e.type === 'blocked') {
      note(e.blockerId, e.role, turn?.action);
      turn = undefined;
      aimedAt = actor;
    } else if (e.type === 'challenged') {
      if (aimedAt === me && e.challengerId !== me) befriend(e.challengerId, 1);
      if (e.challengerId === me && aimedAt && aimedAt !== me) befriend(aimedAt, RECIPROCITY);
    } else if (e.type === 'coinsChanged') {
      coins.set(e.playerId, e.coins);
      // 外援、偷窃的行动者金币变了就是生效了（偷窃先记目标、再记行动者）。暗杀的金币在宣布时付、被抓时退，不算
      if (turn && turn.action !== 'assassinate' && e.playerId === turn.actorId) wave();
    } else if (e.type === 'challengeResolved') {
      // 证明为真则那张牌已换走，被抓则本来就没有：这个声称都不再作数
      if (underChallenge) memory.standing.get(e.claimantId)?.delete(underChallenge);
      if (underChallenge) memory.evidence.push({ id: e.claimantId, kind: e.truth ? 'proven' : 'absent', role: underChallenge });
      const count = e.truth ? memory.proven : memory.caught;
      count.set(e.claimantId, (count.get(e.claimantId) ?? 0) + 1);
      if (e.truth) {
        memory.lacking.delete(e.claimantId); // 补了一张新牌
        // 翻开的牌洗回牌堆（多出 1 张），再摸走 1 张
        drawn(deckSize / (deckSize + 1));
        memory.deck.push({ role: e.role, p: deckSize / (deckSize + 1) });
      }
      owing = e.loserId;
    } else if (e.type === 'influenceLost') {
      lack(e.playerId, e.role);
      lost.set(e.playerId, (lost.get(e.playerId) ?? 0) + 1);
      memory.evidence.push({ id: e.playerId, kind: 'lost', role: e.role });
      if (owing === e.playerId) owing = undefined;
      else {
        // 不是在付对质的账：是政变或暗杀打掉的，记在行动者头上
        if (actor && e.playerId === victim) memory.hits.set(actor, (memory.hits.get(actor) ?? 0) + 1);
        if (turn?.action === 'assassinate' && e.playerId === turn.targetId) wave();
      }
    } else if (e.type === 'exchangeDrew') {
      memory.standing.delete(e.playerId); // 交换之后手里是什么牌没人知道
      memory.lacking.delete(e.playerId);
      memory.evidence.push({ id: e.playerId, kind: 'exchanged' });
      if (e.playerId === me) memory.story.clear(); // 自己换了牌可以改口：故事从头讲。只宣布、被抓到没换成的没有这个事件
      drawn((deckSize - e.count) / deckSize);
      for (const r of returned) if (r.at === at) memory.deck.push(...r.roles.map((role) => ({ role, p: 1 })));
    }
  });
  return memory;
}

// 矛盾（CONTEXT.md）：仍作数的声称角色（含眼前这个）比暗牌多，或声称的是换牌以来看起来没有的角色（当众没挡过、自己丢掉的）。
// 电脑的质疑和表态（speech.ts）用同一个判断
export const contradicts = (memory: Memory, claimant: PublicPlayerView, role: Role) =>
  (memory.standing.get(claimant.id)?.size ?? 0) > claimant.handCount || (memory.lacking.get(claimant.id)?.has(role) ?? false);

// 电脑玩家的决策：只看真人在这个座位上能看到的东西（ADR 0013）：公开状态、自己的暗牌、本局的公开事件。此刻无需它决定时返回 null
export function decideComputerIntent(
  state: PublicState,
  own: PrivateState,
  events: readonly GameEvent[],
  temperament: Temperament,
  random: () => number,
  tuning: Tuning = STANDARD,
  returned: readonly Returned[] = [],
): ComputerIntent | null {
  const { WORTH, THREAT, HARM, BYSTANDER, GRATITUDE, ALLY, NEW_BLUFF, FAKE_BLOCK, REPEAT_BLUFF, STORY_ROLES, RECKLESS_BLUFF, COUP_EAGERNESS, GUARDED, SLOWPLAY, CONTRADICTION, PROVEN_FLOOR, STRUGGLE, COUP_HARM, RESTRAINT, ACTION_WEIGHT, AGGRESSION_WEIGHT, DOUBT_BASE, DOUBT_SLOPE, DOUBT_CAP, DECK_MEMORY, TARGET, BLUFF_PRIOR, DOUBT_BAR, DOUBT_WIDTH, DYING_BAR, BLOCK_FEAR } = tuning;
  const me = own.playerId;
  const self = state.players.find((p) => p.id === me);
  if (!self?.alive) return null;
  const { pending } = state;
  const { hand } = own;
  const held = new Set(hand.map((c) => c.role));
  const rivals = state.players.filter((p) => p.alive && p.id !== me);
  const memory = recall(events, me, state.players.map((p) => p.id), tuning.RECIPROCITY, returned);
  const stillClaims = (id: string, role: Role) => memory.standing.get(id)?.has(role) ?? false;
  const lacks = (id: string, role: Role) => memory.lacking.get(id)?.has(role) ?? false;
  const storyCap = temperament.bluff >= RECKLESS_BLUFF ? STORY_ROLES + 1 : STORY_ROLES;
  const lastCard = self.handCount === 1;
  // striker 政变 victim 结束这局的把握（0 到 1）：只剩两人对峙、victim 只剩 1 点影响力时才算。striker 金币够政变，
  // 轮到他多半就政变；他金币领先也算半份：他会先攒够
  const [foe] = rivals;
  const finishing = (striker: PublicPlayerView, victim: PublicPlayerView) =>
    rivals.length === 1 && victim.handCount === 1 ? (striker.coins >= COUP_COST ? 1 : striker.coins > victim.coins ? 0.5 : 0) : 0;
  const coupRisk = finishing(foe, self); // 挨政变出局的风险
  const calm = 1 - RESTRAINT * finishing(self, foe); // 快要政变赢了：别节外生枝
  const caution = lastCard ? 0.5 + coupRisk / 2 : 1; // 只剩 1 点影响力时，冒险的事少做一半；横竖要挨政变出局就没什么可小心的
  const dying = pending?.action === 'assassinate' && pending.targetId === me && lastCard; // 这次暗杀成了自己就出局
  const nothingToSteal = pending?.action === 'steal' && pending.targetId === me && self.coins === 0;

  // 自己看得见的某角色张数：自己的暗牌加全场明牌。allSeen：凑齐了，别人不可能有它
  const seen = (role: Role) => hand.filter((c) => c.role === role).length + state.players.reduce((n, p) => n + p.revealed.filter((r) => r === role).length, 0);
  const allSeen = (role: Role) => seen(role) >= ROLE_COPIES;
  // 质疑时还算上牌堆记忆：known 按还在牌堆里的概率折算，surelyAllKnown 只算一定在牌堆里的。
  // 诈唬照旧只看 seen：牌堆里有什么别人不知道，挡不住别人的怀疑
  const inDeck = (role: Role) => memory.deck.filter((c) => c.role === role);
  const known = (role: Role) => seen(role) + DECK_MEMORY * inDeck(role).reduce((n, c) => n + c.p, 0);
  const surelyAllKnown = (role: Role) => DECK_MEMORY > 0 && seen(role) + inDeck(role).filter((c) => c.p === 1).length >= ROLE_COPIES;

  // 推测手牌：某人拿着某角色的概率，用到才算。被抓过诈唬的人声称更不可信，被证明过的更可信。不推测的电脑为 undefined
  const bluffRate = (id: string) => (BLUFF_PRIOR * (1 + 2 * (memory.caught.get(id) ?? 0))) / (1 + 0.5 * (memory.proven.get(id) ?? 0));
  let inferred: ReturnType<typeof inferHands> | undefined;
  const holds = BLUFF_PRIOR ? (id: string, role: Role) => (inferred ??= inferHands(memory.evidence, rivals, unseenRoles(known), bluffRate))(id, role) : undefined;
  // 某人挡得住这个行动的概率；超过门槛多少换成 0 到 1 的意愿，在门槛附近留一段随机，别人摸不准
  const canBlock = (id: string, action: ActionType) => 1 - BLOCK_ROLES[action].reduce((p, r) => p * (1 - holds!(id, r)), 1);
  const beyond = (p: number, bar: number) => 1 / (1 + Math.exp((bar - p) / DOUBT_WIDTH));

  // 两人对峙的残局，轮到自己时对手有 foeCoins、自己有 myCoins 金币：能把对手打出局或拦住他下回合政变的行动。
  // 他只剩 1 点影响力时政变、暗杀能先打倒他；偷完他就不够政变也拦得住，政变、暗杀他 2 点影响力中的 1 点拦不住。
  // 3 张都亮在桌上、手里又没有的角色不拿来声称：谁都会质疑
  const rescue = (foeCoins: number, myCoins: number): ActionType | undefined => {
    const claimable = (role: Role) => held.has(role) || !allSeen(role);
    if (foe.handCount === 1 && myCoins >= COUP_COST) return 'coup';
    if (foe.handCount === 1 && myCoins >= ASSASSINATE_COST && claimable('assassin')) return 'assassinate';
    if (foeCoins < COUP_COST + STEAL_AMOUNT && claimable('captain')) return 'steal';
    return undefined;
  };
  // 轮到自己时的结局：对手只剩 1 点影响力而自己够政变是必赢（政变挡不了）；
  // 自己只剩 1 点影响力、对手够政变而自己拦不住是必输。只看两人对峙，其余为 undefined
  const outlook = (foeCoins: number, myCoins: number) => {
    if (rivals.length !== 1) return undefined;
    if (foe.handCount === 1 && myCoins >= COUP_COST) return 'won';
    return lastCard && foeCoins >= COUP_COST && !rescue(foeCoins, myCoins) ? 'lost' : undefined;
  };
  // 对手眼前这个行动（及它的声称、阻挡）放过不管、轮到自己时的结局。自己能照实阻挡冲着自己来的偷窃，就当它偷不走
  const afterPass = () => {
    if (rivals.length !== 1) return undefined;
    const { action, targetId } = pending!;
    const taken = action === 'steal' && targetId === me && !BLOCK_ROLES.steal.some((r) => held.has(r)) ? Math.min(STEAL_AMOUNT, self.coins) : 0;
    const gain = action === 'tax' ? 3 : action === 'foreignAid' ? 2 : taken;
    return outlook(foe.coins + gain, self.coins - taken);
  };
  // 把「这件事总共有 p 的概率被某人做」折算成自己这一份：有资格的人越多，每人越少出手
  const perSeat = (p: number) => 1 - (1 - p) ** (1 / rivals.length);
  // 眼前的威胁，能挡住它的牌更值得留。一种是对手仍作数的声称：声称刺客且金币够暗杀，或声称队长而自己有金币可偷。
  // 另一种是冲着自己来、还没结算的行动（incoming）：自己质疑它失败、正为此失去影响力，接下来就是它的阻挡窗口。
  // 这个声称刚被证明、已不作数，暗杀的金币也已付过，只能从「上一条事件是自己质疑失败」认出它。
  // ponytail: 旁人恰在这时弃权会插进事件，就认不出来，退回只看声称；行动者弃权则行动作废，本来就不算威胁
  const last = events.at(-1);
  const incoming = last?.type === 'challengeResolved' && last.truth && last.loserId === me && pending?.targetId === me ? pending.action : undefined;
  const assassinationThreat = incoming === 'assassinate' || rivals.some((p) => stillClaims(p.id, 'assassin') && p.coins >= ASSASSINATE_COST);
  const stealThreat = self.coins > 0 && (incoming === 'steal' || rivals.some((p) => stillClaims(p.id, 'captain')));
  const worth = (role: Role) =>
    WORTH[role] +
    (role === 'assassin' ? temperament.aggression : 0) +
    (memory.story.has(role) ? 1.5 : 0) +
    ((assassinationThreat && BLOCK_ROLES.assassinate.includes(role)) || (stealThreat && BLOCK_ROLES.steal.includes(role)) ? THREAT : 0);
  const leastUseful = () => hand.reduce((a, b) => (worth(b.role) < worth(a.role) ? b : a));

  // 领先者优先（影响力多、金币多），最近打过自己的加分，有好感的减分，再带一点随机
  const pickTarget = (candidates: PublicPlayerView[], action?: ActionType) => {
    const score = (p: PublicPlayerView) =>
      p.handCount * TARGET.cards +
      p.coins * TARGET.coins +
      (p.coins >= COUP_COST ? TARGET.armed : 0) +
      (holds ? TARGET.roles * ROLE_ORDER.reduce((sum, r) => sum + (holds(p.id, r) * WORTH[r]) / 5, 0) : 0) -
      (holds && action ? BLOCK_FEAR * canBlock(p.id, action) : 0) +
      TARGET.kills * (memory.hits.get(p.id) ?? 0) +
      (p.id === memory.attacker ? 1 + 2 * temperament.aggression : 0) -
      ALLY * (memory.favor.get(p.id) ?? 0) +
      random() * TARGET.noise;
    return candidates.map((p) => [p.id, score(p)] as const).reduce((a, b) => (b[1] > a[1] ? b : a))[0];
  };

  // 手里没有某角色时声称它的意愿（0 到 1），全看诈唬倾向。声称过、还作数的角色接着演，意愿高得多；
  // 其余的要起一个新的诈唬（意愿再乘 fresh），而且只在故事里的加手里有的还不满 storyCap 个角色时才起
  // 看起来没有的角色（当众没挡过、自己丢掉的）不装：谁都看得出是假的
  const bluffWillingness = (role: Role, fresh: number) => {
    if (lacks(me, role)) return 0;
    if (stillClaims(me, role)) return Math.min(1, REPEAT_BLUFF * temperament.bluff) * calm;
    return new Set([...memory.story, ...held]).size < storyCap ? fresh * temperament.bluff * caution * calm : 0;
  };

  // 声称某角色来行动的权重：手里有就照实声称，但故事里已有 storyCap 个角色后不再添新的，哪怕是真的：
  // 别人看不见暗牌，只看见它什么都声称。手里没有时看诈唬的意愿，3 张都亮在桌上的角色不碰
  const claimWeight = (role: Role) => {
    if (held.has(role)) return memory.story.has(role) || memory.story.size < storyCap ? 1 : 0;
    return allSeen(role) ? 0 : bluffWillingness(role, NEW_BLUFF);
  };

  const chooseAction = (): ComputerIntent => {
    // 走投无路（两人对峙、自己只剩 1 点影响力、对手已够政变）：只有 rescue 不是必输，诈唬的顾虑（故事上限、看起来没有的角色）都不管了。
    // 满 FORCED_COUP_COINS 时规则只许政变
    const way = coupRisk === 1 && self.coins < FORCED_COUP_COINS ? rescue(foe.coins, self.coins) : undefined;
    if (way) return { type: 'chooseAction', action: way, targetId: foe.id };
    // 够政变就多半政变，偶尔先做别的；政变就能赢、或到了 FORCED_COUP_COINS（规则只许政变）时必政变
    if (self.coins >= FORCED_COUP_COINS || (self.coins >= COUP_COST && (calm < 1 || random() < COUP_EAGERNESS))) {
      return { type: 'chooseAction', action: 'coup', targetId: pickTarget(rivals) };
    }
    const victims = rivals.filter((p) => p.coins > 0);
    const dukeAbout = rivals.some((p) => stillClaims(p.id, 'duke'));
    // 挨政变出局的风险越大越想先下手。暗杀去掉他一点影响力；偷窃只在偷完他就不够政变时才拦得住
    const struggle = 1 + STRUGGLE * coupRisk;
    const stealStalls = foe.coins < COUP_COST + STEAL_AMOUNT;
    // 仍作数地声称过能挡它的角色的人多半会挡：有别人可打就不打他，只剩这样的人可打时少做（GUARDED）
    // 推测手牌的电脑先挑好目标，再按他挡不住的把握定权重。把握取平方：多半会被挡下的行动白费一个回合，不如收入
    const aim = (action: ActionType, candidates: PublicPlayerView[]) => {
      if (holds && candidates.length) {
        const id = pickTarget(candidates, action);
        return { targets: candidates.filter((p) => p.id === id), weight: (1 - canBlock(id, action)) ** 2 };
      }
      const open = candidates.filter((p) => !BLOCK_ROLES[action].some((r) => stillClaims(p.id, r)));
      return open.length ? { targets: open, weight: 1 } : { targets: candidates, weight: GUARDED };
    };
    const stealAim = aim('steal', victims);
    const assassinateAim = aim('assassinate', rivals);
    const action = pickAction(
      [
        ['income', ACTION_WEIGHT.income],
        ['foreignAid', ACTION_WEIGHT.foreignAid * (holds ? rivals.reduce((p, q) => p * (1 - holds(q.id, 'duke')), 1) : dukeAbout ? GUARDED : 1)],
        ['tax', ACTION_WEIGHT.tax * claimWeight('duke')],
        ['steal', victims.length ? (ACTION_WEIGHT.steal + AGGRESSION_WEIGHT.steal * temperament.aggression) * claimWeight('captain') * (stealStalls ? struggle : 1) * stealAim.weight : 0],
        ['assassinate', self.coins >= ASSASSINATE_COST ? (ACTION_WEIGHT.assassinate + AGGRESSION_WEIGHT.assassinate * temperament.aggression) * claimWeight('assassin') * struggle * assassinateAim.weight : 0],
        ['exchange', ACTION_WEIGHT.exchange * claimWeight('ambassador')],
      ],
      random,
    );
    if (action === 'steal') return { type: 'chooseAction', action, targetId: pickTarget(stealAim.targets) };
    if (action === 'assassinate') return { type: 'chooseAction', action, targetId: pickTarget(assassinateAim.targets) };
    return { type: 'chooseAction', action };
  };

  // 质疑的概率：看证据和代价
  const challengeChance = (claimantId: string, role: Role, onAction: boolean) => {
    if (allSeen(role) || surelyAllKnown(role)) return 1;
    // 放过就必输时质疑没有损失；放过就必赢时质疑只会节外生枝（这次暗杀成了自己就出局的不算必赢）。
    // 拦下自己行动的阻挡成立，回合就结束了、轮到对手：他够政变而自己只剩 1 点影响力就必输
    const outcome = onAction ? afterPass() : coupRisk === 1 ? 'lost' : undefined;
    if (outcome === 'lost') return 1;
    if (outcome === 'won' && !dying) return 0;
    const { action } = pending!;
    // 自相矛盾：对方仍作数的声称角色（含眼前这个）比暗牌多，或声称的是换牌以来看起来没有的角色（当众没挡过、自己丢掉的），没有换牌能解释。
    // 同一角色声称几次只算一个，声称一致也不算证明
    const claimant = state.players.find((p) => p.id === claimantId)!;
    // 被证明为真的信用：每次把质疑概率打七五折，最低到 PROVEN_FLOOR。证明用的那张牌已洗回牌堆，说明不了对方现在拿着什么
    const credit = Math.max(PROVEN_FLOOR, 0.75 ** (memory.proven.get(claimantId) ?? 0));
    // 多疑程度定基调；看得见的同角色牌越多、对方本局被抓过、声称自相矛盾越可疑，被证明过略可信。
    // 基调定得低，给证据的加成留出余量：没有依据时很少质疑，加成叠上来之后质疑的总量才落在自对弈检查的区间里。
    // 没有依据的质疑多半落空（声称里诈唬的不到三成），对质又是一换一、让旁观者得利：基调再高，从不质疑的人就占了便宜
    const bluffing = holds && 1 - holds(claimantId, role);
    const p = Math.min(
      DOUBT_CAP,
      bluffing !== undefined ? beyond(bluffing, DOUBT_BAR) : (DOUBT_BASE + DOUBT_SLOPE * temperament.suspicion) * (1 + known(role)) * (1 + (memory.caught.get(claimantId) ?? 0)) * (contradicts(memory, claimant, role) ? CONTRADICTION : 1) * credit,
    );
    if (dying && !held.has('contessa')) {
      // 放弃等于认输：不质疑就留到阻挡窗口假装女伯爵。多疑的倾向质疑，爱诈唬的倾向假装；女伯爵 3 张都亮了就没人会信，只能质疑
      if (allSeen('contessa')) return 1;
      if (bluffing !== undefined) return beyond(bluffing, DYING_BAR);
      const base = 0.5 + (temperament.suspicion - temperament.bluff) / 2;
      return base + (1 - base) * p;
    }
    // 冲着自己来才有额外的代价；能照实阻挡、或对方偷不走什么，就不必为此冒险。
    // 有挨政变出局的风险时，声称的人就是要政变自己的那个，抓到他诈唬能先去掉他一点影响力：这份风险也算代价。
    // 冲着有好感的人来，每点好感也算一份代价（GRATITUDE）。
    // 快要政变赢了时只为代价质疑，没有代价的那份少做；完全没有代价时那份也少做（BYSTANDER）
    const aimedAt = onAction ? pending!.targetId : pending!.actorId;
    const aimedAtMe = aimedAt === me;
    const blockable = onAction && BLOCK_ROLES[action].some((r) => held.has(r));
    const stake =
      (aimedAtMe && !blockable && !nothingToSteal ? (HARM[action] ?? 0) : 0) +
      GRATITUDE * (aimedAt ? (memory.favor.get(aimedAt) ?? 0) : 0) +
      COUP_HARM * coupRisk;
    // 推理电脑：有代价时不等别人出头，代价越大门槛越低。自己的行动被挡下时不只看门槛，至少照「他在装」的把握质疑：
    // 头一回声称能挡的人也有两三成被质疑。这一条是做派，不交给调参：只求胜率的话几乎不质疑阻挡，谁都可以放心装
    if (bluffing !== undefined && stake) return Math.min(DOUBT_CAP, Math.max(beyond(bluffing, 1 / (1 / DOUBT_BAR + stake)), aimedAtMe && !onAction ? bluffing : 0)) * caution;
    return (perSeat(p) * calm * (stake ? 1 : BYSTANDER) + p * stake) * caution;
  };

  // 手里没有能阻挡的角色时，假装有 role 来阻挡的概率。desperate：不阻挡就出局或必输；won：不阻挡就必赢
  const fakeBlockChance = (role: Role, desperate: boolean, won: boolean) => {
    if (desperate) return 1;
    if (won) return 0;
    if (nothingToSteal) return 0;
    const fresh = FAKE_BLOCK[pending!.action] ?? 0;
    return bluffWillingness(role, pending!.action === 'foreignAid' ? perSeat(fresh) : fresh);
  };

  switch (state.phase) {
    case 'choosingAction':
      return state.currentPlayerId === me ? chooseAction() : null;
    case 'awaitingChallenge': {
      const onAction = state.challengeSubject === 'action';
      const claimantId = onAction ? pending!.actorId : pending!.blockById!;
      if (claimantId === me || state.passed.includes(me)) return null;
      const role = onAction ? pending!.claimedRole! : pending!.blockRole!;
      return { type: random() < challengeChance(claimantId, role, onAction) ? 'challenge' : 'passChallenge' };
    }
    case 'awaitingBlock': {
      const eligible = pending!.action === 'foreignAid' ? pending!.actorId !== me : pending!.targetId === me;
      if (!eligible || state.passed.includes(me)) return null;
      const roles = BLOCK_ROLES[pending!.action];
      const real = roles.find((r) => held.has(r));
      // 这次暗杀成了自己就出局时，放过之后的回合也轮不到自己，结局不按 afterPass 算
      const outcome = dying ? undefined : afterPass();
      const desperate = dying || outcome === 'lost';
      if (real) {
        // 放过就必输时不藏牌
        const slowplay = pending!.action === 'foreignAid' && !stillClaims(me, real) && !desperate && random() < SLOWPLAY;
        return slowplay ? { type: 'passBlock' } : { type: 'block', role: real };
      }
      // 3 张都亮在桌上的角色没人会信，看起来没有的角色也不装（还有别的可装就装别的）；除非不阻挡就出局或必输
      const fakes = desperate ? roles : roles.filter((r) => !allSeen(r) && !lacks(me, r));
      if (fakes.length === 0) return { type: 'passBlock' };
      const fake = fakes.find((r) => stillClaims(me, r)) ?? fakes[Math.floor(random() * fakes.length)];
      return random() < fakeBlockChance(fake, desperate, outcome === 'won') ? { type: 'block', role: fake } : { type: 'passBlock' };
    }
    case 'showdown': {
      if (state.showdown!.claimantId !== me) return null;
      const card = hand.find((c) => c.role === state.showdown!.role) ?? leastUseful();
      return { type: 'revealShowdownCard', cardId: card.id };
    }
    case 'choosingLoss': {
      if (state.lossPlayerId !== me) return null;
      // 质疑冲着自己来的暗杀失败、接下来还要挡它：留下女伯爵就能照实挡住，丢了它只能装、还是刚当众丢掉的角色
      const spare = incoming === 'assassinate' && held.has('contessa') ? hand.find((c) => c.role !== 'contessa') : undefined;
      return { type: 'resolveLoss', cardId: (spare ?? leastUseful()).id };
    }
    case 'choosingExchange': {
      if (pending!.actorId !== me) return null;
      const pool = hand.slice();
      const keep: Card[] = [];
      while (keep.length < state.exchangeKeepCount!) {
        // 同一个角色留第二张用处小得多
        const value = (c: Card) => worth(c.role) - (keep.some((k) => k.role === c.role) ? 3 : 0);
        const best = pool.reduce((a, b) => (value(b) > value(a) ? b : a));
        keep.push(...pool.splice(pool.indexOf(best), 1));
      }
      return { type: 'resolveExchange', keepIds: keep.map((c) => c.id) };
    }
    default:
      return null;
  }
}

// 一个电脑座位本局带着的：性格、调参表、随机源和放回记录。放回记录由调用方按座位持有、每局清空，只在 moveForSeat 里写入
export interface ComputerSeat {
  temperament: Temperament;
  tuning: Tuning;
  random: () => number;
  returned: Returned[];
}

// 为这个座位作决定：取它的公开视图和私有视图交给决策函数。此刻无需它决定时返回 null
export const decideForSeat = (g: GameState, id: string, events: readonly GameEvent[], seat: ComputerSeat): ComputerIntent | null =>
  decideComputerIntent(publicState(g), privateState(g, id), events, seat.temperament, seat.random, seat.tuning, seat.returned);

// 让这个座位走这一步：是交换就先记下放回牌堆的牌，再交给引擎，返回产生的事件。放回的牌记在本局事件里自己最近一次
// exchangeDrew 名下，牌堆记忆从那里开始算：摸牌和选牌之间可能插进别人的事件（例如有人弃权），不能取最后一条
export function moveForSeat(g: GameState, id: string, events: readonly GameEvent[], intent: ComputerIntent, returned: Returned[]): GameEvent[] {
  if (intent.type === 'resolveExchange') {
    let at = events.length - 1;
    for (; at >= 0; at -= 1) {
      const e = events[at];
      if (e.type === 'exchangeDrew' && e.playerId === id) break;
    }
    returned.push({ at, roles: privateState(g, id).hand.filter((c) => !intent.keepIds.includes(c.id)).map((c) => c.role) });
  }
  return applyIntent(g, id, intent);
}
