import type { ClaudeLobby, ActionType, Card, GameEvent, LobbyPlayer, PublicState, Reaction, Role, ServerMessage } from '@coup/shared';
import type { NoticeDescriptor } from './localization.ts';
import { awaitingMe, type LogEntry } from './narration.ts';

const LOG_LIMIT = 500;

export interface CountdownSnapshot {
  remainingMs: number | null;
  deadlineAt: number | null;
  receivedAt: number;
  limitMs?: number; // 有 AI 玩家的牌局里这个阶段的时限，别的牌局不带
}

// 发牌展示：开局所发的牌。对质里换的牌在对质舞台上展示。
export type Showcase = { kind: 'deal'; cards: Card[] };

// 对质舞台：进入对质时打开，揭晓后留到动画播完由舞台自己关闭（ShowdownStage 的 onDone）。
export interface ShowdownView {
  id: number; // 每场对质唯一（取开场时的记录序号），舞台以它为 key，连续两场对质也会重新挂载
  challengerId: string;
  claimantId: string;
  role: Role;
  slots: number; // 被质疑者翻牌前的暗牌数（舞台上放大展示的牌数）
  hand: Card[] | null; // 自己是被质疑者时，翻牌前的手牌（牌面朝自己）
  focus: number | null; // 被质疑者当前对准的牌位（悬停同步）
  reveal: { slot: number; role: Role; truth: boolean } | null;
  newCard: Card | null; // 自己质疑失败后在原牌位换来的新牌
  suddenDeath: boolean; // 生死对质（CONTEXT.md）：开场时双方都只剩 1 点影响力；开场定下，翻牌后有人掉牌也不变
}

// 座位动效：一次性的，只由实时事件产生（重连时服务器不重放事件，所以不会补播）。id 取事件的记录序号。
export type SeatMotion =
  // total 是变动后的钱数：事件先到、牌局状态后到（对质后放出来的则相反），座位逐枚计数时不能靠当时的状态猜起点。
  // 偷窃时两条各记对方：偷窃者那条的 from 是被偷者，被偷者那条的 to 是偷窃者，金币从一个座位飞到另一个座位
  | { id: number; playerId: string; kind: 'coins'; delta: number; total: number; from?: string; to?: string }
  // honest：自己声称、手里正好有这个角色（只有本机知道，别人的屏幕上永远是普通背后灵）
  | { id: number; playerId: string; kind: 'ghost'; role: Role; honest: boolean }
  // 政变：发起者座位上的纹章玫瑰背后灵。不看故事，每次政变都放；到 COUP_GHOST_MS 由 App 收掉，不等动画回调
  | { id: number; playerId: string; kind: 'coup'; targetId: string };

// 提示条（CONTEXT.md）：id 递增，过渡动画和到点收起靠它对号
export interface TransientNoticeState {
  id: number;
  descriptor: NoticeDescriptor;
}

// 表态：每位玩家最多一条，新的顶掉旧的，停留时长到了自己消失。at 为收到时的 performance.now()，计时从它算起
export interface ReactionBubble {
  id: number;
  reaction: Reaction;
  at: number;
}

// 最近一条表态单独留着给读屏朗读：铭牌上的表态过期时不能让更早的一条被重新朗读
export interface LatestReaction extends ReactionBubble {
  playerId: string;
}

// 房间会话：服务器下发的「这个房间」的状态，加上随牌局一起重置的本地选择。
export interface Session {
  claude?: ClaudeLobby;
  roomCode: string | null;
  playerId: string;
  hostId: string;
  players: LobbyPlayer[];
  open: boolean; // 公开房间（CONTEXT.md）：大厅里房主的可见度开关按它显示
  publicState: PublicState | null;
  // 观战的人（CONTEXT.md）：牌局开始后才进来的，随牌局状态到；自己也可能在里面
  spectators: { id: string; name: string }[];
  hand: Card[];
  log: LogEntry[];
  nextLogId: number;
  countdown: CountdownSnapshot | null;
  tunnelUrl: string | null;
  canStartTunnel: boolean;
  tunnelLoading: boolean;
  solo: boolean; // 单人模式（ADR 0017）：不显示房间码和加入链接；教程也是
  tutorialStep: number | null; // 教程（ADR 0018）停在剧本第几步，教程外为 null；随手牌一起到
  // 「继续」已在这一步按过，等下一步到来（服务器不回执）。断线时按下的被 send 丢弃，所以每次（重新）进房都清掉
  continuedStep: number | null;
  gameNumber: number; // 记录属于房间里的第几局
  selectedAction: ActionType | null;
  // 下一份手牌到达时要展示的发牌类型
  awaitingShowcase: Showcase['kind'] | null;
  showcase: Showcase | null;
  showdown: ShowdownView | null;
  motions: SeatMotion[]; // 每个座位每种至多一条，新的替换旧的
  heldMotions: SeatMotion[]; // 对质那一批的动效：舞台挡着座位，收起后再放
  // 每位玩家的故事（CONTEXT.md）：最近一次实际交换以来声称过的角色，只有不在故事里的才是新声称、才放背后灵。
  // 从本局实时事件累积；刷新页面后从空开始，每人第一次再声称会重放一次（有意的简化：服务器不补发事件历史）
  stories: Record<string, Role[]>;
  notice: TransientNoticeState | null; // 正在显示的提示条
  noticeQueue: TransientNoticeState[];
  nextNoticeId: number;
  reactions: Record<string, ReactionBubble>; // 铭牌上的表态，按座位
  latestReaction: LatestReaction | null;
  nextReactionId: number;
}

export const initialSession: Session = {
  roomCode: null,
  playerId: '',
  hostId: '',
  players: [],
  open: false,
  publicState: null,
  spectators: [],
  hand: [],
  log: [],
  nextLogId: 0,
  countdown: null,
  tunnelUrl: null,
  canStartTunnel: false,
  tunnelLoading: false,
  solo: false,
  tutorialStep: null,
  continuedStep: null,
  gameNumber: 0,
  selectedAction: null,
  awaitingShowcase: null,
  showcase: null,
  showdown: null,
  motions: [],
  heldMotions: [],
  stories: {},
  notice: null,
  noticeQueue: [],
  nextNoticeId: 1,
  reactions: {},
  latestReaction: null,
  nextReactionId: 1,
};

// 会话重置时 id 计数不归零：旧的提示条和表态可能还在滑走，同 id 的新一条不会重新挂载
function restarted(s: Session): Session {
  return { ...initialSession, nextNoticeId: s.nextNoticeId, nextReactionId: s.nextReactionId };
}

// now 为收到消息时的 performance.now()，用于倒计时按实际经过时间递减。
// 一次状态变化的消息顺序见 server/src/push.ts 的 publish()：gameStarted 或 events → publicState → 各人的 privateState。
export function reduceSession(s: Session, msg: ServerMessage, now: number): Session {
  switch (msg.type) {
    case 'joined':
      // 重连时离线期间牌局可能已推进：只沿用紧接着会被 publicState / privateState 刷新的牌桌与记录，其余（对质舞台、目标选择等）一律重置
      return {
        ...restarted(s),
        publicState: s.publicState,
        spectators: s.spectators,
        hand: s.hand,
        tutorialStep: s.tutorialStep,
        // 离线期间再来一局并已开局（错过了 lobby 与 gameStarted）：上一局的记录不能带进这一局
        log: msg.gameNumber === s.gameNumber ? s.log : [],
        stories: msg.gameNumber === s.gameNumber ? s.stories : {},
        nextLogId: s.nextLogId,
        gameNumber: msg.gameNumber,
        countdown: s.countdown,
        roomCode: msg.roomCode,
        playerId: msg.playerId,
        hostId: msg.hostId,
        claude: msg.claude,
        players: msg.players,
        tunnelUrl: msg.tunnelUrl ?? null,
        canStartTunnel: msg.canStartTunnel,
        solo: msg.solo,
      };
    case 'lobby':
      // 服务器只在大厅阶段发送 lobby：再来一局后清掉上一局的牌桌。
      return {
        ...s,
        hostId: msg.hostId,
        claude: msg.claude,
        players: msg.players,
        open: msg.open,
        publicState: null,
        spectators: [],
        countdown: null,
        hand: [],
        log: [],
        selectedAction: null,
        awaitingShowcase: null,
        showcase: null,
        showdown: null,
        motions: [],
        heldMotions: [],
        stories: {},
      };
    case 'gameStarted':
      // 上一局没放完的提示条不带进新一局
      return {
        ...withNotices({ ...s, noticeQueue: [] }, [{ key: 'gameStarted' }]),
        log: [],
        nextLogId: 0,
        gameNumber: msg.gameNumber,
        awaitingShowcase: 'deal',
        motions: [],
        heldMotions: [],
        stories: {},
        // 上一局结束后说的短语不留到新一局
        reactions: {},
        latestReaction: null,
      };
    case 'publicState': {
      // 牌局结束或自己被淘汰：手里已没有可看的牌，收起发牌展示
      const out = msg.state.phase === 'gameOver' || msg.state.players?.find((p) => p.id === s.playerId)?.alive === false;
      const spectators = msg.spectators ?? [];
      // 有人新进来观战时弹一条提示：刚进房（还没有牌桌）时房里已有的不算，自己进来观战也不算
      const arrived = s.publicState ? spectators.filter((x) => x.id !== s.playerId && !s.spectators.some((y) => y.id === x.id)) : [];
      return {
        ...withNotices(s, arrived.map(({ name }) => ({ key: 'spectatorJoined' as const, name }))),
        hostId: msg.hostId,
        claude: msg.claude,
        publicState: msg.state,
        spectators,
        showcase: out ? null : s.showcase,
        showdown: showdownFor(s, msg.state),
        // 默认行动等情况换了回合：收起没提交的目标选择，免得下回合还停在旧的选择上
        selectedAction: msg.state.phase === 'choosingAction' && msg.state.currentPlayerId === s.publicState?.currentPlayerId ? s.selectedAction : null,
        countdown: { remainingMs: msg.remainingMs, deadlineAt: msg.deadlineAt, receivedAt: now, ...(msg.limitMs && { limitMs: msg.limitMs }) },
      };
    }
    case 'privateState': {
      return {
        ...s,
        hand: msg.hand,
        tutorialStep: msg.tutorialStep,
        awaitingShowcase: null,
        showcase: s.awaitingShowcase === 'deal' ? { kind: 'deal', cards: msg.hand } : s.showcase,
        showdown: s.showdown && showdownWithHand(s.showdown, msg.hand),
      };
    }
    case 'events': {
      const entries = msg.events.map((event, i) => ({ id: s.nextLogId + i, event }));
      const resolved = msg.events.find((e) => e.type === 'challengeResolved');
      const { motions, stories } = seatMotions(s, entries);
      return {
        ...withNotices(s, eventNotices(msg.events, s.playerId)),
        stories,
        ...(resolved ? { heldMotions: withMotions(s.heldMotions, motions) } : { motions: withMotions(s.motions, motions) }),
        log: [...s.log, ...entries].slice(-LOG_LIMIT),
        nextLogId: s.nextLogId + entries.length,
        // 已揭晓的舞台不再换揭晓结果：动画中途换掉会让它的结束回调永远不触发，舞台挡住整局（下一场对质在动画期间已结束）
        showdown: s.showdown && !s.showdown.reveal && resolved ? { ...s.showdown, reveal: { slot: resolved.slot, role: resolved.role, truth: resolved.truth } } : s.showdown,
      };
    }
    case 'history': {
      // 进房时服务器补发的本局事件：整段换掉记录（编号和一路收到的一致），声称过的角色照样记下，但不弹提示、不播动效
      const entries = msg.events.map((event, i) => ({ id: i, event }));
      // 只截短显示的记录。较早的声称在玩家换牌前仍然有效。
      const { stories } = seatMotions({ ...s, stories: {} }, entries);
      return { ...s, log: entries.slice(-LOG_LIMIT), nextLogId: entries.length, stories };
    }
    case 'showdownFocus':
      return s.showdown && !s.showdown.reveal ? { ...s, showdown: { ...s.showdown, focus: msg.slot } } : s;
    case 'error':
      // 连接已不在房间里（房间已释放；或重连时座位已被移出、牌局已开始或房间已满）：会话随之结束，退回入口。
      return msg.inRoom ? { ...s, tunnelLoading: false } : restarted(s);
    case 'tunnelUrl':
      return { ...s, tunnelUrl: msg.url, tunnelLoading: false };
    case 'left':
      return restarted(s);
    case 'operatorNotice': // 不属于房间会话，App 自己管
      return s;
    case 'reaction': {
      const bubble = { id: s.nextReactionId, reaction: msg.reaction, at: now };
      return {
        ...s,
        reactions: { ...s.reactions, [msg.playerId]: bubble },
        latestReaction: { ...bubble, playerId: msg.playerId },
        nextReactionId: s.nextReactionId + 1,
      };
    }
  }
}

// 本地动作：界面上的操作和到点的计时器派发，和服务器消息走同一个 reducer
export type SessionAction =
  | { type: 'message'; msg: ServerMessage; now: number }
  | { type: 'selectAction'; action: ActionType | null }
  | { type: 'closeShowcase' }
  | { type: 'closeShowdown' } // 对质舞台播完（ShowdownStage 的 onDone）
  | { type: 'motionDone'; id: number }
  | { type: 'tunnelLoading' }
  | { type: 'continueTutorial' }
  | { type: 'releaseNotice' } // 两条之间的间隔到了
  | { type: 'dismissNotice'; id: number } // 停留时长到了
  // 收起某个座位的表态。给了 id：到点自动消失，只在仍是这一条时收起，不误删新顶上来的；不给：玩家点掉，不论哪一条
  | { type: 'dismissReaction'; playerId: string; id?: number };

export function sessionReducer(s: Session, a: SessionAction): Session {
  switch (a.type) {
    case 'message':
      return reduceSession(s, a.msg, a.now);
    case 'selectAction':
      return { ...s, selectedAction: a.action };
    case 'closeShowcase':
      return { ...s, showcase: null };
    case 'closeShowdown':
      return closeShowdown(s);
    case 'motionDone':
      return dropMotion(s, a.id);
    case 'tunnelLoading':
      return { ...s, tunnelLoading: true };
    case 'continueTutorial':
      return { ...s, continuedStep: s.tutorialStep };
    case 'releaseNotice':
      // 一条滑走后才放下一条；舞台挡着牌桌时先压住
      if (s.notice || noticeHeld(openStages(s)) || !s.noticeQueue.length) return s;
      return { ...s, notice: s.noticeQueue[0], noticeQueue: s.noticeQueue.slice(1) };
    case 'dismissNotice':
      return s.notice?.id === a.id ? { ...s, notice: null } : s;
    case 'dismissReaction': {
      const bubble = s.reactions[a.playerId];
      if (!bubble || (a.id !== undefined && bubble.id !== a.id)) return s;
      const { [a.playerId]: _dropped, ...reactions } = s.reactions;
      // 读屏文字随铭牌一起清掉：否则之后切换语言会把这条旧表态再读一遍
      return { ...s, reactions, latestReaction: s.latestReaction?.id === bubble.id ? null : s.latestReaction };
    }
  }
}

// 此刻挡在牌桌前的舞台。发牌展示和对质舞台是会话里存着的；两个私下选牌的舞台由公开状态和手牌推导，
// 对质舞台开着时都不开（不叠在一起）
export interface Stages {
  deal: boolean;
  showdown: boolean;
  loss: boolean;
  exchange: boolean;
}

export function openStages(s: Session): Stages {
  const state = s.publicState;
  const myChoice = !s.showdown && !!state && awaitingMe(state, s.playerId);
  return {
    deal: !!s.showcase,
    showdown: !!s.showdown,
    // 被政变时等发起者座位上的背后灵收掉再开
    loss: myChoice && state.phase === 'choosingLoss' && !s.motions.some((m) => m.kind === 'coup'),
    // 公开状态先于手牌到达：等抽到的牌进了手牌再开，免得先闪一下旧手牌
    exchange: myChoice && state.phase === 'choosingExchange' && s.hand.length > (state.exchangeKeepCount ?? 0),
  };
}

// 这次选牌是被政变：政变不经过问询、直接结算，没有待结算的行动；被暗杀、质疑失败时都有（engine 里 startLoss 的三处调用）。
// 只看公开状态，所以断线重连后也成立
export const lossFromCoup = (state: PublicState) => state.phase === 'choosingLoss' && state.pending === null;

// 选牌舞台的标题说为什么要失去影响力：这次质疑输了（之后还没为它丢过牌）、被政变、被暗杀。
// 认不出时（例如重连后记录不全，又不是政变或暗杀）为 null，标题退回泛泛的一句
export type LossCause = { kind: 'coup' | 'assassinate'; by: string } | { kind: 'challenge'; role: Role };
export function lossCause(s: Pick<Session, 'publicState' | 'log' | 'playerId'>): LossCause | null {
  const state = s.publicState;
  if (state?.phase !== 'choosingLoss' || state.lossPlayerId !== s.playerId) return null;
  for (let i = s.log.length - 1; i >= 0; i--) {
    const e = s.log[i].event;
    if (e.type === 'challengeResolved' && e.loserId === s.playerId) return { kind: 'challenge', role: e.role };
    if (e.type === 'challengeResolved' || e.type === 'actionChosen' || (e.type === 'influenceLost' && e.playerId === s.playerId)) break;
  }
  if (lossFromCoup(state)) return { kind: 'coup', by: state.currentPlayerId! };
  if (state.pending?.action === 'assassinate') return { kind: 'assassinate', by: state.pending.actorId };
  return null;
}

// 提示条被压住：发牌展示或对质舞台挡着牌桌（CONTEXT.md「提示条」）
export const noticeHeld = (stages: Stages) => stages.deal || stages.showdown;

// 讲解叠进舞台：任一舞台开着
export const lessonInStage = (stages: Stages) => stages.deal || stages.showdown || stages.loss || stages.exchange;

// 决策倒计时显示在哪：发牌展示里只在轮到自己选行动或交换时（展示期间倒计时照走）；对质舞台里只在对质阶段；
// 两个私下选牌的舞台总是显示；发牌展示或对质舞台开着时控制区不显示。规则中心和设置盖住了控制区，
// 开着时只在等自己作决定时显示：等别人的那一段和自己无关
export function clockPlaces(s: Session, stages = openStages(s)): Stages & { controls: boolean; panel: boolean } {
  const state = s.publicState;
  const mine = !!state && awaitingMe(state, s.playerId);
  return {
    deal: stages.deal && mine && (state.phase === 'choosingAction' || state.phase === 'choosingExchange'),
    showdown: stages.showdown && state?.phase === 'showdown',
    loss: stages.loss,
    exchange: stages.exchange,
    controls: !stages.deal && !stages.showdown,
    panel: mine,
  };
}

// 自己是被质疑者时：翻牌前跟上最新手牌（对质中刷新重连时，手牌在公开状态之后才到）；揭晓后记下原牌位换来的新牌
function showdownWithHand(sd: ShowdownView, hand: Card[]): ShowdownView {
  if (!sd.hand) return sd;
  if (!sd.reveal) return { ...sd, hand };
  return sd.reveal.truth ? { ...sd, newCard: hand[sd.reveal.slot] ?? null } : sd;
}

// 舞台动画播完：收起这场对质；若下一场对质已经开始（动画期间收到了它的状态），接着打开它
export function closeShowdown(s: Session): Session {
  const closed = { ...s, showdown: null, motions: withMotions(s.motions, s.heldMotions), heldMotions: [] };
  return { ...closed, showdown: s.publicState ? showdownFor(closed, s.publicState) : null };
}

// 进入对质时打开舞台；已揭晓的舞台留到动画播完；没揭晓就离开对质（有人弃权）则收起
function showdownFor(s: Session, state: PublicState): ShowdownView | null {
  if (s.showdown?.reveal) return s.showdown;
  if (state.phase !== 'showdown' || !state.showdown) return null;
  if (s.showdown) return s.showdown;
  const mine = state.showdown.claimantId === s.playerId;
  const handCount = (id: string) => state.players.find((p) => p.id === id)?.handCount ?? 0;
  const slots = handCount(state.showdown.claimantId);
  const suddenDeath = slots === 1 && handCount(state.showdown.challengerId) === 1;
  return { ...state.showdown, id: s.nextLogId, slots, hand: mine ? s.hand : null, focus: null, reveal: null, newCard: null, suddenDeath };
}

// 一批事件 → 座位动效。金币差额对照变化前的公开状态（服务器先发 events 再发 publicState），同批同座位合并，0 不显示
function seatMotions(s: Session, entries: LogEntry[]): { motions: SeatMotion[]; stories: Record<string, Role[]> } {
  const motions: SeatMotion[] = [];
  const stories = { ...s.stories };
  const coins = new Map<string, { id: number; coins: number }>();
  const ghost = (id: number, playerId: string, role: Role) => {
    const story = stories[playerId] ?? [];
    if (story.includes(role)) return;
    stories[playerId] = [...story, role];
    const honest = playerId === s.playerId && s.hand.some((c) => c.role === role);
    motions.push({ id, playerId, kind: 'ghost', role, honest });
  };
  for (const { id, event: e } of entries) {
    if (e.type === 'coinsChanged') coins.set(e.playerId, { id, coins: e.coins });
    else if (e.type === 'actionChosen' && e.claimedRole) ghost(id, e.actorId, e.claimedRole);
    else if (e.type === 'actionChosen' && e.action === 'coup' && e.targetId) motions.push({ id, playerId: e.actorId, kind: 'coup', targetId: e.targetId });
    else if (e.type === 'blocked') ghost(id, e.blockerId, e.role);
    else if (e.type === 'exchangeDrew') stories[e.playerId] = []; // 只宣布、被抓到没换成的交换没有这个事件
  }
  const deltas = new Map<string, { id: number; delta: number; total: number }>();
  for (const [playerId, { id, coins: after }] of coins) {
    const before = s.publicState?.players?.find((p) => p.id === playerId)?.coins;
    if (before != null && after !== before) deltas.set(playerId, { id, delta: after - before, total: after });
  }
  // 偷窃：行动可能在这一批里刚宣布，也可能早先宣布、挂在上一份状态的 pending 上。只有两边一增一减、数目相同才算这笔偷窃；
  // 被阻挡、被揭穿的偷窃钱数不变，没有这两条
  const chosen = entries.find((x) => x.event.type === 'actionChosen' && x.event.action === 'steal')?.event;
  const pending = s.publicState?.pending?.action === 'steal' ? s.publicState.pending : null;
  const steal = chosen?.type === 'actionChosen' ? { thief: chosen.actorId, victim: chosen.targetId } : pending && { thief: pending.actorId, victim: pending.targetId };
  const taken = steal?.victim ? deltas.get(steal.victim) : undefined;
  const got = steal ? deltas.get(steal.thief) : undefined;
  const stolen = !!taken && !!got && got.delta > 0 && got.delta === -taken.delta;
  for (const [playerId, { id, delta, total }] of deltas) {
    const pair = stolen && (playerId === steal!.thief ? { from: steal!.victim } : playerId === steal!.victim ? { to: steal!.thief } : {});
    motions.push({ id, playerId, kind: 'coins', delta, total, ...pair });
  }
  return { motions, stories };
}

// 一批事件 → 提示条。终局由桌心的胜者和戴冠座位交代，这一批不弹；同一批里先失去影响力、再被淘汰时只报淘汰。
// 自己失去影响力不弹：那张牌是自己刚在舞台上弃的（或在对质舞台上被拆穿），已经看着它发生了；自己被淘汰照样弹
function eventNotices(events: GameEvent[], me: string | null): NoticeDescriptor[] {
  if (events.some((e) => e.type === 'gameOver')) return [];
  const eliminated = (id: string) => events.some((o) => o.type === 'eliminated' && o.playerId === id);
  return events.flatMap((e): NoticeDescriptor[] => {
    if (e.type === 'eliminated') return [{ key: 'playerEliminated', playerId: e.playerId }];
    if (e.type === 'influenceLost' && e.playerId !== me && !eliminated(e.playerId)) return [{ key: 'influenceLostNotice', playerId: e.playerId }];
    return [];
  });
}

function withNotices(s: Session, added: NoticeDescriptor[]): Session {
  const queued = added.map((descriptor, i) => ({ id: s.nextNoticeId + i, descriptor }));
  return { ...s, noticeQueue: [...s.noticeQueue, ...queued], nextNoticeId: s.nextNoticeId + added.length };
}

// 同一座位同一种动效只留最新一条：还没播完的旧动效被新的替换
function withMotions(current: SeatMotion[], added: SeatMotion[]): SeatMotion[] {
  const latest = new Map<string, SeatMotion>();
  for (const m of [...current, ...added]) latest.set(`${m.playerId}:${m.kind}`, m);
  return [...latest.values()];
}

// 动效播完（animationend）后移除，免得座位换位重挂载时重放
export function dropMotion(s: Session, id: number): Session {
  return { ...s, motions: s.motions.filter((m) => m.id !== id) };
}
