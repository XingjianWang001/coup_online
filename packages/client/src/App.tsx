import { useCallback, useEffect, useMemo, useReducer, useRef, useState, type ReactNode } from 'react';
import { flushSync } from 'react-dom';
import { COUP_GHOST_MS, parseServerError, TUTORIAL_STEPS, VERSION_MISMATCH, type ClaudeStatus, type ActionType, type Card, type ServerError, type TutorialLesson } from '@coup/shared';
import { clearIdentity, clearRoomCode, connect, forgetStaleRoomCode, loadIdentity, loadRoomCode, onMessage, saveIdentity, saveRoomCode, send, type ServerMessage } from './socket.ts';
import { awaitingMe, estimateServerOffset, nameOf, numberedPlayers } from './narration.ts';
import { scheduleAutoDismiss, TRANSIENT_MS } from './transient.ts';
import { clockPlaces, initialSession, lessonInStage, lossCause, lossFromCoup, noticeHeld, openStages, sessionReducer, type LossCause } from './session.ts';
import { createEntryRequests, rejoinIntent } from './entryRequests.ts';
import { loadCardStyle, persistCardStyle, preloadCardStyle, type CardStyle } from './cardStyle.ts';
import { hasKeyboard, loadShortcuts, persistShortcuts } from './shortcuts.ts';
import { createMusic, finalDuel, loadMusicSettings, musicStateFor, persistMusicSettings, PIECE_NAMES, type MusicPiece, type MusicSettings } from './music.ts';
import { loadLocale, localizeServerError, persistLocale, translate, type Locale } from './localization.ts';
import type { Clock } from './clock.tsx';
import { DealShowcase } from './DealShowcase.tsx';
import { Wallpaper } from './icons.tsx';
import { ClaudeEntry, EntryForm, EntryHand, EntryMenu, FilingFooter, loadSoloChoice, normalizeRoomCode, saveSoloChoice, SoloForm, type EntryView, type Filing, type SoloChoice } from './Entry.tsx';
import { hasUnreadNews, markNewsRead } from './news.ts';
import { Confirmation, CreditsPanel, NewsPanel, RulesPanel, SettingsPanel, TutorialIntro, TutorialRuleTip } from './panels.tsx';
import { TUTORIAL_RULE_TIPS } from './rules.ts';
import { RoomView, TransientMessage, type Lesson } from './RoomView.tsx';
import { followToySafeArea, randomNickname, SERVER, TITLE, TOY, toyIdentityToken, toyNickname } from './edition.ts';
import { ExchangeStage, LossStage, ShowdownStage, stabsOnLoss } from './ShowdownStage.tsx';
import { applyMotionLevel, loadMotionLevel, motionOff, persistMotionLevel, type MotionLevel } from './motion.ts';

const REACTION_MS = 3000; // 与 style.css 里 .nameplate-text 的淡出时刻对齐
// 不短于 style.css 里牌局提示条的滑出（--notice-exit-duration）
const NOTICE_GAP_MS = 300;
// 换了曲目或取消静音后，它这么久还没响起才弹加载提示：已在缓存里的那首不闪一下
const MUSIC_WAIT_MS = 400;
// 后台标签页的计时器至多每秒跑一次，再快也闪不起来
const TITLE_BLINK_MS = 1000;
// 连不上服务器这么久才弹掉线提示（CONTEXT.md）：页面刚打开、一闪而过的断线（socket.io 约 1 秒后第一次重试）都不弹
const OFFLINE_NOTICE_MS = 2000;
// 停在入口时隔这么久问一次有几个公开房间在等人
const OPEN_ROOMS_MS = 10_000;
const OFFLINE = { id: 0 };

interface TransientErrorState {
  id: number;
  // 离开房间/座位被接管不是服务器错误，但与错误共用同一条红色提示。
  error: ServerError | { notice: 'leftRoomNotice' | 'leftGameNotice' | 'replacedRoomNotice' | 'kickedRoomNotice' | 'refreshNotice' | 'updatingNotice' | 'restoreFailedNotice' | 'retryEntryNotice' };
}

// 曲目的加载提示（CONTEXT.md「提示条」）：加载中的那条留到曲目响起；加载失败的那条是红色的，到点自己收起
interface MusicNoticeState {
  id: number;
  piece: MusicPiece;
  failed: boolean;
}

// 加入链接的 ?room= 参数：仅首次加载读取一次，读后从 URL 清除，避免刷新时重复触发。
const LINK_ROOM = (() => {
  const params = new URLSearchParams(window.location.search);
  const room = normalizeRoomCode(params.get('room') ?? '') || null;
  if (room) {
    params.delete('room');
    const qs = params.toString();
    const clean = qs ? `${window.location.pathname}?${qs}` : window.location.pathname;
    window.history.replaceState(null, '', clean);
  }
  return room;
})();
// 上次在房间里已是很久以前：房间码不再预填，也不自动回去（socket.ts 的 ROOM_CODE_TTL_MS）
forgetStaleRoomCode();
// 协议版本和服务器对不上（ADR 0019）：这条提示不会自己消失，连接也不再重试。网站版刷新就拿到新页面，Toy 版要等更新过审
const OUTDATED: TransientErrorState = { id: -1, error: { notice: TOY ? 'updatingNotice' : 'refreshNotice' } };
// 加入任意房间后链接已用完，之后断线重连按本地保存的房间码自动回到原座位。
let pendingLinkRoom = LINK_ROOM;
// 座位被其他标签页接管后，本标签页断线重连不再自动加入，直到用户在这里重新进房。
let replaced = false;
const savedRejoin = () => rejoinIntent(loadIdentity(), loadRoomCode(), pendingLinkRoom, replaced);
// Toy 版嵌在 B站 的页面里时（没被嵌进去就不问 SDK：它要等 10 秒握手超时才报错），跟着平台让开状态栏和胶囊按钮，只挂一次，和页面同寿；
// 能不能取昵称、取身份令牌也在这时问好，见 toyNickname、toyIdentityToken
const IN_TOY = TOY && window.parent !== window;
if (IN_TOY) void followToySafeArea(window.toy);
const TOY_PROFILE: Promise<boolean> = (IN_TOY && window.toy?.isSupport('getUserProfile').catch(() => false)) || Promise.resolve(false);
const TOY_IDENTITY: Promise<boolean> = (IN_TOY && window.toy?.isSupport('getIdentityToken').catch(() => false)) || Promise.resolve(false);
// 整个页面一份背景音乐；放在模块里，开发模式下 StrictMode 重复挂载也不会建出第二份
const music = createMusic();

const playCoin = (playerId: string) => music.playEffect('coin', playerId);

function browserStorage(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

// 动效档位要在第一次渲染前挂上：入口的开场动画在挂载时就开始
const INITIAL_MOTION = loadMotionLevel(browserStorage(), matchMedia('(prefers-reduced-motion: reduce)').matches);
applyMotionLevel(INITIAL_MOTION);

function useAutoDismiss<T extends { id: number }>(
  value: T | null,
  setValue: (update: (current: T | null) => T | null) => void,
) {
  useEffect(() => {
    if (!value) return;
    return scheduleAutoDismiss(value, setValue);
  }, [setValue, value]);
}

// 掉线提示要盖在舞台和对话框上面：它们是模态 <dialog>，在 top layer 里，页面里的东西 z-index 再高也被压在下面。
// 所以提示的宿主也进 top layer（popover）；之后再打开的对话框又压到它上面，每开关一个就重新放一次，回到最上层。
// ponytail: 不支持 popover 的浏览器里宿主留在页面里，舞台和对话框开着时提示被遮住；模态对话框开着时宿主是 inert 的，读屏不念这一条
function TopLayer({ raised, children }: { raised: boolean; children: ReactNode }) {
  const hostRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const host = hostRef.current;
    if (!raised || !host || !('showPopover' in host)) return;
    host.popover = 'manual';
    const raise = () => {
      if (host.matches(':popover-open')) host.hidePopover();
      host.showPopover();
    };
    raise();
    const observer = new MutationObserver(raise);
    observer.observe(document.body, { subtree: true, attributes: true, attributeFilter: ['open'] });
    return () => observer.disconnect();
  }, [raised]);
  return <div ref={hostRef} className="top-layer">{children}</div>;
}

// 选牌舞台显示的东西：牌局里正在选，或被刺杀后多留着播落刀的那一份
type LossShown = { key: string; coup: boolean; cause: LossCause | null; byName?: string; hand: Card[] };

export function App() {
  const socket = useMemo(() => connect(), []);
  // Toy 版只有中文界面
  const [locale, setLocale] = useState<Locale>(() =>
    TOY ? 'zh-CN' : loadLocale(browserStorage(), navigator.languages.length ? navigator.languages : [navigator.language]),
  );
  const [identity, setIdentity] = useState(() => loadIdentity());
  // 每次（重新）进房加一：离线时点下的选择被 send 丢弃了，选择对话框要重新挂载，不能还锁在「已发送」
  const [joinCount, setJoinCount] = useState(0);
  // Toy 版没有昵称框：先放一个系统给的名字，点创建或加入时换成 B站 昵称（tableName）
  const [name, setName] = useState(() => identity?.name ?? (TOY ? randomNickname() : ''));
  const nameRef = useRef(name);
  nameRef.current = name;
  const [roomCode, setRoomCode] = useState(() => LINK_ROOM ?? (loadIdentity()?.claude ? '' : loadRoomCode()) ?? '');
  const [session, dispatchSession] = useReducer(sessionReducer, initialSession);
  // 窄屏上提示条靠左、在页头的按钮组前截止（CONTEXT.md「提示条」）：按钮组的宽度随语言和版本变，量出来写进 CSS
  const headerActionsRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = headerActionsRef.current;
    if (!el) return;
    const ro = new ResizeObserver(([entry]) => document.documentElement.style.setProperty('--header-actions-w', `${entry.borderBoxSize[0].inlineSize}px`));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const {
    roomCode: joined,
    hostId,
    hand,
    log,
    countdown: countdownSnapshot,
    tunnelUrl,
    canStartTunnel,
    tunnelLoading,
    solo,
    selectedAction,
    showcase,
    showdown,
    motions,
    notice,
    noticeQueue,
    reactions,
    latestReaction,
  } = session;
  const players = useMemo(() => numberedPlayers(session.players), [session.players]);
  const publicState = useMemo(() => {
    const state = session.publicState;
    if (!state) return state;
    const seats = numberedPlayers(state.players, players.map(p => p.id));
    return seats === state.players ? state : { ...state, players: seats };
  }, [session.publicState, players]);
  const { tutorialStep, continuedStep } = session;
  const tutorial = tutorialStep !== null;
  // 规则说明已经关掉的那一步；重进教程时清空
  const [readTipStep, setReadTipStep] = useState<number | null>(null);
  const [showTutorialIntro, setShowTutorialIntro] = useState(false);
  // 收到 left 时会话已清空，提示用哪种说法、回哪一页要看离开前是不是单人模式
  const soloRef = useRef(solo);
  soloRef.current = solo;
  // 进过房间之后再回入口，不重播入口的点灯
  const enteredRoom = useRef(false);
  if (joined) enteredRoom.current = true;
  const setSelectedAction = useCallback((action: ActionType | null) => dispatchSession({ type: 'selectAction', action }), []);
  const [error, setError] = useState<TransientErrorState | null>(null);
  const errorIdRef = useRef(0);
  // 服务器说不存在的房间码（只记真正发出去的那次）：就地显示在房间码下面，改动房间码即清掉。
  // 重连时自动重新加入不经过这里，那种失败走 restoreFailedNotice
  const [missingRoom, setMissingRoom] = useState<string | null>(null);
  const dismissReaction = useCallback((playerId: string) => dispatchSession({ type: 'dismissReaction', playerId }), []);
  const [showRules, setShowRules] = useState(false);
  // 从设置里的「在规则中查看快捷键」打开时，规则中心直接滚到这一节
  const [rulesSection, setRulesSection] = useState<string | undefined>(undefined);
  const [showSettings, setShowSettings] = useState(false);
  const [showCredits, setShowCredits] = useState(false);
  const [showNews, setShowNews] = useState(false);
  const [unreadNews, setUnreadNews] = useState(() => hasUnreadNews(browserStorage()));
  const openNews = () => {
    markNewsRead(browserStorage());
    setUnreadNews(false);
    setShowNews(true);
  };
  const [claude, setClaude] = useState<ClaudeStatus | null>(null);
  useEffect(() => {
    if (!IN_TOY) return;
    const clear = () => setClaude(null);
    socket.on('claudeStatus', setClaude);
    socket.on('disconnect', clear);
    return () => {
      socket.off('claudeStatus', setClaude);
      socket.off('disconnect', clear);
    };
  }, [socket]);
  const [entryBusy, setEntryBusy] = useState(() => !!savedRejoin());
  const [entry] = useState(() => createEntryRequests(entryBusy, (intent) => {
    if (IN_TOY && (intent.type === 'joinClaude' || intent.type === 'joinRoom' || intent.type === 'createRoom' || intent.type === 'quickJoin')) {
      setName(intent.name);
      nameRef.current = intent.name;
    }
    return send(socket, intent);
  }, (busy) => {
    setEntryBusy(busy);
    if (busy) setError(null);
  }));
  const [entryView, setEntryView] = useState<EntryView>(pendingLinkRoom ? 'multiplayer' : 'menu');
  // 入口几页之间切换：表单换成新的一页、高度和下面的备案一起滑到位，不硬跳。
  // 不支持视图过渡的浏览器直接换页
  const switchEntryView = (view: EntryView) => {
    entry.cancel();
    if (!document.startViewTransition) return setEntryView(view);
    document.startViewTransition(() => flushSync(() => setEntryView(view)));
  };
  const [confirmLeave, setConfirmLeave] = useState(false);
  const [serverOffsetMs, setServerOffsetMs] = useState<number | null>(null);
  const closeRules = useCallback(() => setShowRules(false), []);
  const openTutorialIntro = useCallback(() => setShowTutorialIntro(true), []);
  const closeTutorialIntro = useCallback(() => setShowTutorialIntro(false), []);
  const closeSettings = useCallback(() => setShowSettings(false), []);
  const closeCredits = useCallback(() => setShowCredits(false), []);
  const closeNews = useCallback(() => setShowNews(false), []);
  const closeLeaveConfirmation = useCallback(() => setConfirmLeave(false), []);
  const closeShowcase = useCallback(() => dispatchSession({ type: 'closeShowcase' }), []);
  const finishShowdown = useCallback(() => dispatchSession({ type: 'closeShowdown' }), []);
  const finishMotion = useCallback((id: number) => dispatchSession({ type: 'motionDone', id }), []);
  // 金币跟着座位动效走，对质收起前不提前报结果。偷窃双方同时变动，只在收钱的一侧响一次。
  const previousMotions = useRef(motions);
  useEffect(() => {
    const added = motions.filter((m) => m.kind === 'coins' && !previousMotions.current.includes(m));
    previousMotions.current = motions;
    const coin = added.find((m) => m.kind === 'coins' && m.delta > 0) ?? added[0];
    // 完整和精简档由座位上的钱数逐枚响（RoomView 的 CoinCount），这里只在关闭档整笔响一次
    if (coin && motionOff()) music.playEffect('coin', coin.playerId);
  }, [motions]);
  // 政变的背后灵按时长收掉，不等座位上的动画回调：发起者的座位中途卸载、页面在后台时动画播不完，
  // 而被政变的人要等它收掉才看到选牌界面（session.ts 的 openStages）
  const coupMotionId = motions.find((m) => m.kind === 'coup')?.id;
  useEffect(() => {
    if (coupMotionId === undefined) return;
    const timeout = setTimeout(() => finishMotion(coupMotionId), COUP_GHOST_MS);
    return () => clearTimeout(timeout);
  }, [coupMotionId, finishMotion]);

  function changeLocale(nextLocale: Locale) {
    setLocale(nextLocale);
    persistLocale(browserStorage(), nextLocale);
  }

  // 按域名的站点设置不进公开仓库，由服务端给出（见 server/src/credits.ts）。取不到就当这个域名什么都没开。
  const [site, setSite] = useState<{ filing?: Filing; cardStyles?: boolean }>({});
  useEffect(() => {
    fetch(`${SERVER}/api/site`).then((response) => (response.ok ? response.json() : {})).then(setSite, () => {});
  }, []);

  // 只有开放了牌面风格的域名，设置里才出现这一项；其他域名大牌一律按默认风格显示，选过的风格留着下次用。
  const [cardStyle, setCardStyle] = useState(() => loadCardStyle(browserStorage()));
  function changeCardStyle(nextStyle: CardStyle) {
    setCardStyle(nextStyle);
    persistCardStyle(browserStorage(), nextStyle);
  }

  const [motionLevel, setMotionLevel] = useState(INITIAL_MOTION);
  function changeMotionLevel(level: MotionLevel) {
    setMotionLevel(level);
    persistMotionLevel(browserStorage(), level);
    applyMotionLevel(level);
  }

  // 键盘快捷键（CONTEXT.md）：没有键盘的设备上设置里没有这一项，也不响应按键
  const [shortcuts, setShortcuts] = useState(() => hasKeyboard() && loadShortcuts(browserStorage()));
  function changeShortcuts(on: boolean) {
    setShortcuts(on);
    persistShortcuts(browserStorage(), on);
  }

  const [musicSettings, setMusicSettings] = useState(() => loadMusicSettings(browserStorage()));
  const musicSettingsRef = useRef(musicSettings);
  musicSettingsRef.current = musicSettings;
  // 只在自己换了曲目或取消静音、而它迟迟没响起时弹加载提示；打开页面那次加载不弹，失败了也不弹
  const [musicNotice, setMusicNotice] = useState<MusicNoticeState | null>(null);
  const musicWait = useRef<ReturnType<typeof setTimeout>>(undefined);
  const musicAwaited = useRef(false);
  const musicNoticeId = useRef(0);
  const showMusicNotice = (piece: MusicPiece, failed: boolean) => setMusicNotice({ id: (musicNoticeId.current += 1), piece, failed });
  useAutoDismiss(musicNotice?.failed ? musicNotice : null, setMusicNotice);
  // 运营者通知（ADR 0021）：房间内外都显示，一直挂着，点 ✕ 才收；新来的一条替换旧的
  const [operatorNotice, setOperatorNotice] = useState<{ id: number; text: string } | null>(null);
  const operatorNoticeId = useRef(0);
  function changeMusic(next: MusicSettings) {
    const previous = musicSettingsRef.current;
    setMusicSettings(next);
    persistMusicSettings(browserStorage(), next);
    if (next.piece === previous.piece && next.muted === previous.muted) return;
    clearTimeout(musicWait.current);
    setMusicNotice(null);
    musicAwaited.current = !next.muted;
    if (next.muted) return;
    musicWait.current = setTimeout(() => {
      if (!music.ready()) showMusicNotice(next.piece, false);
    }, MUSIC_WAIT_MS);
  }
  useEffect(() => music.setSettings(musicSettings), [musicSettings]);
  useEffect(() => {
    music.listen({
      onReady: () => {
        musicAwaited.current = false;
        setMusicNotice((current) => (current?.failed ? current : null));
      },
      onFailed: (piece, playing) => {
        if (!musicAwaited.current) return;
        musicAwaited.current = false;
        clearTimeout(musicWait.current);
        showMusicNotice(piece, true);
        // 退回仍在放的那一首，设置里选中的和听到的才对得上
        if (!playing) return;
        const next = { ...musicSettingsRef.current, piece: playing };
        setMusicSettings(next);
        persistMusicSettings(browserStorage(), next);
      },
    });
  }, []);
  const musicState = musicStateFor(session);
  useEffect(() => music.setState(musicState), [musicState]);
  const inFinalDuel = finalDuel(session);
  useEffect(() => music.setFinalDuel(inFinalDuel), [inFinalDuel]);

  const showError = (error: TransientErrorState['error']) => {
    errorIdRef.current += 1;
    setError({ id: errorIdRef.current, error });
  };

  // 会话状态（含提示条和表态）由会话 reducer 推导；这里只处理副作用：身份持久化、错误提示、离开后回哪一页。
  useEffect(() => {
    const off = onMessage(socket, (msg: ServerMessage) => {
      dispatchSession({ type: 'message', msg, now: performance.now() });
      // 断线后服务器重新给出房间状态才算回来；重新加入被拒、已离开则不会再有状态，也不再停用
      if (['lobby', 'publicState', 'gameStarted', 'error', 'left'].includes(msg.type)) setLive(true);
      switch (msg.type) {
        case 'joined':
          setError(null);
          entry.finish();
          setJoinCount((n) => n + 1);
          setIdentity({ playerId: msg.playerId, name: nameRef.current, secret: msg.secret });
          saveIdentity({ ...(msg.claude && { claude: true }), playerId: msg.playerId, name: nameRef.current, secret: msg.secret });
          saveRoomCode(msg.roomCode);
          pendingLinkRoom = null;
          replaced = false;
          break;
        case 'gameStarted':
        case 'events':
          if (msg.type === 'events' && !msg.events.some((e) => e.type === 'challengeResolved')) {
            // 对质由舞台在实际翻牌、补牌时播放，不能在收到结算时再响一次。
            const card = msg.events.find((e) => e.type === 'influenceLost' || e.type === 'postGameRevealed' || e.type === 'exchangeDrew');
            if (card) music.playEffect(card.type === 'exchangeDrew' ? 'deal' : 'flip', card.playerId);
          }
          setError(null);
          break;
        case 'error': {
          const { roomCode: attempt, restoring } = entry.finish();
          if (msg.code === 'toyAuth') {
            if (restoring) clearRoomCode();
            showError(msg);
          } else if (msg.code === 'roomNotFound' && attempt) setMissingRoom(attempt);
          else if (restoring && !msg.inRoom) showError({ notice: 'restoreFailedNotice' });
          else showError(parseServerError(msg));
          if (msg.code === 'roomNotFound') clearRoomCode();
          if (!msg.inRoom) setConfirmLeave(false);
          break;
        }
        case 'tunnelUrl':
          setError(null);
          break;
        case 'left':
          entry.finish();
          showError({ notice: msg.reason === 'replaced' ? 'replacedRoomNotice' : msg.reason === 'kicked' ? 'kickedRoomNotice' : soloRef.current ? 'leftGameNotice' : 'leftRoomNotice' });
          // 离开房间后回到进房前的那一页：单人模式回菜单，多人模式回创建/加入表单
          if (soloRef.current) setEntryView('menu');
          replaced = msg.reason === 'replaced';
          // 被其他标签页接管时，localStorage 里的身份属于新标签页，不能清掉。被房主移出时座位已经没了，和自己离开一样清掉
          if (msg.reason !== 'replaced') {
            clearRoomCode();
            clearIdentity();
          }
          setIdentity(null);
          setConfirmLeave(false);
          break;
        case 'operatorNotice':
          setOperatorNotice({ id: (operatorNoticeId.current += 1), text: msg.text });
          break;
      }
    });
    return off;
  }, [socket, entry]);

  // 还在房间里时页面被收起、刷新或关掉，记下这一刻：下次打开页面时房间码从这里算过期（forgetStaleRoomCode）。
  // 进房（含重连回来）时 saveRoomCode 也记一次，所以长局里刷新不会丢座位
  useEffect(() => {
    if (!joined) return;
    const stamp = () => {
      if (document.visibilityState === 'hidden') saveRoomCode(joined);
    };
    document.addEventListener('visibilitychange', stamp);
    return () => document.removeEventListener('visibilitychange', stamp);
  }, [joined]);

  // 重连：socket 重新连接后，若本地有身份与房间码，自动重新加入
  const [outdated, setOutdated] = useState(false);
  // 掉线提示：连不上的这段时间里点下的选择不会发出（socket.ts 的 send），得让玩家知道不是按钮坏了
  const [offline, setOffline] = useState(false);
  // 房内断线：当场停用要服务器接收的操作，直到重新连上、服务器再给出房间状态（connect 只是连上，座位还没回来）
  const [live, setLive] = useState(true);
  const suspended = !!joined && !live;
  useEffect(() => {
    let offlineTimer: ReturnType<typeof setTimeout> | undefined;
    const onDisconnect = () => {
      clearTimeout(offlineTimer);
      offlineTimer = setTimeout(() => setOffline(true), OFFLINE_NOTICE_MS);
    };
    const onLinkLost = () => {
      if (entry.disconnect()) showError({ notice: 'retryEntryNotice' });
      setLive(false);
      onDisconnect();
    };
    const onConnect = () => {
      clearTimeout(offlineTimer);
      setOffline(false);
      const restore = savedRejoin();
      if (IN_TOY && restore && loadIdentity()?.claude) {
        const id = socket.id;
        void toyIdentityToken(window.toy, TOY_IDENTITY).then(token => {
          if (socket.connected && socket.id === id) entry.connect({
            type: 'joinClaude', name: restore.name, token: token ?? '', playerId: restore.playerId, secret: restore.secret,
          });
        });
      } else entry.connect(restore);
    };
    const onConnectError = (error: Error) => {
      if (error.message === VERSION_MISMATCH) setOutdated(true);
    };
    socket.on('connect', onConnect);
    socket.on('disconnect', onLinkLost);
    socket.on('connect_error', onConnectError);
    // 页面刚打开时还没连上，也从这里起算
    if (socket.connected) onConnect();
    else onDisconnect();
    return () => {
      clearTimeout(offlineTimer);
      socket.off('connect', onConnect);
      socket.off('disconnect', onLinkLost);
      socket.off('connect_error', onConnectError);
    };
  }, [socket, entry]);

  useAutoDismiss(error, setError);
  // 提示条、表态的计时器只负责到点派发；该不该生效（舞台压着、一条滑走后才放下一条、是不是还是这一条）由会话 reducer 判断
  const stages = openStages(session);
  // 被刺杀的人的选牌舞台多留着播落刀时，提示条（如「你被淘汰」）也等它，和座位出局同时出现；停留时间从显示那一刻算
  const [stabbedLoss, setStabbedLoss] = useState<LossShown | null>(null);
  // 运营者通知挂着时牌局提示也先排着：两条都钉在屏幕上沿，会叠在一起
  const held = noticeHeld(stages) || !!stabbedLoss || !!operatorNotice;
  useEffect(() => {
    if (!notice) return;
    const timeout = setTimeout(() => dispatchSession({ type: 'dismissNotice', id: notice.id }), TRANSIENT_MS);
    return () => clearTimeout(timeout);
  }, [notice]);
  useEffect(() => {
    if (notice || held || !noticeQueue.length) return;
    const timeout = setTimeout(() => dispatchSession({ type: 'releaseNotice' }), NOTICE_GAP_MS);
    return () => clearTimeout(timeout);
  }, [notice, held, noticeQueue]);
  useEffect(() => {
    const timeouts = Object.entries(reactions).map(([playerId, { id, at }]) =>
      setTimeout(() => dispatchSession({ type: 'dismissReaction', playerId, id }), at + REACTION_MS - performance.now()));
    return () => timeouts.forEach(clearTimeout);
  }, [reactions]);

  // 用一次往返估计客户端与服务器的时钟偏差，取最近几次中延迟最低的样本。
  useEffect(() => {
    let samples: { rtt: number; offset: number }[] = [];
    const sample = () => {
      if (!socket.connected) return;
      const sentAt = Date.now();
      socket.timeout(5000).emit('timeSync', (error: Error | null, serverNow: number) => {
        if (error || !Number.isFinite(serverNow)) return;
        const receivedAt = Date.now();
        const rtt = receivedAt - sentAt;
        if (rtt < 0) return;
        samples = [...samples.slice(-7), { rtt, offset: estimateServerOffset(sentAt, receivedAt, serverNow) }];
        setServerOffsetMs(samples.reduce((best, current) => current.rtt < best.rtt ? current : best).offset);
      });
    };
    const onConnect = () => {
      samples = [];
      setServerOffsetMs(null);
      sample();
    };
    socket.on('connect', onConnect);
    if (socket.connected) onConnect();
    const interval = setInterval(sample, 10_000);
    return () => {
      socket.off('connect', onConnect);
      clearInterval(interval);
    };
  }, [socket]);

  // 入口显示有几个公开房间在等人；断线、服务器不答（还没更新）时按没有算，不显示
  const [openRooms, setOpenRooms] = useState(0);
  useEffect(() => {
    if (joined) return;
    const ask = () => {
      if (!socket.connected) return setOpenRooms(0);
      socket.timeout(5000).emit('openRooms', (error: Error | null, count: number) => setOpenRooms(error ? 0 : count));
    };
    ask();
    socket.on('connect', ask);
    const interval = setInterval(ask, OPEN_ROOMS_MS);
    return () => {
      socket.off('connect', ask);
      clearInterval(interval);
    };
  }, [socket, joined]);

  // 倒计时的 tick 留在显示它的小组件里（useCountdown），App 只传快照，免得整棵树每 250ms 重渲染（#17）
  const clock = useMemo<Clock>(() => ({ snapshot: countdownSnapshot, serverOffsetMs }), [countdownSnapshot, serverOffsetMs]);

  const me = identity?.playerId;
  const clocks = clockPlaces(session, stages);
  // 选牌舞台标题里的原因
  const loss = stages.loss ? lossCause(session) : null;
  // 被刺杀的人确认弃牌后，意图立刻发出、牌局照常往下走，选牌舞台照原样多留到匕首落完（LossStage 的 onSettled），座位上的出局也等它。
  // 这期间又要自己回应（问询里的质疑、阻挡，再选一张，对质、发牌展示、交换）就立刻让路。轮到自己行动不算：
  // 两人局和被刺的人正好是下一位时每次都会这样，落刀就永远播不完；自己的回合不急这 1.9 秒，舞台收起后操作区就在
  const lossShown: LossShown | null = stages.loss && publicState
    // key 带上自己已翻开的牌数：每弃一张都换一个新的选牌舞台，不会复用点过确认的那一个
    ? { key: `${publicState.lossPlayerId}:${joinCount}:${publicState.players.find((p) => p.id === me)?.revealed.length ?? 0}`, coup: lossFromCoup(publicState), cause: loss, byName: loss && loss.kind !== 'challenge' ? nameOf(publicState, loss.by) : undefined, hand }
    : stabbedLoss;
  const yieldStab = !!stabbedLoss && !stages.loss && (stages.showdown || stages.deal || stages.exchange || (!!me && !!publicState && publicState.phase !== 'choosingAction' && awaitingMe(publicState, me)));

  // 教程不带昵称，服务器给你的名字固定是「你」：座位、叙述和记录里按当前界面语言显示，换语言跟着换
  const tableState = useMemo(
    () => publicState && tutorial
      ? { ...publicState, players: publicState.players.map((p) => (p.id === me ? { ...p, name: translate(locale, 'soloName') } : p)) }
      : publicState,
    [publicState, tutorial, me, locale],
  );

  // 上桌用的名字。Toy 版（ADR 0019）在这时取 B站 昵称，取不到就用系统给的那个；之后重连、再进房都沿用
  async function tableName(): Promise<string> {
    const nickname = IN_TOY && await toyNickname(window.toy, TOY_PROFILE);
    // 取到昵称才要身份令牌（玩家已同意授权，不再弹框）。不等它：进房照常立刻发，令牌晚到服务器也会补上，见 index.ts
    if (nickname) void toyIdentityToken(window.toy, TOY_IDENTITY).then((token) => token && socket.emit('toyIdentity', token));
    return nickname || name;
  }

  const joinClaude = () => entry.submit(async () => {
    const nickname = await toyNickname(window.toy, TOY_PROFILE);
    const token = nickname && await toyIdentityToken(window.toy, TOY_IDENTITY);
    return { type: 'joinClaude', name: nickname ?? '', token: token ?? '' };
  });
  const createRoom = () => entry.submit(async () => ({ type: 'createRoom', name: await tableName() }));
  const quickJoin = () => entry.submit(async () => ({ type: 'quickJoin', name: await tableName() }));

  // 单人模式的名字按开局时的界面语言取，之后换语言不改（CONTEXT.md「单人模式」）
  function startSolo(choice: SoloChoice) {
    saveSoloChoice(browserStorage(), choice);
    void entry.submit(() => ({ type: 'startSolo', name: translate(locale, 'soloName'), ...choice }));
  }

  function startTutorial(lesson: TutorialLesson) {
    setShowRules(false);
    setShowTutorialIntro(false);
    setReadTipStep(null);
    void entry.submit(() => ({ type: 'startTutorial', lesson }));
  }

  function continueTutorial() {
    dispatchSession({ type: 'continueTutorial' });
    send(socket, { type: 'continueTutorial' });
  }
  const lesson: Lesson | null = tutorialStep === null ? null : {
    step: TUTORIAL_STEPS[tutorialStep],
    // 断线暂停时「继续」不可点：连着的时候才发得出去（教程的发牌展示、舞台、控制区三处共用这一条）
    onContinue: continuedStep === tutorialStep || suspended ? null : continueTutorial,
    ruleTip: readTipStep === tutorialStep ? null : (TUTORIAL_RULE_TIPS[TUTORIAL_STEPS[tutorialStep].id] ?? null),
    onRuleTipRead: () => setReadTipStep(tutorialStep),
  };

  const joinRoom = () => {
    setMissingRoom(null);
    const code = roomCode.trim();
    return entry.submit(async () => ({
      type: 'joinRoom',
      roomCode: code,
      name: await tableName(),
      playerId: identity?.playerId,
      secret: identity?.secret,
      // 进的正是加入链接带来的房间：服务器据此区分经链接和手输房间码的访问
      via: pendingLinkRoom && code.toUpperCase() === pendingLinkRoom ? 'link' : 'code',
    }));
  };

  function startGame() {
    send(socket, { type: 'startGame' });
  }

  function startTunnel() {
    dispatchSession({ type: 'tunnelLoading' });
    setError(null);
    send(socket, { type: 'startTunnel' });
  }

  function chooseAction(action: ActionType, targetId?: string) {
    setSelectedAction(null);
    send(socket, { type: 'chooseAction', action, targetId });
  }

  function leaveRoom() {
    setConfirmLeave(false);
    clearRoomCode(); // 断线时也算数：重连后不再自动回到这个房间
    send(socket, { type: 'leaveRoom' });
  }

  // 牌局进行中离开需确认（视为弃权）；大厅阶段、牌局结束后、教程里或观战时直接离开。
  const leaveNeedsConfirmation = !tutorial && !!publicState && publicState.phase !== 'gameOver' && publicState.players.some((p) => p.id === me);
  function requestLeave() {
    if (leaveNeedsConfirmation) setConfirmLeave(true);
    else leaveRoom();
  }

  // 手机上的返回键、侧滑返回（B站 App 里的 Toy 版也是）会直接离开页面，掉线到宽限期满就弃权。
  // 需要确认离开的这段时间里多垫一条同地址的历史记录：返回先退到它，弹离开确认，再垫回去；用不着了就退掉它。
  // 刷新后顶上已经是垫的那条，不再多垫
  useEffect(() => {
    if (!leaveNeedsConfirmation) return;
    const guard = { coupGuard: true };
    if (!window.history.state?.coupGuard) window.history.pushState(guard, '');
    const onBack = () => {
      window.history.pushState(guard, '');
      setConfirmLeave(true);
    };
    window.addEventListener('popstate', onBack);
    return () => {
      window.removeEventListener('popstate', onBack);
      if (window.history.state?.coupGuard) window.history.back();
    };
  }, [leaveNeedsConfirmation]);

  const title = TITLE ?? translate(locale, 'appTitle');
  useEffect(() => {
    document.documentElement.lang = locale;
  }, [locale]);
  // 页面在后台时等你作决定：标签页标题在「轮到你了」和原标题之间每秒换一次，切回页面或这个决定过去就恢复。
  // 后台的背景音乐是停的（music.ts），没有别的东西能叫你回来
  const turnAlert = me && publicState && awaitingMe(publicState, me) ? `${translate(locale, 'yourTurn')} · ${title}` : null;
  useEffect(() => {
    let alerting = false;
    const blink = () => {
      alerting = document.hidden && !alerting;
      document.title = alerting && turnAlert ? turnAlert : title;
    };
    blink();
    if (!turnAlert) return;
    const interval = setInterval(blink, TITLE_BLINK_MS);
    document.addEventListener('visibilitychange', blink);
    return () => {
      clearInterval(interval);
      document.removeEventListener('visibilitychange', blink);
    };
  }, [turnAlert, title]);

  // 站点关掉风格时，牌面和牌桌交互一起退回默认，保留玩家的偏好。
  const activeStyle = site.cardStyles ? cardStyle : 'default';
  useEffect(() => {
    document.documentElement.dataset.cardStyle = activeStyle;
    preloadCardStyle(activeStyle);
  }, [activeStyle]);

  // 收起的动画里 musicNotice 已经清空，样子按最后放的那一条来；牌局的提示条在放时让它先放，两条不叠在一起
  const lastMusicNotice = useRef(musicNotice);
  if (musicNotice) lastMusicNotice.current = musicNotice;
  const musicFailed = !!lastMusicNotice.current?.failed;
  // 版本对不上时连接不再重试，那条更新提示已经说明了；牌局的提示条在放时也让它先放
  // 在房间里断线当场提示（不等 OFFLINE_NOTICE_MS，也不让牌局提示让路）：停用的按钮要有个说法
  const offlineNotice = (suspended || (offline && !notice)) && !outdated;
  const musicNoticeRegion = (
    <TransientMessage
      value={notice || operatorNotice ? null : musicNotice}
      className={musicFailed ? 'error' : 'notice'}
      regionClassName="music-notice"
      role={musicFailed ? 'alert' : 'status'}
      ariaLive={musicFailed ? 'assertive' : 'polite'}
      render={({ piece, failed }) => translate(locale, failed ? 'musicLoadFailed' : 'musicLoading', { piece: translate(locale, PIECE_NAMES[piece]) })}
    />
  );

  return (
    <div className={joined ? 'app' : enteredRoom.current ? 'app app--entry app--entry-return' : 'app app--entry'}>
      <Wallpaper />
      <header className="header">
        <h1>{title}</h1>
        {!joined && entryView === 'menu' && claude && (
          <ClaudeEntry room={claude} busy={entryBusy} offset={serverOffsetMs ?? 0} onJoin={joinClaude} />
        )}
        <div className="header-actions" ref={headerActionsRef}>
          <button className="ghost" onClick={() => { setRulesSection(undefined); setShowRules((v) => !v); }}>
            {translate(locale, showRules ? 'closeRules' : 'rules')}
          </button>
          {/* 入口的设置在菜单里 */}
          {joined && (
            <>
              <button className="ghost" onClick={() => setShowSettings(true)}>
                {translate(locale, 'settings')}
              </button>
              <button className="ghost" onClick={requestLeave}>
                {translate(locale, solo ? 'leaveGame' : 'leaveRoom')}
              </button>
            </>
          )}
        </div>
      </header>

      {showRules && <RulesPanel locale={locale} onLocaleChange={changeLocale} onClose={closeRules} onTutorial={joined ? undefined : openTutorialIntro} section={rulesSection} clock={clocks.panel ? clock : null} />}

      {showTutorialIntro && <TutorialIntro locale={locale} onStart={startTutorial} onClose={closeTutorialIntro} />}

      {showSettings && (
        <SettingsPanel
          locale={locale}
          onLocaleChange={changeLocale}
          cardStyle={site.cardStyles ? cardStyle : undefined}
          onCardStyleChange={changeCardStyle}
          motionLevel={motionLevel}
          onMotionLevelChange={changeMotionLevel}
          music={musicSettings}
          onMusicChange={changeMusic}
          shortcuts={hasKeyboard() ? shortcuts : undefined}
          onShortcutsChange={changeShortcuts}
          onShowShortcuts={() => { setRulesSection('keyboard'); setShowRules(true); }}
          roomCode={joined && !solo ? joined : null}
          notice={musicNoticeRegion}
          clock={clocks.panel ? clock : null}
          onClose={closeSettings}
        />
      )}

      {showCredits && <CreditsPanel locale={locale} onClose={closeCredits} />}

      {TOY && showNews && <NewsPanel locale={locale} onClose={closeNews} />}

      {/* 单人模式只有牌局可离开，说「离开牌局」（CONTEXT.md「离开房间」） */}
      {confirmLeave && (
        <Confirmation
          locale={locale}
          label={translate(locale, solo ? 'leaveGame' : 'leaveRoom')}
          text={translate(locale, solo ? 'leaveGameConfirmation' : 'leaveConfirmation')}
          action={translate(locale, solo ? 'confirmLeaveGame' : 'confirmLeave')}
          onConfirm={leaveRoom}
          onClose={closeLeaveConfirmation}
        />
      )}

      {showcase && (
        <DealShowcase
          playEffect={music.playEffect}
          showcase={showcase}
          locale={locale}
          clock={clocks.deal ? clock : null}
          onClose={closeShowcase}
          lesson={lesson}
        />
      )}

      {showdown && tableState && (
        <ShowdownStage
          suspended={suspended}
          playEffect={music.playEffect}
          key={`${showdown.id}:${joinCount}`}
          view={showdown}
          state={tableState}
          me={me}
          locale={locale}
          clock={clocks.showdown ? clock : null}
          onFocus={(slot) => send(socket, { type: 'focusShowdownCard', slot })}
          onReveal={(cardId) => send(socket, { type: 'revealShowdownCard', cardId })}
          onDone={finishShowdown}
          lesson={lesson}
        />
      )}

      {lossShown && (
        <LossStage
          suspended={suspended}
          key={lossShown.key}
          hand={lossShown.hand}
          locale={locale}
          clock={stages.loss ? clock : null}
          onLose={(cardId) => {
            if (stabsOnLoss(lossShown.cause)) setStabbedLoss(lossShown);
            send(socket, { type: 'resolveLoss', cardId });
          }}
          onSettled={() => setStabbedLoss(null)}
          interrupt={yieldStab}
          lesson={stages.loss ? lesson : null}
          coup={lossShown.coup}
          cause={lossShown.cause}
          byName={lossShown.byName}
        />
      )}

      {stages.exchange && publicState && (
        <ExchangeStage
          suspended={suspended}
          key={joinCount}
          hand={hand}
          keepCount={publicState.exchangeKeepCount ?? 0}
          locale={locale}
          clock={clock}
          onKeep={(keepIds) => send(socket, { type: 'resolveExchange', keepIds })}
          lesson={lesson}
        />
      )}

      {/* 发牌这一步的说明叠在发牌展示里，等牌翻开才弹 */}
      {lesson?.ruleTip && !stages.deal && <TutorialRuleTip tip={lesson.ruleTip} locale={locale} onClose={lesson.onRuleTipRead} />}

      <TransientMessage
        value={outdated ? OUTDATED : error}
        className="error"
        regionClassName="error-region"
        role="alert"
        ariaLive="assertive"
        render={({ error }) => ('notice' in error ? translate(locale, error.notice) : localizeServerError(locale, error))}
      />
      {/* 设置开着时这一条在浮层里 */}
      {!showSettings && musicNoticeRegion}
      <TopLayer raised={offlineNotice}>
        <TransientMessage
          value={offlineNotice ? OFFLINE : null}
          className="error"
          regionClassName="offline-notice"
          role="alert"
          ariaLive="assertive"
          render={() => translate(locale, 'offlineNotice')}
        />
      </TopLayer>
      {/* 对质舞台、对话框开着时也要看得见，所以也进 top layer；掉线时让掉线提示先放，连回来再出来 */}
      <TopLayer raised={!!operatorNotice && !offlineNotice}>
        <TransientMessage
          value={offlineNotice ? null : operatorNotice}
          className="notice"
          regionClassName="operator-notice"
          role="status"
          ariaLive="polite"
          render={({ text }) => (
            <>
              <span aria-hidden="true">📢</span>
              <span>{text}</span>
              <button className="ghost" aria-label={translate(locale, 'close')} onClick={() => setOperatorNotice(null)}>✕</button>
            </>
          )}
        />
      </TopLayer>

      {!joined ? (
        <>
          <EntryHand locale={locale} />
          {/* 入场动画挂在这一层：只在进入口时播，切页不重播 */}
          <div className="entry-stage">
            {entryView === 'menu' && (
              <EntryMenu locale={locale} openRooms={openRooms} unreadNews={unreadNews} onNews={openNews} onView={switchEntryView} onTutorial={openTutorialIntro} onSettings={() => setShowSettings(true)} onCredits={() => setShowCredits(true)} />
            )}
            {entryView === 'solo' && (
              <SoloForm locale={locale} initial={loadSoloChoice(browserStorage())} onStart={startSolo} onBack={() => switchEntryView('menu')} />
            )}
            {entryView === 'multiplayer' && (
              <EntryForm
                name={name}
                setName={setName}
                roomCode={roomCode}
                setRoomCode={(code) => { setMissingRoom(null); setRoomCode(code); }}
                onCreate={createRoom}
                onQuickJoin={quickJoin}
                openRooms={openRooms}
                onJoin={joinRoom}
                locale={locale}
                invite={pendingLinkRoom}
                roomError={missingRoom !== null && missingRoom === roomCode}
                busy={entryBusy}
                onBack={() => switchEntryView('menu')}
              />
            )}
          </div>
          {/* Toy 版取的是它连的那个域名的站点设置，备案是那个域名的，不放在 B站 的页面上 */}
          {!TOY && <FilingFooter filing={site.filing} />}
        </>
      ) : (
        <RoomView
          court={activeStyle === 'court'}
          roomCode={joined}
          claude={session.claude}
          solo={solo}
          lesson={lesson}
          lessonInStage={lessonInStage(stages)}
          hostId={hostId}
          // 房主可能在观战，不在牌局里；牌局中才进来的房主也不在 joined 带来的名单里
          hostName={[...players, ...session.spectators].find((p) => p.id === hostId)?.name ?? '？'}
          me={me}
          players={players}
          open={session.open}
          publicState={tableState}
          shortcuts={shortcuts}
          suspended={suspended}
          hand={hand}
          notice={notice}
          reactions={reactions}
          latestReaction={latestReaction}
          onDismissReaction={dismissReaction}
          clock={clocks.controls ? clock : null}
          deadlineAt={countdownSnapshot?.deadlineAt ?? null}
          log={log}
          motions={motions}
          stabbing={!!stabbedLoss}
          onMotionDone={finishMotion}
          playCoin={playCoin}
          selectedAction={selectedAction}
          setSelectedAction={setSelectedAction}
          onStart={startGame}
          onAction={chooseAction}
          onLeave={leaveRoom}
          socket={socket}
          tunnelUrl={tunnelUrl}
          canStartTunnel={canStartTunnel}
          tunnelLoading={tunnelLoading}
          onStartTunnel={startTunnel}
          locale={locale}
        />
      )}
    </div>
  );
}
