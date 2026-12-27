import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import { createPortal } from 'react-dom';
import { isValidNickname, MAX_PLAYERS, parseClientIntent, STRENGTHS, type ClaudeStatus, type Role, type Strength } from '@coup/shared';
import { BigCard, followPointer, leavePointer, shineAt } from './icons.tsx';
import { animate, EASE_OUT, motionOff } from './motion.ts';
import { STRENGTH_LABEL, translate, type Locale } from './localization.ts';
import { TOY } from './edition.ts';
import { NEWS } from './news.ts';

export type EntryView = 'menu' | 'solo' | 'multiplayer';

export function Seconds({ until, offset }: { until: number; offset: number }) {
  const [, tick] = useState(0);
  useEffect(() => {
    const timer = setInterval(() => tick(n => n + 1), 500);
    return () => clearInterval(timer);
  }, []);
  return <span role="timer">{Math.max(0, Math.ceil((until - Date.now() - offset) / 1000))} 秒</span>;
}

export function ClaudeEntry({ room, busy, offset, onJoin }: { room: ClaudeStatus; busy: boolean; offset: number; onJoin: () => void }) {
  return (
    <aside className="claude-entry" aria-label="实验功能">
      <svg width="32" height="32" viewBox="0 0 32 32" fill="none" aria-hidden="true">
        <path d="M12 4h8m-7 0v8L5 25a2 2 0 0 0 2 3h18a2 2 0 0 0 2-3l-8-13V4" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
        <path d="M8 25.5 12 19q2-1 4 0t4 0l4 6.5Z" fill="currentColor" />
        <circle cx="16" cy="15" r="1.3" fill="currentColor" />
      </svg>
      <div>
        <button disabled={busy || room.full} onClick={onJoin} aria-describedby="claude-status">
          与 Claude 对战
          {!room.full && <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true">
            <path d="m5 3 4 4-4 4" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
          </svg>}
        </button>
        <div id="claude-status" role="status" aria-live={room.cooldownUntil ? 'off' : 'polite'}>
          {busy ? '正在加入…' : room.playing ? (room.full ? '正在对战中 · 已满' : '正在对战中 · 观战')
            : room.full ? '已满' : room.cooldownUntil ? <>下局 <Seconds until={room.cooldownUntil} offset={offset} /></> : '可加入'}
        </div>
      </div>
    </aside>
  );
}

// 按钮上跟在名字后面的「N 个公开房间在等人」：快速加入此刻能进的房间数，一个都没有时不显示
function OpenRooms({ count, locale }: { count: number; locale: Locale }) {
  if (!count) return null;
  return <>{' '}<span className="open-rooms">{translate(locale, count === 1 ? 'openRoomsWaitingOne' : 'openRoomsWaiting', { count })}</span></>;
}

// 公告栏（CONTEXT.md）：只在 Toy 版的菜单下面，露出最新一条，点开看全部
function NewsBar({ unread, onOpen }: { unread: boolean; onOpen: () => void }) {
  const [latest] = NEWS;
  return (
    <button className="news-bar" onClick={onOpen}>
      <span className="news-bar-meta">
        公告 · <time dateTime={latest.date}>{latest.date}</time>
        {unread && <span className="news-unread" role="img" aria-label="未读" />}
      </span>
      <span className="news-bar-title">{latest.title}</span>
      <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true">
        <path d="m5 3 4 4-4 4" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </button>
  );
}

// 经加入链接进来的人不经过主菜单。
export function EntryMenu(props: { locale: Locale; openRooms: number; unreadNews: boolean; onView: (view: EntryView) => void; onTutorial: () => void; onSettings: () => void; onCredits: () => void; onNews: () => void }) {
  return (
    <div className="entry-form">
      <button className="primary" onClick={() => props.onView('solo')}>{translate(props.locale, 'soloMode')}</button>
      <button onClick={() => props.onView('multiplayer')}>
        {translate(props.locale, 'multiplayerMode')}
        <OpenRooms count={props.openRooms} locale={props.locale} />
      </button>
      <button onClick={props.onTutorial}>{translate(props.locale, 'tutorial')}</button>
      <div className="entry-links">
        <button className="entry-switch" onClick={props.onSettings}>{translate(props.locale, 'settings')}</button>
        <button className="entry-switch" onClick={props.onCredits}>{translate(props.locale, 'credits')}</button>
      </div>
      {TOY && <NewsBar unread={props.unreadNews} onOpen={props.onNews} />}
    </div>
  );
}

export interface SoloChoice {
  seats: number;
  strength: Strength;
}

const SOLO_KEY = 'coup.solo';
const SOLO_DEFAULT: SoloChoice = { seats: 4, strength: 'standard' };

// 上次单人开局的人数和强度。存的值不合法（旧版本、手改过）或存储不可用时回到默认；校验借服务器认的同一份规则
export function loadSoloChoice(storage: Storage | null): SoloChoice {
  try {
    const saved: unknown = JSON.parse(storage?.getItem(SOLO_KEY) ?? 'null');
    const intent = parseClientIntent(saved && typeof saved === 'object' ? { ...saved, type: 'startSolo', name: '' } : null);
    if (intent?.type === 'startSolo') return { seats: intent.seats, strength: intent.strength };
  } catch {
    // 读不到按没选过处理
  }
  return SOLO_DEFAULT;
}

export function saveSoloChoice(storage: Storage | null, choice: SoloChoice): void {
  try {
    storage?.setItem(SOLO_KEY, JSON.stringify(choice));
  } catch {
    // 写不进只是下次不记得
  }
}

const SEAT_OPTIONS = Array.from({ length: MAX_PLAYERS - 1 }, (_, i) => i + 2);

// 单人模式只问人数和全桌一个强度，不填昵称
export function SoloForm(props: { locale: Locale; initial: SoloChoice; onStart: (choice: SoloChoice) => void; onBack: () => void }) {
  const [seats, setSeats] = useState(props.initial.seats);
  const [strength, setStrength] = useState(props.initial.strength);
  return (
    <div className="entry-form">
      <fieldset className="entry-choice">
        <legend>{translate(props.locale, 'soloSeats')}</legend>
        <div className="segmented entry-seats">
          {SEAT_OPTIONS.map((n) => (
            <button key={n} className={seats === n ? 'selected' : ''} aria-pressed={seats === n} onClick={() => setSeats(n)}>
              {n}
            </button>
          ))}
        </div>
      </fieldset>
      <fieldset className="entry-choice">
        <legend>{translate(props.locale, 'soloStrength')}</legend>
        <div className="segmented">
          {STRENGTHS.map((option) => (
            <button key={option} className={strength === option ? 'selected' : ''} aria-pressed={strength === option} onClick={() => setStrength(option)}>
              {translate(props.locale, STRENGTH_LABEL[option])}
            </button>
          ))}
        </div>
      </fieldset>
      <button className="primary" onClick={() => props.onStart({ seats, strength })}>
        {translate(props.locale, 'startGame')}
      </button>
      <button className="entry-switch" onClick={props.onBack}>{translate(props.locale, 'back')}</button>
    </div>
  );
}

// 房间码输入的清洗：全角字母数字先转半角（中文输入法和聊天里常见），粘贴整条加入链接时取出 room 参数，
// 其余只留字母数字（从聊天里复制常带空格），转大写后截到 6 位
export function normalizeRoomCode(raw: string): string {
  const text = raw.normalize('NFKC');
  const fromLink = /[?&]room=([^&#\s]*)/i.exec(text)?.[1];
  return (fromLink ?? text).replace(/[^0-9a-z]/gi, '').toUpperCase().slice(0, 6);
}

// 拼音输入法开着时敲房间码：空格或数字会把敲下的字母选成汉字。房间码里不可能有汉字，
// 所以提交的内容里没有字母数字时，换回组字时敲的字母；按数字选的词，那个数字本来也是房间码的一位。
// 什么都没提交是按 Esc 取消了组字，照办
export function imeCommit(committed: string, typed: string, key: string): string {
  if (!committed || normalizeRoomCode(committed)) return committed;
  return typed + (/^(?:Digit|Numpad)(\d)$/.exec(key)?.[1] ?? '');
}

// 真输入框透明地盖在六格上：粘贴、清洗、读屏都还是这一个框，六格只负责显示
function RoomCodeCells(props: {
  value: string;
  onChange: (v: string) => void;
  onEnter: (event: ReactKeyboardEvent<HTMLInputElement>) => void;
  placeholder: string;
  /** 这个房间码被服务器认为不存在：标 aria-invalid 并把焦点放回来，改正前不再提示 */
  invalid: boolean;
}) {
  const input = useRef<HTMLInputElement>(null);
  // 出错时把焦点交回房间码：手机上页面滚到底时，焦点会连带把错误滚进视口，读屏也停在这里
  useEffect(() => {
    if (!props.invalid) return;
    input.current?.focus();
    input.current?.select(); // 选中无效的码：直接敲或粘贴就是替换
  }, [props.invalid]);
  // 组字期间框里放输入法的原样文本，不清洗：中途改写受控值会打断输入法。六格先显示其中的字母
  const [composing, setComposing] = useState<string | null>(null);
  const typed = useRef('');
  const lastKey = useRef('');
  const shown = composing === null ? props.value : normalizeRoomCode(composing);
  return (
    <span className="code-cells">
      <input
        ref={input}
        aria-invalid={props.invalid || undefined}
        aria-describedby={props.invalid ? 'room-code-error' : undefined}
        value={composing ?? props.value}
        onChange={(e) => (composing === null ? props.onChange(normalizeRoomCode(e.target.value)) : setComposing(e.target.value))}
        onCompositionStart={(e) => {
          typed.current = '';
          setComposing(e.currentTarget.value);
        }}
        // Chrome 提交前会再发一次 data 为选中汉字的 update，不能让它冲掉敲下的字母
        onCompositionUpdate={(e) => {
          if (normalizeRoomCode(e.data)) typed.current = e.data;
        }}
        onCompositionEnd={(e) => {
          const { value, selectionStart } = e.currentTarget;
          const end = selectionStart ?? value.length;
          const start = Math.max(0, end - e.data.length);
          setComposing(null);
          props.onChange(normalizeRoomCode(value.slice(0, start) + imeCommit(e.data, typed.current, lastKey.current) + value.slice(end)));
        }}
        onKeyDown={(e) => {
          lastKey.current = e.nativeEvent.code;
          props.onEnter(e);
        }}
        // 粘贴一整个房间码（或加入链接）就是换一个房间，不接在已填的几位后面
        onPaste={(e) => {
          const code = normalizeRoomCode(e.clipboardData.getData('text'));
          if (code.length < 6) return;
          e.preventDefault();
          props.onChange(code);
        }}
        // 字是看不见的，光标只能在末尾，否则点到格子中间再敲会插进看不见的位置；全选照旧可以
        onSelect={(e) => {
          const el = e.currentTarget;
          if (composing === null && el.selectionStart === el.selectionEnd && el.selectionEnd !== el.value.length) {
            el.setSelectionRange(el.value.length, el.value.length);
          }
        }}
        placeholder={props.placeholder}
        autoCapitalize="characters"
        autoComplete="off"
        autoCorrect="off"
        spellCheck={false}
        enterKeyHint="go"
      />
      {Array.from({ length: 6 }, (_, i) => (
        <span key={i} className={i === Math.min(shown.length, 5) ? 'cell next' : 'cell'} aria-hidden="true">
          {shown[i]}
        </span>
      ))}
    </span>
  );
}

// 创建/加入房间之前的入口（不是房间内的大厅阶段）
export function EntryForm(props: {
  name: string;
  setName: (v: string) => void;
  roomCode: string;
  setRoomCode: (v: string) => void;
  onCreate: () => void;
  onQuickJoin: () => void;
  openRooms: number;
  onJoin: () => void;
  locale: Locale;
  /** 加入链接带来的房间码：入口只给「加入这个房间」一条路，外加一个回菜单的文字按钮。
   *  回菜单时清掉房间码，再进多人就是普通入口，可以创建房间或另填房间码 */
  invite: string | null;
  onBack: () => void;
  /** 当前填的房间码服务器说不存在。改动房间码后由调用方清掉 */
  roomError: boolean;
  /** 已有一条进房请求在路上，或正在自动回原房间：创建、快速加入、加入都停用 */
  busy: boolean;
}) {
  // 挂载时定下：点返回清空房间码的那一下表单还在，不能先闪成普通入口。
  // 唯一的例外是链接里的房间码无效：只读的房间码没法改，就地变成普通入口（昵称是 App 的状态，原样保留）
  const [invited, setInvited] = useState(() => props.invite?.length === 6 && props.roomCode === props.invite);
  if (invited && props.roomError) setInvited(false);
  // 手机上错误可能落在折线下面：出错时连同房间码一起滚进视口
  const roomErrorLine = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (props.roomError) roomErrorLine.current?.scrollIntoView({ block: 'center' });
  }, [props.roomError]);
  const canCreate = isValidNickname(props.name);
  const invalid = !!props.name && !canCreate;
  // 开始填房间码，主按钮就换成「加入」：金色的那个按钮就是回车会做的事，房间码没填满时两边都不亮、回车也不做
  const joining = !!props.roomCode;
  const canSubmit = canCreate && !props.busy;
  const canJoin = canSubmit && props.roomCode.length === 6;
  // 输入法确认候选词的回车不算：Safari 先派发 compositionend，
  // 这时 isComposing 已是 false，只能靠 keyCode 229 认出来（WebKit bug 165004）
  const onEnter = (event: ReactKeyboardEvent<HTMLInputElement>) => {
    if (event.key !== 'Enter' || event.nativeEvent.isComposing || event.keyCode === 229) return;
    if (joining) {
      if (canJoin) props.onJoin();
    } else if (canSubmit) props.onCreate();
  };
  // Toy 版不能自己填昵称（ADR 0019）：名字在点创建或加入时取 B站 昵称，这里传进来的是取不到时用的那个
  const nickname = TOY ? null : (
    <>
      <label>
        {translate(props.locale, 'nickname')}
        <input
          value={props.name}
          onChange={(e) => props.setName(e.target.value)}
          onKeyDown={onEnter}
          placeholder={translate(props.locale, 'nicknamePlaceholder')}
          aria-invalid={invalid || undefined}
          aria-describedby={invalid ? 'nickname-error' : undefined}
          // 链接进来就把键盘交给昵称
          autoFocus={!!props.invite && !props.roomError}
          enterKeyHint="go"
        />
      </label>
      {invalid && <span id="nickname-error" role="status">{translate(props.locale, 'errorInvalidName')}</span>}
    </>
  );
  if (invited) {
    return (
      <div className="entry-form">
        <p className="entry-invite">{translate(props.locale, 'joinRoom')} <b>{props.roomCode}</b></p>
        {nickname}
        <button className="primary" onClick={props.onJoin} disabled={!canJoin}>
          {translate(props.locale, 'joinRoom')}
        </button>
        <button
          className="entry-switch"
          onClick={() => {
            props.setRoomCode('');
            props.onBack();
          }}
        >
          {translate(props.locale, 'back')}
        </button>
      </div>
    );
  }
  return (
    <div className="entry-form">
      {nickname}
      <button className={joining ? 'ghost' : 'primary'} onClick={props.onCreate} disabled={!canSubmit}>
        {translate(props.locale, 'createRoom')}
      </button>
      {/* 没约朋友：进一个正在等人的公开房间，没有就开一个 */}
      <button className="ghost" onClick={props.onQuickJoin} disabled={!canSubmit}>
        {translate(props.locale, 'quickJoin')}
        <OpenRooms count={props.openRooms} locale={props.locale} />
      </button>
      <div className="divider">{translate(props.locale, 'or')}</div>
      <label>
        {translate(props.locale, 'roomCode')}
        <RoomCodeCells
          value={props.roomCode}
          onChange={props.setRoomCode}
          onEnter={onEnter}
          placeholder={translate(props.locale, 'roomCodePlaceholder')}
          invalid={props.roomError}
        />
      </label>
      {props.roomError && <span ref={roomErrorLine} id="room-code-error" className="field-error" role="alert">{translate(props.locale, 'errorRoomNotFound')}</span>}
      <button className={joining ? 'primary' : 'ghost'} onClick={props.onJoin} disabled={!canJoin}>
        {translate(props.locale, 'joinRoom')}
      </button>
      <button className="entry-switch" onClick={props.onBack}>{translate(props.locale, 'back')}</button>
    </div>
  );
}

// 入口的开场：五个角色摊成一手牌，跟着设置里的牌面风格走；纯装饰，读屏跳过
const HAND: Role[] = ['duke', 'assassin', 'captain', 'ambassador', 'contessa'];
// 指针悬在哪张牌上，那张就在原来的层次上朝指针压下去，被别的牌挡着也照样倾斜，高光跟着指针走（见 style.css 的 .entry-slot）。
// 读数取自牌位：牌位只摊扇形、不倾斜，倾斜不会反过来干扰读数。离开后摆幅归零，读数留着也不碍事，高光就在原地淡出，外框的灯回到顶灯
export function EntryHand({ locale }: { locale: Locale }) {
  // 单击把一张牌抽出来放到最上层；再点它变成大牌，点别的牌就换那张。大牌收回后牌落回手里，哪张都不抽出
  const [picked, setPicked] = useState<Role | null>(null);
  const [shown, setShown] = useState<Shown | null>(null);
  return (
    <div className="entry-hand" aria-hidden="true">
      {HAND.map((role) => (
        <span
          key={role}
          className={`entry-slot${role === picked ? ' picked' : ''}${role === shown?.role ? ' shown' : ''}`}
          onPointerMove={followPointer}
          onPointerLeave={leavePointer}
          onClick={(e) => (role === picked ? setShown({ role, slot: e.currentTarget, motion: askForMotion() }) : setPicked(role))}
        >
          <BigCard role={role} locale={locale} className="entry-card" />
        </span>
      ))}
      {shown && <EntrySpotlight {...shown} locale={locale} onClosed={() => { setShown(null); setPicked(null); }} />}
    </div>
  );
}

// 入口大牌的反光跟着设备方向走：打开那一刻的姿势是基准，光停在 LIGHT_REST（左上来光，没有传感器时也停在这）；
// 相对基准倾斜 TILT_RANGE 度，光走过 TILT_REACH 个牌宽，夹在离牌边 LIGHT_MARGIN 以内。
// 光朝转向自己的那条边走，像头顶的灯在牌面上的倒影
export const LIGHT_REST = { x: 0.4, y: 0.36 };
const TILT_RANGE = 30;
const TILT_REACH = 0.42;
const LIGHT_MARGIN = 0.08;
// 读数不直接上牌面：光和牌的倾斜每帧朝读数追过去（时间常数 SMOOTH_MS），读数跳一下牌面也只是顺过去；大牌跟着设备微倾，最多 CARD_TILT 度
const SMOOTH_MS = 110;
const CARD_TILT = 6;
export interface Tilt { beta: number; gamma: number }

// beta 绕设备的横轴（顶边抬起为正），gamma 绕设备的竖轴（右边沉下为正），都是设备自己的坐标；
// angle（screen.orientation.angle）是画面相对设备转了多少，横屏时画面的左右是设备的上下。
// shortcut: 设备竖到接近垂直时 gamma 会翻转，那一段光会跳；要平滑得换成四元数，等真机上有人觉得别扭再换
export function lightFromTilt(base: Tilt, now: Tilt, angle: number): { x: number; y: number } {
  const wrap = (d: number) => ((d + 540) % 360) - 180;
  const beta = wrap(now.beta - base.beta);
  const gamma = now.gamma - base.gamma;
  // away：画面右边沉下、离开自己为正；toward：画面上边转向自己为正
  const [away, toward] = ({ 90: [beta, -gamma], 180: [-gamma, -beta], 270: [-beta, gamma] } as Record<number, number[]>)[((angle % 360) + 360) % 360] ?? [gamma, beta];
  const at = (rest: number, d: number) => Math.min(1 - LIGHT_MARGIN, Math.max(LIGHT_MARGIN, rest - (d / TILT_RANGE) * TILT_REACH));
  return { x: at(LIGHT_REST.x, away), y: at(LIGHT_REST.y, toward) };
}

// iOS 要在一次点按里申请读设备方向（只问一次，系统记住答复），别的浏览器没有这一步。
// 拒绝、不支持、在没放行传感器的 iframe 里都收不到事件，等同于不跟随：光停在 LIGHT_REST，不提示
function askForMotion(): Promise<boolean> {
  if (motionOff()) return Promise.resolve(false);
  const orientation = window.DeviceOrientationEvent as unknown as { requestPermission?: () => Promise<string> } | undefined;
  return orientation?.requestPermission ? orientation.requestPermission().then((answer) => answer === 'granted', () => false) : Promise.resolve(true);
}

type Shown = { role: Role; slot: HTMLElement; motion: Promise<boolean> };

// 大牌：从手里那张牌的位置、角度和大小飞到屏幕中间，四周压暗；点哪里都收回，原路飞回那张牌上。
// 挂在 body 上：入口页的祖先有动画和 view-transition，fixed 定位不能认它们当容器
function EntrySpotlight({ role, slot, motion, locale, onClosed }: Shown & { locale: Locale; onClosed: () => void }) {
  const layer = useRef<HTMLDivElement>(null);
  const closing = useRef(false);
  const card = () => layer.current!.querySelector<HTMLElement>('.big-card')!;
  // 让大牌叠在手里那张牌上的变换：中心对中心、转到牌位的角度（开场摊牌时读当时的角度）、缩到手牌的宽度
  const onSlot = () => {
    const small = slot.querySelector<HTMLElement>('.entry-card')!;
    const from = small.getBoundingClientRect();
    const to = layer.current!.getBoundingClientRect();
    const dx = from.left + from.width / 2 - (to.left + to.width / 2);
    const dy = from.top + from.height / 2 - (to.top + to.height / 2);
    const turn = parseFloat(getComputedStyle(slot).rotate) || 0;
    return `translate(${dx}px, ${dy}px) rotate(${turn}deg) scale(${small.offsetWidth / card().offsetWidth})`;
  };

  useLayoutEffect(() => {
    shineAt(card(), LIGHT_REST.x, LIGHT_REST.y);
    // fill 'none'：飞完就交还给行内样式，下面跟着设备的微倾才看得见
    if (!motionOff()) animate(card(), [{ transform: onSlot() }, { transform: 'none' }], { duration: 460, easing: EASE_OUT, fill: 'none' });
  }, []);

  // 设备方向一帧最多处理一次；转屏后换基准。页面在后台时浏览器本来就不发这个事件
  useEffect(() => {
    type Pose = Tilt & { angle: number };
    let base: Pose | null = null;
    let latest: Pose;
    let frame = 0;
    let open = true;
    const now = { ...LIGHT_REST };
    let aim = { ...LIGHT_REST };
    let glide = 0;
    let last = 0;
    const tick = (t: number) => {
      const k = 1 - Math.exp(-(last ? t - last : 16) / SMOOTH_MS);
      last = t;
      now.x += (aim.x - now.x) * k;
      now.y += (aim.y - now.y) * k;
      shineAt(card(), now.x, now.y);
      card().style.transform = `perspective(900px) rotateX(${((now.y - LIGHT_REST.y) / TILT_REACH) * CARD_TILT}deg) rotateY(${(-(now.x - LIGHT_REST.x) / TILT_REACH) * CARD_TILT}deg)`;
      if (Math.abs(aim.x - now.x) + Math.abs(aim.y - now.y) > 0.0005) glide = requestAnimationFrame(tick);
      else glide = last = 0;
    };
    const follow = () => {
      frame = 0;
      if (base?.angle !== latest.angle) base = latest;
      aim = lightFromTilt(base, latest, latest.angle);
      glide ||= requestAnimationFrame(tick);
    };
    const onTilt = (e: DeviceOrientationEvent) => {
      if (e.beta === null || e.gamma === null) return;
      latest = { beta: e.beta, gamma: e.gamma, angle: screen.orientation?.angle ?? 0 };
      frame ||= requestAnimationFrame(follow);
    };
    motion.then((follow) => open && follow && addEventListener('deviceorientation', onTilt));
    return () => {
      open = false;
      removeEventListener('deviceorientation', onTilt);
      cancelAnimationFrame(frame);
      cancelAnimationFrame(glide);
    };
  }, [motion]);

  // 打开的动画还没播完就点：从此刻的样子飞回去
  const close = () => {
    if (closing.current) return;
    closing.current = true;
    layer.current!.classList.add('closing');
    const el = card();
    const now = getComputedStyle(el).transform;
    el.getAnimations().forEach((a) => a.cancel());
    const back = motionOff()
      ? animate(el, [{ opacity: 0 }], { duration: 200 })
      : animate(el, [{ transform: now }, { transform: onSlot() }], { duration: 340, easing: 'cubic-bezier(0.45, 0, 0.55, 1)' });
    back.then(onClosed, () => {});
  };

  return createPortal(
    <div ref={layer} className="entry-spotlight" aria-hidden="true" onClick={close}>
      <BigCard role={role} locale={locale} />
    </div>,
    document.body,
  );
}

// 备案号为官方编号，任何语言下都不翻译；按访问域名由服务端的 /api/site 给出，未登记的域名没有，不显示页脚
export interface Filing {
  icp: string;
  police?: { code: string; label: string };
}

export function FilingFooter({ filing }: { filing?: Filing }) {
  if (!filing) return null;
  return (
    <footer className="filing">
      <a href="https://beian.miit.gov.cn/" target="_blank" rel="noreferrer">
        {filing.icp}
      </a>
      {filing.police && (
        <a
          href={`https://beian.mps.gov.cn/#/query/webSearch?code=${filing.police.code}`}
          target="_blank"
          rel="noreferrer"
        >
          <img src="/beian-police.png" alt="" width={14} height={15} />
          {filing.police.label}
        </a>
      )}
    </footer>
  );
}
