import type {
  ActionType,
  Card,
  GameEvent,
  GameState,
  LossContinuation,
  Player,
  PrivateState,
  PublicPlayerView,
  PublicState,
  Role,
} from './types.ts';

export class GameRuleError extends Error {
  override name = 'GameRuleError';
}

export const ROLE_ORDER: readonly Role[] = ['duke', 'assassin', 'captain', 'ambassador', 'contessa'];

export const ROLE_COPIES = 3;
const DECK: Role[] = ROLE_ORDER.flatMap((r) => Array<Role>(ROLE_COPIES).fill(r)); // 5 角色 × 3 = 15 张

const START_COINS = 2;
const START_CARDS = 2;
export const COUP_COST = 7;
export const FORCED_COUP_COINS = 10; // 金币到这个数，该回合只能政变
export const ASSASSINATE_COST = 3;
export const MAX_PLAYERS = 6;
export const STEAL_AMOUNT = 2;
const EXCHANGE_DRAW = 2;

/** 政变、暗杀、偷窃要指定目标；其余行动不能指定 */
export const needsTarget = (action: ActionType): boolean => action === 'coup' || action === 'assassinate' || action === 'steal';

// 行动声称的角色（null = 不声称角色）
export const ACTION_CLAIM: Readonly<Record<ActionType, Role | null>> = {
  income: null,
  foreignAid: null,
  coup: null,
  tax: 'duke',
  assassinate: 'assassin',
  steal: 'captain',
  exchange: 'ambassador',
};

// 各行动可被哪些角色阻挡（空数组 = 不可阻挡）
export const BLOCK_ROLES: Readonly<Record<ActionType, readonly Role[]>> = {
  income: [],
  foreignAid: ['duke'],
  coup: [],
  tax: [],
  assassinate: ['contessa'],
  steal: ['captain', 'ambassador'],
  exchange: [],
};

function shuffle<T>(arr: T[]): T[] {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

// 牌放回牌堆：平时洗匀；固定牌堆顺序时垫到底，刚放回的牌不会被马上摸回来，之后照预定顺序摸
function returnToDeck(state: GameState, cards: Card[]): void {
  if (state.fixedDeck) {
    state.deck.unshift(...cards);
  } else {
    state.deck.push(...cards);
    shuffle(state.deck);
  }
}

function getPlayer(state: GameState, id: string): Player {
  const p = state.players.find((x) => x.id === id);
  if (!p) throw new GameRuleError(`player ${id} not found`);
  return p;
}

const alive = (s: GameState) => s.players.filter((p) => p.alive);

function nextAliveAfter(state: GameState, id: string | null): Player {
  const idx = id == null ? -1 : state.turnOrder.indexOf(id);
  const n = state.turnOrder.length;
  for (let step = 1; step <= n; step++) {
    const p = getPlayer(state, state.turnOrder[(idx + step) % n]);
    if (p.alive) return p;
  }
  // 只剩一个存活者时由 checkWin 处理，这里不应到达
  throw new Error('no alive player');
}

// 交换选牌中途结束（弃权、牌局结束）：摸到的牌放回牌堆，交换者只留原有手牌
function returnExchangeDraw(state: GameState): void {
  if (state.phase !== 'choosingExchange' || !state.pending || state.exchangeKeepCount === null) return;
  returnToDeck(state, getPlayer(state, state.pending.actorId).hand.splice(state.exchangeKeepCount));
  state.exchangeKeepCount = null;
}

// 检查是否只剩一个存活者 → 结束游戏
function checkWin(state: GameState): GameEvent[] {
  const al = alive(state);
  if (al.length === 1) {
    returnExchangeDraw(state);
    state.phase = 'gameOver';
    state.winnerId = al[0].id;
    state.currentPlayerId = null;
    state.pending = null;
    state.challengeSubject = null;
    state.showdown = null;
    state.lossToResolve = null;
    state.exchangeKeepCount = null;
    state.passed = [];
    return [{ type: 'gameOver', winnerId: al[0].id }];
  }
  return [];
}

// 从牌堆抽 n 张。15 张牌、牌堆外最多 14 张（6 人 12 张 + 交换时多摸的 2 张），牌堆不会被抽空。
function draw(state: GameState, n: number): Card[] {
  const out: Card[] = [];
  for (let i = 0; i < n; i++) out.push(state.deck.pop()!);
  return out;
}

function addCoins(state: GameState, id: string, delta: number): GameEvent[] {
  const p = getPlayer(state, id);
  p.coins += delta;
  return [{ type: 'coinsChanged', playerId: id, coins: p.coins }];
}

function advanceTurn(state: GameState): GameEvent[] {
  if (state.phase === 'gameOver') return [];
  const next = nextAliveAfter(state, state.currentPlayerId);
  state.currentPlayerId = next.id;
  state.phase = 'choosingAction';
  state.pending = null;
  state.challengeSubject = null;
  state.showdown = null;
  state.lossToResolve = null;
  state.exchangeKeepCount = null;
  state.passed = [];
  return [{ type: 'turnChanged', playerId: next.id }];
}

function startLoss(state: GameState, playerId: string, continuation: LossContinuation): void {
  state.phase = 'choosingLoss';
  state.lossToResolve = { playerId, continuation };
}

function applyContinuation(state: GameState, cont: LossContinuation): GameEvent[] {
  switch (cont.kind) {
    case 'endTurn':
      return advanceTurn(state);
    case 'proceedAction':
      return proceedAction(state);
    case 'resolveEffect':
      return resolveEffect(state);
    case 'cancelAction':
      return advanceTurn(state);
  }
}

// 行动声称通过（或外援）后继续：可阻挡则进阻挡窗口，否则结算效果
function proceedAction(state: GameState): GameEvent[] {
  const pending = state.pending!;
  if (BLOCK_ROLES[pending.type].length > 0 && eligibleBlockers(state).length > 0) {
    state.phase = 'awaitingBlock';
    return [];
  }
  return resolveEffect(state);
}

// 结算行动效果（此时声称已通过、阻挡已失败或无阻挡）
function resolveEffect(state: GameState): GameEvent[] {
  const pending = state.pending!;
  const actor = getPlayer(state, pending.actorId);
  // 行动者或目标已在本回合的质疑中被淘汰：行动不再生效
  if (!actor.alive || (pending.targetId && !getPlayer(state, pending.targetId).alive)) return advanceTurn(state);
  const events: GameEvent[] = [];
  switch (pending.type) {
    case 'foreignAid':
      events.push(...addCoins(state, actor.id, 2));
      break;
    case 'tax':
      events.push(...addCoins(state, actor.id, 3));
      break;
    case 'assassinate': {
      const target = getPlayer(state, pending.targetId!);
      startLoss(state, target.id, { kind: 'endTurn' });
      return events;
    }
    case 'steal': {
      const target = getPlayer(state, pending.targetId!);
      const amount = Math.min(STEAL_AMOUNT, target.coins);
      target.coins -= amount;
      actor.coins += amount;
      events.push({ type: 'coinsChanged', playerId: target.id, coins: target.coins });
      events.push({ type: 'coinsChanged', playerId: actor.id, coins: actor.coins });
      break;
    }
    case 'exchange': {
      state.exchangeKeepCount = actor.hand.length;
      const drawn = draw(state, EXCHANGE_DRAW);
      actor.hand.push(...drawn);
      state.phase = 'choosingExchange';
      events.push({ type: 'exchangeDrew', playerId: actor.id, count: drawn.length });
      return events;
    }
    case 'income':
    case 'coup':
      // income/coup 在 chooseAction 直接结算，不应到达这里
      throw new Error(`unexpected resolveEffect for ${pending.type}`);
  }
  return events.concat(advanceTurn(state));
}

export function createGame(
  players: { id: string; name: string }[],
  // deck：固定牌堆顺序（教程用，ADR 0018），从牌堆顶往下依次摸到这些角色，其余的牌排在后面；给了就不洗牌
  options: { startingPlayerId: string; hands?: Record<string, Role[]>; deck?: Role[] },
): GameState {
  if (players.length < 2 || players.length > MAX_PLAYERS) {
    throw new GameRuleError(`players must be 2-${MAX_PLAYERS}`);
  }
  const startingPlayerIndex = players.findIndex((player) => player.id === options.startingPlayerId);
  if (startingPlayerIndex < 0) throw new GameRuleError('starting player not found');
  let deck = DECK.map((role, i) => ({ id: `${role}-${i}`, role }));
  if (!options.deck) shuffle(deck);

  const playerStates: Player[] = players.map((p, index) => ({
    id: p.id,
    name: p.name,
    coins: players.length === 2 && index === startingPlayerIndex ? 1 : START_COINS,
    hand: [],
    revealed: [],
    alive: true,
  }));

  // 从牌堆里按角色取出这几张
  const take = (roles: Role[]) =>
    roles.map((r) => {
      const idx = deck.findIndex((c) => c.role === r);
      if (idx < 0) throw new Error(`deck 中 ${r} 不足`);
      return deck.splice(idx, 1)[0];
    });

  if (options.hands) {
    for (const ps of playerStates) ps.hand.push(...take(options.hands[ps.id] ?? []));
  } else {
    for (let i = 0; i < START_CARDS; i++) {
      for (const ps of playerStates) ps.hand.push(deck.pop()!);
    }
  }

  if (options.deck) deck = [...deck, ...take(options.deck).reverse()]; // draw 从数组末尾摸

  return {
    phase: 'choosingAction',
    players: playerStates,
    deck,
    fixedDeck: !!options.deck,
    turnOrder: players.map((p) => p.id),
    currentPlayerId: players[startingPlayerIndex].id,
    pending: null,
    challengeSubject: null,
    showdown: null,
    lossToResolve: null,
    exchangeKeepCount: null,
    passed: [],
    winnerId: null,
    postGameRevealedSlots: [],
  };
}

export function chooseAction(
  state: GameState,
  actorId: string,
  action: ActionType,
  targetId?: string,
): GameEvent[] {
  if (state.phase !== 'choosingAction') throw new GameRuleError('not in choosingAction phase');
  if (actorId !== state.currentPlayerId) throw new GameRuleError('not your turn');
  const actor = getPlayer(state, actorId);
  if (!actor.alive) throw new GameRuleError('actor eliminated');

  if (!Object.hasOwn(ACTION_CLAIM, action)) throw new GameRuleError(`unknown action ${String(action)}`);

  if (actor.coins >= FORCED_COUP_COINS && action !== 'coup') {
    throw new GameRuleError(`持有 ${FORCED_COUP_COINS} 枚以上金币必须发动政变`);
  }

  if (needsTarget(action) && !targetId) throw new GameRuleError(`${action} 需要目标`);
  if (!needsTarget(action) && targetId) throw new GameRuleError(`${action} 不能指定目标`);
  if (targetId) {
    const target = getPlayer(state, targetId);
    if (!target.alive) throw new GameRuleError('target eliminated');
    if (targetId === actorId) throw new GameRuleError('cannot target self');
  }

  const claimedRole = ACTION_CLAIM[action];
  // actionChosen 作为每回合首个事件，便于客户端按行动分组日志
  const events: GameEvent[] = [{ type: 'actionChosen', actorId, action, targetId, claimedRole: claimedRole ?? undefined }];

  if (action === 'income') {
    events.push(...addCoins(state, actorId, 1));
    return events.concat(advanceTurn(state));
  }

  if (action === 'coup') {
    if (actor.coins < COUP_COST) throw new GameRuleError('金币不足发动政变');
    events.push(...addCoins(state, actorId, -COUP_COST));
    startLoss(state, targetId!, { kind: 'endTurn' });
    return events;
  }

  if (action === 'assassinate') {
    if (actor.coins < ASSASSINATE_COST) throw new GameRuleError('金币不足发动暗杀');
    events.push(...addCoins(state, actorId, -ASSASSINATE_COST));
  }

  state.pending = { type: action, actorId, targetId, claimedRole: claimedRole ?? undefined };
  state.challengeSubject = claimedRole ? 'action' : null;
  state.passed = [];

  if (claimedRole) {
    state.phase = 'awaitingChallenge';
    return events;
  }
  // 外援：不声称角色，直接进阻挡窗口
  state.phase = 'awaitingBlock';
  return events;
}

export function challenge(state: GameState, challengerId: string): GameEvent[] {
  if (state.phase !== 'awaitingChallenge') throw new GameRuleError('not in awaitingChallenge phase');
  const pending = state.pending!;
  const subject = state.challengeSubject!;
  const claimantId = subject === 'action' ? pending.actorId : pending.blockById!;
  const claimedRole = subject === 'action' ? pending.claimedRole! : pending.blockRole!;
  if (challengerId === claimantId) throw new GameRuleError('cannot challenge self');
  if (!getPlayer(state, challengerId).alive) throw new GameRuleError('challenger eliminated');

  state.challengeSubject = null;
  state.passed = [];
  state.phase = 'showdown';
  state.showdown = { challengerId, claimantId, role: claimedRole, subject };
  return [{ type: 'challenged', challengerId, targetId: claimantId }];
}

// 对质：被质疑者翻开一张暗牌。是被声称的角色 → 质疑失败，该牌洗回牌堆、原位换一张新牌，质疑者失去影响力；
// 否则质疑成立，翻开的这张即失去的影响力。持有被声称的角色却翻另一张也算质疑成立。
export function revealShowdownCard(state: GameState, playerId: string, cardId: string): GameEvent[] {
  if (state.phase !== 'showdown') throw new GameRuleError('not in showdown phase');
  const showdown = state.showdown!;
  if (playerId !== showdown.claimantId) throw new GameRuleError('not your showdown');
  const claimant = getPlayer(state, playerId);
  const slot = claimant.hand.findIndex((c) => c.id === cardId);
  if (slot < 0) throw new GameRuleError('card not in hand');

  const truth = claimant.hand[slot].role === showdown.role;
  state.showdown = null;
  const resolved: GameEvent = { type: 'challengeResolved', truth, loserId: truth ? showdown.challengerId : playerId, claimantId: playerId, role: claimant.hand[slot].role, slot };

  if (truth) {
    returnToDeck(state, [claimant.hand[slot]]);
    claimant.hand[slot] = draw(state, 1)[0];
    startLoss(state, showdown.challengerId, showdown.subject === 'action' ? { kind: 'proceedAction' } : { kind: 'cancelAction' });
    return [resolved];
  }
  const events: GameEvent[] = [resolved];
  if (showdown.subject === 'action' && state.pending!.type === 'assassinate') {
    events.push(...addCoins(state, state.pending!.actorId, ASSASSINATE_COST));
  }
  return events.concat(loseCard(state, playerId, slot, showdown.subject === 'action' ? { kind: 'cancelAction' } : { kind: 'resolveEffect' }));
}

const randomCard = (p: Player) => p.hand[Math.floor(Math.random() * p.hand.length)];

// 对质超时的默认选择：持有被声称的角色就翻它，否则随机翻一张
export function resolveShowdownTimeout(state: GameState): GameEvent[] {
  if (state.phase !== 'showdown') throw new GameRuleError('not in showdown phase');
  const { claimantId, role } = state.showdown!;
  const claimant = getPlayer(state, claimantId);
  const card = claimant.hand.find((c) => c.role === role) ?? randomCard(claimant);
  return revealShowdownCard(state, claimantId, card.id);
}

// 选牌失去影响力超时的默认选择：随机失去一张
export function resolveLossTimeout(state: GameState): GameEvent[] {
  if (state.phase !== 'choosingLoss') throw new GameRuleError('not in choosingLoss phase');
  const { playerId } = state.lossToResolve!;
  return resolveLoss(state, playerId, randomCard(getPlayer(state, playerId)).id);
}

// 当前质疑窗口中有资格表态的玩家（存活且非声称者）
function eligibleChallengers(state: GameState): string[] {
  const pending = state.pending!;
  const subject = state.challengeSubject!;
  const claimantId = subject === 'action' ? pending.actorId : pending.blockById!;
  return state.players.filter((p) => p.alive && p.id !== claimantId).map((p) => p.id);
}

// 当前阻挡窗口中有资格阻挡的玩家
function eligibleBlockers(state: GameState): string[] {
  const pending = state.pending!;
  if (pending.type === 'foreignAid') {
    // 外援可被任意存活且非行动者的玩家阻挡
    return state.players.filter((p) => p.alive && p.id !== pending.actorId).map((p) => p.id);
  }
  // 暗杀/偷窃：仅目标可阻挡
  return state.players.filter((p) => p.alive && p.id === pending.targetId).map((p) => p.id);
}

function closeChallenge(state: GameState): GameEvent[] {
  const subject = state.challengeSubject!;
  state.challengeSubject = null;
  state.passed = [];
  return subject === 'action' ? proceedAction(state) : advanceTurn(state);
}

// 玩家放弃质疑：仅记录，所有有资格者都放弃后才关闭窗口
export function passChallenge(state: GameState, playerId: string): GameEvent[] {
  if (state.phase !== 'awaitingChallenge') throw new GameRuleError('not in awaitingChallenge phase');
  const eligible = eligibleChallengers(state);
  if (!eligible.includes(playerId)) throw new GameRuleError('无权放弃质疑');
  if (!state.passed.includes(playerId)) state.passed.push(playerId);
  if (eligible.some((id) => !state.passed.includes(id))) return [];
  return closeChallenge(state);
}

// 超时：强制关闭质疑窗口
export function resolveChallengeTimeout(state: GameState): GameEvent[] {
  if (state.phase !== 'awaitingChallenge') throw new GameRuleError('not in awaitingChallenge phase');
  return closeChallenge(state);
}

export function block(state: GameState, blockerId: string, role: Role): GameEvent[] {
  if (state.phase !== 'awaitingBlock') throw new GameRuleError('not in awaitingBlock phase');
  const pending = state.pending!;
  if (!BLOCK_ROLES[pending.type].includes(role)) throw new GameRuleError(`无法用 ${role} 阻挡 ${pending.type}`);

  if (!getPlayer(state, blockerId).alive) throw new GameRuleError('blocker eliminated');
  if (pending.type === 'foreignAid') {
    if (blockerId === pending.actorId) throw new GameRuleError('不能阻挡自己的外援');
  } else {
    if (blockerId !== pending.targetId) throw new GameRuleError('只有目标可以阻挡');
  }

  pending.blockById = blockerId;
  pending.blockRole = role;
  state.phase = 'awaitingChallenge';
  state.challengeSubject = 'block';
  state.passed = [];
  return [{ type: 'blocked', blockerId, role }];
}

// 玩家放弃阻挡：仅记录，所有有资格者都放弃后才结算
export function passBlock(state: GameState, playerId: string): GameEvent[] {
  if (state.phase !== 'awaitingBlock') throw new GameRuleError('not in awaitingBlock phase');
  const eligible = eligibleBlockers(state);
  if (!eligible.includes(playerId)) throw new GameRuleError('无权放弃阻挡');
  if (!state.passed.includes(playerId)) state.passed.push(playerId);
  if (eligible.some((id) => !state.passed.includes(id))) return [];
  state.passed = [];
  return resolveEffect(state);
}

// 超时：强制结算
export function resolveBlockTimeout(state: GameState): GameEvent[] {
  if (state.phase !== 'awaitingBlock') throw new GameRuleError('not in awaitingBlock phase');
  state.passed = [];
  return resolveEffect(state);
}

export function resolveLoss(state: GameState, playerId: string, cardId: string): GameEvent[] {
  if (state.phase !== 'choosingLoss') throw new GameRuleError('not in choosingLoss phase');
  if (state.lossToResolve?.playerId !== playerId) throw new GameRuleError('not your turn to lose influence');
  const i = getPlayer(state, playerId).hand.findIndex((c) => c.id === cardId);
  if (i < 0) throw new GameRuleError('card not in hand');
  const { continuation } = state.lossToResolve;
  state.lossToResolve = null;
  return loseCard(state, playerId, i, continuation);
}

// 翻开第 i 张暗牌成为明牌（失去影响力），掉到 0 则淘汰，然后执行后续动作
function loseCard(state: GameState, playerId: string, i: number, cont: LossContinuation): GameEvent[] {
  const p = getPlayer(state, playerId);
  const [card] = p.hand.splice(i, 1);
  p.revealed.push(card);
  const events: GameEvent[] = [{ type: 'influenceLost', playerId, role: card.role }];
  if (p.hand.length === 0) {
    p.alive = false;
    events.push({ type: 'eliminated', playerId });
    const win = checkWin(state);
    if (win.length > 0) return events.concat(win);
  }
  return events.concat(applyContinuation(state, cont));
}

export function resolveExchange(state: GameState, playerId: string, keepIds: string[]): GameEvent[] {
  if (state.phase !== 'choosingExchange') throw new GameRuleError('not in choosingExchange phase');
  if (state.pending?.actorId !== playerId) throw new GameRuleError('not your exchange');
  const keepCount = state.exchangeKeepCount!;
  if (keepIds.length !== keepCount) throw new GameRuleError(`需要保留 ${keepCount} 张牌`);
  const p = getPlayer(state, playerId);
  const keepSet = new Set(keepIds);
  if (keepSet.size !== keepIds.length) throw new GameRuleError('重复的牌');
  if (keepIds.some((id) => !p.hand.some((c) => c.id === id))) throw new GameRuleError('keep 了不存在的牌');

  const keep = keepIds.map((id) => p.hand.find((c) => c.id === id)!);
  const rest = p.hand.filter((c) => !keepSet.has(c.id));
  p.hand = keep;
  returnToDeck(state, rest);
  state.exchangeKeepCount = null;
  return advanceTurn(state);
}

// 交换选牌超时的默认选择：保留原手牌（在前面），摸到的牌全部放回牌堆
export function resolveExchangeTimeout(state: GameState): GameEvent[] {
  if (state.phase !== 'choosingExchange') throw new GameRuleError('not in choosingExchange phase');
  const { actorId } = state.pending!;
  const original = getPlayer(state, actorId).hand.slice(0, state.exchangeKeepCount!);
  return resolveExchange(state, actorId, original.map((c) => c.id));
}

// 弃权（断线超时或牌局中离开）：翻开全部暗牌、淘汰；只作废该玩家自己的声称与行动，他人欠下的失去影响力照常结算。
export function forfeit(state: GameState, playerId: string): GameEvent[] {
  const p = getPlayer(state, playerId);
  if (!p.alive) return [];
  // 交换选牌中弃权：摸到的牌先放回牌堆，只翻开原有手牌
  if (state.pending?.actorId === playerId) returnExchangeDraw(state);
  const events: GameEvent[] = [];
  while (p.hand.length > 0) {
    const c = p.hand.pop()!;
    p.revealed.push(c);
    events.push({ type: 'influenceLost', playerId, role: c.role });
  }
  p.alive = false;
  events.push({ type: 'eliminated', playerId });

  const win = checkWin(state);
  if (state.phase === 'gameOver') return events.concat(win);

  // 该玩家正待失去影响力：弃权已翻开全部暗牌，按原定后续继续（如质疑失败者离开，被质疑者的行动照常结算）
  if (state.lossToResolve?.playerId === playerId) {
    const { continuation } = state.lossToResolve;
    state.lossToResolve = null;
    return events.concat(applyContinuation(state, continuation));
  }

  // 弃权只作废弃权者自己的声称与行动；其他玩家已欠下的失去影响力照常结算，结算后再按下面的规则继续。
  // 行动者（即当前玩家）或行动目标弃权：行动作废，回合结束。
  // 阻挡者弃权（只会是外援的阻挡者，其余行动只有目标能阻挡）：阻挡作废，行动照常结算。
  const voidsAction = state.currentPlayerId === playerId || state.pending?.targetId === playerId;
  if (voidsAction || state.pending?.blockById === playerId) {
    if (state.lossToResolve) {
      state.lossToResolve.continuation = { kind: voidsAction ? 'cancelAction' : 'resolveEffect' };
      return events;
    }
    return events.concat(voidsAction ? advanceTurn(state) : resolveEffect(state));
  }
  // 质疑者在对质中弃权：质疑作废，等同无人质疑
  if (state.showdown?.challengerId === playerId) {
    const { subject } = state.showdown;
    state.showdown = null;
    return events.concat(subject === 'action' ? proceedAction(state) : advanceTurn(state));
  }
  // 弃权者是问询窗口里最后一个未表态的人：窗口照 passChallenge / passBlock 关闭
  if (state.phase === 'awaitingChallenge' && eligibleChallengers(state).every((id) => state.passed.includes(id))) {
    return events.concat(closeChallenge(state));
  }
  if (state.phase === 'awaitingBlock' && eligibleBlockers(state).every((id) => state.passed.includes(id))) {
    state.passed = [];
    return events.concat(resolveEffect(state));
  }
  return events;
}

// 赛后揭晓：获胜者自愿公开一张暗牌，不算失去影响力，牌仍留在手中
export function revealPostGameCard(state: GameState, playerId: string, cardId: string): GameEvent[] {
  if (state.phase !== 'gameOver') throw new GameRuleError('not in gameOver phase');
  if (playerId !== state.winnerId) throw new GameRuleError('only the winner can reveal');
  const p = getPlayer(state, playerId);
  const slot = p.hand.findIndex((c) => c.id === cardId);
  if (slot < 0) throw new GameRuleError('card not in hand');
  if (state.postGameRevealedSlots.includes(slot)) throw new GameRuleError('card already revealed');
  state.postGameRevealedSlots.push(slot);
  return [{ type: 'postGameRevealed', playerId, role: p.hand[slot].role, slot }];
}

// 影响力：handCount 在交换选牌期间连抽到的牌一起算，影响力仍是要留下的张数。看「只剩 1 点」「谁领先」都用它，不直接读 handCount
export function influenceOf(state: PublicState, player: PublicPlayerView): number {
  return state.phase === 'choosingExchange' && player.id === state.pending?.actorId ? (state.exchangeKeepCount ?? player.handCount) : player.handCount;
}

export function publicState(state: GameState): PublicState {
  return {
    phase: state.phase,
    players: state.players.map((p) => ({
      id: p.id,
      name: p.name,
      coins: p.coins,
      handCount: p.hand.length,
      revealed: p.revealed.map((c) => c.role),
      alive: p.alive,
      postGameRevealed: p.id === state.winnerId ? state.postGameRevealedSlots.map((slot) => ({ slot, role: p.hand[slot].role })) : [],
    })),
    currentPlayerId: state.currentPlayerId,
    pending: state.pending
      ? {
          action: state.pending.type,
          actorId: state.pending.actorId,
          targetId: state.pending.targetId,
          claimedRole: state.pending.claimedRole,
          blockById: state.pending.blockById,
          blockRole: state.pending.blockRole,
        }
      : null,
    challengeSubject: state.challengeSubject,
    showdown: state.showdown && { challengerId: state.showdown.challengerId, claimantId: state.showdown.claimantId, role: state.showdown.role },
    lossPlayerId: state.lossToResolve?.playerId ?? null,
    exchangeKeepCount: state.exchangeKeepCount,
    passed: state.passed,
    winnerId: state.winnerId,
  };
}

export function privateState(state: GameState, playerId: string): PrivateState {
  const p = getPlayer(state, playerId);
  return { playerId, hand: p.hand };
}

/** 眼下在等我作决定：选行动、质疑、阻挡、对质翻牌、选失去的影响力或交换选牌。出局、已放弃或牌局结束时不等我。 */
export function awaitingMe(state: PublicState, me: string): boolean {
  const p = state.pending;
  if (!state.players.find((x) => x.id === me)?.alive) return false;
  const passed = state.passed.includes(me);
  switch (state.phase) {
    case 'choosingAction':
      return state.currentPlayerId === me;
    case 'awaitingChallenge':
      return (state.challengeSubject === 'block' ? p?.blockById : p?.actorId) !== me && !passed;
    case 'awaitingBlock':
      return (p?.action === 'foreignAid' ? p.actorId !== me : p?.targetId === me) && !passed;
    case 'showdown':
      return state.showdown?.claimantId === me;
    case 'choosingLoss':
      return state.lossPlayerId === me;
    case 'choosingExchange':
      return p?.actorId === me;
    default:
      return false;
  }
}
