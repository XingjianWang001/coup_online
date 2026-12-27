import { awaitingMe, type ActionType, type Callout, type GameEvent, type Phrase, type PublicState, type Reaction, type Role, type TutorialStepId } from '@coup/shared';
import { lessonText, translate, translateParts, type Locale, type MessageKey } from './localization.ts';
import { ACTIONS, actionName, roleName } from './rules.ts';

export { awaitingMe };

// 只改显示名，按入房顺序编号。开局洗座、有人出局时，编号仍跟着玩家 ID。
export function numberedPlayers<P extends { id: string; name: string }>(players: P[], order = players.map(p => p.id)): P[] {
  const used = new Set(players.map(p => p.name));
  if (used.size === players.length) return players;
  const numbers = new Map<string, number>();
  const labels = new Map<string, string>();
  for (const p of [...players].sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id))) {
    if (!players.some(other => other.id !== p.id && other.name === p.name)) continue;
    let n = numbers.get(p.name) ?? 0;
    let label: string;
    do {
      n++;
      label = p.name + (n <= 20 ? String.fromCodePoint(0x245f + n) : ` (${n})`);
    } while (used.has(label));
    numbers.set(p.name, n);
    used.add(label);
    labels.set(p.id, label);
  }
  return players.map(p => labels.has(p.id) ? { ...p, name: labels.get(p.id)! } : p);
}

export function nameOf(state: PublicState, id: string | null | undefined): string {
  if (!id) return '？';
  return state.players.find((p) => p.id === id)?.name ?? '？';
}

/** 一段界面文字：role 表示这段是角色名或该角色的行动名（界面按角色上色），target 表示这段是目标昵称 */
export type Segment = string | { text: string; role?: Role; target?: true };

export const segmentsText = (segments: Segment[]): string =>
  segments.map((s) => (typeof s === 'string' ? s : s.text)).join('');

const roleSegment = (locale: Locale, role: Role): Segment => ({ text: roleName(locale, role), role });

function describeChosenAction(
  action: Pick<ActionChosen, 'actorId' | 'action' | 'targetId' | 'claimedRole'>,
  state: PublicState,
  locale: Locale,
): Segment[] {
  const actor = nameOf(state, action.actorId);
  const segments = action.claimedRole
    ? translateParts<Segment>(locale, 'narrationClaim', {
        actor,
        role: roleSegment(locale, action.claimedRole),
        action: actionName(locale, action.action),
      })
    : [translate(locale, action.action === 'income' || action.action === 'foreignAid' ? 'narrationTake' : 'narrationAction', { actor, action: actionName(locale, action.action) })];
  if (action.targetId) segments.push(translate(locale, 'narrationTarget', { target: nameOf(state, action.targetId) }));
  return segments;
}

/** 中文里自己一律叫「你」：给叙述、记录、等待行、表态用的牌局状态，自己的昵称换成「你」（座位上的名字和战绩图照旧用昵称）。
 * 英文不换：动词要跟着变位（You takes），每条文案都得另写一份 */
export function selfAsYou(state: PublicState, me: string | undefined, locale: Locale): PublicState {
  if (locale !== 'zh-CN' || !me || !state.players.some((p) => p.id === me)) return state;
  return { ...state, players: state.players.map((p) => (p.id === me ? { ...p, name: translate(locale, 'selfName') } : p)) };
}

/** 教程这一步的讲解：文案里的 {角色} 换成按角色上色的角色名 */
export const describeLesson = (locale: Locale, step: TutorialStepId): Segment[] =>
  lessonText(locale, step)
    .split(/\{(\w+)\}/)
    .map((chunk, i) => (i % 2 ? roleSegment(locale, chunk as Role) : chunk))
    .filter((s) => s !== '');

/** 描述当前待处理的声称/行动/阻挡；无待处理时返回 null。 */
export function pendingLines(state: PublicState, locale: Locale) {
  const p = state.pending;
  if (!p) return null;

  const action = describeChosenAction(p, state, locale);
  const block = p.blockById && p.blockRole
    ? translateParts<Segment>(locale, 'narrationBlock', {
      blocker: nameOf(state, p.blockById),
      role: roleSegment(locale, p.blockRole),
    })
    : null;
  return { action, block };
}

export function describePending(state: PublicState, locale: Locale = 'zh-CN'): Segment[] | null {
  const lines = pendingLines(state, locale);
  if (!lines) return null;
  return lines.block ? [...lines.action, translate(locale, 'narrationSeparator'), ...lines.block] : lines.action;
}

/** 别人在表态时的等待提示：说出在等谁、等什么；轮到自己表态（或牌局结束）时返回 null。 */
export function describeWaiting(state: PublicState, me: string, locale: Locale = 'zh-CN'): string | null {
  const p = state.pending;
  const name = (id: string | null | undefined) => ({ name: nameOf(state, id) });
  // 出局的玩家和观战的人也照样看到在等谁、还剩多久：他们一样在看这局牌
  if (awaitingMe(state, me)) return null;
  switch (state.phase) {
    case 'choosingAction':
      return translate(locale, 'waitingForAction', name(state.currentPlayerId));
    case 'awaitingChallenge':
      return translate(locale, 'waitingForChallenge');
    case 'awaitingBlock':
      return p?.action === 'foreignAid' ? translate(locale, 'waitingForBlockAny') : translate(locale, 'waitingForBlock', name(p?.targetId));
    case 'showdown':
      return translate(locale, 'waitingForShowdown', name(state.showdown?.claimantId));
    case 'choosingLoss':
      return translate(locale, 'waitingForLoss', name(state.lossPlayerId));
    case 'choosingExchange':
      return translate(locale, 'waitingForExchange', name(p?.actorId));
    default:
      return null;
  }
}

/** 收到状态后以单调时钟计算，浏览器延迟调用计时器时也能追上实际时间。 */
export function remainingSinceReceipt(remainingMs: number | null, receivedAt: number, now: number): number | null {
  if (remainingMs == null) return null;
  return Math.max(0, remainingMs - (now - receivedAt));
}

/** 客户端往返时间的中点近似服务器响应时刻。 */
export function estimateServerOffset(sentAt: number, receivedAt: number, serverNow: number): number {
  return serverNow - (sentAt + receivedAt) / 2;
}

/** 已同步服务器时按权威截止时刻计算；同步前使用本地单调时钟推算的剩余时间。 */
export function effectiveRemainingMs(
  remainingMs: number | null,
  deadlineAt?: number | null,
  serverNow?: number | null,
): number | null {
  if (deadlineAt != null && serverNow != null) return Math.max(0, deadlineAt - serverNow);
  if (remainingMs == null) return null;
  return Math.max(0, remainingMs);
}

/** 剩余时间展示文本；null/非正数表示无需显示。 */
export function describeCountdown(
  remainingMs: number | null,
  deadlineAt?: number | null,
  serverNow?: number | null,
): string | null {
  const effective = effectiveRemainingMs(remainingMs, deadlineAt, serverNow);
  if (effective == null || effective <= 0) return null;
  const sec = Math.ceil(effective / 1000);
  return `${sec}s`;
}

/** 事件 → 记录文案；不重要的（回合流转/金币变化等）返回 null 跳过。 */
export function describeEvent(e: GameEvent, state: PublicState, locale: Locale = 'zh-CN'): Segment[] | null {
  switch (e.type) {
    case 'challenged':
      return [translate(locale, 'logChallenge', {
        challenger: nameOf(state, e.challengerId),
        target: nameOf(state, e.targetId),
      })];
    case 'challengeResolved':
      if (e.truth) {
        return translateParts<Segment>(locale, 'logChallengeFailed', {
          claimant: nameOf(state, e.claimantId),
          role: roleSegment(locale, e.role),
          loser: nameOf(state, e.loserId),
        });
      }
      return [translate(locale, 'logChallengeSucceeded', { loser: nameOf(state, e.loserId) })];
    case 'blocked':
      return translateParts<Segment>(locale, 'logBlock', { blocker: nameOf(state, e.blockerId), role: roleSegment(locale, e.role) });
    case 'influenceLost':
      return translateParts<Segment>(locale, 'logInfluenceLost', { player: nameOf(state, e.playerId), role: roleSegment(locale, e.role) });
    case 'eliminated':
      return [translate(locale, 'logEliminated', { player: nameOf(state, e.playerId) })];
    case 'gameOver':
      return [translate(locale, 'logGameOver', { winner: nameOf(state, e.winnerId) })];
    case 'postGameRevealed':
      return translateParts<Segment>(locale, 'logPostGameRevealed', { player: nameOf(state, e.playerId), role: roleSegment(locale, e.role) });
    case 'coinsChanged':
      return [translate(locale, e.coins === 1 ? 'logCoinsChangedOne' : 'logCoinsChanged', { player: nameOf(state, e.playerId), coins: e.coins })];
    case 'exchangeDrew':
      return [translate(locale, 'logExchangeDrew', { player: nameOf(state, e.playerId), count: e.count })];
    default:
      return null;
  }
}

export type ActionChosen = Extract<GameEvent, { type: 'actionChosen' }>;

/** 行动头部文案（actionChosen 事件）。 */
export function describeAction(e: ActionChosen, state: PublicState, locale: Locale = 'zh-CN'): Segment[] {
  return describeChosenAction(e, state, locale);
}

export interface LogEntry {
  id: number;
  event: GameEvent;
}

export interface LogGroup {
  id: number;
  action: Segment[];
  entries: { id: number; text: Segment[] }[];
  // 这一组的行动还没结算完（没等到 turnChanged）：桌心的叙述正说着它，记录先不重复
  open?: boolean;
}

/** 把扁平事件按行动分组：actionChosen 开组、turnChanged 收组。gameOver 不进记录：胜者写在桌心、座位戴冠。 */
export function groupLog(entries: LogEntry[], state: PublicState, locale: Locale = 'zh-CN'): LogGroup[] {
  const groups: LogGroup[] = [];
  let current: LogGroup | null = null;

  for (const { id, event } of entries) {
    switch (event.type) {
      case 'actionChosen':
        current = { id, action: describeAction(event, state, locale), entries: [] };
        groups.push(current);
        break;
      case 'turnChanged':
        current = null;
        break;
      case 'gameOver':
        current = null;
        break;
      default: {
        const text = describeEvent(event, state, locale);
        if (text == null) break;
        if (current) current.entries.push({ id, text });
        else groups.push({ id, action: text, entries: [] });
      }
    }
  }
  if (current) current.open = true;
  return groups;
}

const PHRASE_MESSAGES: Record<Phrase, MessageKey> = {
  doubt: 'phraseDoubt', sure: 'phraseSure', dare: 'phraseDare', honest: 'phraseHonest',
  mercy: 'phraseMercy', close: 'phraseClose', respect: 'phraseRespect', gotcha: 'phraseGotcha',
};
const CALLOUT_MESSAGES: Record<Callout, MessageKey> = { stop: 'calloutStop', bluff: 'calloutBluff' };
const ANNOUNCEMENT_MESSAGES: Record<ActionType, MessageKey> = {
  income: 'announcementTake', foreignAid: 'announcementTake', tax: 'announcementPlain', exchange: 'announcementPlain',
  coup: 'announcementTargeted', assassinate: 'announcementTargeted', steal: 'announcementSteal',
};

export function describeReaction(locale: Locale, reaction: Reaction, nameOf: (id: string) => string): Segment[] {
  switch (reaction.kind) {
    case 'phrase':
      return [translate(locale, PHRASE_MESSAGES[reaction.phrase])];
    case 'verbalClaim':
      return translateParts<Segment>(locale, reaction.has ? 'verbalClaimHas' : 'verbalClaimHasNot', {
        role: roleSegment(locale, reaction.role),
      });
    case 'announcement':
      return translateParts<Segment>(locale, ANNOUNCEMENT_MESSAGES[reaction.action], {
        // 行动名按该行动要声称的角色上色；收入、外援、政变没有角色
        action: { text: actionName(locale, reaction.action), role: ACTIONS.find((a) => a.type === reaction.action)?.claim },
        target: { text: reaction.targetId ? nameOf(reaction.targetId) : '', target: true },
      });
    case 'callout':
      return translateParts<Segment>(locale, CALLOUT_MESSAGES[reaction.callout], { target: { text: nameOf(reaction.targetId), target: true } });
  }
}
