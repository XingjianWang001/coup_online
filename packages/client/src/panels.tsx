import { Fragment, useEffect, useId, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { actionName, aiInvite, coinLegend, roleDescription, roleName, ROLES, rulesFor, type RuleLevel, type RuleSection, type RuleTip } from './rules.ts';
import { useModalDialog } from './dialog.ts';
import { CARD_STYLES, CARD_STYLE_LABELS, type CardStyle } from './cardStyle.ts';
import { MOTION_LEVELS, type MotionLevel } from './motion.ts';
import { LANGUAGE_OPTIONS, translate, type Locale } from './localization.ts';
import { CoinIcon, HelpIcon, RoleIcon, SpeakerIcon } from './icons.tsx';
import { MUSIC_PIECES, PIECE_NAMES, slideVolume, type MusicSettings } from './music.ts';
import { NEWS } from './news.ts';
import { copyToClipboard } from './clipboard.ts';
import { mcpUrl, SERVER, TOY, toySpace } from './edition.ts';
import { DecisionTimer, type Clock } from './clock.tsx';
import type { TutorialLesson } from '@coup/shared';

interface SettingsProps {
  locale: Locale;
  onLocaleChange: (locale: Locale) => void;
  cardStyle?: CardStyle;
  onCardStyleChange: (style: CardStyle) => void;
  motionLevel: MotionLevel;
  onMotionLevelChange: (level: MotionLevel) => void;
  music: MusicSettings;
  onMusicChange: (settings: MusicSettings) => void;
  // 键盘快捷键：没有键盘的设备不给（undefined），设置里就没有这一项。说明在规则中心，这里只给入口
  shortcuts?: boolean;
  onShortcutsChange: (on: boolean) => void;
  onShowShortcuts: () => void;
  // 邀请 AI：眼下多人房间的房间码，不在多人房间里为 null
  roomCode: string | null;
  // 加载提示：面板是模态浮层，页面里的提示条被它盖住，开着时放进浮层里
  notice?: ReactNode;
  // 决策倒计时：面板盖住了控制区，眼下在等自己作决定时放进标题行（session.ts 的 clockPlaces）
  clock: Clock | null;
  onClose: () => void;
}

export function SettingsPanel(props: SettingsProps) {
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const dialogRef = useRef<HTMLDialogElement>(null);
  useModalDialog(props.onClose, dialogRef, closeButtonRef);

  return (
    <dialog
      ref={dialogRef}
      className="overlay settings-overlay"
      aria-labelledby="settings-title"
      onClick={(event) => event.target === event.currentTarget && props.onClose()}
    >
      {props.notice}
      <div className="panel settings-panel">
        <div className="panel-heading">
          <h2 id="settings-title">{translate(props.locale, 'settingsTitle')}</h2>
          <DecisionTimer clock={props.clock} locale={props.locale} />
          <button ref={closeButtonRef} className="ghost" onClick={props.onClose}>
            {translate(props.locale, 'close')}
          </button>
        </div>
        {/* 标题行不随选项滚走，和规则面板一样只滚内容 */}
        <div className="settings-body">
          <SettingsOptions {...props} />
        </div>
      </div>
    </dialog>
  );
}

// 制作人员只从入口打开（CONTEXT.md），和设置共用一种面板
export function CreditsPanel({ locale, onClose }: { locale: Locale; onClose: () => void }) {
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const dialogRef = useRef<HTMLDialogElement>(null);
  useModalDialog(onClose, dialogRef, closeButtonRef);

  return (
    <dialog
      ref={dialogRef}
      className="overlay settings-overlay"
      aria-labelledby="credits-title"
      onClick={(event) => event.target === event.currentTarget && onClose()}
    >
      <div className="panel settings-panel">
        <div className="panel-heading">
          <h2 id="credits-title">{translate(locale, 'credits')}</h2>
          <button ref={closeButtonRef} className="ghost" onClick={onClose}>
            {translate(locale, 'close')}
          </button>
        </div>
        <CreditsList key={locale} locale={locale} />
      </div>
    </dialog>
  );
}

// 公告（CONTEXT.md）：全部公告，新的在上。只有 Toy 版打得开
export function NewsPanel({ locale, onClose }: { locale: Locale; onClose: () => void }) {
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const dialogRef = useRef<HTMLDialogElement>(null);
  useModalDialog(onClose, dialogRef, closeButtonRef);

  return (
    <dialog
      ref={dialogRef}
      className="overlay settings-overlay"
      aria-labelledby="news-title"
      onClick={(event) => event.target === event.currentTarget && onClose()}
    >
      <div className="panel settings-panel">
        <div className="panel-heading">
          <h2 id="news-title">公告</h2>
          <button ref={closeButtonRef} className="ghost" onClick={onClose}>
            {translate(locale, 'close')}
          </button>
        </div>
        <div className="settings-body news-list">
          {NEWS.map(({ date, title, body }) => (
            <article key={date + title}>
              <h3>{title}</h3>
              <time dateTime={date}>{date}</time>
              {body.map((text) => <p key={text}>{text}</p>)}
            </article>
          ))}
        </div>
      </div>
    </dialog>
  );
}

function CreditsList({ locale }: { locale: Locale }) {
  const [rows, setRows] = useState<{ name: string; contribution: string; space?: string }[] | null>(null);
  const [failed, setFailed] = useState(false);
  // Toy 版：留了 B站 UID 的人，名字是去他空间的按钮（平台支持跳转时）。网站版只写名字
  const [visit, setVisit] = useState<((uid: string) => void) | null>(null);
  useEffect(() => {
    if (TOY && window.parent !== window) void toySpace(window.toy).then((fn) => setVisit(() => fn));
  }, []);
  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      try {
        const response = await fetch(`${SERVER}/api/credits?locale=${locale}`, { signal: controller.signal });
        if (!response.ok) throw new Error();
        setRows(await response.json());
      } catch {
        if (!controller.signal.aborted) setFailed(true);
      }
    }
    void load();
    return () => controller.abort();
  }, [locale]);

  return (
    <>
      {failed ? (
        <p role="status">{translate(locale, 'creditsUnavailable')}</p>
      ) : !rows ? (
        <p role="status">{translate(locale, 'creditsLoading')}</p>
      ) : !rows.length ? (
        <p>{translate(locale, 'creditsEmpty')}</p>
      ) : (
        <ul className="credits-list">
          {rows.map(({ name, contribution, space }) => (
            <li key={name}>
              <strong>
                {space && visit
                  ? <button className="credit-space" aria-label={translate(locale, 'creditSpace', { name })} onClick={() => visit(space)}>{name}</button>
                  : name}
              </strong>
              {' · '}{contribution}
            </li>
          ))}
        </ul>
      )}
      <MusicCredits locale={locale} />
    </>
  );
}

// 只列授权要求署名的音源（CC BY 4.0）；其余音源不要求署名。所有域名都一样，不走私有名单
function MusicCredits({ locale }: { locale: Locale }) {
  return (
    <section className="music-credits" aria-labelledby="music-credits-title">
      <h3 id="music-credits-title">{translate(locale, 'musicCredits')}</h3>
      <ul className="credits-list">
        <li>
          {/* Toy 版不能有通往 B站 以外的链接（ADR 0019）：署名照写，只是不做成链接 */}
          <strong>{TOY ? 'MTG Solo Saxophones' : <a href="https://github.com/sfzinstruments/MTG.SoloSax" target="_blank" rel="noreferrer">MTG Solo Saxophones</a>}</strong>
          {' · '}{translate(locale, 'saxSamples')}{' · '}
          {TOY ? 'CC BY 4.0' : <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noreferrer">CC BY 4.0</a>}
        </li>
      </ul>
    </section>
  );
}

// 喇叭只切换静音；滑块拖到 0 也算静音，但留着拖动前的音量（slideVolume），取消静音时回到原来的音量
function MusicOptions({ locale, music, onMusicChange }: Pick<SettingsProps, 'locale' | 'music' | 'onMusicChange'>) {
  const startVolume = useRef(music.volume);
  const value = music.muted ? 0 : music.volume;
  const begin = () => (startVolume.current = music.volume);
  return (
    <div className="settings-group" role="group" aria-label={translate(locale, 'music')}>
      <div className="music-options">
        <button
          type="button"
          className="ghost music-mute"
          aria-label={translate(locale, 'mute')}
          aria-pressed={music.muted}
          onClick={() => onMusicChange({ ...music, muted: !music.muted })}
        >
          <SpeakerIcon muted={music.muted} />
        </button>
        <input
          type="range"
          className="music-volume"
          min={0}
          max={100}
          step={1}
          value={value}
          style={{ '--fill': `${value}%` } as CSSProperties}
          aria-label={translate(locale, 'musicVolume')}
          aria-valuetext={`${value}%`}
          onPointerDown={begin}
          onFocus={begin}
          onChange={(event) => onMusicChange({ ...music, ...slideVolume(startVolume.current, event.currentTarget.valueAsNumber) })}
        />
      </div>
      <ChoiceRow
        label={translate(locale, 'musicPiece')}
        name="musicPiece"
        value={music.piece}
        options={MUSIC_PIECES.map((piece) => ({ value: piece, label: translate(locale, PIECE_NAMES[piece]) }))}
        onChange={(piece) => onMusicChange({ ...music, piece })}
      />
      <ToggleRow name="duelSong" label={translate(locale, 'duelSong')} checked={music.duelSong} onChange={(duelSong) => onMusicChange({ ...music, duelSong })} />
      <ToggleRow name="effects" label={translate(locale, 'effects')} checked={music.effects} onChange={(effects) => onMusicChange({ ...music, effects })} />
    </div>
  );
}

const MOTION_LEVEL_NAMES = { full: 'motionFull', lite: 'motionLite', off: 'motionOff' } as const;

// 一行一个设置：左边名字，右边分段按钮。底下仍是同名单选框，方向键切换、表单语义都照旧
function ChoiceRow<T extends string>(props: { label: string; name: string; value: T; options: { value: T; label: string; lang?: string }[]; onChange: (value: T) => void }) {
  const labelId = useId();
  return (
    <div className="settings-row">
      <span id={labelId}>{props.label}</span>
      <div className="settings-choice" role="radiogroup" aria-labelledby={labelId}>
        {props.options.map((option) => (
          <label key={option.value}>
            <input
              type="radio"
              className="visually-hidden"
              name={props.name}
              value={option.value}
              checked={props.value === option.value}
              onChange={() => props.onChange(option.value)}
            />
            <span lang={option.lang}>{option.label}</span>
          </label>
        ))}
      </div>
    </div>
  );
}

// 开关行：整行可点；开关是带 role="switch" 的复选框
function ToggleRow(props: { name?: string; label: string; checked: boolean; onChange: (on: boolean) => void }) {
  return (
    <label className="settings-row">
      <span>{props.label}</span>
      <input type="checkbox" role="switch" className="settings-switch" name={props.name} checked={props.checked} onChange={(event) => props.onChange(event.currentTarget.checked)} />
    </label>
  );
}

function SettingsOptions(props: SettingsProps) {
  const shortcutsId = useId();
  return (
    <>
      <div className="settings-group">
        {/* Toy 版只有中文界面 */}
        {!TOY && (
          <ChoiceRow
            label={translate(props.locale, 'language')}
            name="locale"
            value={props.locale}
            options={LANGUAGE_OPTIONS.map((option) => ({ value: option.locale, label: option.label, lang: option.locale }))}
            onChange={props.onLocaleChange}
          />
        )}
        {props.cardStyle && (
          <ChoiceRow
            label={translate(props.locale, 'cardStyle')}
            name="cardStyle"
            value={props.cardStyle}
            options={CARD_STYLES.map((style) => ({ value: style, label: translate(props.locale, CARD_STYLE_LABELS[style]) }))}
            onChange={props.onCardStyleChange}
          />
        )}
        <ChoiceRow
          label={translate(props.locale, 'motionLevel')}
          name="motionLevel"
          value={props.motionLevel}
          options={MOTION_LEVELS.map((level) => ({ value: level, label: translate(props.locale, MOTION_LEVEL_NAMES[level]) }))}
          onChange={props.onMotionLevelChange}
        />
      </div>
      <MusicOptions locale={props.locale} music={props.music} onMusicChange={props.onMusicChange} />
      {props.shortcuts !== undefined && (
        <div className="settings-group">
          {/* 问号紧跟名字，开关仍在行尾和别的开关对齐。label 里不许有第二个可交互元素，所以这一行的 label 只包名字，用 htmlFor 连开关 */}
          <div className="settings-row shortcut-option">
            <label htmlFor={shortcutsId}>{translate(props.locale, 'shortcuts')}</label>
            <button type="button" aria-label={translate(props.locale, 'shortcutsInRules')} title={translate(props.locale, 'shortcutsInRules')} className="settings-help" onClick={props.onShowShortcuts}>
              <HelpIcon />
            </button>
            <input id={shortcutsId} type="checkbox" role="switch" className="settings-switch" checked={props.shortcuts} onChange={(event) => props.onShortcutsChange(event.currentTarget.checked)} />
          </div>
        </div>
      )}
      {!TOY && <InviteAi locale={props.locale} roomCode={props.roomCode} />}
    </>
  );
}

// 问号的说明是气泡（同自己暗牌的那种）：悬浮或键盘聚焦时弹出；触屏点一下弹出，再点或点别处收起
function InviteAi({ locale, roomCode }: Pick<SettingsProps, 'locale' | 'roomCode'>) {
  const [open, setOpen] = useState(false);
  const tipId = useId();
  const helpRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (event: PointerEvent) => !helpRef.current?.contains(event.target as Node) && setOpen(false);
    document.addEventListener('pointerdown', close);
    return () => document.removeEventListener('pointerdown', close);
  }, [open]);
  const [result, setResult] = useState<'copied' | 'copyFailed' | null>(null);
  const copy = async () => {
    setResult((await copyToClipboard(aiInvite(locale, mcpUrl(), roomCode))) ? 'copied' : 'copyFailed');
    setTimeout(() => setResult(null), 2000);
  };
  return (
    <div className="settings-group">
      <div className="settings-row invite-ai">
        <span>{translate(locale, 'inviteAi')}</span>
        <button
          ref={helpRef}
          type="button"
          className={`settings-help${open ? ' open' : ''}`}
          aria-label={translate(locale, 'inviteAiHelp')}
          aria-describedby={tipId}
          onClick={() => setOpen(!open)}
          onPointerLeave={(event) => event.pointerType === 'mouse' && setOpen(false)}
          onBlur={() => setOpen(false)}
        >
          <HelpIcon />
        </button>
        <div id={tipId} role="tooltip" className="settings-tip">
          {translate(locale, 'inviteAiTip')}
        </div>
        <button type="button" onClick={copy}>{translate(locale, result ?? 'copyInvite')}</button>
      </div>
    </div>
  );
}

// 做之前先问一句：离开房间，或 AI 玩家还在打时再来一局。焦点先落在「取消」上
export function Confirmation(props: { locale: Locale; label: string; text: string; action: string; suspended?: boolean; onConfirm: () => void; onClose: () => void }) {
  const cancelButtonRef = useRef<HTMLButtonElement>(null);
  const dialogRef = useRef<HTMLDialogElement>(null);
  useModalDialog(props.onClose, dialogRef, cancelButtonRef);

  return (
    <dialog
      ref={dialogRef}
      className="overlay"
      role="alertdialog"
      aria-label={props.label}
      aria-describedby="confirmation-text"
      onClick={(event) => event.target === event.currentTarget && props.onClose()}
    >
      <div className="panel">
        <p id="confirmation-text">{props.text}</p>
        <button onClick={props.onConfirm} disabled={props.suspended}>{props.action}</button>
        <button ref={cancelButtonRef} className="ghost" onClick={props.onClose}>
          {translate(props.locale, 'cancel')}
        </button>
      </div>
    </dialog>
  );
}

// onTutorial 只在还没进房间时给：房间里点了会离开房间
export function RulesPanel({
  locale,
  onLocaleChange,
  onClose,
  onTutorial,
  section,
  clock,
}: {
  locale: Locale;
  onLocaleChange: (locale: Locale) => void;
  onClose: () => void;
  onTutorial?: () => void;
  // 打开时滚到这一节（简要和完整规则里都有的节），例如设置里的快捷键入口给 'keyboard'
  section?: string;
  // 决策倒计时：同设置
  clock: Clock | null;
}) {
  const [level, setLevel] = useState<RuleLevel>('quick');
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const dialogRef = useRef<HTMLDialogElement>(null);
  useModalDialog(onClose, dialogRef, closeButtonRef);
  useEffect(() => {
    if (section) dialogRef.current?.querySelector(`#rule-${section}`)?.scrollIntoView({ block: 'start' });
  }, [section]);

  return (
    <dialog
      ref={dialogRef}
      className="overlay rules-overlay"
      aria-labelledby="rules-title"
      onClick={(event) => event.target === event.currentTarget && onClose()}
    >
      <div className="panel rules">
        <div className="panel-heading rules-heading">
          <h2 id="rules-title">{translate(locale, 'rulesTitle')}</h2>
          <DecisionTimer clock={clock} locale={locale} />
          <div className="rules-heading-actions">
            {!TOY && (
              <select
                value={locale}
                aria-label={translate(locale, 'language')}
                onChange={(event) => onLocaleChange(event.currentTarget.value as Locale)}
              >
                {LANGUAGE_OPTIONS.map((option) => (
                  <option key={option.locale} value={option.locale}>{option.label}</option>
                ))}
              </select>
            )}
            <button ref={closeButtonRef} className="ghost" onClick={onClose}>
              {translate(locale, 'close')}
            </button>
          </div>
        </div>
        {onTutorial && (
          <div className="rules-tutorial">
            <p>{translate(locale, 'rulesTutorialPitch')}</p>
            <button onClick={onTutorial}>{translate(locale, 'startTutorial')}</button>
          </div>
        )}
        <div className="rules-level-switch" role="group" aria-label={translate(locale, 'rulesLevel')}>
          {(['quick', 'full'] as const).map((option) => (
            <button
              key={option}
              className={level === option ? 'selected' : ''}
              aria-pressed={level === option}
              onClick={() => setLevel(option)}
            >
              {translate(locale, option === 'quick' ? 'quickRules' : 'fullRules')}
            </button>
          ))}
        </div>
        <div className="rules-body">
          {rulesFor(locale, level).map((section) => (
            <Fragment key={section.id}>
              {section.roleReferenceBefore && (
                <section className="rule-section role-reference" aria-labelledby="rule-roles">
                  <h3 id="rule-roles">{translate(locale, 'rolesTitle')}</h3>
                  <RoleReferenceList locale={locale} />
                </section>
              )}
              <section
                className={`rule-section${section.onlineOnly ? ' online-rules' : ''}`}
                aria-labelledby={`rule-${section.id}`}
              >
                <h3 id={`rule-${section.id}`}>{section.title}</h3>
                <RuleSectionBody section={section} locale={locale} />
              </section>
            </Fragment>
          ))}
        </div>
      </div>
    </dialog>
  );
}

function RoleReferenceList({ locale }: { locale: Locale }) {
  return (
    <div className="role-reference-list">
      {ROLES.map((role) => (
        <div key={role} className={`role-reference-item role--${role}`}>
          <RoleIcon role={role} />
          <div>
            <b>{roleName(locale, role)}</b>
            <p>{roleDescription(locale, role)}</p>
          </div>
        </div>
      ))}
      <div className="role-reference-item coin-legend">
        <CoinIcon />
        <div>
          <b>{coinLegend(locale).name}</b>
          <p>{coinLegend(locale).description}</p>
        </div>
      </div>
    </div>
  );
}

// roleIcons 的节每条以角色名开头（rules.test.ts 保证），条目前配上和角色速查同色的图标
function RuleSectionBody({ section, locale }: { section: RuleSection; locale: Locale }) {
  return (
    <>
      <p>{section.body}</p>
      {section.items && (
        <ul className={section.roleIcons ? 'role-items' : undefined}>
          {section.items.map((item) => {
            const role = section.roleIcons ? ROLES.find((r) => item.startsWith(roleName(locale, r))) : undefined;
            return role ? <li key={item}><span className={`role--${role}`}><RoleIcon role={role} /></span><span>{item}</span></li> : <li key={item}>{item}</li>;
          })}
        </ul>
      )}
    </>
  );
}

// 教程开场的剧情铺垫：「开始」才进教程；「返回」、Esc、点遮罩都退回原处
// 教程分两课（CONTEXT.md「教程」），各有一段开场白，选哪一夜就开哪一课。
// 选夜按钮就是标题，下面直接是故事；界面上不说这一夜要学什么，留在剧情里
const NIGHTS = [
  { label: 'tutorialNightOne', story: 'tutorialIntro' },
  { label: 'tutorialNightTwo', story: 'tutorialIntroTwo' },
] as const;

export function TutorialIntro({ locale, onStart, onClose }: { locale: Locale; onStart: (lesson: TutorialLesson) => void; onClose: () => void }) {
  const startButtonRef = useRef<HTMLButtonElement>(null);
  const dialogRef = useRef<HTMLDialogElement>(null);
  useModalDialog(onClose, dialogRef, startButtonRef);
  const [lesson, setLesson] = useState<TutorialLesson>(0);
  const night = NIGHTS[lesson];

  return (
    <dialog
      ref={dialogRef}
      className="overlay"
      aria-label={translate(locale, night.label)}
      onClick={(event) => event.target === event.currentTarget && onClose()}
    >
      <div className="panel tutorial-dialog">
        <span className="segmented tutorial-nights" role="group" aria-label={translate(locale, 'tutorial')}>
          {NIGHTS.map((n, i) => (
            <button key={n.label} className={lesson === i ? 'selected' : ''} aria-pressed={lesson === i} onClick={() => setLesson(i as TutorialLesson)}>
              {translate(locale, n.label)}
            </button>
          ))}
        </span>
        <div className="tutorial-story">
          {translate(locale, night.story).split('\n').map((paragraph) => <p key={paragraph}>{paragraph}</p>)}
        </div>
        <div className="tutorial-dialog-actions">
          <button className="ghost" onClick={onClose}>{translate(locale, 'back')}</button>
          <button ref={startButtonRef} className="primary" onClick={() => onStart(lesson)}>{translate(locale, 'beginTutorial')}</button>
        </div>
      </div>
    </dialog>
  );
}

// 教程里第一次讲到某条规则时的说明（TUTORIAL_RULE_TIPS），内容取自规则中心的简要规则。关掉就算看过，不能再打开。
// 换步后稍等一会再弹，先让人看清牌桌上发生了什么
export function TutorialRuleTip(props: { tip: RuleTip; locale: Locale; onClose: () => void }) {
  const [shown, setShown] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setShown(true), RULE_TIP_DELAY_MS);
    return () => clearTimeout(timer);
  }, []);
  return shown ? <RuleTipDialog {...props} /> : null;
}

const RULE_TIP_DELAY_MS = 600;

// 角色速查和七种行动较长，用规则中心的面板（窄屏铺满）。政变是简要规则里的那一条行动，加上十金币规则
function RuleTipDialog({ tip, locale, onClose }: { tip: RuleTip; locale: Locale; onClose: () => void }) {
  const buttonRef = useRef<HTMLButtonElement>(null);
  const dialogRef = useRef<HTMLDialogElement>(null);
  useModalDialog(onClose, dialogRef, buttonRef);
  const quick = rulesFor(locale);
  const find = (id: string) => quick.find((s) => s.id === id)!;
  const long = tip === 'roles' || tip === 'actions';
  let title: string;
  let body: ReactNode;
  if (tip === 'roles') {
    title = translate(locale, 'rolesTitle');
    body = <RoleReferenceList locale={locale} />;
  } else if (tip === 'coup') {
    title = actionName(locale, 'coup');
    const item = find('actions').items!.find((i) => i.startsWith(title))!.slice(title.length).replace(/^[：:]\s*/, '');
    const tenCoins = find('mandatory-coup');
    body = <><p>{item[0].toUpperCase() + item.slice(1)}</p><h3>{tenCoins.title}</h3><p>{tenCoins.body}</p></>;
  } else {
    const section = find(tip);
    title = section.title;
    // 七种行动里的四种角色行动写在角色速查上，和规则中心一样先列速查
    body = <>{section.roleReferenceBefore && <RoleReferenceList locale={locale} />}<RuleSectionBody section={section} locale={locale} /></>;
  }

  return (
    <dialog
      ref={dialogRef}
      className={`overlay${long ? ' rules-overlay' : ''}`}
      aria-labelledby="rule-tip-title"
      onClick={(event) => event.target === event.currentTarget && onClose()}
    >
      <div className={`panel tutorial-dialog${long ? ' rules' : ''}`}>
        <h2 id="rule-tip-title">{title}</h2>
        <div className="rules-body rule-section">{body}</div>
        <div className="tutorial-dialog-actions">
          <button ref={buttonRef} className="primary" onClick={onClose}>{translate(locale, 'gotIt')}</button>
        </div>
      </div>
    </dialog>
  );
}
