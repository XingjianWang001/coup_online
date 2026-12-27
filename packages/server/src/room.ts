import { ClaudeRoom } from './claude-room.ts';
import type { GameState, GameEvent, Role, Phase } from '@coup/engine';
import { randomBytes } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import {
  FORCED_COUP_COINS,
  GameRuleError,
  MAX_PLAYERS,
  needsTarget,
  chooseAction,
  createGame,
  forfeit,
  privateState,
  publicState,
  resolveBlockTimeout,
  resolveChallengeTimeout,
  resolveExchangeTimeout,
  resolveLossTimeout,
  resolveShowdownTimeout,
} from '@coup/engine';
import type { GameRepository } from './repository.ts';
import { ACTION_TIMEOUT_MS, AI_ACTION_TIMEOUT_MS, AI_WINDOW_TIMEOUT_MS, COUP_GHOST_MS, COUP_SEAL_MS, DISCONNECT_GRACE_MS, isValidModelName, isValidNickname, MAX_WATCHERS, REACTION_MIN_INTERVAL_MS, REVEAL_MS, TUTORIAL_LESSONS, TUTORIAL_STEPS, WINDOW_TIMEOUT_MS, type TutorialLesson, type TutorialMove, type TutorialStep, type LobbyPlayer, type Reaction, type Strength } from '@coup/shared';
import { ClientError } from './errors.ts';
import { TUNINGS, applyIntent, decideForSeat, drawTemperament, moveForSeat, type ComputerIntent, type GameIntent, type Returned, type Temperament } from './computer.ts';
import { AFTER_GAME_MS, afterGame, afterOwnClaim, afterResult, offTurn, onOwnTurn, probe, replyTo, speak, stagger, targeted, temper, type Heard, type Moment, type Said } from './speech.ts';

const FOCUS_MIN_INTERVAL_MS = 50;
// 电脑玩家的名字不分语言（ADR 0008：文字归客户端，名字不翻译）。先避开房里所有人的名字；加上观战的人都占满时只避开别的电脑，座位只有 6 个，总还剩一个
const COMPUTER_NAMES = ['Ada', 'Alan', 'Grace', 'Hedy', 'Linus', 'Edsger'];
// 教程里你的名字：startTutorial 不带昵称，取单人模式中文界面的默认名
const TUTORIAL_HUMAN_NAME = '你';
// 教程里按下「继续」后电脑玩家每一招之间的间隔（ADR 0018：固定 1 秒，不用平时随机的思考延迟）
const TUTORIAL_MOVE_MS = 1_000;

// 每个进行中的阶段都要有时限和超时后的处理，否则在线却不操作的玩家能让牌局永远卡住（#24）。
// 用 Record 而不是 switch：新增阶段时漏写这里会编译报错。改了超时的做法，mcp.ts 的 timeoutMove 也要改（mcp.test.ts 对着查）。
type TimedPhase = Exclude<Phase, 'gameOver'>;
const PHASE_TIMEOUTS: Record<TimedPhase, { ms: number; resolve: (g: GameState) => GameEvent[] }> = {
  choosingAction: { ms: ACTION_TIMEOUT_MS, resolve: autoAction },
  awaitingChallenge: { ms: WINDOW_TIMEOUT_MS, resolve: resolveChallengeTimeout },
  awaitingBlock: { ms: WINDOW_TIMEOUT_MS, resolve: resolveBlockTimeout },
  showdown: { ms: WINDOW_TIMEOUT_MS, resolve: resolveShowdownTimeout },
  choosingLoss: { ms: WINDOW_TIMEOUT_MS, resolve: resolveLossTimeout },
  choosingExchange: { ms: ACTION_TIMEOUT_MS, resolve: resolveExchangeTimeout },
};
const isTimed = (phase: Phase): phase is TimedPhase => phase in PHASE_TIMEOUTS;

// 剧本上的决定，交换留下的角色排好序，和 Room.asScripted 换出来的写法逐项比较
const normalizeMove = (move: TutorialMove): unknown => ('keep' in move ? { ...move, keep: [...move.keep].sort() } : move);

// 电脑出手前等待的区间（毫秒）。同一个问询窗口里质疑、阻挡、放弃用同一个分布，出手快慢不泄露手牌
const COMPUTER_DELAY_MS: Record<TimedPhase, [number, number]> = {
  choosingAction: [2_000, 6_000],
  awaitingChallenge: [1_500, 5_000],
  awaitingBlock: [1_500, 5_000],
  showdown: [2_000, 4_000],
  choosingLoss: [2_000, 4_000],
  choosingExchange: [2_000, 4_000],
};
// 开局第一手另加的等待：发牌展示要真人自己点掉
const COMPUTER_FIRST_MOVE_MS = 3_000;
// 房里的真人全被淘汰、只剩旁观时，电脑约 1 秒一步
const COMPUTER_SPECTATED_MS = 1_000;
// 出手延迟右偏：0～1 的均匀随机数取幂后再铺到区间上，多数时候偏快、偶尔长考，指数越大越快。
// 问询窗口里，声称冲着自己来时想得久一些，不冲着自己来时更快。起始值，靠试玩校准
const COMPUTER_DELAY_SKEW = { aimedAtSelf: 1.5, aimedElsewhere: 3, otherPhases: 2 };
// 对质翻牌前的犹豫：每隔这么久（区间内均匀）换一次对准，最多游移这么多次（多了显得做作）；落到要翻的那张后停这么久再翻。
// 出手延迟最短 2 秒时也游移得满两次（550 + 550 + 250 ≤ 2000 - 600）。起始值，靠试玩校准
const WANDER_GAP_MS = [250, 550] as const;
const WANDER_MAX = 2;
const LAND_HOLD_MS = 600;
// 电脑获胜后的赛后揭晓：结束后这么久按概率揭第一张暗牌，之后每隔这么久按概率揭下一张。起始值，靠试玩校准
const POST_GAME_REVEAL_MS = 3_000;
const POST_GAME_REVEAL_GAP_MS = 2_000;
const POST_GAME_REVEAL_CHANCE = 0.5;

// 行动超时的默认行动：金币到了 FORCED_COUP_COINS 必须政变（随机目标），否则收入
function autoAction(g: GameState): GameEvent[] {
  const cur = g.currentPlayerId!;
  if (g.players.find((p) => p.id === cur)!.coins >= FORCED_COUP_COINS) {
    const targets = g.players.filter((p) => p.alive && p.id !== cur);
    return chooseAction(g, cur, 'coup', targets[Math.floor(Math.random() * targets.length)].id);
  }
  return chooseAction(g, cur, 'income');
}

function genId(): string {
  return randomBytes(8).toString('hex');
}

function genSecret(): string {
  return randomBytes(16).toString('hex');
}

export interface RoomPlayer {
  id: string;
  name: string;
  socketId: string;
  connected: boolean;
  secret: string; // 重连凭证，只发给本人，不对外广播
  // 电脑玩家没有连接：connected 恒为 false，所以它不算在场、不能当房主、任何连接都冒充不了它
  isComputer: boolean;
  strength?: Strength; // 只有电脑玩家有
  // AI 玩家（CONTEXT.md）自报的模型名，只有 AI 玩家有。它由 mcp.ts 操作，socketId 不是真的连接；和真人一样会离线、弃权，
  // 但不算在场（不会让房间留着）、不能当房主
  model?: string;
  wins: number; // 房间胜场（CONTEXT.md），离开房间就没了
  watching: boolean; // 只观战（CONTEXT.md）：不占座位、开局不发牌，跨局保持；只有真人玩家会是 true
  // 平台确认过的 B站 账号标识（ADR 0019）。只在内存里，不落盘、不进日志、不发给任何客户端；控制台只看有没有
  toyOpenId?: string;
}

type JoinResult =
  | { kind: 'kicked' }
  | { kind: 'returning'; player: RoomPlayer; previousSocketId: string }
  | { kind: 'new'; player: RoomPlayer };

export interface RoomEvents {
  // 房间状态变化后的唯一推送出口：所有改变房间的方法结束时都会调用（加入/重连除外，由传输层在连接入房后推送）。
  onBroadcast(room: Room, events: GameEvent[]): void;
  onEmpty(room: Room): void;
  // 表态的唯一出口：真人和电脑的表态校验通过后都从这里发给整个房间（含发送者）
  onReaction(room: Room, reaction: { playerId: string; reaction: Reaction }): void;
  // 电脑对质时的对准：电脑没有连接，发给整个房间。真人的对准由 focusShowdownCard 返回、传输层转发给其他人
  onShowdownFocus(room: Room, focus: { slot: number | null }): void;
  // 每局开局后恰好一次：打完或中途结束时（ADR 0015）。可选，只有 index.ts 落盘，测试不必都接
  onGameSummary?(summary: GameSummary): void;
}

// 控制台快照的分档，部署检查据此决定要不要拦下更新（见 consoleSnapshot）
export type Tier = 'busy' | 'waiting' | 'idle';

// 牌局摘要：不记昵称、房间码和玩家 ID。中途结束的没有获胜者
export interface GameSummary {
  claude?: true;
  startedAt: string;
  endedAt: string;
  humans: number;
  humansForfeited: number; // 其中还没出局就离开或掉线弃权的几位；先出局再离开的不算。加这一项之前的旧摘要没有它
  computers: Strength[];
  ais?: string[]; // 各位 AI 玩家自报的模型名，没有 AI 玩家时不带
  endedEarly: boolean;
  winner: 'human' | 'computer' | 'ai' | null;
  winnerModel?: string; // 获胜的是 AI 玩家时，它自报的模型名
}

export interface RoomOptions {
  startingPlayerRandom?: () => number;
  // 电脑玩家的随机源，决策和出手延迟共用
  computerRandom?: () => number;
  // 电脑在该阶段出手前等多久（毫秒），替换默认区间和旁观加速；揭晓动画、开局发牌展示的顺延照加
  computerDelayMs?: (phase: Phase) => number;
  // 电脑表态的随机源（说不说、说哪条、什么时候说），和 computerRandom 分开：启停发言不改变行动的随机序列
  speechRandom?: () => number;
  // 只供测试：按入座顺序给每人发的牌（每人两张），不给时洗牌发
  hands?: readonly Role[][];
}

export class Room {
  code: string;
  hostId: string;
  players = new Map<string, RoomPlayer>();
  game: GameState | null = null;
  gameNumber = 0;
  // 上局获胜者：记在房间而非牌局里，因为再来一局会清掉牌局
  previousWinnerId: string | null = null;
  // 单人模式（ADR 0017）：不对外，谁也加入不了；再来一局不回大厅阶段，直接开下一局
  solo = false;
  // 公开房间（CONTEXT.md）：快速加入的人可能被分进来。多人模式开的房间由 index.ts 设成公开，房主在大厅阶段可改；单人模式、教程和 Claude 对战房一直是 false
  open = false;
  // 教程（ADR 0018）：停在剧本的第几步（TUTORIAL_STEPS 的下标），教程外为 null。教程房间同时是单人模式的隐藏房间
  tutorialStep: number | null = null;
  // 教程的第几课：决定起手牌和牌堆，步骤从这一课的第一步走起
  private tutorialLesson: TutorialLesson = 0;
  // 按下「继续」后电脑玩家的剧本出招还没出完：这期间再按「继续」不算数
  private tutorialPlaying = false;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private computerTimers = new Map<string, ReturnType<typeof setTimeout>>();
  // 电脑还没发出的表态和对质时的对准。speechTimers 说的是眼前的事，换阶段或换行动者就清掉；
  // lastingTimers 是自带 current 的表态（到点自己判断还算不算数）和赛后的表态、揭晓，只在回到大厅、空房时清
  private speechTimers = new Set<ReturnType<typeof setTimeout>>();
  private lastingTimers = new Set<ReturnType<typeof setTimeout>>();
  // 本局通过校验的全部表态（真人和电脑的，按时间先后）：电脑「听到」的就是这些，开局清空
  private heard: Heard[] = [];
  // 本局最近一次声称时 heard 已有几条（表 5 看这次声称以来自己说过什么）
  private claimHeard = 0;
  // 每位电脑上次看时已成立的回合外局势（表 6），开局清空：同一局势只在刚出现时给一次机会
  private offTurnHeld = new Map<string, ReadonlySet<string>>();
  // 电脑玩家本局的性格，和它的局内记忆所依据的本局公开事件：每次开局重抽、清空，不带到下一局
  private temperaments = new Map<string, Temperament>();
  private gameEvents: GameEvent[] = [];
  // 电脑玩家本局交换时放回牌堆的牌：只有它自己看得到，和真人坐在这个座位上能记住的一样。开局时每位电脑一份空的
  private returned = new Map<string, Returned[]>();
  private lastFocusAt = 0;
  // ponytail: 离开房间的玩家不删条目；一个房间至多几位玩家、空房 5 分钟后整个回收，不值得在每条移除路径上清理
  private lastReactionAt = new Map<string, number>();
  // 房主移出的座位：id → secret。离线时被移出的人页面还记着身份，重连时凭它认出来、告诉他被移出了，不当作新玩家再坐回来
  private kicked = new Map<string, string>();
  private deadlineAt: number | null = null;
  // 这一局坐着 AI 玩家：全桌时限放宽，胜者记房间胜场。开局时定，中途 AI 离开也不变
  relaxed = false;
  // 眼下这个决定的编号，换阶段或换行动者就加一：AI 玩家出招时带回来，来晚了的一招不会落到下一个决定上
  decisionId = 0;
  // 揭晓动画、背后灵、发牌展示播到几时：电脑玩家的出手顺延到它之后，AI 玩家也等到这时才拿到要作的决定
  settledAt = 0;
  // 最近一次对质揭晓的动画播到几时：这之前有人出招（例如开了减弱动效，舞台早收起），下一段计时也等别人的动画播完才算
  private revealUntil = 0;
  // 本局摘要开局时就有的部分，写出后清空：同一局不会写第二条
  private summaryStart: Pick<GameSummary, 'startedAt' | 'humans' | 'humansForfeited' | 'computers' | 'ais'> | null = null;
  private emptyTimer: ReturnType<typeof setTimeout> | null = null;
  private disconnectTimers = new Map<string, ReturnType<typeof setTimeout>>();
  private readonly computerRandom: () => number;
  private readonly speechRandom: () => number;

  constructor(
    code: string,
    hostId: string,
    private repo: GameRepository,
    private events: RoomEvents,
    private options: RoomOptions = {},
  ) {
    this.code = code;
    this.hostId = hostId;
    this.computerRandom = options.computerRandom ?? Math.random;
    this.speechRandom = options.speechRandom ?? Math.random;
  }

  claude?: ClaudeRoom;

  reserveClaude() {
    return this.claude ??= new ClaudeRoom(this, () => this.events.onBroadcast(this, []), () => this.returnToLobby());
  }

  joinClaude(account: string, name: string, socketId: string, reconnect?: { id: string; secret: string }): JoinResult {
    const c = this.claude;
    if (!c) throw new ClientError({ code: 'roomNotFound' });
    const owner = [...this.players.values()].find(p => p.toyOpenId === account);
    if (reconnect) {
      if (!owner || owner.id !== reconnect.id || owner.secret !== reconnect.secret) throw new ClientError({ code: 'roomNotFound' });
      return this.joinPlayer(owner.name, socketId, reconnect);
    }
    if (!c.online) throw new ClientError({ code: 'claudeOffline' });
    if (owner) throw new ClientError({ code: 'illegalIntent' });
    if (c.status().full) throw new ClientError({ code: 'roomFull', params: { maximum: MAX_WATCHERS } });
    const player = this.addPlayer(name, socketId, undefined, account);
    if (!this.game) c.watch(player, false);
    return { kind: 'new', player };
  }

  get playerList(): LobbyPlayer[] {
    return [...this.players.values()].map((p) => ({
      id: p.id,
      name: p.name,
      isHost: p.id === this.hostId,
      connected: p.connected || p.isComputer, // 名单上的 connected 只用来标离线，电脑玩家从不离线
      isPreviousWinner: p.id === this.previousWinnerId,
      isComputer: p.isComputer,
      ...(p.strength && { strength: p.strength }),
      ...(p.watching && { watching: true as const }),
      ...(p.model && { model: p.model }),
      ...(p.wins && { wins: p.wins }),
    }));
  }

  // 占座位的玩家，按加入先后：只观战的不算。牌局中进来观战的人也算，下一局他要入座
  private get seated(): RoomPlayer[] {
    return [...this.players.values()].filter((p) => !p.watching);
  }

  // 新加的电脑玩家一律普通，强度由房主之后逐个改
  addComputer(playerId: string, socketId: string): void {
    this.requireLobbyHost(playerId, socketId);
    if (this.seated.length >= MAX_PLAYERS) {
      throw new ClientError({ code: 'roomFull', params: { maximum: MAX_PLAYERS } });
    }
    this.seatComputer('standard');
    this.events.onBroadcast(this, []);
  }

  private seatComputer(strength: Strength): void {
    const free = (taken: RoomPlayer[]) => COMPUTER_NAMES.find((n) => !taken.some((p) => p.name === n));
    const name = free([...this.players.values()]) ?? free(this.seated.filter((p) => p.isComputer))!;
    const p: RoomPlayer = { id: genId(), secret: genSecret(), name, socketId: '', connected: false, isComputer: true, strength, watching: false, wins: 0 };
    this.players.set(p.id, p);
  }

  // 单人模式：在新房间里入座真人，按人数（含自己，已由 parseClientIntent 限在 2～MAX_PLAYERS）坐满同一强度的电脑玩家。
  // 不推送：传输层先给这条连接 joined，再开局，客户端一路收到的都是开局的消息
  seatSolo(name: string, socketId: string, seats: number, strength: Strength): RoomPlayer {
    const p = this.addPlayer(name, socketId);
    for (let i = 1; i < seats; i++) this.seatComputer(strength);
    this.solo = true;
    return p;
  }

  // 教程：你加上名字表前两位（Ada、Alan）普通强度的电脑玩家。startTutorial 只带第几课，你的名字固定
  seatTutorial(socketId: string, lesson: TutorialLesson = 0): RoomPlayer {
    const p = this.seatSolo(TUTORIAL_HUMAN_NAME, socketId, TUTORIAL_LESSONS[lesson].hands.length, 'standard');
    this.tutorialLesson = lesson;
    this.tutorialStep = TUTORIAL_LESSONS[lesson].first;
    return p;
  }

  removeComputer(playerId: string, socketId: string, computerId: string): void {
    this.requireLobbyHost(playerId, socketId);
    this.removePlayer(this.requireComputer(computerId).id);
    this.events.onBroadcast(this, []);
  }

  // 房主在大厅阶段把别的真人玩家移出房间（离线的也行）。返回被移出的玩家，由调用方通知他的连接
  kickPlayer(playerId: string, socketId: string, targetId: string): RoomPlayer {
    this.requireLobbyHost(playerId, socketId);
    if (this.claude) throw new ClientError({ code: 'illegalIntent' });
    const target = this.players.get(targetId);
    if (!target || target.isComputer || target.id === playerId) throw new ClientError({ code: 'illegalIntent' });
    this.kicked.set(target.id, target.secret);
    this.removePlayer(target.id);
    this.events.onBroadcast(this, []);
    return target;
  }

  setOpen(playerId: string, socketId: string, open: boolean): void {
    this.requireLobbyHost(playerId, socketId);
    if (this.claude) throw new ClientError({ code: 'illegalIntent' });
    this.open = open;
    this.events.onBroadcast(this, []);
  }

  // 大厅阶段真人给自己改，房间里有 AI 玩家时才能改成只观战；AI 玩家走了，已经只观战的人不变，随时能回来入座。
  // 只观战就让出座位，回来入座时和新加入的人一样，满座由最后加入的电脑玩家让座
  setWatching(playerId: string, socketId: string, watching: boolean): void {
    this.requireCurrentConnection(playerId, socketId);
    if (this.claude) {
      this.claude.watch(this.players.get(playerId)!, watching);
      return this.events.onBroadcast(this, []);
    }
    if (this.game || this.solo) throw new ClientError({ code: 'illegalIntent' });
    const p = this.players.get(playerId)!;
    if (p.watching === watching) return;
    if (!watching) this.makeRoomForHuman();
    else if (![...this.players.values()].some((q) => q.model)) throw new ClientError({ code: 'illegalIntent' });
    else if (this.players.size - this.seated.length >= MAX_WATCHERS) throw new ClientError({ code: 'roomFull', params: { maximum: MAX_WATCHERS } });
    p.watching = watching;
    this.events.onBroadcast(this, []);
  }

  // AI 玩家入座（mcp.ts）：和真人凭房间码进房一样，满座时电脑让座，牌局中先观战
  seatAi(name: string, model: string, socketId: string): RoomPlayer {
    if (!isValidModelName(model)) throw new ClientError({ code: 'invalidName' });
    const p = this.addPlayer(name, socketId, model.trim());
    this.events.onBroadcast(this, []);
    return p;
  }

  // 标为离线的 AI 玩家又来调用了
  aiReturned(id: string): void {
    const p = this.players.get(id)!;
    p.connected = true;
    this.clearDisconnectTimer(id);
    this.claude?.refresh();
    this.events.onBroadcast(this, []);
  }

  // 大厅阶段给一位真人或 AI 玩家腾出座位：满座时最后加入的电脑玩家让座，没有电脑可让就是满员
  private makeRoomForHuman(): void {
    if (this.seated.length < MAX_PLAYERS) return;
    const yielding = this.seated.filter((p) => p.isComputer).pop();
    if (!yielding) throw new ClientError({ code: 'roomFull', params: { maximum: MAX_PLAYERS } });
    this.removePlayer(yielding.id);
  }

  setComputerStrength(playerId: string, socketId: string, computerId: string, strength: Strength): void {
    this.requireLobbyHost(playerId, socketId);
    const computer = this.requireComputer(computerId);
    computer.strength = strength;
    this.events.onBroadcast(this, []);
  }

  private requireComputer(computerId: string): RoomPlayer {
    const p = this.players.get(computerId);
    if (!p?.isComputer) throw new ClientError({ code: 'illegalIntent' });
    return p;
  }

  private requireLobbyHost(playerId: string, socketId: string): void {
    this.requireCurrentConnection(playerId, socketId);
    if (playerId !== this.hostId) throw new ClientError({ code: 'hostOnly' });
    if (this.game || this.claude?.early) throw new ClientError({ code: 'illegalIntent' });
  }

  // 房主移出的旧身份不能自动坐回来；正常离开或宽限期已过则按新玩家加入。
  joinPlayer(name: string, socketId: string, reconnect?: { id: string; secret: string }): JoinResult {
    if (reconnect && this.kicked.get(reconnect.id) === reconnect.secret) return { kind: 'kicked' };
    const player = reconnect && this.players.get(reconnect.id);
    if (!player || player.secret !== reconnect.secret) return { kind: 'new', player: this.addPlayer(name, socketId) };

    // 单人模式沿用开局时的名字；凭原身份重连也可保留以前允许的长昵称。
    if (this.solo) name = player.name;
    const keepsLegacyName = typeof name === 'string' && name.length <= 32 && player.name === name.trim();
    if (!isValidNickname(name) && !keepsLegacyName) throw new ClientError({ code: 'invalidName' });
    const previousSocketId = player.socketId;
    player.socketId = socketId;
    player.connected = true;
    player.name = name.trim();
    this.clearDisconnectTimer(player.id);
    this.clearEmptyTimer();
    this.handOffOfflineHost();
    return { kind: 'returning', player, previousSocketId };
  }

  addPlayer(name: string, socketId: string, model?: string, account?: string): RoomPlayer {
    if (this.claude && !account) throw new ClientError({ code: 'roomNotFound' });
    if (this.solo) throw new ClientError({ code: 'roomNotFound' });
    if (!isValidNickname(name)) throw new ClientError({ code: 'invalidName' });
    name = name.trim();
    // 新玩家：服务器生成全新 id 与 secret。牌局进行中或结束后、还没再来一局时加入的先观战（CONTEXT.md），不在这局牌局里，
    // 所以 room.players 不一定都在 game.players 里：按 isSpectator 区分。
    // 满座时最后加入的电脑玩家给真人让座。牌局中电脑还在打，等回到大厅阶段再让，这期间真人没坐满就能进来观战
    if (this.game && !this.claude) {
      if (this.seated.filter((p) => !p.isComputer).length >= MAX_PLAYERS) {
        throw new ClientError({ code: 'roomFull', params: { maximum: MAX_PLAYERS } });
      }
    } else if (!this.claude) {
      this.makeRoomForHuman();
    }
    const p: RoomPlayer = { id: genId(), secret: genSecret(), name, socketId, connected: true, isComputer: false, watching: !!this.claude, wins: 0, ...(account && { toyOpenId: account }), ...(model && { model }) };
    this.players.set(p.id, p);
    if (model) return p; // AI 玩家不算在场：不接任房主，也不让空房留得更久
    // 房主已离开或离线（含最后一人离开后空房被重新加入）：由在线的玩家接任。
    this.handOffOfflineHost();
    this.clearEmptyTimer();
    return p;
  }

  // 观战：在房间里、不在这局牌局里。牌局开始后才进来的真人，再来一局回到大厅阶段后就是普通玩家；只观战的人每局都是
  isSpectator(id: string): boolean {
    return !!this.game && !this.game.players.some((p) => p.id === id);
  }

  // 观战的人，按加入先后。传输层随牌局状态推给房间，玩家才知道有人在看
  get spectators(): { id: string; name: string }[] {
    return [...this.players.values()].filter((p) => this.isSpectator(p.id)).map(({ id, name }) => ({ id, name }));
  }

  isCurrentConnection(id: string, socketId: string): boolean {
    const p = this.players.get(id);
    return !!p && p.connected && p.socketId === socketId;
  }

  private requireCurrentConnection(id: string, socketId: string): void {
    if (!this.isCurrentConnection(id, socketId)) throw new ClientError({ code: 'illegalIntent' });
  }

  markDisconnected(id: string, socketId: string): boolean {
    if (!this.isCurrentConnection(id, socketId)) return false;
    const p = this.players.get(id)!;
    p.connected = false;
    if (this.claude?.ai === p && !this.claude.reason) this.claude.reason = '连接超时';
    this.handOffOfflineHost();
    this.events.onBroadcast(this, []);
    const t = setTimeout(() => {
      if (this.players.get(id) !== p || p.connected || p.socketId !== socketId) return;
      if (this.tutorialStep !== null) return this.destroy();
      // 游戏结束后（gameOver）断连：牌局已定胜负，forfeit 无意义，直接移除玩家让房间能排空回收。观战的人不在牌局里，也是直接移除
      if (this.claude?.ai.id === id) {
        const events = this.game && this.game.phase !== 'gameOver' ? this.forfeit(id) : [];
        this.events.onBroadcast(this, events);
      } else if (!this.game || this.game.phase === 'gameOver' || this.isSpectator(id)) {
        this.removePlayer(id);
        this.events.onBroadcast(this, []);
      } else {
        const events = this.forfeit(id);
        this.events.onBroadcast(this, events);
      }
      this.disconnectTimers.delete(id);
      if (!this.hasPresentPlayer()) this.scheduleEmptyCleanup();
    }, DISCONNECT_GRACE_MS);
    this.disconnectTimers.set(id, t);
    return true;
  }

  clearDisconnectTimer(id: string): void {
    const t = this.disconnectTimers.get(id);
    if (t) {
      clearTimeout(t);
      this.disconnectTimers.delete(id);
    }
  }

  removePlayer(id: string): void {
    this.players.delete(id);
    if (this.claude) this.lastReactionAt.delete(id);
    this.claude?.refresh();
    if (id === this.previousWinnerId) this.previousWinnerId = null;
    this.clearDisconnectTimer(id);
    if (!this.hasPresentPlayer()) this.scheduleEmptyCleanup();
    if (this.claude && !this.game) return;
    // 房主只能是真人：只剩电脑和 AI 玩家时没有房主，下一位加入的真人经 handOffOfflineHost 接任
    const heir = [...this.players.values()].find((p) => !p.isComputer && !p.model);
    if (heir && id === this.hostId) {
      this.hostId = heir.id;
      this.handOffOfflineHost();
    }
  }

  // 在场：在线，或断线但仍在宽限期内。宽限期已到而弃权的座位只是留着，不算在场。
  private isPresent(p: RoomPlayer): boolean {
    return p.connected || this.disconnectTimers.has(p.id);
  }

  // 只看真人：没有真人在场的房间照空房处理，AI 玩家不会自己把房间一直占着
  private hasPresentPlayer(): boolean {
    return [...this.players.values()].some((p) => !p.model && this.isPresent(p));
  }

  // 还有真人在打：牌局进行中且有真人未出局（断线但在宽限期内的仍存活）。不在打时房主能开局或再来一局
  private humansStillPlaying(): boolean {
    return !!this.game && this.game.phase !== 'gameOver' && this.anyoneAlive((p) => !p.isComputer && !p.model);
  }

  // 没有真人在打时房主离线：开局或再来一局的权利立即交给最早加入的在线玩家，不等宽限期。
  private handOffOfflineHost(): void {
    if (this.claude && !this.game) return this.claude.refresh();
    if (this.humansStillPlaying() || this.players.get(this.hostId)?.connected) return;
    const next = [...this.players.values()].find((p) => p.connected && !p.model);
    if (next) this.hostId = next.id;
  }

  rematch(playerId: string, socketId: string): void {
    this.requireCurrentConnection(playerId, socketId);
    if (!this.game || this.humansStillPlaying()) throw new ClientError({ code: 'illegalIntent' });
    // 教程没有再来一局，走完只回入口
    if (this.tutorialStep !== null) throw new ClientError({ code: 'invalidGameAction' });
    if (playerId !== this.hostId) throw new ClientError({ code: 'hostOnly' });
    if (this.claude) {
      if (this.game.phase === 'gameOver') throw new ClientError({ code: 'illegalIntent' });
      this.claude.finish(true);
    }
    this.returnToLobby();
    if (this.solo) this.startGame(playerId, socketId);
    else this.events.onBroadcast(this, []);
  }

  private returnToLobby(): void {
    // 中途结束的牌局不算一局，也没有获胜者：皇冠清空
    if (this.game?.phase !== 'gameOver') {
      this.previousWinnerId = null;
      this.writeSummary(null);
    }
    // 先清牌局：下面的 removePlayer 可能走到 scheduleEmptyCleanup，那里不能再看到进行中的牌局
    this.game = null;
    this.repo.delete(this.code);
    this.clearTimer(true);
    // 牌局中宽限期已到而弃权的真人玩家仍占着座位且没有计时器，不带进新的大厅阶段；电脑玩家留下。
    for (const p of [...this.players.values()]) {
      if (p !== this.claude?.ai && !p.isComputer && !this.isPresent(p)) this.removePlayer(p.id);
    }
    // 观战的人入座：座位不够时，最后加入的电脑玩家让座（同 addPlayer）。观战的人加入时真人没坐满，所以总让得出来
    if (this.claude) return this.claude.refresh();
    const computers = this.seated.filter((p) => p.isComputer);
    while (this.seated.length > MAX_PLAYERS && computers.length) this.removePlayer(computers.pop()!.id);
  }

  startGame(playerId: string, socketId: string): GameEvent[] {
    this.requireCurrentConnection(playerId, socketId);
    if (playerId !== this.hostId) throw new ClientError({ code: 'hostOnly' });
    // 只有大厅阶段能开局：牌局中或结束后要走 rematch()，它会清掉已弃权的座位。
    if (this.game) throw new ClientError({ code: 'gameAlreadyStarted' });
    this.claude?.checkStart(playerId);
    const entries = this.seated;
    if (entries.length < 2) {
      throw new ClientError({ code: 'minimumPlayers', params: { minimum: 2 } });
    }
    const tutorial = this.tutorialStep !== null;
    // 教程照剧本发牌、定牌堆顺序，你先手
    const hands = tutorial ? TUTORIAL_LESSONS[this.tutorialLesson].hands : this.options.hands;
    this.game = createGame(entries.map((p) => ({ id: p.id, name: p.name })), {
      startingPlayerId: tutorial ? entries[0].id : this.drawStartingPlayer(entries),
      ...(hands && { hands: Object.fromEntries(entries.map((p, i) => [p.id, [...hands[i]]])) }),
      ...(tutorial && { deck: [...TUTORIAL_LESSONS[this.tutorialLesson].deck] }),
    });
    this.claude?.start();
    this.gameNumber += 1;
    const computers = entries.filter((p) => p.isComputer);
    const ais = entries.flatMap((p) => p.model ?? []);
    this.relaxed = ais.length > 0;
    // 教程不写牌局摘要：剧本局不算进胜率和按人统计
    this.summaryStart = tutorial ? null : { startedAt: new Date().toISOString(), humans: entries.length - computers.length - ais.length, humansForfeited: 0, computers: computers.map((p) => p.strength!), ...(ais.length && { ais }) };
    this.temperaments = new Map(computers.map((p) => [p.id, drawTemperament(this.computerRandom, TUNINGS[p.strength!])]));
    this.gameEvents = [];
    this.revealUntil = 0;
    this.heard = [];
    this.offTurnHeld.clear();
    this.returned = new Map(computers.map((p) => [p.id, []]));
    this.repo.save(this.code, this.game);
    // 教程没有决策倒计时，电脑玩家等「继续」再按剧本出招
    if (!tutorial) {
      this.startTimer(this.limitMs!);
      this.scheduleComputers(COMPUTER_FIRST_MOVE_MS);
    }
    const events: GameEvent[] = [{ type: 'started', turnOrder: entries.map((p) => p.id) }];
    this.events.onBroadcast(this, events);
    return events;
  }

  private drawStartingPlayer(entries: RoomPlayer[]): string {
    const random = (this.options.startingPlayerRandom ?? Math.random)();
    if (!Number.isFinite(random) || random < 0 || random >= 1) {
      throw new Error('starting player random value must be between 0 and 1');
    }
    return entries[Math.floor(random * entries.length)].id;
  }

  leavePlayer(playerId: string, socketId: string): GameEvent[] {
    this.requireCurrentConnection(playerId, socketId);
    if (this.tutorialStep !== null) {
      this.destroy();
      return [];
    }
    // 牌局结束后离开不算弃权，直接移除；观战的人不在牌局里，也直接移除
    const events = this.game && this.game.phase !== 'gameOver' && !this.isSpectator(playerId) ? this.forfeit(playerId) : [];
    this.removePlayer(playerId);
    this.events.onBroadcast(this, events);
    return events;
  }

  private forfeit(id: string): GameEvent[] {
    // 先记再弃权：弃权可能当场结束牌局并写摘要，之后也分不出他是不是早就出局
    if (id === this.claude?.ai.id) this.claude.reset();
    const human = this.anyoneAlive((p) => p.id === id && !p.isComputer && !p.model);
    if (human && this.summaryStart) this.summaryStart.humansForfeited += 1;
    return this.apply((g) => forfeit(g, id));
  }

  apply(fn: (g: GameState) => GameEvent[]): GameEvent[] {
    if (!this.game) throw new ClientError({ code: 'gameNotStarted' });
    const before = this.timerKey();
    const events = fn(this.game);
    this.gameEvents.push(...events);
    this.repo.save(this.code, this.game);
    this.afterMutation(events, before);
    return events;
  }

  // 计时归属：阶段 + 该阶段要行动的玩家（失去影响力者、被质疑者或当前玩家）
  private timerKey(): string {
    const g = this.game!;
    return `${g.phase}:${g.lossToResolve?.playerId ?? g.showdown?.claimantId ?? g.currentPlayerId}`;
  }

  private afterMutation(events: GameEvent[], timerKeyBefore: string): void {
    if (!this.game) return;
    if (this.game.winnerId) {
      this.previousWinnerId = this.game.winnerId;
      // 赛后揭晓也会走到这里，只在宣布胜者的那一次记。弃权离开的人不会是胜者，所以他一定还在房间里
      if (this.relaxed && events.some((e) => e.type === 'gameOver')) this.players.get(this.game.winnerId)!.wins += 1;
      if (this.claude && events.some(e => e.type === 'gameOver')) this.claude.finish(false);
      this.writeSummary(this.game.winnerId);
    }
    this.handOffOfflineHost();
    // 教程（ADR 0018）：没有时限，电脑玩家只按剧本出招，不表态
    if (this.tutorialStep !== null) return;
    const now = Date.now();
    if (events.some((e) => e.type === 'challengeResolved')) this.revealUntil = now + REVEAL_MS;
    const reveal = Math.max(0, this.revealUntil - now);
    // 政变：被政变的人等发起者座位的背后灵播完才看到选牌界面，确认后还要播完落印才发出意图；电脑玩家没有落印，只等背后灵
    const coup = events.some((e) => e.type === 'actionChosen' && e.action === 'coup');
    // 时限从进入阶段起算：有人放弃回应、已淘汰者弃权等不换阶段也不换行动者的变化不重新计时
    if (this.timerKey() !== timerKeyBefore) {
      const phase = this.game.phase;
      if (isTimed(phase)) this.startTimer(this.limitMs! + reveal + (coup ? COUP_GHOST_MS + COUP_SEAL_MS : 0));
      else this.clearTimer();
    }
    this.scheduleComputers(reveal + (coup ? COUP_GHOST_MS : 0));
    this.scheduleSpeech(events);
  }

  private writeSummary(winnerId: string | null): void {
    if (!this.summaryStart) return;
    const p = winnerId ? this.players.get(winnerId) : null;
    const winner = winnerId ? (p?.isComputer ? 'computer' : p?.model ? 'ai' : 'human') : null;
    this.events.onGameSummary?.({ ...this.summaryStart, ...(this.claude && { claude: true }), endedAt: new Date().toISOString(), endedEarly: !winner, winner, ...(p?.model && { winnerModel: p.model }) });
    this.summaryStart = null;
  }

  // 眼下这个阶段的时限，不含揭晓动画等顺延；没有时限的阶段为 null
  get limitMs(): number | null {
    const phase = this.game?.phase;
    if (!phase || !isTimed(phase)) return null;
    const { ms } = PHASE_TIMEOUTS[phase];
    return !this.relaxed ? ms : ms === ACTION_TIMEOUT_MS ? AI_ACTION_TIMEOUT_MS : AI_WINDOW_TIMEOUT_MS;
  }

  private startTimer(ms: number): void {
    this.clearTimer();
    this.decisionId += 1;
    this.deadlineAt = Date.now() + ms;
    this.timer = setTimeout(() => this.onTimeout(), ms);
  }

  // 阶段时限、电脑出手和电脑没发出的表态一起清：换阶段或换行动者、牌局结束、回到大厅时都不留旧的电脑计时器。
  // 不带 current 的表态说的是眼前的事，换了阶段或行动者就过时了；all 连 lastingTimers 一起清（回到大厅、空房）
  private clearTimer(all = false): void {
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    this.deadlineAt = null;
    for (const t of [...this.computerTimers.values(), ...this.speechTimers, ...(all ? this.lastingTimers : [])]) clearTimeout(t);
    this.computerTimers.clear();
    this.speechTimers.clear();
    if (all) this.lastingTimers.clear();
  }

  // 电脑表态、对准和赛后揭晓的计时器：记在 speechTimers（lasting 时记在 lastingTimers）里随清除取消，出错只记日志
  private later(ms: number, fn: () => void, lasting = false): void {
    const timers = lasting ? this.lastingTimers : this.speechTimers;
    const t = setTimeout(() => {
      timers.delete(t);
      try {
        fn();
      } catch (e) {
        console.error('computer speech error', e);
      }
    }, ms);
    timers.add(t);
  }

  // 给此刻要作决定、还没排上的电脑各排一次出手。已排上的不重排：同一窗口里别人放弃不推迟它
  private scheduleComputers(extraMs: number): void {
    this.settledAt = Date.now() + extraMs;
    const g = this.game!;
    const phase = g.phase;
    if (!isTimed(phase)) return;
    const humanAlive = this.humanAlive();
    const [min, max] = COMPUTER_DELAY_MS[phase];
    // AI 玩家没得选时替它出：等得和电脑最快时一样久，桌上的人看得清发生了什么
    for (const p of this.players.values()) {
      if (!p.model || this.computerTimers.has(p.id) || !this.forcedIntent(p.id)) continue;
      this.computerTimers.set(p.id, setTimeout(() => this.playForced(p.id), (this.options.computerDelayMs?.(phase) ?? min) + extraMs));
    }
    const inquiry = phase === 'awaitingChallenge' || phase === 'awaitingBlock';
    // 声称冲着谁来只看公开信息：行动的声称冲着它的目标，阻挡的声称冲着被拦的行动者
    const aimedAt = g.challengeSubject === 'block' ? g.pending!.actorId : g.pending?.targetId;
    for (const p of this.players.values()) {
      if (!p.isComputer || this.computerTimers.has(p.id) || !this.decideComputer(p.id)) continue;
      const skew = COMPUTER_DELAY_SKEW[!inquiry ? 'otherPhases' : aimedAt === p.id ? 'aimedAtSelf' : 'aimedElsewhere'];
      const delay = this.options.computerDelayMs?.(phase) ?? (humanAlive ? min + this.computerRandom() ** skew * (max - min) : COMPUTER_SPECTATED_MS);
      this.computerTimers.set(p.id, setTimeout(() => this.computerMove(p.id), delay + extraMs));
      if (phase === 'showdown' && humanAlive) this.hesitate(p.id, delay + extraMs);
    }
  }

  // 眼下轮到这位玩家作决定、却只有一种做法，而且全桌都看得出来：只剩一张暗牌时翻牌或失去影响力，金币到了上限只剩一个对手时政变。
  // 手里两张同样的牌也只有一种做法，但别人不知道，马上替它出就泄露了手牌，所以不算
  forcedIntent(id: string): GameIntent | null {
    const g = this.game;
    const p = g?.players.find((x) => x.id === id);
    if (!g || !p?.alive) return null;
    if (g.phase === 'choosingAction' && g.currentPlayerId === id && p.coins >= FORCED_COUP_COINS) {
      const targets = g.players.filter((x) => x.alive && x.id !== id);
      return targets.length === 1 ? { type: 'chooseAction', action: 'coup', targetId: targets[0].id } : null;
    }
    if (p.hand.length !== 1) return null;
    if (g.phase === 'showdown' && g.showdown!.claimantId === id) return { type: 'revealShowdownCard', cardId: p.hand[0].id };
    if (g.phase === 'choosingLoss' && g.lossToResolve!.playerId === id) return { type: 'resolveLoss', cardId: p.hand[0].id };
    return null;
  }

  private playForced(id: string): void {
    this.computerTimers.delete(id);
    const intent = this.forcedIntent(id);
    if (!intent) return;
    try {
      this.events.onBroadcast(this, this.playIntent(id, intent));
    } catch (e) {
      console.error('forced move error', e);
    }
  }

  // 座位上还有没被淘汰的真人或 AI 玩家（只观战的不算）；没有时只剩旁观，电脑 1 秒一步
  private humanAlive(): boolean {
    return this.anyoneAlive((p) => !p.isComputer);
  }

  private anyoneAlive(who: (p: RoomPlayer) => boolean): boolean {
    return [...this.players.values()].some((p) => who(p) && this.game!.players.find((gp) => gp.id === p.id)?.alive);
  }

  // 对质翻牌前的犹豫（#58）：翻牌前在自己的暗牌之间游移几次，最后落在要翻的那张上，停一下再翻；翻牌时刻不变。
  // 游移的顺序和时刻只抽发言随机源、只看暗牌张数（公开），与暗牌无关；落点到点才决定，就是马上翻开的那张
  private hesitate(id: string, revealInMs: number): void {
    const handSize = this.game!.players.find((p) => p.id === id)!.hand.length;
    const landAt = revealInMs - LAND_HOLD_MS;
    if (landAt < 0) return;
    const focusAt = (at: number, slot: () => number | undefined) =>
      this.later(at, () => {
        const s = slot();
        const focus = s === undefined ? null : this.aim(id, s);
        if (focus) this.events.onShowdownFocus(this, focus);
      });
    const gap = () => WANDER_GAP_MS[0] + this.speechRandom() * (WANDER_GAP_MS[1] - WANDER_GAP_MS[0]);
    let last: number | null = null;
    for (let at = gap(), n = 0; n < WANDER_MAX && at + WANDER_GAP_MS[0] <= landAt; at += gap(), n += 1) {
      // 每次换到另一张：只剩一张时一直是它，只对准一次
      const slot: number = last === null ? Math.floor(this.speechRandom() * handSize) : (last + 1 + Math.floor(this.speechRandom() * (handSize - 1))) % handSize;
      if (slot !== last) focusAt(at, () => slot);
      last = slot;
    }
    focusAt(landAt, () => {
      const intent = this.decideComputer(id); // 对质时的决定不抽随机数，到点翻的就是这张
      return intent?.type === 'revealShowdownCard' ? this.game!.players.find((p) => p.id === id)!.hand.findIndex((c) => c.id === intent.cardId) : undefined;
    });
  }

  private decideComputer(id: string): ComputerIntent | null {
    const g = this.game;
    return g
      ? decideForSeat(g, id, this.gameEvents, { temperament: this.temperaments.get(id)!, tuning: TUNINGS[this.players.get(id)!.strength!], random: this.computerRandom, returned: this.returned.get(id)! })
      : null;
  }

  // 电脑表态（#58）：每个场景在这里认出自己的时刻，交给 speech.ts 选说什么。只读公开状态和本局公开事件
  private scheduleSpeech(events: GameEvent[]): void {
    const g = this.game!;
    // 表 2：电脑刚作出声称（含阻挡），问询窗口开着；表 3：别人作出声称，有资格质疑、还没回应的电脑试探一句，不读也不改它要不要质疑
    if (g.phase === 'awaitingChallenge' && events.some((e) => e.type === 'actionChosen' || e.type === 'blocked')) {
      const state = publicState(g);
      const claimantId = g.pending!.blockById ?? g.pending!.actorId;
      this.say(claimantId, afterOwnClaim(state, this.gameEvents, claimantId));
      for (const id of this.players.keys()) this.say(id, probe(state, this.gameEvents, id));
    }
    // 表 4：电脑成为偷窃、暗杀（问询窗口前段）或政变（宣布后）的目标
    const aimed = events.find((e) => e.type === 'actionChosen' && e.targetId);
    if (aimed?.type === 'actionChosen') this.say(aimed.targetId!, targeted(publicState(g), this.gameEvents, aimed.targetId!));
    // 表 5：结果公开后。一次结算（对质结果、失去影响力、淘汰）每位电脑一次机会，对质的结果等揭晓动画播完再说。
    // 候选看这次声称以来自己说过什么，所以声称时记下 heard 的位置（结果总在本局的某次声称之后，换局不用清）
    if (events.some((e) => (e.type === 'actionChosen' && e.claimedRole) || e.type === 'blocked')) this.claimHeard = this.heard.length;
    if (events.length > 0) {
      const state = publicState(g);
      const reveal = events.some((e) => e.type === 'challengeResolved') ? REVEAL_MS : 0;
      for (const p of this.players.values()) {
        if (!p.isComputer) continue;
        const moment = afterResult(state, this.gameEvents, events.length, this.heard.slice(this.claimHeard), p.id);
        this.say(p.id, { ...moment, delayMs: [moment.delayMs[0] + reveal, moment.delayMs[1] + reveal] });
      }
    }
    // 表 6：没轮到自己时，局势刚出现的电脑可能说一句
    if (g.phase !== 'gameOver') {
      const state = publicState(g);
      for (const p of this.players.values()) {
        if (!p.isComputer) continue;
        const { held, moment } = offTurn(state, this.gameEvents, p.id, this.offTurnHeld.get(p.id) ?? new Set());
        this.offTurnHeld.set(p.id, held);
        this.say(p.id, moment);
      }
    }
    // 表 8 和赛后揭晓：牌局刚结束
    if (events.some((e) => e.type === 'gameOver')) this.scheduleAfterGame();
  }

  // 牌局结束时 clearTimer 已清过，这里排的计时器活过 gameOver，由再来一局（returnToLobby）或空房（scheduleEmptyCleanup）取消。
  // 每位电脑在结束后 1～6 秒各醒来一次，按那时已公开的揭晓结果决定说不说；获胜的电脑按概率逐张揭晓，和真人获胜者走同一个 revealPostGameCard。
  // 时刻和揭不揭都抽发言随机源；抽几次只看暗牌张数（公开），揭晓之前改暗牌不改变任何一次抽取
  private scheduleAfterGame(): void {
    const g = this.game!;
    const later = (ms: number, fn: () => void) => this.later(ms, fn, true);
    const [min, max] = AFTER_GAME_MS;
    for (const { id } of g.players) {
      if (this.players.get(id)?.isComputer) later(min + this.speechRandom() * (max - min), () => this.say(id, afterGame(publicState(this.game!), this.gameEvents, id)));
    }
    const winnerId = g.winnerId!;
    if (!this.players.get(winnerId)?.isComputer) return;
    // 只剩一张暗牌时只抽一次；每次揭的是还没揭的第一张
    g.players.find((p) => p.id === winnerId)!.hand.forEach((_, i) =>
      later(POST_GAME_REVEAL_MS + i * POST_GAME_REVEAL_GAP_MS, () => {
        if (this.speechRandom() >= POST_GAME_REVEAL_CHANCE) return;
        const game = this.game!;
        const card = privateState(game, winnerId).hand.find((_, slot) => !game.postGameRevealedSlots.includes(slot))!;
        this.events.onBroadcast(this, this.playIntent(winnerId, { type: 'revealPostGameCard', cardId: card.id }));
      }),
    );
  }

  // 电脑抽签决定说不说；说的话到点经和真人相同的校验与限流发出。计时器随 clearTimer 一起清。
  // 带 current 的表态到点自己判断还算不算数：换阶段、换行动者不清它，顺延得再晚也不因晚到取消（截止时刻记作 Infinity）。
  // 旁观加速时（房里的真人全被淘汰）不预告；只有沉默可选时不抽签
  private say(id: string, moment: Moment): void {
    if (!this.players.get(id)?.isComputer) return;
    const options = this.humanAlive() ? moment.options : moment.options.filter(([r]) => r?.kind !== 'announcement');
    if (!options.some(([r]) => r)) return;
    const speech = speak(temper({ ...moment, options }, id, this.computerSpeech, Date.now()), this.speechRandom);
    if (!speech) return;
    this.sayLater(id, speech.reaction, speech.delayMs, moment.current ? Infinity : Date.now() + speech.delayMs, moment.current, moment.depth);
  }

  // 电脑本局已发出的表态（错峰、降温、重复降权用）
  private get computerSpeech(): Said[] {
    return this.heard.filter((h) => this.players.get(h.playerId)?.isComputer);
  }

  // 到点时离全桌上一条电脑表态太近就顺延、晚太多就取消（stagger）。顺延的计时器和原来的记在同一处，照样随清除取消
  private sayLater(id: string, reaction: Reaction, ms: number, dueAt: number, current?: Moment['current'], depth = 0): void {
    this.later(ms, () => {
      const wait = stagger(Date.now(), this.computerSpeech.at(-1)?.at, dueAt, this.speechRandom);
      if (wait === null) return;
      if (wait > 0) return this.sayLater(id, reaction, wait, dueAt, current, depth);
      // 有的话只在发送时语境还在才说（例如自己已放弃、已回应、窗口已关）
      if (current && !current(publicState(this.game!))) return;
      this.relay(id, reaction, depth);
    }, !!current);
  }

  // 到点再决定一次：这期间局面可能已变（窗口已关、已轮到别人），此刻无需它决定就什么也不做。
  // 轮到自己选行动时（表 1），决定作出后可能先预告，停顿 0.8～1.5 秒再执行留着的决定；停顿记在 computerTimers 里，
  // 换阶段、换行动者、牌局结束或作废时随 clearTimer 一起取消，所以 60 秒时限照旧。旁观加速时不预告。
  // 预告和别的表态一样降温、计入全桌错峰；它不能顺延（停顿跟着它），离上一条电脑表态太近时就不说
  private computerMove(id: string): void {
    this.computerTimers.delete(id);
    const intent = this.decideComputer(id);
    if (!intent) return;
    try {
      const now = Date.now();
      if (intent.type === 'chooseAction' && this.humanAlive() && stagger(now, this.computerSpeech.at(-1)?.at, now, this.speechRandom) === 0) {
        const speech = speak(temper(onOwnTurn(publicState(this.game!), this.gameEvents, id, intent), id, this.computerSpeech, now), this.speechRandom);
        // 被限流丢掉的预告不算说过：不停顿
        if (speech && this.relay(id, speech.reaction)) {
          this.computerTimers.set(id, setTimeout(() => this.computerAct(id, intent, true), speech.delayMs));
          return;
        }
      }
      this.computerAct(id, intent);
    } catch (e) {
      console.error('computer move error', e);
    }
  }

  // 预告的停顿之后执行（afterAnnouncement）：留着的决定已失效（目标刚弃权）就重新决定。只有目标会在停顿里失效：换阶段或换行动者已取消了停顿
  private computerAct(id: string, intent: ComputerIntent, afterAnnouncement = false): void {
    if (afterAnnouncement) this.computerTimers.delete(id);
    const targetId = intent.type === 'chooseAction' ? intent.targetId : undefined;
    // 重新决定会多抽一次 computerRandom，和不预告时的随机序列不同。有意如此：规格要求执行时决定已失效就重新决定，
    // 而目标只在预告的停顿里弃权才会走到这里
    const move = afterAnnouncement && targetId && !this.game!.players.find((p) => p.id === targetId)!.alive ? this.decideComputer(id) : intent;
    if (!move) return;
    try {
      this.events.onBroadcast(this, this.apply((g) => moveForSeat(g, id, this.gameEvents, move, this.returned.get(id)!)));
    } catch (e) {
      console.error('computer move error', e);
    }
  }

  // 本局到此为止推给全房间的事件，进房（刷新、重连、中途观战）时补发一次，记录才不从半截开始。开局只单独推 gameStarted，不在其中
  get history(): GameEvent[] {
    return this.game ? this.gameEvents.filter((e) => e.type !== 'started') : [];
  }

  // 本局通过校验的表态，seen 是当时已有几条公开事件：AI 玩家拿到的经过按它把表态插回原处
  get reactions(): readonly Heard[] {
    return this.game ? this.heard : [];
  }

  // 权威剩余时间（毫秒）供客户端渲染倒计时；无计时窗口时为 null。
  getDeadlineMs(): number | null {
    if (this.deadlineAt == null) return null;
    return Math.max(0, this.deadlineAt - Date.now());
  }

  getDeadlineAt(): number | null {
    return this.deadlineAt;
  }

  private onTimeout(): void {
    const phase = this.game?.phase;
    if (!phase || !isTimed(phase)) return;
    try {
      this.events.onBroadcast(this, this.apply(PHASE_TIMEOUTS[phase].resolve));
    } catch (e) {
      console.error('timeout error', e);
    }
  }

  // 客户端意图分发
  dispatch(playerId: string, socketId: string, intent: GameIntent): GameEvent[] {
    this.requireCurrentConnection(playerId, socketId);
    // 重复的放弃（例如双击）不改变牌局：既不报错，也不广播，免得恶意客户端借此让全房间不停重渲染
    const g = this.game;
    const window = intent.type === 'passChallenge' ? 'awaitingChallenge' : intent.type === 'passBlock' ? 'awaitingBlock' : null;
    if (window && g?.phase === window && g.passed.includes(playerId)) return [];
    if (this.tutorialStep !== null) this.requireScripted(playerId, intent);
    const events = this.playIntent(playerId, intent);
    if (this.tutorialStep !== null) this.tutorialStep += 1;
    this.events.onBroadcast(this, events);
    return events;
  }

  // 教程里你只能作剧本上的那一个决定；其余一律和不合规则的意图同样报错，牌局不动
  private requireScripted(playerId: string, intent: GameIntent): void {
    const step: TutorialStep = TUTORIAL_STEPS[this.tutorialStep!];
    if (this.tutorialPlaying || !('you' in step) || !isDeepStrictEqual(this.asScripted(playerId, intent), normalizeMove(step.you))) {
      throw new ClientError({ code: 'invalidGameAction' });
    }
  }

  // 意图换成剧本的写法比较：牌只看角色，目标只看座位
  private asScripted(playerId: string, intent: GameIntent): unknown {
    const g = this.game!;
    const role = (cardId: string) => g.players.find((p) => p.id === playerId)!.hand.find((c) => c.id === cardId)?.role;
    switch (intent.type) {
      case 'chooseAction':
        return { type: intent.type, action: intent.action, ...(intent.targetId !== undefined && { target: g.turnOrder.indexOf(intent.targetId) }) };
      case 'block':
        return { type: intent.type, role: intent.role };
      case 'revealShowdownCard':
      case 'resolveLoss':
        return { type: intent.type, role: role(intent.cardId) };
      case 'resolveExchange':
        return { type: intent.type, keep: intent.keepIds.map(role).sort() };
      case 'revealPostGameCard':
        return null;
      default:
        return { type: intent.type };
    }
  }

  // 剧本的写法换成这名电脑玩家的意图：同一角色有两张时取第一张
  private fromScripted(playerId: string, move: TutorialMove): GameIntent {
    const g = this.game!;
    const hand = [...g.players.find((p) => p.id === playerId)!.hand];
    const take = (role: Role) => hand.splice(hand.findIndex((c) => c.role === role), 1)[0].id;
    switch (move.type) {
      case 'chooseAction':
        return { type: move.type, action: move.action, targetId: move.target === undefined ? undefined : g.turnOrder[move.target] };
      case 'block':
        return { type: move.type, role: move.role };
      case 'revealShowdownCard':
      case 'resolveLoss':
        return { type: move.type, cardId: take(move.role) };
      case 'resolveExchange':
        return { type: move.type, keepIds: move.keep.map(take) };
      default:
        return { type: move.type };
    }
  }

  // 「继续」：不用你决定的步骤，电脑玩家每隔 1 秒按剧本出一招，出完停在下一步。出招期间重复按下（例如双击）不算数也不报错
  continueTutorial(playerId: string, socketId: string): void {
    this.requireCurrentConnection(playerId, socketId);
    if (this.tutorialStep === null) throw new ClientError({ code: 'illegalIntent' });
    if (this.tutorialPlaying) return;
    const step: TutorialStep = TUTORIAL_STEPS[this.tutorialStep];
    if (!('computers' in step)) throw new ClientError({ code: 'invalidGameAction' });
    this.tutorialPlaying = true;
    this.playScripted(step.computers, 0);
  }

  // 每招推送一次；最后一招和停到下一步一起推，客户端换讲解时牌局已是这一步的样子
  private playScripted(moves: Extract<TutorialStep, { computers: unknown }>['computers'], i: number, events: GameEvent[] = []): void {
    if (i === moves.length) {
      this.tutorialPlaying = false;
      this.tutorialStep! += 1;
      this.events.onBroadcast(this, events);
      return;
    }
    if (i > 0) this.events.onBroadcast(this, events);
    this.later(TUTORIAL_MOVE_MS, () => {
      const id = this.game!.turnOrder[moves[i].seat];
      this.playScripted(moves, i + 1, this.playIntent(id, this.fromScripted(id, moves[i].move)));
    });
  }

  // 真人意图、教程剧本出招和赛后揭晓落到牌局上：规则错误翻成给客户端的错误
  private playIntent(playerId: string, intent: GameIntent): GameEvent[] {
    try {
      return this.apply((g) => applyIntent(g, playerId, intent));
    } catch (error) {
      if (error instanceof GameRuleError) {
        throw new ClientError({ code: 'invalidGameAction' }, { cause: error });
      }
      throw error;
    }
  }

  // 对质悬停同步：校验后返回 { slot } 交给传输层转发（slot 为 null 表示不再对准任何牌）；不该转发时返回 null。
  // 比客户端节流还密的消息直接丢弃，挡住刷屏；转发不进牌局状态。
  focusShowdownCard(playerId: string, socketId: string, slot: number | null): { slot: number | null } | null {
    this.requireCurrentConnection(playerId, socketId);
    return this.aim(playerId, slot);
  }

  // 对准的内核，不看连接：电脑没有连接，走这里而不伪造 socket
  private aim(playerId: string, slot: number | null): { slot: number | null } | null {
    const g = this.game;
    if (g?.phase !== 'showdown' || g.showdown?.claimantId !== playerId) return null;
    const handSize = g.players.find((p) => p.id === playerId)!.hand.length;
    if (slot !== null && slot >= handSize) throw new ClientError({ code: 'illegalIntent' });
    const now = Date.now();
    if (now - this.lastFocusAt < FOCUS_MIN_INTERVAL_MS) return null;
    this.lastFocusAt = now;
    return { slot };
  }

  // 真人表态：校验后经 onReaction 发给整个房间（含发送者），也返回 { playerId, reaction }；不进牌局状态。
  // 形状和预设内容已由 parseClientIntent 检查；行动预告和点名的目标不对报错；客户端点下去时还合法、到服务器时已过时的（目标刚被淘汰、自己刚被淘汰、牌局刚结束）静默丢弃，
  // 不给一条不改变牌局的表态弹错误
  react(playerId: string, socketId: string, reaction: Reaction): { playerId: string; reaction: Reaction } | null {
    this.requireCurrentConnection(playerId, socketId);
    // 教程里没有表态：剧本外的意图，也免得电脑玩家接话
    if (this.tutorialStep !== null) throw new ClientError({ code: 'invalidGameAction' });
    return this.relay(playerId, reaction);
  }

  // 表态的内核，不看连接：电脑没有连接，走这里而不伪造 socket。通过的经 onReaction 发给整个房间
  // depth 是接话的层数（只在服务器里记）：真人的和电脑起头的是 0
  private relay(playerId: string, reaction: Reaction, depth = 0): { playerId: string; reaction: Reaction } | null {
    const g = this.game;
    if (!g) throw new ClientError({ code: 'gameNotStarted' });
    // 观战的人没有座位，表态没处显示，静默丢弃
    if (this.isSpectator(playerId)) return null;
    if (reaction.kind === 'announcement' || reaction.kind === 'callout') {
      const target = g.players.find((p) => p.id === reaction.targetId);
      const shapeOk = reaction.kind === 'callout' || needsTarget(reaction.action) ? !!target && target.id !== playerId : reaction.targetId === undefined;
      if (!shapeOk) throw new ClientError({ code: 'illegalIntent' });
      if (target && !target.alive) return null;
    }
    // 被淘汰的人和结束的牌局没有下一步行动可预告、没有角色可声称，也不再给牌局出主意
    const phrasesOnly = g.phase === 'gameOver' || !g.players.find((p) => p.id === playerId)?.alive;
    if (phrasesOnly && reaction.kind !== 'phrase') return null;
    // 比冷却还密的直接丢弃，挡住刷屏；不回错误，与对质悬停一致
    const now = Date.now();
    if (now - (this.lastReactionAt.get(playerId) ?? -Infinity) < REACTION_MIN_INTERVAL_MS) return null;
    this.lastReactionAt.set(playerId, now);
    const relayed = { playerId, reaction };
    this.events.onReaction(this, relayed);
    const heard = { ...relayed, at: now, depth, seen: this.gameEvents.length };
    this.heard.push(heard);
    this.answer(heard);
    return relayed;
  }

  // 接话（表 7）：每条通过校验的表态，其余电脑都听到，各自从公开语境判断要不要回一句。行动策略不听表态
  private answer(to: Heard): void {
    const state = publicState(this.game!);
    for (const id of this.players.keys()) this.say(id, replyTo(state, this.gameEvents, this.heard, to, id));
  }

  getPublicState() {
    return this.game ? publicState(this.game) : null;
  }

  getPrivateState(playerId: string) {
    if (!this.game) return null;
    // 防御：玩家不在牌局中时返回 null 而非抛错，避免 broadcast 因脏数据拖垮服务器。
    if (!this.game.players.some((p) => p.id === playerId)) return null;
    return privateState(this.game, playerId);
  }

  // 控制台看的完整状态（含暗牌、牌堆、电脑性格），只读；不带重连凭证和连接 id。
  // 分档供部署检查：busy 有真人或 AI 玩家在打（断线在宽限期内的仍算），waiting 大厅或赛后有真人在场，idle 只剩电脑在打或没人
  consoleSnapshot() {
    const humanPresent = this.hasPresentPlayer();
    const tier: Tier = this.game && this.game.phase !== 'gameOver' && this.humanAlive() ? 'busy' : humanPresent && (!this.game || this.game.phase === 'gameOver') ? 'waiting' : 'idle';
    return {
      code: this.code,
      ...(this.claude && { claude: { ...this.claude.view(), reason: this.claude.reason } }),
      solo: this.solo,
      tutorial: this.tutorialStep !== null,
      phase: this.game?.phase ?? 'lobby',
      tier,
      hostId: this.hostId,
      gameNumber: this.gameNumber,
      players: [...this.players.values()].map((p) => ({
        id: p.id,
        name: p.name,
        isComputer: p.isComputer,
        connected: p.connected,
        present: this.isPresent(p),
        ...(this.claude && p.watching && { watching: true }),
        ...(p.toyOpenId && { bilibili: true }),
        ...(p.model && { model: p.model }),
        ...(p.strength && { strength: p.strength }),
        ...(this.temperaments.has(p.id) && { temperament: this.temperaments.get(p.id) }),
      })),
      game: this.game,
    };
  }

  // 教程房间不留（ADR 0018）：离开或宽限期过了就整个回收，不走弃权，没出完的剧本出招一并取消
  private destroy(): void {
    this.clearTimer(true);
    for (const id of [...this.disconnectTimers.keys()]) this.clearDisconnectTimer(id);
    this.clearEmptyTimer();
    this.repo.delete(this.code);
    this.events.onEmpty(this);
  }

  // 有人加入就重置空房计时，房间再次变空时重新计满 5 分钟。
  private clearEmptyTimer(): void {
    if (this.emptyTimer) clearTimeout(this.emptyTimer);
    this.emptyTimer = null;
  }

  // 调用时房间里已没有在场的真人。进行中的牌局作废，回到大厅阶段（同再来一局：电脑留座，弃权的真人座位移除），
  // 电脑不会靠计时器把空房一直打下去。不留着牌局等人重连：离开的人已被移除，宽限期到的人座位也随之移除，
  // 凭旧凭证回来只能作为新玩家进大厅，不会接上一局作废的牌局（不新增 #49、#51 那类沿用失效状态的路径）。
  private scheduleEmptyCleanup(): void {
    if (this.claude) {
      this.claude.reset();
      if (this.game && this.game.phase !== 'gameOver') this.claude.finish(true);
    }
    if (this.game && this.game.phase !== 'gameOver') this.returnToLobby();
    // 已结束的牌局留到有人回来或回收，但没人听了：赛后还没发出的表态和揭晓一并取消
    else this.clearTimer(true);
    if (this.claude || this.emptyTimer) return;
    this.emptyTimer = setTimeout(() => {
      if (!this.hasPresentPlayer()) {
        this.repo.delete(this.code);
        this.events.onEmpty(this);
      }
      this.emptyTimer = null;
    }, 5 * 60_000); // 无人在场 5 分钟后清理
  }
}

// 快速加入挑哪个房间：公开、还在大厅阶段、有在线的真人在等、真人没坐满（电脑会让座）、没把这条连接移出过（skip）。
// 真人多的优先，凑齐一桌更快；一样多时挑先开的（rooms 按建房顺序排）
export function pickQuickJoinRoom(rooms: Iterable<Room>, skip?: ReadonlySet<string>): Room | undefined {
  let best: Room | undefined;
  let bestHumans = 0;
  for (const room of rooms) {
    const humans = humansWaiting(room, skip);
    if (humans <= bestHumans) continue;
    best = room;
    bestHumans = humans;
  }
  return best;
}

// 入口显示的「N 个公开房间在等人」：快速加入此刻能把这条连接分进去的房间数
export function countQuickJoinRooms(rooms: Iterable<Room>, skip?: ReadonlySet<string>): number {
  return [...rooms].filter((room) => humansWaiting(room, skip) > 0).length;
}

// 房间里在等人凑桌的真人数；快速加入进不去的房间是 0
function humansWaiting(room: Room, skip?: ReadonlySet<string>): number {
  if (!room.open || room.game || skip?.has(room.code)) return 0;
  // 只观战的人不算在等人凑桌；AI 玩家占座位，但不算在等人的真人
  const taken = [...room.players.values()].filter((p) => !p.isComputer && !p.watching);
  const humans = taken.filter((p) => !p.model);
  return taken.length < MAX_PLAYERS && humans.some((p) => p.connected) ? humans.length : 0;
}
