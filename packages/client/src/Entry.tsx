import { useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import { isValidNickname, MAX_PLAYERS, parseClientIntent, STRENGTHS, type Role, type Strength } from '@coup/shared';
import { BigCard, followPointer, leavePointer } from './icons.tsx';
import { translate, type Locale } from './localization.ts';
import { TOY } from './edition.ts';

export type EntryView = 'menu' | 'solo' | 'multiplayer';

// 入口菜单（CONTEXT.md「入口」）：经加入链接进来的人不经过这里
// 教程不问任何东西，先弹剧情铺垫，点「开始」就开局
export function EntryMenu(props: { locale: Locale; onView: (view: EntryView) => void; onTutorial: () => void; onSettings: () => void; onCredits: () => void }) {
  return (
    <div className="entry-form">
      <button className="primary" onClick={() => props.onView('solo')}>{translate(props.locale, 'soloMode')}</button>
      <button onClick={() => props.onView('multiplayer')}>{translate(props.locale, 'multiplayerMode')}</button>
      <button onClick={props.onTutorial}>{translate(props.locale, 'tutorial')}</button>
      <div className="entry-links">
        <button className="entry-switch" onClick={props.onSettings}>{translate(props.locale, 'settings')}</button>
        <button className="entry-switch" onClick={props.onCredits}>{translate(props.locale, 'credits')}</button>
      </div>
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
              {translate(props.locale, option === 'strong' ? 'strongStrength' : 'standardStrength')}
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
  /** 正在自动回原房间：停用的按钮要有个说法 */
  restoring: boolean;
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
        {props.restoring && <p className="entry-restoring" role="status">{translate(props.locale, 'restoringNotice')}</p>}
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
      {props.restoring && <p className="entry-restoring" role="status">{translate(props.locale, 'restoringNotice')}</p>}
      <button className={joining ? 'ghost' : 'primary'} onClick={props.onCreate} disabled={!canSubmit}>
        {translate(props.locale, 'createRoom')}
      </button>
      {/* 没约朋友：进一个正在等人的公开房间，没有就开一个 */}
      <button className="ghost" onClick={props.onQuickJoin} disabled={!canSubmit}>
        {translate(props.locale, 'quickJoin')}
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
  // 单击把一张牌抽出来放到最上层；再点它放回去，点别的牌就换那张
  const [picked, setPicked] = useState<Role | null>(null);
  return (
    <div className="entry-hand" aria-hidden="true">
      {HAND.map((role) => (
        <span
          key={role}
          className={role === picked ? 'entry-slot picked' : 'entry-slot'}
          onPointerMove={followPointer}
          onPointerLeave={leavePointer}
          onClick={() => setPicked(role === picked ? null : role)}
        >
          <BigCard role={role} locale={locale} className="entry-card" />
        </span>
      ))}
    </div>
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
