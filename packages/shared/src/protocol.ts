import { ACTION_CLAIM, MAX_PLAYERS, ROLE_ORDER, type ActionType, type GameEvent, type PublicState, type PrivateState, type Role, type Card } from '@coup/engine';
import type { TutorialLesson } from './tutorial.ts';

// 协议版本：客户端连接时带上，和服务器不一样就连不上，页面提示更新，不进一局会出错的牌局（ADR 0019）。
// 改了消息或意图的形状、旧客户端会因此出错时加一。服务器即时部署，Toy 版的更新要等审核，两边会错开一阵
export const PROTOCOL_VERSION = 2;
export const VERSION_MISMATCH = 'versionMismatch';

// 两端都按同一份时长行事：服务器据此计时、限流，客户端据此写规则说明、排动画、设冷却。改这里两端一起生效
export const ACTION_TIMEOUT_MS = 60_000;
export const WINDOW_TIMEOUT_MS = 20_000;
// 牌局里坐着 AI 玩家（CONTEXT.md）时全桌改用这两个时限：大模型要先收到局面、想完、再调一次工具
export const AI_ACTION_TIMEOUT_MS = 120_000;
export const AI_WINDOW_TIMEOUT_MS = 60_000;
export const DISCONNECT_GRACE_MS = 90_000;
// 对质揭晓后的这么久里开始的计时都顺延到它之后，留给客户端播完翻牌、换牌或落回座位的动画：有人在别人的动画播完前出招，
// 下一段也不从动画中途算起（client/src/motion.ts 的测试守着这个上限）
export const REVEAL_MS = 6_000;
// 政变：发起者座位上的纹章玫瑰背后灵播这么久，被政变的人之后才看到选牌界面。服务器把他的选牌时限和电脑玩家的出手顺延同样长
export const COUP_GHOST_MS = 1_400;
// 被政变的人确认弃牌后，落印（滴漆、盖印、停留）播完才发出意图。服务器给他的选牌时限多留这么久，他看到的倒计时不含这一段：
// 倒计时归零前点了确认，弃掉的就是他选的那张（client/src/motion.ts 的测试守着落印不超过它，余量留给网络）
export const COUP_SEAL_MS = 2_000;
// 一个房间最多几位只观战的人（CONTEXT.md），不占座位
export const MAX_WATCHERS = 10;
// AI 玩家上次调用结束后这么久没有新的调用就标为离线，之后走和真人一样的宽限期。和行动时限一样长：正常思考不会被当成掉线
export const AI_IDLE_MS = 120_000;
// AI 玩家自报的模型名：服务器不核实，只管长度和控制字符
export const MAX_MODEL_NAME_LENGTH = 24;
export const isValidModelName = (name: string): boolean => name.trim().length > 0 && name.trim().length <= MAX_MODEL_NAME_LENGTH && !/[\u0000-\u001f\u007f]/.test(name);
// 服务器按玩家拦截更密的表态
export const REACTION_MIN_INTERVAL_MS = 1_500;

// 表态：协议里只传短语的 key、行动、角色和目标玩家 ID，文字由各端按自己的语言渲染（ADR 0008）
export const PHRASES = ['doubt', 'sure', 'dare', 'honest', 'mercy', 'close', 'respect', 'gotcha'] as const;
export type Phrase = (typeof PHRASES)[number];
// 点名（CONTEXT.md）：先对付谁、谁在诈唬
export const CALLOUTS = ['stop', 'bluff'] as const;
export type Callout = (typeof CALLOUTS)[number];

// 电脑玩家的强度：新加的一律普通，房主在大厅阶段逐个改；所有人都看得到
export const STRENGTHS = ['standard', 'strong', 'deductive'] as const;
export type Strength = (typeof STRENGTHS)[number];

export type Reaction =
  | { kind: 'phrase'; phrase: Phrase }
  | { kind: 'announcement'; action: ActionType; targetId?: string }
  | { kind: 'verbalClaim'; has: boolean; role: Role }
  | { kind: 'callout'; callout: Callout; targetId: string };

export interface ClaudeStatus {
  playing: boolean;
  full: boolean;
  cooldownUntil: number;
}

export interface ClaudeLobby {
  early?: boolean;
  online: boolean;
  queue: string[];
  cooldownUntil: number;
  hostUntil: number;
}

// 客户端 → 服务器 的意图
export type ClientIntent =
  | { type: 'joinClaude'; name: string; token: string; playerId?: string; secret?: string }
  | { type: 'createRoom'; name: string }
  // 快速加入（CONTEXT.md）：进一个正在等人的公开房间，没有就开一个
  | { type: 'quickJoin'; name: string }
  // via：经加入链接还是手输房间码进房，只用于记访问（ADR 0015）。缺省或不认识时按房间码算，旧客户端照常进房
  | { type: 'joinRoom'; roomCode: string; name: string; playerId?: string; secret?: string; via?: 'link' | 'code' }
  // 单人模式一步开局（ADR 0017）：seats 含自己，全桌电脑玩家同一强度
  | { type: 'startSolo'; name: string; seats: number; strength: Strength }
  // 教程一步开局（ADR 0018）：坐好 Ada 和 Alan、照这一课的剧本发牌。lesson 缺省（旧客户端）或不认识时开第一课
  | { type: 'startTutorial'; lesson: TutorialLesson }
  // 教程里不用你决定的步骤：电脑玩家 1 秒后按剧本出招，出完停在下一步
  | { type: 'continueTutorial' }
  | { type: 'startTunnel' }
  | { type: 'startGame' }
  | { type: 'rematch' }
  // 大厅阶段房主添加电脑玩家（一律普通）/ 按玩家 ID 移除或改强度
  | { type: 'addComputer' }
  | { type: 'removeComputer'; playerId: string }
  // 大厅阶段房主把别的真人玩家移出房间
  | { type: 'kickPlayer'; playerId: string }
  // 大厅阶段房主改房间的可见度：公开房间（CONTEXT.md）快速加入的人可能被分进来
  | { type: 'setRoomOpen'; open: boolean }
  | { type: 'setComputerStrength'; playerId: string; strength: Strength }
  // 大厅阶段任何真人给自己改：只观战（CONTEXT.md），不占座位，跨局保持
  | { type: 'setWatching'; watching: boolean }
  | { type: 'chooseAction'; action: ActionType; targetId?: string }
  | { type: 'challenge' }
  | { type: 'passChallenge' }
  | { type: 'block'; role: Role }
  | { type: 'passBlock' }
  | { type: 'revealShowdownCard'; cardId: string }
  // 对质中被质疑者当前对准哪张牌（悬停 / 键盘焦点 / 点选），只转发给房间，不进牌局状态
  | { type: 'focusShowdownCard'; slot: number | null }
  // 表态：服务器校验、限流后转发给房间，不进牌局状态
  | { type: 'react'; reaction: Reaction }
  | { type: 'resolveLoss'; cardId: string }
  | { type: 'resolveExchange'; keepIds: string[] }
  // 赛后揭晓：获胜者在牌局结束后向全房间公开一张暗牌
  | { type: 'revealPostGameCard'; cardId: string }
  | { type: 'leaveRoom' };

const isString = (value: unknown): value is string => typeof value === 'string';
const isOptionalString = (value: unknown): value is string | undefined => value === undefined || typeof value === 'string';
const isAction = (value: unknown): value is ActionType => typeof value === 'string' && Object.hasOwn(ACTION_CLAIM, value);
const isRole = (value: unknown): value is Role => (ROLE_ORDER as readonly unknown[]).includes(value);
const isPhrase = (value: unknown): value is Phrase => (PHRASES as readonly unknown[]).includes(value);
const isCallout = (value: unknown): value is Callout => (CALLOUTS as readonly unknown[]).includes(value);
const isStrength = (value: unknown): value is Strength => (STRENGTHS as readonly unknown[]).includes(value);

// 表态来自客户端：只认预设内容，按已知字段重新组装，多余字段（比如自写文字）不会被转发出去
export function parseReaction(raw: unknown): Reaction | null {
  const r = (raw ?? {}) as Record<string, unknown>;
  if (r.kind === 'phrase' && isPhrase(r.phrase)) return { kind: 'phrase', phrase: r.phrase };
  if (r.kind === 'announcement' && isAction(r.action) && isOptionalString(r.targetId)) {
    return r.targetId === undefined
      ? { kind: 'announcement', action: r.action }
      : { kind: 'announcement', action: r.action, targetId: r.targetId };
  }
  if (r.kind === 'verbalClaim' && typeof r.has === 'boolean' && isRole(r.role)) {
    return { kind: 'verbalClaim', has: r.has, role: r.role };
  }
  if (r.kind === 'callout' && isCallout(r.callout) && isString(r.targetId)) return { kind: 'callout', callout: r.callout, targetId: r.targetId };
  return null;
}

// 意图来自不可信的 socket：只在这里检查形状，按已知字段重新组装，不认识的返回 null。
// 之后房间与引擎只判断合不合规则（轮到谁、目标在不在、牌在不在手里），不再对字段做类型断言
export function parseClientIntent(raw: unknown): ClientIntent | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  switch (r.type) {
    case 'startTutorial':
      return { type: 'startTutorial', lesson: r.lesson === 1 ? 1 : 0 };
    case 'continueTutorial':
    case 'startTunnel':
    case 'startGame':
    case 'rematch':
    case 'addComputer':
    case 'challenge':
    case 'passChallenge':
    case 'passBlock':
    case 'leaveRoom':
      return { type: r.type };
    case 'createRoom':
      return isString(r.name) ? { type: 'createRoom', name: r.name } : null;
    case 'quickJoin':
      return isString(r.name) ? { type: 'quickJoin', name: r.name } : null;
    case 'joinClaude':
      return isString(r.name) && isString(r.token) && r.token.length <= 4096 && isOptionalString(r.playerId) && isOptionalString(r.secret)
        ? { type: 'joinClaude', name: r.name, token: r.token, playerId: r.playerId, secret: r.secret }
        : null;
    case 'joinRoom':
      return isString(r.roomCode) && isString(r.name) && isOptionalString(r.playerId) && isOptionalString(r.secret)
        ? { type: 'joinRoom', roomCode: r.roomCode, name: r.name, playerId: r.playerId, secret: r.secret, via: r.via === 'link' ? 'link' : 'code' }
        : null;
    case 'startSolo': {
      const seats = r.seats;
      return isString(r.name) && typeof seats === 'number' && Number.isInteger(seats) && seats >= 2 && seats <= MAX_PLAYERS && isStrength(r.strength)
        ? { type: 'startSolo', name: r.name, seats, strength: r.strength }
        : null;
    }
    case 'removeComputer':
      return isString(r.playerId) ? { type: 'removeComputer', playerId: r.playerId } : null;
    case 'kickPlayer':
      return isString(r.playerId) ? { type: 'kickPlayer', playerId: r.playerId } : null;
    case 'setRoomOpen':
      return typeof r.open === 'boolean' ? { type: 'setRoomOpen', open: r.open } : null;
    case 'setWatching':
      return typeof r.watching === 'boolean' ? { type: 'setWatching', watching: r.watching } : null;
    case 'setComputerStrength':
      return isString(r.playerId) && isStrength(r.strength) ? { type: 'setComputerStrength', playerId: r.playerId, strength: r.strength } : null;
    case 'chooseAction':
      return isAction(r.action) && isOptionalString(r.targetId) ? { type: 'chooseAction', action: r.action, targetId: r.targetId } : null;
    case 'block':
      return isRole(r.role) ? { type: 'block', role: r.role } : null;
    case 'revealShowdownCard':
    case 'resolveLoss':
    case 'revealPostGameCard':
      return isString(r.cardId) ? { type: r.type, cardId: r.cardId } : null;
    case 'focusShowdownCard': {
      const slot = r.slot;
      return slot === null || (typeof slot === 'number' && Number.isInteger(slot) && slot >= 0) ? { type: 'focusShowdownCard', slot } : null;
    }
    case 'react': {
      const reaction = parseReaction(r.reaction);
      return reaction ? { type: 'react', reaction } : null;
    }
    case 'resolveExchange':
      return Array.isArray(r.keepIds) && r.keepIds.every(isString) ? { type: 'resolveExchange', keepIds: [...r.keepIds] } : null;
    default:
      return null;
  }
}

// 大厅玩家（开局前）。joined 也带这份名单，牌局中按 id 查 isComputer 给座位铭牌用：电脑玩家只在大厅阶段增减
export interface LobbyPlayer {
  id: string;
  name: string;
  isHost: boolean;
  connected: boolean;
  isPreviousWinner: boolean;
  isComputer: boolean;
  strength?: Strength; // 只有电脑玩家有
  watching?: true; // 只观战（CONTEXT.md）：不占座位
  model?: string; // AI 玩家（CONTEXT.md）自报的模型名，只有 AI 玩家有
  wins?: number; // 房间胜场（CONTEXT.md）：有 AI 玩家入座的牌局里赢过几局，没赢过时不带
}

const SIMPLE_SERVER_ERROR_CODES = [
  'roomNotFound',
  'gameAlreadyStarted',
  'hostOnly',
  'tunnelUnauthorized',
  'tunnelStartup',
  'illegalIntent',
  'invalidGameAction',
  'gameNotStarted',
  'invalidName',
  'toyAuth',
  'claudeOffline',
  'rateLimited',
  'serverBusy',
  'unexpected',
] as const;

type SimpleServerErrorCode = (typeof SIMPLE_SERVER_ERROR_CODES)[number];

export type ServerError =
  | { code: SimpleServerErrorCode }
  | { code: 'minimumPlayers'; params: { minimum: number } }
  | { code: 'roomFull'; params: { maximum: number } };

const SIMPLE_ERROR_CODES = new Set<string>(SIMPLE_SERVER_ERROR_CODES);

function isSimpleServerErrorCode(value: string): value is SimpleServerErrorCode {
  return SIMPLE_ERROR_CODES.has(value);
}

export function parseServerError(value: unknown): ServerError {
  if (!value || typeof value !== 'object') return { code: 'unexpected' };
  const candidate = value as { code?: unknown; params?: { minimum?: unknown; maximum?: unknown } };
  if (typeof candidate.code !== 'string') return { code: 'unexpected' };
  if (isSimpleServerErrorCode(candidate.code)) return { code: candidate.code };
  if (candidate.code === 'minimumPlayers' && typeof candidate.params?.minimum === 'number') {
    return { code: 'minimumPlayers', params: { minimum: candidate.params.minimum } };
  }
  if (candidate.code === 'roomFull' && typeof candidate.params?.maximum === 'number') {
    return { code: 'roomFull', params: { maximum: candidate.params.maximum } };
  }
  return { code: 'unexpected' };
}

// 服务器 → 客户端 的消息
export type ServerMessage =
  // solo：单人模式的房间（ADR 0017），客户端不显示房间码和加入链接
  | { type: 'joined'; claude?: ClaudeLobby; roomCode: string; playerId: string; secret: string; players: LobbyPlayer[]; hostId: string; tunnelUrl?: string; canStartTunnel: boolean; gameNumber: number; solo: boolean }
  | { type: 'tunnelUrl'; url: string | null } // null：隧道已断开，之前的链接失效
  // open：是不是公开房间（CONTEXT.md）
  | { type: 'lobby'; claude?: ClaudeLobby; players: LobbyPlayer[]; hostId: string; open: boolean }
  // gameNumber：房间里第几局（尚未开局为 0），重连时据此判断离线期间是否已换了一局
  | { type: 'gameStarted'; turnOrder: string[]; gameNumber: number }
  // spectators：牌局开始后才进来、在观战的人，按加入先后；没有人观战时不带
  // limitMs：有 AI 玩家的牌局里这个阶段的时限，倒计时的细线按它缩短；别的牌局不带，客户端按平时的时限算
  | { type: 'publicState'; claude?: ClaudeLobby; state: PublicState; limitMs?: number; remainingMs: number | null; deadlineAt: number | null; hostId: string; spectators?: { id: string; name: string }[] }
  // tutorialStep：教程停在剧本第几步（TUTORIAL_STEPS 的下标，讲解文字由客户端按它取），教程外为 null
  | { type: 'privateState'; hand: Card[]; tutorialStep: number | null }
  | { type: 'events'; events: GameEvent[] }
  // 进房时补发本局已发生的事件（刷新、重连、中途观战）：客户端据此重建记录，不弹提示、不播动效
  | { type: 'history'; events: GameEvent[] }
  | { type: 'showdownFocus'; slot: number | null }
  | { type: 'reaction'; playerId: string; reaction: Reaction }
  // inRoom：这条连接此刻是否还在房间里。不在（房间已释放、重连时座位已不在……）则会话结束，客户端不必按错误码猜
  | ({ type: 'error'; inRoom: boolean } & ServerError)
  // kicked：房主在大厅阶段把你移出了房间
  | { type: 'left'; reason: 'left' | 'replaced' | 'kicked' }
  // 运营者通知（ADR 0021）：控制台发来的一段原样显示的文字，房间内外都收；旧客户端不认这个事件名，忽略它，不必升协议版本
  | { type: 'operatorNotice'; text: string };

// fixtures/message-flows.json 的形状：每条流程按步骤记每位玩家（a、b、c）的连接收到的消息。
// server/src/message-flows.test.ts 按它录制、client/src/session.test.ts 按它重放，流程名或形状一变两边都过不了类型检查
export type MessageFlows = Record<'duel' | 'turns' | 'trio' | 'seats' | 'bystander' | 'stab' | 'coup' | 'watch' | 'ai' | 'tutorial', { step: string; to: Record<string, ServerMessage[]> }[]>;

export type { ActionType, GameEvent, PublicState, PrivateState, Role, Card };
