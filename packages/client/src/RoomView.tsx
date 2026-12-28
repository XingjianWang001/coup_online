import { Seconds } from './Entry.tsx';
import type { ClaudeLobby } from '@coup/shared';
import { Fragment, useEffect, useId, useLayoutEffect, useRef, useState, type CSSProperties, type DependencyList, type PointerEvent as ReactPointerEvent, type ReactNode, type RefObject } from 'react';
import { ACTION_CLAIM, ACTION_TIMEOUT_MS, ASSASSINATE_COST, BLOCK_ROLES, COUP_COST, COUP_GHOST_MS, FORCED_COUP_COINS, STEAL_AMOUNT, WINDOW_TIMEOUT_MS, influenceOf, MAX_PLAYERS, STRENGTHS, type ActionType, type Card, type LobbyPlayer, type PublicState, type Reaction, type Role, type Strength, type TUTORIAL_STEPS, type TutorialMove } from '@coup/shared';
import { connect, send } from './socket.ts';
import { actionName, ACTIONS, roleDescription, roleName, roleShortName, type RuleTip } from './rules.ts';
import { awaitingMe, describeLesson, describePending, describeReaction, describeWaiting, groupLog, nameOf, pendingLines, segmentsText, selfAsYou, type LogEntry, type Segment } from './narration.ts';
import { copyToClipboard } from './clipboard.ts';
import { inviteLink, TOY, toyQrCode, toyShare } from './edition.ts';
import { useModalDialog } from './dialog.ts';
import { EASE_OUT, motionOff, useSmoothHeight } from './motion.ts';
import { ash, centerOf, coinSparks, dust, foil, shake, strike } from './fx.ts';
import type { LatestReaction, ReactionBubble, SeatMotion, TransientNoticeState } from './session.ts';
import { placeSeats, type PlacedSeat, type SeatSide } from './seating.ts';
import { STRENGTH_LABEL, localizeCoinCount, localizeNotice, translate, translateParts, type Locale } from './localization.ts';
import { DecisionBar, DecisionTimer, remainingOf, type Clock } from './clock.tsx';
import { AddComputerIcon, AiBadge, CardIcon, CoinIcon, ComputerBadge, CrownIcon, EyeIcon, followPointer, Glyph, OfflineBadge, QrCodeIcon, RoleIcon, RoseIcon } from './icons.tsx';
import { Confirmation } from './panels.tsx';
import { ReactionTray } from './ReactionTray.tsx';
import { PlayerName } from './PlayerName.tsx';
import { PosterDialog } from './poster.tsx';
import { ACTION_KEYS, BLOCK_KEYS, CANCEL_KEY, CHALLENGE_KEY, PASS_KEY, REMATCH_KEY, shortcutOf, targetKey } from './shortcuts.ts';

// 座位上翻开一张牌（style.css 的 card-flip 400ms）快播完时，出局的灰烬才升起
const ASH_AFTER_FLIP_MS = 350;

const CONTROLS_ARM_MS = 500; // 控制区换内容后多久才收输入，见 GameBoard 的 armedKey

// 超时（CONTEXT.md「默认行动」「默认选择」）：时间到之前一刻，控制区里服务器会替你选的那个按钮亮起来，
// 停这么久才换内容，看得出这一步是时间到了替你选的。比服务器略早亮：消息在路上的那一会儿按钮已不收输入
const TIMEOUT_PICK_MS = 800;
const TIMEOUT_LEAD_MS = 200;
type TimeoutPick = 'income' | 'coup' | 'passChallenge' | 'passBlock';

// 选目标时悬停的名字对应的座位上盖的图标：行动的角色，政变是纹章玫瑰
const AIM_ICONS: Partial<Record<ActionType, { color: string; icon: ReactNode }>> = {
  assassinate: { color: 'var(--assassin)', icon: <RoleIcon role="assassin" /> },
  steal: { color: 'var(--captain)', icon: <RoleIcon role="captain" /> },
  coup: { color: 'var(--gold)', icon: <RoseIcon /> },
};

function InviteLink(props: {
  roomCode: string;
  url: string | null;
  loading: boolean;
  onStart: () => void;
  suspended: boolean;
  locale: Locale;
}) {
  const [copied, setCopied] = useState(false);
  const [copyFailed, setCopyFailed] = useState(false);
  const fullUrl = inviteLink(props.url, props.roomCode);
  // Toy 版在 B站 App 里多一个「分享」：调起 App 的分享面板（ADR 0019）
  const [share, setShare] = useState<((roomCode: string) => void) | null>(null);
  useEffect(() => {
    if (TOY && window.parent !== window) void toyShare(window.toy).then((fn) => setShare(() => fn));
  }, []);
  const copy = async () => {
    const ok = await copyToClipboard(fullUrl);
    setCopied(ok);
    setCopyFailed(!ok);
    if (ok) setTimeout(() => setCopied(false), 2000);
  };
  if (fullUrl) {
    return (
      <div className="invite" data-copy-failed={copyFailed || undefined}>
        <span className="invite-label">{translate(props.locale, 'inviteLink')}</span>
        <div className="row">
          <input className="invite-input" aria-label={translate(props.locale, 'inviteLink')} readOnly value={fullUrl} onFocus={(e) => e.currentTarget.select()} />
          <button onClick={copy}>
            {translate(props.locale, copied ? 'copied' : copyFailed ? 'copyFailed' : 'copy')}
          </button>
          {share && <button onClick={() => share(props.roomCode)}>{translate(props.locale, 'share')}</button>}
        </div>
      </div>
    );
  }
  return (
    <div className="invite">
      <button onClick={props.onStart} disabled={props.loading || props.suspended}>
        {translate(props.locale, props.loading ? 'tunnelStarting' : 'generateInviteLink')}
      </button>
    </div>
  );
}

// 大厅里的房间码。Toy 版码旁边多一个房间二维码（CONTEXT.md）的按钮，谁都能亮给同桌的人扫；平台不给二维码的地方没有它
function RoomCode(props: { roomCode: string; locale: Locale }) {
  const [qrCode, setQrCode] = useState<((roomCode: string) => Promise<string>) | null>(null);
  const [showQrCode, setShowQrCode] = useState(false);
  useEffect(() => {
    if (TOY && window.parent !== window) void toyQrCode(window.toy).then((fn) => setQrCode(() => fn));
  }, []);
  return (
    <div className="roomcode">
      {translate(props.locale, 'roomCode')}{' '}
      <span className="roomcode-row">
        <b>{props.roomCode}</b>
        {qrCode && (
          <button className="ghost icon-button" aria-label={translate(props.locale, 'qrCode')} title={translate(props.locale, 'qrCode')} onClick={() => setShowQrCode(true)}>
            <QrCodeIcon />
          </button>
        )}
      </span>
      {showQrCode && qrCode && <RoomQrCode roomCode={props.roomCode} load={qrCode} locale={props.locale} onClose={() => setShowQrCode(false)} />}
    </div>
  );
}

// 放大给人扫的二维码。每次打开向平台要一张
function RoomQrCode(props: { roomCode: string; load: (roomCode: string) => Promise<string>; locale: Locale; onClose: () => void }) {
  const { roomCode, load, locale, onClose } = props;
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const dialogRef = useRef<HTMLDialogElement>(null);
  useModalDialog(onClose, dialogRef, closeButtonRef);
  const [src, setSrc] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let open = true;
    load(roomCode).then(
      (image) => open && setSrc(image),
      () => open && setFailed(true),
    );
    return () => void (open = false);
  }, [roomCode, load]);
  return (
    <dialog ref={dialogRef} className="overlay settings-overlay" aria-labelledby="qr-title" onClick={(event) => event.target === event.currentTarget && onClose()}>
      <div className="panel settings-panel">
        <div className="panel-heading">
          <h2 id="qr-title">{translate(locale, 'qrCodeTitle')}</h2>
          <button ref={closeButtonRef} className="ghost" onClick={onClose}>
            {translate(locale, 'close')}
          </button>
        </div>
        <div className="qr-tile">
          {src ? <img src={src} alt={translate(locale, 'qrCode')} /> : <p role="status">{translate(locale, failed ? 'qrCodeFailed' : 'qrCodeLoading')}</p>}
        </div>
        <p className="qr-hint">{translate(locale, 'qrCodeHint', { code: roomCode })}</p>
      </div>
    </dialog>
  );
}

// 断线时要服务器接收的操作不能点（也不响应快捷键）：inert 一并封住子树里的按钮、焦点和读屏。
// 要直接加在原生 <dialog>（showModal 的 top layer）自己身上：加在它的祖先上，点击照样穿透
export const inertWhen = (suspended: boolean | undefined) => ({ inert: suspended ? '' : undefined });

interface RoomViewProps {
  claude?: ClaudeLobby;
  court: boolean;
  roomCode: string;
  // 断线到重新拿到房间状态之间：要服务器接收的操作暂停，规则、设置、离开房间照常
  suspended: boolean;
  solo: boolean;
  lesson: Lesson | null;
  lessonInStage: boolean;
  hostId: string;
  hostName: string;
  me: string | undefined;
  players: LobbyPlayer[];
  open: boolean;
  publicState: PublicState | null;
  shortcuts: boolean;
  hand: Card[];
  notice: TransientNoticeState | null;
  reactions: Record<string, ReactionBubble>;
  latestReaction: LatestReaction | null;
  onDismissReaction: (playerId: string) => void;
  selectedAction: ActionType | null;
  setSelectedAction: (a: ActionType | null) => void;
  onStart: () => void;
  onAction: (action: ActionType, targetId?: string) => void;
  onLeave: () => void;
  socket: ReturnType<typeof connect>;
  clock: Clock | null;
  // 服务器给眼下这个决定定的截止时刻，舞台拿走倒计时时也照传：controlKey 靠它分开同键的两个决定
  deadlineAt: number | null;
  log: LogEntry[];
  motions: SeatMotion[];
  onMotionDone: (id: number) => void;
  // 金币逐枚响：每落袋、每花掉一枚响一次（关闭档不传进来逐枚响，App 整笔响一次）
  playCoin?: (playerId: string) => void;
  // 自己被刺杀、匕首还在选牌舞台里落着（App 让舞台多留到落完）：座位先不显示出局
  stabbing?: boolean;
  tunnelUrl: string | null;
  canStartTunnel: boolean;
  tunnelLoading: boolean;
  onStartTunnel: () => void;
  locale: Locale;
}

export function RoomView(props: RoomViewProps) {
  const { publicState, me, claude } = props;
  const offset = props.clock?.serverOffsetMs ?? 0;
  const queuePosition = (claude?.queue.indexOf(me ?? '') ?? -1) + 1;
  // 与服务器 canStartTunnel 认的本机页面一致（server/src/tunnel.ts）
  const isLocal = ['localhost', '127.0.0.1', '[::1]'].includes(window.location.hostname);
  // 单人模式没有大厅阶段：开局前那一刻（joined 和开局的消息之间）什么都不画，不闪出房间码
  const roster = useRosterMotion(props.players, props.hostId);
  const [removing, setRemoving] = useState<string | null>(null);
  if (removing && (publicState || me !== props.hostId || props.suspended || !props.players.some(p => p.id === removing))) setRemoving(null);
  const seated = props.players.filter((p) => !p.watching).length;
  // 大厅换成牌桌时牌桌淡入、微微上浮（发牌展示同时打开，遮罩也在淡入），不再一帧换掉；重连直接进牌局、关闭档不播
  const hadTable = useRef(!!publicState);
  useLayoutEffect(() => {
    if (publicState && !hadTable.current && !motionOff()) {
      document.querySelector('.board')?.animate([{ opacity: 0, translate: '0 10px' }, { opacity: 1, translate: '0 0' }], { duration: 360, easing: EASE_OUT });
    }
    hadTable.current = !!publicState;
  }, [!!publicState]);
  if (claude?.early) return <div className="room"><div className="waiting" role="status">本局提前结束，即将返回大厅</div></div>;
  if (!publicState && props.solo) return <div className="room" />;
  if (!publicState) {
    return (
      <div className="room">
        {claude ? <h2>与 Claude 对战</h2> : <RoomCode roomCode={props.roomCode} locale={props.locale} />}
        {!claude && me === props.hostId && (TOY || !isLocal || props.canStartTunnel || props.tunnelUrl) && (
          <InviteLink
            roomCode={props.roomCode}
            url={isLocal ? props.tunnelUrl : window.location.origin}
            loading={props.tunnelLoading}
            onStart={props.onStartTunnel}
            suspended={props.suspended}
            locale={props.locale}
          />
        )}
        {/* 可见度和添加按钮钉在标题行右侧：人数变了它们也不挪位置 */}
        <div className="roster-head">
          <h3>{translate(props.locale, 'playersCount', { count: seated, maximum: MAX_PLAYERS })}</h3>
          {me === props.hostId && (
            <>
              {!claude && <span className="segmented" role="group" aria-label={translate(props.locale, 'roomVisibility')}>
                {[false, true].map((open) => (
                  <button
                    key={String(open)}
                    className={props.open === open ? 'selected' : ''}
                    aria-pressed={props.open === open}
                    disabled={props.suspended}
                    onClick={() => props.open !== open && send(props.socket, { type: 'setRoomOpen', open })}
                  >
                    {translate(props.locale, open ? 'openRoom' : 'privateRoom')}
                  </button>
                ))}
              </span>}
              <button
                className="ghost icon-button"
                aria-label={translate(props.locale, 'addComputer')}
                title={translate(props.locale, 'addComputer')}
                onClick={() => send(props.socket, { type: 'addComputer' })}
                disabled={seated >= MAX_PLAYERS || props.suspended}
              >
                <AddComputerIcon />
              </button>
            </>
          )}
        </div>
        <ul className="playerlist" ref={roster.ref}>
          {roster.rows.map(({ player: p, leaving, hostId: rowHost }) => (
            <li key={p.id} data-id={p.id} data-watching={p.watching || undefined} data-leaving={leaving || undefined} {...inertWhen(leaving)}>
              <span className={p.connected ? undefined : 'offline'}>
                {p.isPreviousWinner && (
                  <span role="img" aria-label={translate(props.locale, 'previousWinner')} title={translate(props.locale, 'previousWinner')}>
                    <CrownIcon />{' '}
                  </span>
                )}
                {p.strength && <ComputerBadge strength={p.strength} locale={props.locale} />}
                {p.model && <AiBadge model={p.model} locale={props.locale} />}
                {/* 自己那一行的开关已经写着，眼睛只标别人 */}
                {p.watching && p.id !== me && (
                  <span className="spectating" role="img" aria-label={translate(props.locale, 'watchOnly')} title={translate(props.locale, 'watchOnly')}><EyeIcon /></span>
                )}
                {p.name}
                {!p.connected && <> <OfflineBadge locale={props.locale} /></>}
                {p.wins && <span className="roster-wins"> {translate(props.locale, 'roomWins', { count: p.wins })}</span>}
                {p.model && <span className="roster-model">{p.model}</span>}
              </span>
              {/* 自己：入座或只观战（CONTEXT.md）。房间里有 AI 玩家才出现；AI 玩家走了，已经只观战的人还能改回来 */}
              {p.id === me && !leaving && queuePosition > 0 && (
                <span className="claude-queue">
                  <span role="status">排队第 {queuePosition} 位</span>
                  <button className="ghost" disabled={props.suspended} onClick={() => send(props.socket, { type: 'setWatching', watching: true })}>取消</button>
                </span>
              )}
              {p.id === me && !queuePosition && !leaving && (p.watching || props.players.some((q) => q.model)) && (
                <span className="segmented" role="group" aria-label={translate(props.locale, 'seatChoice')}>
                  {[false, true].map((watching) => (
                    <button
                      key={String(watching)}
                      className={!!p.watching === watching ? 'selected' : ''}
                      aria-pressed={!!p.watching === watching}
                      disabled={props.suspended}
                      onClick={() => !!p.watching !== watching && send(props.socket, { type: 'setWatching', watching })}
                    >
                      {translate(props.locale, watching ? 'watchOnly' : 'takeSeat')}
                    </button>
                  ))}
                </span>
              )}
              {/* 房主管别人的座位：电脑改强度、移除；真人移出房间 */}
              {me === rowHost && p.id !== me && (!claude || p.isComputer) && (
                <span className="roster-controls" onKeyDown={e => { if (e.key === 'Escape') setRemoving(null); }}>
                  {p.strength && removing !== p.id && (
                    <select
                      value={p.strength}
                      aria-label={translate(props.locale, 'computerStrength', { name: p.name })}
                      disabled={props.suspended}
                      onChange={(event) => send(props.socket, { type: 'setComputerStrength', playerId: p.id, strength: event.currentTarget.value as Strength })}
                    >
                      {STRENGTHS.map((strength) => (
                        <option key={strength} value={strength}>{translate(props.locale, STRENGTH_LABEL[strength])}</option>
                      ))}
                    </select>
                  )}
                  {removing === p.id && (
                    <button
                      className="confirm-remove"
                      aria-label={translate(props.locale, p.isComputer ? 'removeComputer' : 'kickPlayer', { name: p.name })}
                      onClick={() => {
                        setRemoving(null);
                        send(props.socket, { type: p.isComputer ? 'removeComputer' : 'kickPlayer', playerId: p.id });
                      }}
                    >
                      {translate(props.locale, 'remove')}
                    </button>
                  )}
                  {/* 取消留在 × 原位，连点不会误踢，键盘焦点也留在原按钮。 */}
                  {removing === p.id ? (
                    <button className="ghost" onClick={() => setRemoving(null)}>{translate(props.locale, 'cancel')}</button>
                  ) : (
                    <button
                      className="ghost icon-button"
                      aria-label={translate(props.locale, p.isComputer ? 'removeComputer' : 'kickPlayer', { name: p.name })}
                      title={translate(props.locale, p.isComputer ? 'removeComputer' : 'kickPlayer', { name: p.name })}
                      disabled={props.suspended}
                      onClick={() => setRemoving(p.id)}
                    >
                      <Glyph size={18}>
                        <line x1="6" y1="6" x2="18" y2="18" />
                        <line x1="18" y1="6" x2="6" y2="18" />
                      </Glyph>
                    </button>
                  )}
                </span>
              )}
            </li>
          ))}
        </ul>
        {claude && !claude.online ? <div role="status" className="waiting">Claude 暂时离线</div>
          : claude?.cooldownUntil ? <div className="waiting">下局 <Seconds until={claude.cooldownUntil} offset={offset} /></div>
          : me === props.hostId ? (
          // 两段文字叠在同一格里，按钮取较宽的那段，人数变化时宽度不跳
          <button className="primary start-game" onClick={props.onStart} disabled={seated < 2 || props.suspended}>
            <span aria-hidden={seated < 2}>{translate(props.locale, 'startGame')}{!!claude?.hostUntil && <> · <Seconds until={claude.hostUntil} offset={offset} /></>}</span>
            <span aria-hidden={seated >= 2}>{translate(props.locale, 'notEnoughPlayers')}</span>
          </button>
        ) : (
          <div role="status" className="waiting">{claude && !props.hostId ? '等待真人入座' : translate(props.locale, 'waitingForStart', { name: props.hostName })}</div>
        )}
      </div>
    );
  }

  return (
    <GameBoard
      claude={claude}
      court={props.court}
      state={publicState}
      solo={props.solo}
      shortcuts={props.shortcuts}
      suspended={props.suspended}
      hand={props.hand}
      me={me}
      hostId={props.hostId}
      hostName={props.hostName}
      watchOnly={!!props.players.find((p) => p.id === me)?.watching}
      lesson={props.lesson}
      lessonInStage={props.lessonInStage}
      computers={new Map(props.players.flatMap((p) => (p.strength ? [[p.id, p.strength] as const] : [])))}
      models={new Map(props.players.flatMap((p) => (p.model ? [[p.id, p.model] as const] : [])))}
      notice={props.notice}
      reactions={props.reactions}
      latestReaction={props.latestReaction}
      onDismissReaction={props.onDismissReaction}
      clock={props.clock}
      deadlineAt={props.deadlineAt}
      log={props.log}
      motions={props.motions}
      onMotionDone={props.onMotionDone}
      playCoin={props.playCoin}
      stabbing={props.stabbing}
      selectedAction={props.selectedAction}
      setSelectedAction={props.setSelectedAction}
      onAction={props.onAction}
      onLeave={props.onLeave}
      onIntent={(i) => send(props.socket, i)}
      locale={props.locale}
    />
  );
}

// 大厅名单的增减有过渡：进来的一行从 0 高展开，离开（退出、被移出、电脑被移除）的一行留在原位收起后再拿掉。
// 离开的那一行保持离开前的样子（连同当时房主才有的按钮），房主交接时也不变。第一次画名单（进房、重连）和关闭档都直接增减。
// 留在原位：记的是「屏幕上它前面那一行是谁」（含还在收起的行），插回那一行后面；先后两人离开也不会在收起途中对调
const ROW_IN_MS = 280;
const ROW_OUT_MS = 240;
type RosterRow = { player: LobbyPlayer; leaving: boolean; hostId: string };
type LeavingRow = { player: LobbyPlayer; after: string | null; hostId: string };
function useRosterMotion(players: LobbyPlayer[], hostId: string) {
  const ref = useRef<HTMLUListElement>(null);
  const [leaving, setLeaving] = useState<LeavingRow[]>([]);
  const before = useRef({ players, hostId });
  // 上一次画出来的名单顺序（含收起中的行），由下面的 layout effect 从 DOM 读
  const shown = useRef<string[]>([]);
  const seen = useRef<Set<string> | null>(null);
  useLayoutEffect(() => {
    const prev = before.current;
    before.current = { players, hostId };
    const gone = prev.players.flatMap((player): LeavingRow[] => {
      if (players.some((q) => q.id === player.id)) return [];
      const at = shown.current.indexOf(player.id);
      return [{ player, after: at > 0 ? shown.current[at - 1] : null, hostId: prev.hostId }];
    });
    if (!gone.length || motionOff()) return;
    setLeaving((rows) => [...rows.filter((r) => !gone.some((g) => g.player.id === r.player.id)), ...gone]);
    setTimeout(() => setLeaving((rows) => rows.filter((r) => !gone.includes(r))), ROW_OUT_MS);
  }, [players, hostId]);
  useLayoutEffect(() => {
    const list = ref.current;
    if (!list) return;
    const first = seen.current === null;
    const known = (seen.current ??= new Set());
    const items = [...list.querySelectorAll<HTMLElement>(':scope > li[data-id]')];
    shown.current = items.map((li) => li.dataset.id!);
    for (const li of items) {
      const id = li.dataset.id!;
      if (li.dataset.leaving) {
        if (li.dataset.out) continue;
        li.dataset.out = '1';
        li.animate([
          { height: `${li.offsetHeight}px`, minHeight: '0px', opacity: 1 },
          { height: '0px', minHeight: '0px', paddingBlock: '0px', borderBottomWidth: '0px', opacity: 0 },
        ], { duration: ROW_OUT_MS, easing: 'cubic-bezier(0.4, 0, 1, 1)', fill: 'forwards' });
        continue;
      }
      if (known.has(id)) continue;
      known.add(id);
      if (first || motionOff()) continue;
      // 展开途中裁掉超出的内容（overflow 不能放进关键帧，见 style.css 的 [data-growing]）
      li.dataset.growing = '1';
      li.animate([
        { height: '0px', minHeight: '0px', paddingBlock: '0px', opacity: 0 },
        { height: `${li.offsetHeight}px`, minHeight: '0px', opacity: 0, offset: 0.6 },
        { height: `${li.offsetHeight}px`, minHeight: '0px', opacity: 1 },
      ], { duration: ROW_IN_MS, easing: EASE_OUT }).finished.then(() => delete li.dataset.growing, () => delete li.dataset.growing);
    }
    const ids = new Set(shown.current);
    for (const id of known) if (!ids.has(id)) known.delete(id);
  });
  const rows: RosterRow[] = players.map((player) => ({ player, leaving: false, hostId }));
  for (const { player, after, hostId: then } of leaving) {
    if (rows.some((r) => r.player.id === player.id)) continue;
    const at = after === null ? 0 : rows.findIndex((r) => r.player.id === after) + 1;
    rows.splice(at > 0 || after === null ? at : rows.length, 0, { player, leaving: true, hostId: then });
  }
  return { ref, rows };
}

// 教程这一步（ADR 0018）；onContinue 为 null：不用你决定的步骤里「继续」已经按过，等电脑玩家出完招
// ruleTip：这一步还没看过的规则说明，看完前它盖在上面，讲解先不抢焦点
export interface Lesson {
  step: (typeof TUTORIAL_STEPS)[number];
  onContinue: (() => void) | null;
  ruleTip: RuleTip | null;
  onRuleTipRead: () => void;
}

// 讲解：平时在控制区顶部，舞台开着时在舞台里（大牌下方、舞台按钮上方）。不用你决定的步骤里带「继续」，它就是那个金色按钮；
// 这一步的规则说明关掉之后才出现
export function LessonBlock({ lesson, locale, onContinue = lesson.onContinue }: { lesson: Lesson; locale: Locale; onContinue?: (() => void) | null }) {
  const id = useId(); // 金色按钮的 aria-describedby 指向它，同时开着的几处讲解各用各的
  return (
    <div className="lesson">
      <p id={id} className="lesson-text" aria-live="polite">
        <Segments segments={describeLesson(locale, lesson.step.id)} />
      </p>
      {'computers' in lesson.step && !lesson.ruleTip && (
        <button className="primary" disabled={!lesson.onContinue} onClick={onContinue ?? undefined}>
          {translate(locale, 'continueTutorial')}
        </button>
      )}
    </div>
  );
}

// 讲解换步（或 deps 里别的东西变了）后，焦点移到那个金色按钮上，按 Enter 就能触发。
// 讲解和舞台一起出现时 aria-live 不读（不算变化），所以金色按钮以讲解为描述，焦点落上去时一起读出
export function useLessonFocus(root: RefObject<HTMLElement>, lesson: Lesson | null | undefined, deps: DependencyList = []) {
  useEffect(() => {
    if (!lesson || lesson.ruleTip) return;
    let gold: HTMLElement | null | undefined;
    const timer = setTimeout(() => {
      gold = root.current?.querySelector<HTMLElement>('button.primary:not(:disabled)');
      const text = root.current?.querySelector('.lesson-text');
      if (gold && text) gold.setAttribute('aria-describedby', text.id);
      gold?.focus();
    });
    return () => {
      clearTimeout(timer);
      gold?.removeAttribute('aria-describedby');
    };
  }, [lesson?.step.id, lesson?.ruleTip, ...deps]);
}

// 明牌只靠视觉暗淡区分；读屏另给「已翻开」文案，界面不加字。
// 叙述、记录和铭牌共用：角色名（或角色行动名）按角色上色，目标昵称单独加粗
function Segments({ segments }: { segments: Segment[] }) {
  return segments.map((s, i) =>
    typeof s === 'string' ? s : (
      <span key={i} className={s.role ? `role-name role--${s.role}` : s.target ? 'nameplate-target' : undefined}>
        {s.target ? <PlayerName name={s.text} /> : s.text}
      </span>
    ),
  );
}

// 触屏没有悬浮：点一下牌看名字，过一会儿自己收起；读屏已有 aria-label，这只是指针的便利
const PEEK_MS = 2000;
// 长按的门槛：短于系统长按菜单（约 500ms），长于一次普通点按
const LONG_PRESS_MS = 400;

// 触屏长按：按住超过门槛 held 为 true，松手收起；wasLong 让松手那一下不再当作点按（不再切换牌名）
function useLongPress() {
  const [held, setHeld] = useState(false);
  const press = useRef<{ timer?: ReturnType<typeof setTimeout>; long?: boolean }>({});
  const release = () => {
    clearTimeout(press.current.timer);
    setHeld(false);
  };
  return {
    held,
    wasLong: () => !!press.current.long,
    handlers: {
      onPointerDown: (event: ReactPointerEvent) => {
        if (event.pointerType !== 'touch') return;
        press.current.long = false;
        press.current.timer = setTimeout(() => {
          press.current.long = true;
          setHeld(true);
        }, LONG_PRESS_MS);
      },
      onPointerCancel: release,
      onContextMenu: (event: { preventDefault: () => void }) => event.preventDefault(),
    },
    release,
  };
}

// 悬浮看名字：自己的大牌把图标换成名字，对手的小牌弹出同色气泡；触屏改为点一下。
// postGameRevealed：赛后揭晓的牌，全彩牌面（不置灰），以此与明牌区分（ADR 0005）
// peekable=false：牌包在按钮里（赛后揭晓），点击另有用途
function CardView({ role, locale, unavailable, small, postGameRevealed, peekable = true }: { role: Role; locale: Locale; unavailable?: boolean; small?: boolean; postGameRevealed?: boolean; peekable?: boolean }) {
  const label = roleName(locale, role);
  const [peek, setPeek] = useState(false);
  // 自己手里的暗牌：悬浮或长按看这张牌能做什么（同发牌展示里点牌看到的那句）
  const ability = !small && !unavailable && !postGameRevealed && peekable;
  const abilityId = useId();
  const hold = useLongPress();
  useEffect(() => {
    if (!peek) return;
    const timer = setTimeout(() => setPeek(false), PEEK_MS);
    return () => clearTimeout(timer);
  }, [peek]);
  const onPointerUp = peekable
    ? (event: ReactPointerEvent) => {
        hold.release();
        if (event.pointerType === 'touch' && !hold.wasLong()) setPeek((v) => !v);
      }
    : undefined;
  const card = (
    <div
      className={`card card--${role}${unavailable ? ' unavailable' : ''}${postGameRevealed ? ' post-game-revealed' : ''}${peek && !small ? ' peek' : ''}`}
      role="img"
      aria-label={translate(locale, unavailable ? 'cardRevealed' : postGameRevealed ? 'cardPostGameRevealed' : 'cardFace', { role: label })}
      aria-describedby={ability ? abilityId : undefined}
      onPointerUp={small ? undefined : onPointerUp}
      {...(ability && hold.handlers)}
    >
      <RoleIcon role={role} />
      {!small && <CardName name={label} short={roleShortName(locale, role)} />}
    </div>
  );
  if (ability) {
    return (
      <span className={`card-ability-anchor${hold.held ? ' open' : ''}`} style={{ '--tip': `var(--${role})` } as CSSProperties}>
        {card}
        <span id={abilityId} role="tooltip" className="card-ability">{roleDescription(locale, role)}</span>
      </span>
    );
  }
  if (!small) return card;
  // 气泡放在牌外，免得随明牌一起变暗
  return (
    <span className={`card-tip-anchor${peek ? ' open' : ''}`} style={{ '--tip': `var(--${role})` } as CSSProperties} onPointerUp={onPointerUp}>
      {card}
      <span className="card-tip" aria-hidden="true">{label}</span>
    </span>
  );
}

// 名字按字数缩放到占满牌宽；按每字约 2/3 em 估算，缩到 12px 以下就换缩写：
// 桌面牌（内宽 68px）容得下 8 个字母，手机牌（内宽 54px）只容得下 6 个。字数估算是有意的简化。
function CardName({ name, short }: { name: string; short?: string }) {
  const fit = !short || name.length <= 6 ? 'always' : name.length <= 8 ? 'desktop' : 'never';
  return (
    <span className="card-name" data-fit={fit} aria-hidden="true">
      <span className="full" style={{ '--len': name.length } as CSSProperties}>{name}</span>
      {short && <span className="short" style={{ '--len': short.length } as CSSProperties}>{short}</span>}
    </span>
  );
}

// 座位上的昵称放不下时截断：桌面悬浮看全名（title），触屏长按在上方弹出全名
function SeatName({ name, winnerLabel, children }: { name: string; winnerLabel?: string; children: ReactNode }) {
  const hold = useLongPress();
  return (
    <span className={`name-anchor${hold.held ? ' open' : ''}`}>
      {winnerLabel && <span className="seat-crown" role="img" aria-label={winnerLabel}><CrownIcon /></span>}
      <span className="name" title={name} {...hold.handlers} onPointerUp={hold.release}>{children}</span>
      <span className="name-full" aria-hidden="true">{name}</span>
    </span>
  );
}

function CardBack({ locale }: { locale: Locale }) {
  return <div className="card-back" role="img" aria-label={translate(locale, 'cardBack')} onPointerMove={followPointer} />;
}

export function TransientMessage<T extends { id: number }>(props: {
  value: T | null;
  className: string;
  regionClassName?: string;
  role: 'alert' | 'status';
  ariaLive: 'assertive' | 'polite';
  render: (value: T) => ReactNode;
}) {
  const [renderedValue, setRenderedValue] = useState(props.value);
  const [exiting, setExiting] = useState(false);

  useEffect(() => {
    if (props.value) {
      setRenderedValue(props.value);
      setExiting(false);
      return;
    }
    if (!renderedValue) return;

    setExiting(true);
  }, [props.value, renderedValue]);

  const visibleValue = props.value ?? renderedValue;
  if (!visibleValue) return null;

  return (
    <div
      className={`notice-region${props.regionClassName ? ` ${props.regionClassName}` : ''}${exiting && !props.value ? ' exiting' : ''}`}
      onTransitionEnd={(event) => {
        if (event.target !== event.currentTarget || event.propertyName !== 'grid-template-rows' || !exiting || props.value) {
          return;
        }
        setRenderedValue(null);
        setExiting(false);
      }}
    >
      <div className="notice-region-inner">
        <div
          className={`${props.className} transient-message`}
          key={visibleValue.id}
          role={props.role}
          aria-live={props.ariaLive}
          aria-atomic="true"
        >
          {props.render(visibleValue)}
        </div>
      </div>
    </div>
  );
}

// 新声称：角色从声称者身后显形（prototype/claim-ghost 的变体 A）。真声称只在本机：背后灵从手里那张牌升起，
// 那张牌像对质「属实」时那样漫开一团角色色的光，再收回去。手里两张都是这个角色时两张都亮，背后灵只有一个
const GHOST_MS = 1000;

const HONEST_GLOW_MS = 1600;

const EASE_OUT_EXPO = 'cubic-bezier(0.16, 1, 0.3, 1)';

const EASE_IN_OUT = 'cubic-bezier(0.45, 0, 0.55, 1)';

function SeatGhost({ motion, onDone }: { motion: Extract<SeatMotion, { kind: 'ghost' }>; onDone: (id: number) => void }) {
  const ref = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const ghost = ref.current!;
    const seat = ghost.parentElement!;
    const reduced = motionOff();
    // 宽屏上牌桌按 zoom 放大时，量到的是屏幕像素，座位里的 left/top 还会再乘一次 zoom：先除掉
    const zoom = (seat as HTMLElement & { currentCSSZoom?: number }).currentCSSZoom ?? 1;
    const raw = seat.getBoundingClientRect();
    const box = { left: raw.left, top: raw.top, width: raw.width / zoom, height: raw.height / zoom };
    const center = (r: DOMRect) => ({ x: (r.left - box.left + r.width / 2) / zoom, y: (r.top - box.top + r.height / 2) / zoom });
    const cards = motion.honest ? [...seat.querySelectorAll<HTMLElement>(`.cards-row .card--${motion.role}:not(.unavailable)`)] : [];
    const size = box.height * 1.2;
    const at = cards[0] ? center(cards[0].getBoundingClientRect()) : { x: box.width / 2, y: box.height / 2 };
    Object.assign(ghost.style, { left: `${at.x - size / 2}px`, top: `${at.y - size / 2}px`, width: `${size}px`, height: `${size}px` });
    const runs = [
      reduced
        ? ghost.animate([{ opacity: 0 }, { opacity: 0.35, offset: 0.4 }, { opacity: 0 }], { duration: 600, fill: 'both' })
        : ghost.animate([
            { opacity: 0, transform: 'scale(0.7)' },
            { opacity: 0.5, transform: 'scale(1.05)', offset: 0.3 },
            { opacity: 0, transform: 'scale(1.5)' },
          ], { duration: GHOST_MS, easing: EASE_OUT_EXPO, fill: 'both' }),
    ];
    const glows: HTMLElement[] = [];
    for (const card of cards) {
      const r = card.getBoundingClientRect();
      const c = center(r);
      const d = (r.width / zoom) * 3.4;
      const glow = document.createElement('span');
      glow.className = 'seat-glow';
      Object.assign(glow.style, { left: `${c.x - d / 2}px`, top: `${c.y - d / 2}px`, width: `${d}px`, height: `${d}px` });
      glow.style.setProperty('--seat-glow', `var(--${motion.role})`);
      seat.append(glow);
      glows.push(glow);
      runs.push(glow.animate(reduced
        ? [{ opacity: 0, easing: EASE_IN_OUT }, { opacity: 0.7, offset: 0.35, easing: EASE_IN_OUT }, { opacity: 0 }]
        : [
            { opacity: 0, transform: 'scale(0.3)', easing: EASE_OUT_EXPO },
            { opacity: 0.85, transform: 'scale(1)', offset: 0.35, easing: EASE_IN_OUT },
            { opacity: 0, transform: 'scale(0.5)' },
          ], { duration: HONEST_GLOW_MS, fill: 'both' }));
      runs.push(card.animate([
        { filter: 'brightness(1) saturate(1)', easing: EASE_OUT_EXPO },
        { filter: 'brightness(1.45) saturate(1.2)', offset: 0.35, easing: EASE_IN_OUT },
        { filter: 'brightness(1) saturate(1)' },
      ], { duration: HONEST_GLOW_MS }));
    }
    Promise.all(runs.map((a) => a.finished)).then(() => onDone(motion.id), () => {});
    return () => {
      runs.forEach((a) => a.cancel());
      glows.forEach((g) => g.remove());
    };
  }, [motion, onDone]);
  return (
    <span ref={ref} className={`seat-ghost role--${motion.role}`} aria-hidden="true">
      <RoleIcon role={motion.role} />
    </span>
  );
}

// 政变：金色的纹章玫瑰从发起者身后显形。和声称的背后灵同样的大小、透明度和曲线，只是停留得久一点，没有牌光。
// 这条动效到 COUP_GHOST_MS 由 App 收掉（被政变的人等它收掉才看到选牌界面），所以这里只管播，不回调。
// 完整档：玫瑰显形后离开发起者，划弧飞到目标座位，落下时目标闪一圈、溅金屑和花瓣、牌桌震一下；600ms 起飞、460ms 落定，在 COUP_GHOST_MS 之内
const STRIKE_AT_MS = 600;
function SeatCoup({ targetId }: { targetId: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const ghost = ref.current!;
    const seat = ghost.parentElement! as HTMLElement & { currentCSSZoom?: number };
    const zoom = seat.currentCSSZoom ?? 1;
    const raw = seat.getBoundingClientRect();
    const box = { width: raw.width / zoom, height: raw.height / zoom };
    const size = box.height * 1.2;
    Object.assign(ghost.style, { left: `${(box.width - size) / 2}px`, top: `${(box.height - size) / 2}px`, width: `${size}px`, height: `${size}px` });
    const run = motionOff()
      ? ghost.animate([{ opacity: 0 }, { opacity: 0.35, offset: 0.4 }, { opacity: 0 }], { duration: COUP_GHOST_MS * 0.6, fill: 'both' })
      : ghost.animate([
          { opacity: 0, transform: 'scale(0.7)' },
          { opacity: 0.5, transform: 'scale(1.05)', offset: 0.3 },
          { opacity: 0, transform: 'scale(1.5)' },
        ], { duration: COUP_GHOST_MS, easing: EASE_OUT_EXPO, fill: 'both' });
    const throwAt = setTimeout(() => {
      // 目标是另一个座位，按 data-seat 找它在屏幕上的位置
      const target = document.querySelector(`[data-seat="${CSS.escape(targetId)}"]`);
      if (target) strike(seat, target, ghost.querySelector('svg') ?? ghost, () => shake(seat.closest('.board') ?? seat));
    }, STRIKE_AT_MS);
    return () => {
      run.cancel();
      clearTimeout(throwAt);
    };
  }, [targetId]);
  return (
    <span ref={ref} className="seat-ghost seat-ghost--coup" aria-hidden="true">
      <RoseIcon />
    </span>
  );
}

// 钱数。完整和精简档：收钱时金币一枚枚从桌心（偷窃时从被偷者的钱币上）划弧飞来，每落一枚加一、响一声，最后一枚落下时溅几点碎光（碎光只在完整档）；
// 花钱时每 65ms 减一、响一声；被偷时每飞走一枚减一，不响（落袋那边响）。关闭档直接显示新值，金币声由 App 整笔响一次。
// 每条金币动效挂一个新的计数（key 是动效的 id）：动效收掉（+N 淡出）后换回不带动效的计数，显示服务器给的数，中途被打断也不会停在半路
// 起点和终点取自动效自己带的 total，不看当时的 coins：事件比牌局状态先到，挂载那一刻 coins 可能还是旧值
const COIN_FLY_MS = 420;
const COIN_GAP_MS = 90;
// 最后一枚要在这条座位动效收掉（+N 淡出，style.css：延迟 260ms + 600ms）之前落地：(5 - 1) × 90 + 420 = 780ms。现行规则一次最多收 3 枚
const COIN_FLY_MAX = 5;
const COIN_DRAIN_MS = 65;
function CoinCount({ coins, motion, playCoin }: { coins: number; motion?: Extract<SeatMotion, { kind: 'coins' }>; playCoin?: (playerId: string) => void }) {
  const ref = useRef<HTMLSpanElement>(null);
  const [animated] = useState(() => !!motion && !motionOff());
  const [shown, setShown] = useState(motion ? motion.total - motion.delta : coins);
  useLayoutEffect(() => {
    if (!animated || !motion) return;
    const el = ref.current!;
    const start = motion.total - motion.delta;
    const step = (value: number, up: boolean) => {
      setShown(value);
      el.animate(up ? [{ transform: 'translateY(50%)', opacity: 0.2 }, { transform: 'none', opacity: 1 }] : [{ transform: 'translateY(-45%)', opacity: 0.3 }, { transform: 'none', opacity: 1 }], { duration: up ? 160 : 110, easing: EASE_OUT });
    };
    if (motion.delta < 0) {
      const stolen = !!motion.to;
      const timers = Array.from({ length: -motion.delta }, (_, i) => setTimeout(() => {
        step(start - i - 1, false);
        if (!stolen) playCoin?.(motion.playerId);
      }, stolen ? i * COIN_GAP_MS : 30 + i * COIN_DRAIN_MS));
      return () => timers.forEach(clearTimeout);
    }
    const icon = el.previousElementSibling ?? el;
    // 起飞点在别的组件里（桌心的叙述，或被偷者座位上的钱币），按选择器取它在屏幕上的位置
    const source = (motion.from && document.querySelector(`[data-seat="${CSS.escape(motion.from)}"] .coins svg`)) || document.querySelector('.narration') || document.querySelector('.table') || icon;
    const from = centerOf(source);
    const to = centerOf(icon);
    const n = Math.min(motion.delta, COIN_FLY_MAX);
    const layer = document.createElement('div');
    layer.className = 'fx-layer';
    document.body.append(layer);
    const dx = to.x - from.x;
    const dy = to.y - from.y;
    const lift = Math.min(110, Math.hypot(dx, dy) * 0.3);
    let landed = 0;
    const runs = Array.from({ length: n }, (_, i) => {
      const coin = document.createElement('i');
      coin.className = 'fx fx-coin';
      Object.assign(coin.style, { left: `${from.x}px`, top: `${from.y}px` });
      layer.append(coin);
      const spread = (i - (n - 1) / 2) * 16;
      // 抛物线取六个点：横向匀速，纵向先抬后落
      const frames = [0, 0.2, 0.4, 0.6, 0.8, 1].map((t) => ({
        opacity: t === 0 ? 0 : 1,
        transform: `translate(${dx * t + spread * Math.sin(Math.PI * t)}px, ${dy * t - 4 * lift * t * (1 - t)}px) scale(${1 - 0.35 * t})`,
      }));
      const run = coin.animate(frames, { duration: COIN_FLY_MS, delay: i * COIN_GAP_MS, easing: 'cubic-bezier(0.45, 0, 0.55, 1)', fill: 'both' });
      run.finished.then(() => {
        coin.remove();
        landed += 1;
        step(start + Math.round((motion.delta * landed) / n), true);
        playCoin?.(motion.playerId);
        if (landed === n) coinSparks(icon, Math.min(n + 2, 5));
      }, () => {});
      return run;
    });
    return () => {
      runs.forEach((r) => r.cancel());
      layer.remove();
    };
  }, []);
  // 没有动效时直接显示服务器给的数：这个组件可能一直挂着（单机再来一局不经过大厅），shown 只在挂载时取过一次
  return <span ref={ref} className={motion ? 'coin-count bump' : 'coin-count'}>{animated ? shown : coins}</span>;
}

// 针对性行动的目标在问询与对质期间被标出；进入选失去的影响力后让位给 losing
const TARGETED_PHASES: ReadonlySet<PublicState['phase']> = new Set(['awaitingChallenge', 'awaitingBlock', 'showdown']);

function GameBoard(props: {
  claude?: ClaudeLobby;
  court: boolean;
  state: PublicState;
  solo: boolean;
  shortcuts: boolean;
  suspended: boolean;
  hand: Card[];
  me: string | undefined;
  hostId: string;
  hostName: string;
  // 只观战（CONTEXT.md）：下一局也不入座
  watchOnly: boolean;
  lesson: Lesson | null;
  lessonInStage: boolean;
  // 牌局中按大厅名单认出电脑玩家：电脑只在大厅阶段增减
  computers: ReadonlyMap<string, Strength>;
  // 同样认出 AI 玩家：自报的模型名写在名字前的徽标和没人说话时的铭牌上
  models: ReadonlyMap<string, string>;
  notice: TransientNoticeState | null;
  reactions: Record<string, ReactionBubble>;
  latestReaction: LatestReaction | null;
  onDismissReaction: (playerId: string) => void;
  selectedAction: ActionType | null;
  setSelectedAction: (a: ActionType | null) => void;
  onAction: (action: ActionType, targetId?: string) => void;
  onLeave: () => void;
  onIntent: (i: Parameters<typeof send>[1]) => void;
  clock: Clock | null;
  deadlineAt: number | null;
  log: LogEntry[];
  motions: SeatMotion[];
  onMotionDone: (id: number) => void;
  // 金币逐枚响：每落袋、每花掉一枚响一次（关闭档不传进来逐枚响，App 整笔响一次）
  playCoin?: (playerId: string) => void;
  // 自己被刺杀、匕首还在选牌舞台里落着（App 让舞台多留到落完）：座位先不显示出局
  stabbing?: boolean;
  locale: Locale;
}) {
  const { state, me } = props;
  const tutorial = props.lesson !== null;
  const myView = state.players.find((p) => p.id === me);
  const decision = me && awaitingMe(state, me) ? state.phase : null;
  const isMyTurn = decision === 'choosingAction';
  const aliveOthers = state.players.filter((p) => p.alive && p.id !== me);
  const pending = state.pending;

  // 赛后揭晓：获胜者点暗牌向所有人翻开。教程终局只有「返回菜单」
  const canPostGameReveal = !tutorial && state.phase === 'gameOver' && !!me && state.winnerId === me;
  // 战绩图：和赛后揭晓一样只给获胜者，教程没有
  const [posterOpen, setPosterOpen] = useState(false);
  // 牌局结束后，或真人玩家都已出局（只剩电脑和 AI 玩家在打）时，房主可以再来一局；旁观的其他真人照常旁观，不提示等房主
  const rematchOpen = state.phase === 'gameOver' ? !props.claude : !state.players.some((p) => p.alive && !props.computers.has(p.id) && !props.models.has(p.id));
  // 还有 AI 玩家在打时，再来一局先确认一次
  const [confirmRematch, setConfirmRematch] = useState(false);
  const rematch = () => {
    setConfirmRematch(false);
    props.onIntent({ type: 'rematch' });
  };
  const aiPlaying = state.phase !== 'gameOver' && state.players.some((p) => p.alive && props.models.has(p.id));
  // 对质时等待提示由对质舞台给出，控制区不再重复
  // 叙述、记录、等待行、表态用的牌局状态：中文里自己的昵称换成「你」
  const told = selfAsYou(state, me, props.locale);
  const waiting = me && state.phase !== 'showdown' ? describeWaiting(told, me, props.locale) : null;
  // 观战（CONTEXT.md）：不在这局牌局里，等待行开头一个眼睛
  const spectating = !myView && state.phase !== 'gameOver';
  const timer = <DecisionTimer clock={props.clock} locale={props.locale} />;
  // 选目标时悬停（键盘焦点、长按）的那个名字：它的座位蒙上一层，中间是这个行动的图标
  const [aimedAt, setAimedAt] = useState<string | null>(null);
  const aim = props.selectedAction ? AIM_ICONS[props.selectedAction] : undefined;
  useEffect(() => {
    if (!props.selectedAction || !isMyTurn) setAimedAt(null);
  }, [props.selectedAction, isMyTurn]);

  // 被刺杀的人自己那边：匕首落完、选牌舞台收起（stabbing 变回 false）之后座位才显示出局，下沉和灰烬接在落刀后面
  const shownDead = (p: PublicState['players'][number]) => !p.alive && !(p.id === me && props.stabbing);
  // 有人新翻开一张明牌（弃牌）时，那张牌边扬起几粒浮尘（只在完整档）；出局的那一张不扬，改由下面升起灰烬。重连后第一次拿到的状态只记下、不播
  const revealedSeen = useRef(new Map<string, number>());
  useEffect(() => {
    const seen = revealedSeen.current;
    for (const p of state.players) {
      const before = seen.get(p.id);
      seen.set(p.id, p.revealed.length);
      if (before === undefined || p.revealed.length <= before || !p.alive) continue;
      const card = document.querySelector(`[data-seat="${CSS.escape(p.id)}"] .cards-row > :last-child`);
      if (card) dust(card);
    }
  }, [state]);
  // 淘汰：座位显示出局时，等最后一张翻完（card-flip 400ms）从整排牌上升起灰烬（只在完整档）。重连进来时已出局的不补播
  const deadSeen = useRef<Set<string> | null>(null);
  useEffect(() => {
    const first = deadSeen.current === null;
    const seen = (deadSeen.current ??= new Set());
    for (const p of state.players) {
      // 单人再来一局时牌桌不卸载：又活过来的人从记录里拿掉，下一局出局时照样播
      if (!shownDead(p)) seen.delete(p.id);
      if (!shownDead(p) || seen.has(p.id)) continue;
      seen.add(p.id);
      const row = document.querySelector(`[data-seat="${CSS.escape(p.id)}"] .cards-row`);
      if (!first && row) setTimeout(() => ash(row), ASH_AFTER_FLIP_MS);
    }
  }, [state, props.stabbing]);
  // 只在自己赢时撒金箔（只在完整档）；别人赢、旁观都不撒。揭穿谎言直接结束时对质舞台还开着，等它收起再撒（同戴冠，见 style.css）。
  // 舞台由 App 开关，牌桌只能看它还在不在
  const iWon = state.phase === 'gameOver' && !!me && state.winnerId === me;
  // 重连进一局已经赢了的牌局不补撒：只在看着牌局结束时撒
  const sawGame = useRef(false);
  if (state.phase !== 'gameOver') sawGame.current = true;
  useEffect(() => {
    if (!iWon || !sawGame.current) return;
    let timer: ReturnType<typeof setTimeout>;
    // 对质的揭晓几秒就收；等了 10 秒舞台还开着就不撒了
    const waitStage = (triesLeft: number) => {
      if (!document.querySelector('.stage-overlay[open]')) timer = setTimeout(foil, 350);
      else if (triesLeft > 0) timer = setTimeout(() => waitStage(triesLeft - 1), 200);
    };
    waitStage(50);
    return () => clearTimeout(timer);
  }, [iWon]);

  const lines = props.court ? pendingLines(told, props.locale) : null;
  const narration = lines ? lines.block ?? lines.action
    : pending?.blockById && pending.blockRole ? translateParts<Segment>(props.locale, 'blockedAction', {
        blocker: nameOf(told, pending.blockById),
        role: { text: roleName(props.locale, pending.blockRole), role: pending.blockRole },
        action: actionName(props.locale, pending.action),
      }) : describePending(told, props.locale);
  const blocking = state.challengeSubject === 'block';
  const claimant = blocking ? pending?.blockById : pending?.actorId;
  const claim = blocking ? pending?.blockRole : pending?.claimedRole;
  const challengePrompt = claimant && claim
    ? translate(props.locale, 'challengeClaim', { name: nameOf(told, claimant), role: roleName(props.locale, claim) })
    : translate(props.locale, 'challengePrompt');
  // 终局：胜者写在桌心，座位戴冠、挂金环；不再另起横幅
  const winnerText = state.phase === 'gameOver'
    ? state.winnerId === me ? translate(props.locale, 'youWin') : translate(props.locale, 'winner', { name: nameOf(state, state.winnerId) })
    : null;
  // 胜负那一行用衬线标题的字号（昵称回到无衬线），同对质舞台的标题
  const winnerLine = !narration && winnerText
    ? state.winnerId === me ? winnerText : translateParts<ReactNode>(props.locale, 'winner', { name: <span key="name" className="stage-name">{nameOf(state, state.winnerId)}</span> })
    : null;

  type SeatPlayer = PublicState['players'][number];
  const seats = placeSeats(state.players, me);
  const rails: Record<SeatSide, PlacedSeat<SeatPlayer>[]> = { left: [], top: [], right: [] };
  for (const s of seats.opponents) rails[s.side].push(s);

  const describe = (reaction: Reaction) => describeReaction(props.locale, reaction, (id) => nameOf(told, id));
  // 表态和模型名共用座位下沿，出现时不推动牌桌。
  // 文字由下方 live region 朗读，这里对读屏隐藏；点掉只是鼠标/触屏的便利，不进 Tab 顺序
  const renderNameplate = (playerId: string) => {
    const bubble = props.reactions[playerId];
    return (
      <div
        key={bubble?.id}
        className={`nameplate${bubble ? ' speaking' : ''}`}
        aria-hidden="true"
        title={bubble ? translate(props.locale, 'reactionDismiss') : undefined}
        onClick={bubble ? () => props.onDismissReaction(playerId) : undefined}
      >
        {bubble && (
          <span className="nameplate-text">
            <Segments segments={describe(bubble.reaction)} />
          </span>
        )}
        {!bubble && props.models.has(playerId) && <span className="nameplate-model">{props.models.get(playerId)}</span>}
      </div>
    );
  };
  const latest = props.latestReaction;

  // angle 缺省即自己的座位（近端）
  const renderSeat = (p: SeatPlayer, angle?: number) => {
    const isCurrent = p.id === state.currentPlayerId;
    // 正在私下选牌失去影响力的人：座位高亮，配合控制区的等待提示
    const isLosing = state.phase === 'choosingLoss' && p.id === state.lossPlayerId;
    const influence = influenceOf(state, p);
    const isTargeted = p.alive && pending?.targetId === p.id && TARGETED_PHASES.has(state.phase);
    const isWinner = state.phase === 'gameOver' && p.id === state.winnerId;
    // 被质疑的阻挡者：金框还在行动者身上，他的座位用所声称角色的颜色另围一圈
    const claimRole = state.phase === 'awaitingChallenge' && state.challengeSubject === 'block' && p.id === pending?.blockById ? pending.blockRole : undefined;
    const style = { ...(angle != null && { '--seat-angle': `${angle}deg` }), ...(claimRole && { '--claim': `var(--${claimRole})` }) } as CSSProperties;
    const coinMotion = props.motions.find((m) => m.playerId === p.id && m.kind === 'coins');
    const ghost = props.motions.find((m) => m.playerId === p.id && m.kind === 'ghost');
    const coup = props.motions.find((m) => m.playerId === p.id && m.kind === 'coup');
    return (
      <div
        key={p.id}
        data-seat={p.id}
        className={`seat ${angle == null ? 'self' : 'opponent'}${isCurrent ? ' current' : ''}${isLosing ? ' losing' : ''}${isTargeted ? ' targeted' : ''}${isWinner ? ' winner' : ''}${claimRole ? ' claimant' : ''}${shownDead(p) ? ' dead' : ''}`}
        aria-current={isCurrent ? 'true' : undefined}
        style={style}
      >
        <div className="seat-head">
          <SeatName name={p.name} winnerLabel={isWinner ? translate(props.locale, 'winnerMarker') : undefined}>
            {props.computers.has(p.id) && <ComputerBadge strength={props.computers.get(p.id)!} locale={props.locale} />}
            {props.models.has(p.id) && <AiBadge model={props.models.get(p.id)!} locale={props.locale} />}
            <PlayerName name={p.name} />
            {p.id === me && <span className="visually-hidden">{translate(props.locale, 'selfMarker')}</span>}
            {isTargeted && <span className="visually-hidden">{translate(props.locale, 'targetedMarker')}</span>}
          </SeatName>
          {!shownDead(p) ? (
            <span className="coins" role="img" aria-label={localizeCoinCount(props.locale, p.coins)}>
              <CoinIcon />
              <CoinCount key={`count-${coinMotion?.id ?? ''}`} coins={p.coins} motion={coinMotion?.kind === 'coins' ? coinMotion : undefined} playCoin={props.playCoin} />
              {coinMotion?.kind === 'coins' && (
                <span
                  key={`delta-${coinMotion.id}`}
                  className={`coin-delta ${coinMotion.delta > 0 ? 'gain' : 'loss'}`}
                  aria-hidden="true"
                  onAnimationEnd={() => props.onMotionDone(coinMotion.id)}
                >
                  {coinMotion.delta > 0 ? '+' : '−'}{Math.abs(coinMotion.delta)}
                </span>
              )}
            </span>
          ) : (
            <span className="seat-out">{translate(props.locale, 'eliminatedMarker')}</span>
          )}
        </div>
        <div className="cards-row" role="group" aria-label={translate(props.locale, 'influenceCount', { count: influence })}>
          {p.id === me
            ? props.hand.map((c, i) => {
                if (!canPostGameReveal) return <CardView key={c.id} role={c.role} locale={props.locale} />;
                const revealedNow = p.postGameRevealed.some((r) => r.slot === i);
                // 揭晓后仍是同一个按钮（aria-disabled），牌才能平滑落回座位一行
                return (
                  <button
                    key={c.id}
                    className="post-game-reveal"
                    aria-disabled={revealedNow || props.suspended || undefined}
                    aria-label={translate(props.locale, revealedNow ? 'cardPostGameRevealed' : 'cardPostGameHidden', { role: roleName(props.locale, c.role) })}
                    onClick={revealedNow || props.suspended ? undefined : () => props.onIntent({ type: 'revealPostGameCard', cardId: c.id })}
                  >
                    <CardView role={c.role} locale={props.locale} peekable={false} />
                  </button>
                );
              })
            : Array.from({ length: p.handCount }, (_, i) => {
                const shown = p.postGameRevealed.find((r) => r.slot === i);
                return shown
                  ? <CardView key={`back-${i}`} role={shown.role} locale={props.locale} small postGameRevealed />
                  : <CardBack key={`back-${i}`} locale={props.locale} />;
              })}
          {p.revealed.map((role, i) => (
            <CardView key={`rev-${i}`} role={role} locale={props.locale} unavailable small={p.id !== me} />
          ))}
        </div>
        {renderNameplate(p.id)}
        {seatAction && p.id !== me && p.alive && (
          <button
            className="seat-pick"
            title={p.name}
            aria-label={translate(props.locale, 'seatTarget', { action: actionName(props.locale, seatAction), name: p.name })}
            onPointerEnter={(event) => event.pointerType === 'mouse' && setAimedAt(p.id)}
            onPointerLeave={() => setAimedAt(null)}
            onFocus={() => setAimedAt(p.id)}
            onBlur={() => setAimedAt(null)}
            onClick={() => props.onAction(seatAction, p.id)}
          />
        )}
        {ghost?.kind === 'ghost' && <SeatGhost key={ghost.id} motion={ghost} onDone={props.onMotionDone} />}
        {coup?.kind === 'coup' && <SeatCoup key={coup.id} targetId={coup.targetId} />}
        {aim && p.id !== me && p.alive && (
          <span className={`seat-aim${aimedAt === p.id ? ' active' : ''}`} style={{ color: aim.color }} aria-hidden="true">
            {aim.icon}
          </span>
        )}
      </div>
    );
  };

  // 控制区内容切换的键：变化时重挂载以触发入场动画（避免行动选项闪现）
  let controlMode = 'waiting';
  if (isMyTurn) controlMode = 'action';
  else if (decision === 'awaitingChallenge') controlMode = 'challenge';
  else if (decision === 'awaitingBlock') controlMode = 'block';
  else if (decision === 'choosingLoss') controlMode = 'loss';
  else if (decision === 'choosingExchange') controlMode = 'exchange';
  else if (me === props.hostId && rematchOpen) controlMode = 'rematch';
  // 再来一局的键不随行动者变：旁观时电脑约 1 秒一步，按钮不能每步重挂载、短暂 inert；等待行同理。
  // 自己的决定带上截止时刻：服务器只在进入新决定时重新计时（room.test.ts「问询窗口时限从进入窗口起算」），
  // 所以下一回合、对同一行动者的阻挡的质疑窗口不再和上一个决定同键，记在旧键上的收起、亮起和表态面板不会带过去
  const decisionAt = controlMode === 'waiting' ? '' : `@${props.deadlineAt ?? ''}`;
  const controlKey = controlMode === 'rematch' ? controlMode : `${controlMode}:${state.currentPlayerId ?? ''}:${pending?.actorId ?? ''}:${state.lossPlayerId ?? ''}${decisionAt}`;
  // 时间到时服务器替你选的：行动超时收入（金币够了必须政变时政变），问询窗口超时放过
  const mustCoup = (myView?.coins ?? 0) >= FORCED_COUP_COINS;
  const defaultPick: TimeoutPick | null =
    controlMode === 'action' ? (mustCoup ? 'coup' : 'income') : controlMode === 'challenge' ? 'passChallenge' : controlMode === 'block' ? 'passBlock' : null;
  const [timeoutPick, setTimeoutPick] = useState<{ key: string; pick: TimeoutPick; until: number } | null>(null);
  useEffect(() => {
    const left = remainingOf(props.clock);
    if (!defaultPick || tutorial || left == null) return;
    const timer = setTimeout(() => {
      props.setSelectedAction(null); // 正在选目标：先退回行动网格，亮的是「收入」
      const until = performance.now() + TIMEOUT_PICK_MS;
      setTimeoutPick((cur) => (cur?.key === controlKey ? cur : { key: controlKey, pick: defaultPick, until }));
    }, Math.max(0, left - TIMEOUT_LEAD_MS));
    return () => clearTimeout(timer);
  }, [controlKey, defaultPick, props.clock?.snapshot, props.clock?.serverOffsetMs, tutorial]);
  // 高亮至少保留 800ms。新决策到得晚时，旧按钮一直锁到新决策到达。
  useEffect(() => {
    if (!timeoutPick || timeoutPick.key === controlKey) return;
    const timer = setTimeout(() => setTimeoutPick(null), Math.max(0, timeoutPick.until - performance.now()));
    return () => clearTimeout(timer);
  }, [timeoutPick, controlKey]);
  // 亮起的那一下按钮不再收输入；服务器的新状态先到了，控制区先停在亮着按钮的那一刻，到点再换
  const lit = timeoutPick?.key === controlKey ? timeoutPick.pick : null;
  const holding = !!timeoutPick && timeoutPick.key !== controlKey;
  const shownKey = holding ? timeoutPick.key : controlKey;
  // 控制区外壳常驻，换内容（换模式、进出选目标、等待提示变化）时高度平滑过渡；内层按 controlKey 重挂载播入场动画
  const controlsRef = useRef<HTMLDivElement>(null);
  const frozenBody = useRef<ReactNode>(null);
  // 抽屉：控制区吸在底边时可以收成标题行（提示 + 倒计时）。收起只对眼下这个决定有效，新的决定总是展开着来，
  // 错过不了限时窗口。教程的讲解在控制区里，不收；等待行本来就只有一行
  const decisionMine = controlMode === 'action' || controlMode === 'challenge' || controlMode === 'block';
  const collapsible = !tutorial && decisionMine;
  const [collapsedKey, setCollapsedKey] = useState<string | null>(null);
  // 决定一换就忘掉收起，新的决定总是展开着来；不指望键不会再来（教程没有截止时刻，每次轮到自己都是 action:<我>::@）
  if (collapsedKey !== null && collapsedKey !== shownKey) setCollapsedKey(null);
  const collapsed = collapsible && collapsedKey === shownKey;
  const headingId = controlMode === 'action' ? (ACTIONS.find((a) => a.type === props.selectedAction)?.needsTarget ? 'target-heading' : 'action-heading') : `${controlMode}-heading`;
  // 等待时可以继续挑表态；自己的新决策到来时让出焦点，避免挡住限时操作。
  const [reactionKey, setReactionKey] = useState<string | null>(null);
  const canReact = !tutorial && !!myView;
  const reacting = reactionKey !== null;
  if (reacting && (!canReact || props.suspended || (controlMode !== 'waiting' && reactionKey !== controlKey))) {
    setReactionKey(null);
  }
  const reactionButton = canReact && (
    <button className="reaction-toggle" aria-label={translate(props.locale, 'reactionToggle')} aria-haspopup="dialog"
      aria-expanded={reacting} disabled={props.suspended} onClick={() => setReactionKey(controlKey)}>
      <Glyph size={20}>
        <path d="M6 18H5a3 3 0 0 1-3-3V7a3 3 0 0 1 3-3h14a3 3 0 0 1 3 3v8a3 3 0 0 1-3 3h-8l-5 3Z" />
        <path d="M7 11h1m3.5 0h1m3.5 0h1" />
      </Glyph>
    </button>
  );
  const headTimer = collapsible ? (
    <span className="decision-end">
      {reactionButton}
      {timer}
      <DrawerToggle collapsed={collapsed} labelledBy={headingId} target={controlsRef} onToggle={() => setCollapsedKey(collapsed ? null : shownKey)} />
    </span>
  ) : timer;
  useSmoothHeight(controlsRef, [shownKey, props.selectedAction, waiting, props.locale, props.lesson?.step.id, collapsed]);
  // 吸在视口底边时才浮起来（Flat-By-Default）：视口底边让出 1px，整块看不全就是吸住了
  useEffect(() => {
    const el = controlsRef.current;
    if (!el) return;
    const io = new IntersectionObserver(([entry]) => el.toggleAttribute('data-stuck', entry.intersectionRatio < 1), { rootMargin: '0px 0px -1px 0px', threshold: 1 });
    io.observe(el);
    return () => io.disconnect();
  }, []);
  // 教程里只放开剧本上的那一个选择：它换成金色主按钮，其余照常显示但禁用，悬浮或长按看功能说明（同行动气泡）。
  // 这一步的规则说明关掉之前一个也不放开
  const scripted: TutorialMove | null = props.lesson && !props.lesson.ruleTip && 'you' in props.lesson.step ? props.lesson.step.you : null;
  const goldIfScripted = (allowed: boolean, className?: string) =>
    tutorial ? { className: allowed ? 'primary' : className, disabled: !allowed } : { className };
  const withTip = (tip: ReactNode, button: ReactNode) => (tutorial ? <TipAnchor tip={tip}>{button}</TipAnchor> : button);
  // 换内容后短暂 inert：别人抢先阻挡外援时，按钮原地从「阻挡」换成「质疑」，手快的那一下不能落到新按钮上。
  // 固定时长是刻意的粗略估计：盖过入场动画和一次手快的点击，远短于决策倒计时
  const [armedKey, setArmedKey] = useState(shownKey);
  useEffect(() => {
    const timer = setTimeout(() => setArmedKey(shownKey), CONTROLS_ARM_MS);
    return () => clearTimeout(timer);
  }, [shownKey]);
  // 讲解在控制区时，焦点等控制区解除 inert 后再落到金色按钮上
  const armed = armedKey === shownKey;
  const enabled = armed && !lit && !props.suspended;
  const seatAction = !tutorial && enabled && !holding && !collapsed && isMyTurn && aim ? props.selectedAction : null;
  const centerText = narration ?? (isMyTurn ? [translate(props.locale, seatAction ? 'pickSeat' : 'yourTurn')] : winnerText ? [winnerText] : null);
  const duel = props.court && state.players.filter((p) => !shownDead(p)).length === 2;
  // 键盘快捷键：按下的键对应控制区里哪个按钮，就点哪个。控制区换内容后 inert 的那一会儿、对话框（舞台、规则、设置）开着时都不响应
  useEffect(() => {
    if (!props.shortcuts) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented) return; // 表态面板开着时 Esc 是收起它
      const typing = event.target instanceof Element && !!event.target.closest('input, textarea, select, [contenteditable]');
      const key = shortcutOf(event, typing || !!document.querySelector('dialog[open]'));
      const body = controlsRef.current?.querySelector<HTMLElement>('.controls-body');
      if (!key || !body || body.inert) return;
      const button = body.querySelector<HTMLButtonElement>(`button[aria-keyshortcuts="${key}"]:not(:disabled)`);
      if (!button) return;
      event.preventDefault();
      button.click();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [props.shortcuts]);
  // 快捷键关掉时按钮也不标自己的键：读屏不该念出按了没用的键
  const key = (k: string) => (props.shortcuts ? k : undefined);
  useLessonFocus(controlsRef, props.lessonInStage || !armed ? null : props.lesson, [armed, controlKey, props.selectedAction, props.lessonInStage]);

  // 还没结算完的那一组不进记录：桌心的叙述正说着它
  const groups = groupLog(props.log, told, props.locale).filter((g) => !g.open).reverse();
  const [expanded, setExpanded] = useState<Set<number>>(new Set());

  const toggleGroup = (id: number) => {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  // 控制区当前的内容
  const litProps = (pick: TimeoutPick, button: { className?: string; disabled?: boolean }) => (lit === pick ? { ...button, className: 'primary timeout-pick' } : button);
  // 自己是暗杀、偷窃的目标时，「不阻挡」的后果：气泡里画出来，读屏念出来。偷不到东西（没有金币）时不提
  const stealLoss = Math.min(STEAL_AMOUNT, myView?.coins ?? 0);
  const passBlockCost = tutorial || pending?.targetId !== me ? null : pending?.action === 'assassinate' ? 'influence' : pending?.action === 'steal' && stealLoss > 0 ? stealLoss : null;
  const passBlockButton = (
    <button {...litProps('passBlock', goldIfScripted(scripted?.type === 'passBlock', 'ghost'))} aria-keyshortcuts={key(PASS_KEY)} aria-describedby={passBlockCost === null ? undefined : 'pass-block-cost'} onClick={() => props.onIntent({ type: 'passBlock' })}>
      {translate(props.locale, 'passBlock')}
    </button>
  );
  const position = (props.claude?.queue.indexOf(me ?? '') ?? -1) + 1;
  const spectatingText = translate(props.locale, props.watchOnly ? 'watchingOnly' : 'spectating');
  const body = (
      <div className="controls-body" id="controls-body" key={controlKey} {...{ inert: enabled ? undefined : '' }}>
        {controlMode === 'action' && (
          <Actions
            timer={headTimer}
            coins={myView?.coins ?? 0}
            selectedAction={props.selectedAction}
            shortcuts={props.shortcuts}
            onSelect={props.setSelectedAction}
            targets={aliveOthers}
            onAction={props.onAction}
            onAim={setAimedAt}
            lit={lit}
            only={!tutorial ? undefined : scripted?.type === 'chooseAction' ? { action: scripted.action, targetId: scripted.target === undefined ? undefined : state.players[scripted.target]?.id } : null}
            locale={props.locale}
          />
        )}

        {controlMode === 'challenge' && (
          <div className="row" role="group" aria-labelledby="challenge-heading">
            <p id="challenge-heading" className="decision-heading">{challengePrompt} {headTimer}</p>
            {withTip(translate(props.locale, 'challengeTip'), (
              <button {...goldIfScripted(scripted?.type === 'challenge')} aria-keyshortcuts={key(CHALLENGE_KEY)} onClick={() => props.onIntent({ type: 'challenge' })}>{translate(props.locale, 'challenge')}</button>
            ))}
            {withTip(translate(props.locale, 'passChallengeTip'), (
              <button {...litProps('passChallenge', goldIfScripted(scripted?.type === 'passChallenge', 'ghost'))} aria-keyshortcuts={key(PASS_KEY)} onClick={() => props.onIntent({ type: 'passChallenge' })}>
                {translate(props.locale, 'passChallenge')}
              </button>
            ))}
          </div>
        )}

        {controlMode === 'block' && pending && (
          <div className="row" role="group" aria-labelledby="block-heading">
            <p id="block-heading" className="decision-heading">{translate(props.locale, 'blockPrompt')} {headTimer}</p>
            {BLOCK_ROLES[pending.action].map((r) => (
              <Fragment key={r}>
                {withTip(<span className={`role--${r}`}><RoleIcon role={r} /></span>, (
                  <button {...goldIfScripted(scripted?.type === 'block' && scripted.role === r, `role-btn role--${r}`)} aria-keyshortcuts={key(BLOCK_KEYS[r])} onClick={() => props.onIntent({ type: 'block', role: r })}>
                    {translate(props.locale, 'blockWith', { role: roleName(props.locale, r) })}
                  </button>
                ))}
              </Fragment>
            ))}
            {tutorial ? (
              <TipAnchor tip={translate(props.locale, 'passBlockTip')}>{passBlockButton}</TipAnchor>
            ) : passBlockCost === null ? passBlockButton : (
              <TipAnchor tip={passBlockCost === 'influence'
                ? <span className="action-tip-loss"><CardIcon />−1</span>
                : <span className="action-tip-coins"><CoinIcon />−{passBlockCost}</span>}
              >
                {passBlockButton}
              </TipAnchor>
            )}
            {passBlockCost !== null && (
              <span id="pass-block-cost" className="visually-hidden">
                {passBlockCost === 'influence' ? translate(props.locale, 'passBlockLosesInfluence') : translate(props.locale, 'passBlockLosesCoins', { count: passBlockCost })}
              </span>
            )}
          </div>
        )}

        {state.phase === 'gameOver' && (props.claude || me !== props.hostId) && (
          <div className="waiting">{props.claude ? '即将返回大厅' : translate(props.locale, 'waitingForRematch', { name: props.hostName })}</div>
        )}

        {/* 再来一局和分享战绩是同一行的两个按钮，中间留缝。教程没有再来一局：走完只回入口菜单 */}
        {(controlMode === 'rematch' || canPostGameReveal) && (
          <div className="row end-row">
            {controlMode === 'rematch' && (
              tutorial ? (
                <button className="primary" onClick={props.onLeave}>{translate(props.locale, 'backToMenu')}</button>
              ) : (
                <button className="primary" aria-keyshortcuts={key(REMATCH_KEY)} onClick={() => (aiPlaying ? setConfirmRematch(true) : rematch())}>
                  {translate(props.locale, 'rematch')}
                </button>
              )
            )}
            {canPostGameReveal && (
              <button className="ghost" onClick={() => setPosterOpen(true)}>{translate(props.locale, 'posterOpen')}</button>
            )}
          </div>
        )}

        {props.claude && !props.claude.online && <div className="waiting" role="status">Claude 暂时离线</div>}
        {props.claude && spectating && (
          <div className="claude-queue">
            {position > 0 && <span role="status">排队第 {position} 位</span>}
            <button className="ghost" disabled={props.suspended} onClick={() => props.onIntent({ type: 'setWatching', watching: position > 0 })}>
              {position ? '取消' : '下局入座'}
            </button>
          </div>
        )}
        {(waiting || spectating) && (
          <div className="waiting decision-heading">
            <span>
              {spectating && !props.claude && <span className="spectating" role="img" aria-label={spectatingText} title={spectatingText}><EyeIcon /></span>}
              {waiting}
            </span>
            {waiting && <span className="decision-end">{reactionButton}{timer}</span>}
          </div>
        )}
        {!decisionMine && !waiting && reactionButton}
      </div>
  );
  // 停在亮着按钮的那一刻时，画的是那一刻的控制区（已 inert，只是看）
  if (!holding) frozenBody.current = body;
  const showBar = !timeoutPick && (decisionMine || !!waiting);

  return (
    <div className="board" data-duel={duel || undefined}>
      <TransientMessage
        value={props.notice}
        className="notice"
        role="status"
        ariaLive="polite"
        render={(visibleNotice) => localizeNotice(props.locale, visibleNotice.descriptor, me, (id) => nameOf(state, id))}
      />

      <div className="board-content">
      <div className="table" data-seats={seats.opponents.length}>
        <div className="opponent-seats">
          {(['left', 'top', 'right'] as const).map((side) => (
            <div key={side} className={`rail rail--${side}`}>
              {rails[side].map((s) => renderSeat(s.player, s.angle))}
            </div>
          ))}
        </div>
        {/* live 区常驻；倒计时放在外面，避免读屏每秒播报 */}
        <div className={`narration${centerText ? '' : ' is-empty'}`}>
          {duel && !centerText && (
            <span className="duel-mark" aria-hidden="true">
              <Glyph>
                <path d="M3 3l4 1 11 12-2 2L4 7ZM14 19l5-5m-2 3 4 4M3 21l4-4m-2-3 5 5M6 16l3-3m-1 5 3-3m2-6 4-5 4-1-1 4-5 4" />
              </Glyph>
            </span>
          )}
          <span className="narration-text" aria-live="polite">
            {centerText && (
              <span key={segmentsText(centerText)} className={`narration-line${winnerLine ? ' narration-winner' : ''}${isMyTurn ? ' turn' : ''}`}>
                {lines?.block && <span className="prior-action"><Segments segments={lines.action} /></span>}
                {winnerLine ?? <Segments segments={centerText} />}
              </span>
            )}
          </span>
        </div>
      </div>

      {seats.self && renderSeat(seats.self)}

      <div className="controls" ref={controlsRef} data-suspended={props.suspended || undefined} data-collapsed={collapsed || undefined}>
      {showBar && <DecisionBar key={props.clock?.snapshot?.deadlineAt} clock={props.clock} totalMs={props.clock?.snapshot?.limitMs ?? (state.phase === 'choosingAction' || state.phase === 'choosingExchange' ? ACTION_TIMEOUT_MS : WINDOW_TIMEOUT_MS)} mine={decisionMine} />}
      {/* 舞台开着时讲解在舞台里，这里收起（高度 0fr ↔ 1fr） */}
      {props.lesson && (
        <div className={`collapse lesson-region${props.lessonInStage ? '' : ' open'}`} {...{ inert: props.lessonInStage ? '' : undefined }}>
          <LessonBlock lesson={props.lesson} locale={props.locale} />
        </div>
      )}
      {holding ? frozenBody.current : body}
      </div>

        {confirmRematch && aiPlaying && (
          <Confirmation
            locale={props.locale}
            label={translate(props.locale, 'rematch')}
            text={translate(props.locale, 'rematchConfirmation')}
            action={translate(props.locale, 'confirmRematch')}
            suspended={props.suspended}
            onConfirm={rematch}
            onClose={() => setConfirmRematch(false)}
          />
        )}

        {posterOpen && canPostGameReveal && (
          <PosterDialog court={props.court} state={state} computers={props.computers} solo={props.solo} locale={props.locale} onClose={() => setPosterOpen(false)} />
        )}

        {/* 教程不教表态，也不让电脑的表态被误读成规则信号 */}
        {/* 观战的人没有座位，表态没处显示 */}
        {canReact && (
          <ReactionTray state={state} me={me} locale={props.locale} open={reacting} onClose={() => setReactionKey(null)} onReact={(reaction) => props.onIntent({ type: 'react', reaction })} />
        )}

        {/* 别人的表态读给读屏用户；自己的不读 */}
        <div className="visually-hidden" aria-live="polite">
          {latest && latest.playerId !== me && (
            <span key={latest.id}>
              {translate(props.locale, 'reactionLive', { name: nameOf(told, latest.playerId), text: segmentsText(describe(latest.reaction)) })}
            </span>
          )}
        </div>

        {groups.length > 0 && (
          <div className="log">
            {groups.map((g, i) => (
              <Fragment key={g.id}>
                {i > 0 && <div className="log-sep" aria-hidden="true" />}
                <div className="log-group">
                  <button
                    className="log-header"
                    onClick={g.entries.length ? () => toggleGroup(g.id) : undefined}
                    aria-expanded={g.entries.length ? expanded.has(g.id) : undefined}
                    aria-label={g.entries.length ? translate(props.locale, expanded.has(g.id) ? 'collapseLog' : 'expandLog', { action: segmentsText(g.action) }) : undefined}
                  >
                    {g.entries.length > 0 && (
                      <span className={`log-chevron${expanded.has(g.id) ? ' open' : ''}`}>▸</span>
                    )}
                    <span><Segments segments={g.action} /></span>
                  </button>
                  {/* 条目常驻，高度在 0fr ↔ 1fr 之间过渡（同 .notice-region）；收起时 inert，读屏和 Tab 跳过 */}
                  {g.entries.length > 0 && (
                    <div
                      className={`collapse${expanded.has(g.id) ? ' open' : ''}`}
                      {...{ inert: expanded.has(g.id) ? undefined : '' }}
                    >
                      <div className="log-entries">
                        {g.entries.map((en) => (
                          <div key={en.id} className="log-entry">
                            <Segments segments={en.text} />
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              </Fragment>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

function Actions(props: {
  timer: ReactNode;
  coins: number;
  selectedAction: ActionType | null;
  shortcuts: boolean;
  onSelect: (a: ActionType | null) => void;
  targets: { id: string; name: string }[];
  onAction: (a: ActionType, targetId?: string) => void;
  // 选目标时悬停、键盘焦点或长按某个名字（离开时 null）：那个座位蒙上一层行动的图标
  onAim: (targetId: string | null) => void;
  // 时间到、服务器会替你选的那个行动：亮成金色
  lit: TimeoutPick | null;
  // 教程：只放开这个行动（和目标），null 是一个都不放开；undefined 不在教程里
  only?: { action: ActionType; targetId?: string } | null;
  locale: Locale;
}) {
  const sel = ACTIONS.find((a) => a.type === props.selectedAction);
  // 打开选目标的那个行动：退回网格（取消，或时间快到被收回）时焦点回到它，不掉到 body
  const opener = useRef<ActionType | null>(null);
  const key = (k: string) => (props.shortcuts ? k : undefined);
  const tutorial = props.only !== undefined;
  const mustCoup = props.coins >= FORCED_COUP_COINS;
  // 键盘焦点才算对准：进选目标时第一个名字自动获得焦点，鼠标用户不该因此看到蒙层
  const aimOnFocus = (id: string) => (event: { currentTarget: HTMLElement }) => event.currentTarget.matches(':focus-visible') && props.onAim(id);
  const label = (action: ActionType): string => {
    const name = actionName(props.locale, action);
    const claim = ACTION_CLAIM[action];
    switch (action) {
      case 'income': return `${name} +1`;
      case 'foreignAid': return `${name} +2`;
      case 'coup': return `${name} (${localizeCoinCount(props.locale, COUP_COST)})`;
      case 'assassinate': return `${name} (${localizeCoinCount(props.locale, ASSASSINATE_COST)})`;
      case 'tax': return `${name} +3 (${roleName(props.locale, claim!)})`;
      default: return `${name} (${roleName(props.locale, claim!)})`;
    }
  };
  // 选目标时替换整个行动网格，只留目标与取消可点
  if (sel?.needsTarget) {
    const heading =
      sel.type === 'coup' ? 'chooseCoupTarget' : sel.type === 'assassinate' ? 'chooseAssassinateTarget' : 'chooseStealTarget';
    return (
      <div className="actions" role="group" aria-labelledby="target-heading">
        <p id="target-heading" className="decision-heading">{translate(props.locale, heading)} {props.timer}</p>
        {props.targets.map((t, i) => {
          const allowed = !tutorial || props.only?.targetId === t.id;
          return (
            <TipAnchor key={t.id} onHold={(on) => props.onAim(on ? t.id : null)}>
              <button
                autoFocus={!tutorial && i === 0}
                className={tutorial && allowed ? 'primary' : undefined}
                disabled={!allowed}
                aria-keyshortcuts={key(targetKey(i))}
                onPointerEnter={(event) => event.pointerType === 'mouse' && props.onAim(t.id)}
                onPointerLeave={(event) => event.pointerType === 'mouse' && props.onAim(null)}
                onFocus={aimOnFocus(t.id)}
                onBlur={() => props.onAim(null)}
                onClick={() => props.onAction(sel.type, t.id)}
              >
                <PlayerName name={t.name} />
              </button>
            </TipAnchor>
          );
        })}
        <button className="ghost" disabled={tutorial} aria-keyshortcuts={key(CANCEL_KEY)} onClick={() => props.onSelect(null)}>
          {translate(props.locale, 'cancel')}
        </button>
      </div>
    );
  }
  return (
    <div className="actions" role="group" aria-labelledby="action-heading">
      <p id="action-heading" className="decision-heading">{translate(props.locale, 'chooseAction')} {props.timer}</p>
      {mustCoup && <p role="status">{translate(props.locale, 'mandatoryCoup')}</p>}
      {ACTIONS.map((a) => {
        const fixedCoins = a.type === 'steal' ? undefined : a.coins;
        const disabled =
          a.type === 'coup'
            ? props.coins < COUP_COST
            : a.type === 'assassinate'
              ? props.coins < ASSASSINATE_COST || mustCoup
              : mustCoup;
        const allowed = tutorial && props.only?.action === a.type;
        return (
          <TipAnchor
            key={a.type}
            tip={<>
              {a.coins && <span className="action-tip-coins"><CoinIcon />{a.coins}</span>}
              {a.claim && <span className={`role--${a.claim}`}><RoleIcon role={a.claim} /></span>}
              {a.type === 'coup' && <RoseIcon />}
              {props.shortcuts && <kbd className="action-tip-key">{ACTION_KEYS[a.type]}</kbd>}
            </>}
          >
            <button
              className={props.lit === a.type ? 'primary timeout-pick' : allowed ? 'primary' : undefined}
              disabled={disabled || (tutorial && !allowed)}
              aria-label={label(a.type)}
              aria-keyshortcuts={key(ACTION_KEYS[a.type])}
              autoFocus={a.type === opener.current}
              onClick={() => {
                if (a.needsTarget) {
                  opener.current = a.type;
                  props.onSelect(a.type);
                } else props.onAction(a.type);
              }}
            >
              <span className="action-art" aria-hidden="true" data-action={a.type} data-coins={fixedCoins}>
                {a.claim ? <RoleIcon role={a.claim} /> : a.type === 'coup' ? <RoseIcon /> : <CoinIcon />}
              </span>
              <span className="action-label" data-coins={fixedCoins}>{actionName(props.locale, a.type)}</span>
            </button>
          </TipAnchor>
        );
      })}
    </div>
  );
}

// 按钮上方的气泡（行动的费用与声称的角色，教程里质疑、阻挡按钮的功能说明）：悬浮时显示；
// 触屏长按显示，松手收起，这一下不算点了按钮。置灰的按钮也能看
// onHold：长按开始、松手时通知（选目标时用它在座位上盖蒙层，这时没有气泡）
function TipAnchor({ tip, onHold, children }: { tip?: ReactNode; onHold?: (held: boolean) => void; children: ReactNode }) {
  const [held, setHeld] = useState(false);
  const press = useRef<{ timer?: ReturnType<typeof setTimeout>; shown?: boolean }>({});
  const hold = (on: boolean) => {
    setHeld(on);
    onHold?.(on);
  };
  const release = () => {
    clearTimeout(press.current.timer);
    if (press.current.shown) hold(false);
  };
  return (
    <span
      className={`action-tip-anchor${held ? ' open' : ''}`}
      onPointerDown={(event) => {
        if (event.pointerType !== 'touch') return;
        press.current.shown = false;
        press.current.timer = setTimeout(() => {
          press.current.shown = true;
          hold(true);
        }, LONG_PRESS_MS);
      }}
      onPointerUp={release}
      onPointerCancel={release}
      onClickCapture={(event) => {
        if (!press.current.shown) return;
        press.current.shown = false;
        event.preventDefault();
        event.stopPropagation();
      }}
      onContextMenu={(event) => event.preventDefault()}
    >
      {children}
      {tip != null && <span className="action-tip" aria-hidden="true">{tip}</span>}
    </span>
  );
}

// 抽屉的开合把手：控制区标题行末端一个箭头，点击区铺满整个标题行（CSS 的 ::before）。点按开合；
// 上下滑时整块控制区跟着手指走（往开合的方向走一半，反方向只给一点阻力），松手滑过门槛就开合，没过就弹回
const DRAWER_SWIPE_PX = 24;
function DrawerToggle({ collapsed, labelledBy, target, onToggle }: { collapsed: boolean; labelledBy: string; target: RefObject<HTMLElement>; onToggle: () => void }) {
  const drag = useRef<{ y: number; shift: number; moved: boolean } | null>(null);
  // 点按、滑动在 pointerup 里开合，不等 click：触屏时 Chrome 会把点按的 click 修正到外层元素上，按钮自己收不到
  const pointerAt = useRef(0);
  // 滑到一半控制区换了内容（新的决定到了），把手被卸掉：控制区回原位
  useEffect(() => () => {
    if (drag.current && target.current) target.current.style.translate = '';
  }, [target]);
  const release = (toggle: boolean) => {
    const d = drag.current;
    const el = target.current;
    drag.current = null;
    if (!d || !el) return;
    // 从手指停下的地方回到原位，和开合的高度过渡同一条曲线，看起来是一个动作。
    // 等一帧再起：开合要先重渲染，useSmoothHeight 会取消元素上已有的动画
    requestAnimationFrame(() => {
      el.style.translate = '';
      if (d.shift && !motionOff()) el.animate([{ translate: `0 ${d.shift}px` }, { translate: '0 0' }], { duration: 280, easing: EASE_OUT });
    });
    if (toggle) onToggle();
  };
  return (
    <button
      type="button"
      className="drawer-toggle"
      aria-expanded={!collapsed}
      aria-controls="controls-body"
      aria-labelledby={labelledBy}
      onPointerDown={(event) => {
        if (event.button !== 0) return;
        drag.current = { y: event.clientY, shift: 0, moved: false };
        event.currentTarget.setPointerCapture(event.pointerId);
      }}
      onPointerMove={(event) => {
        const d = drag.current;
        if (!d || !target.current) return;
        const dy = event.clientY - d.y;
        if (Math.abs(dy) > 6) d.moved = true;
        const toward = collapsed ? -dy : dy; // 往开合的方向为正：收起往下，展开往上
        const reach = collapsed ? 16 : 64; // 收着时只剩一行，往上提太多底下会露出空当
        const shift = toward > 0 ? Math.min(toward * 0.5, reach) : Math.max(toward * 0.15, -6);
        d.shift = collapsed ? -shift : shift;
        target.current.style.translate = `0 ${d.shift}px`;
      }}
      onPointerUp={(event) => {
        const d = drag.current;
        if (!d) return;
        pointerAt.current = performance.now();
        release(!d.moved || (collapsed ? d.y - event.clientY : event.clientY - d.y) > DRAWER_SWIPE_PX);
      }}
      onPointerCancel={() => release(false)}
      // 触屏不再补发 click：触摸修正可能把它挪到下面的行动按钮上，误出一手
      onTouchEnd={(event) => event.preventDefault()}
      onClick={() => {
        // 键盘的回车、空格和读屏的激活走这里。指针的点按、滑动在 pointerup 里已经算过，紧跟着的 click 是同一下
        if (performance.now() - pointerAt.current > 500) onToggle();
      }}
    >
      <span className="log-chevron" aria-hidden="true">▸</span>
    </button>
  );
}
