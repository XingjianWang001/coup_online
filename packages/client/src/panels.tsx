import { Fragment, useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { actionName, coinLegend, roleDescription, roleName, ROLES, rulesFor, type RuleLevel, type RuleSection, type RuleTip } from './rules.ts';
import { useModalDialog } from './dialog.ts';
import { CARD_STYLES, type CardStyle } from './cardStyle.ts';
import { LANGUAGE_OPTIONS, translate, type Locale } from './localization.ts';
import { CoinIcon, HelpIcon, RoleIcon, SpeakerIcon } from './icons.tsx';
import { MUSIC_PIECES, PIECE_NAMES, slideVolume, type MusicSettings } from './music.ts';
import { SERVER, TOY, type Leaderboard } from './edition.ts';

interface SettingsProps {
  locale: Locale;
  onLocaleChange: (locale: Locale) => void;
  cardStyle?: CardStyle;
  onCardStyleChange: (style: CardStyle) => void;
  music: MusicSettings;
  onMusicChange: (settings: MusicSettings) => void;
  // 键盘快捷键：没有键盘的设备不给（undefined），设置里就没有这一项。说明在规则中心，这里只给入口
  shortcuts?: boolean;
  onShortcutsChange: (on: boolean) => void;
  onShowShortcuts: () => void;
  // 加载提示：面板是模态浮层，页面里的提示条被它盖住，开着时放进浮层里
  notice?: ReactNode;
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
          <button ref={closeButtonRef} className="ghost" onClick={props.onClose}>
            {translate(props.locale, 'closeSettings')}
          </button>
        </div>
        <SettingsOptions {...props} />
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

// 排行榜（CONTEXT.md）：Toy 版从入口打开，和制作人员共用一种面板。每次打开向平台读一次，不轮询
export function LeaderboardPanel({ locale, load, onClose }: { locale: Locale; load: () => Promise<Leaderboard>; onClose: () => void }) {
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const dialogRef = useRef<HTMLDialogElement>(null);
  useModalDialog(onClose, dialogRef, closeButtonRef);
  const [board, setBoard] = useState<Leaderboard | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let open = true;
    load().then(
      (result) => open && setBoard(result),
      () => open && setFailed(true),
    );
    return () => void (open = false);
  }, [load]);

  return (
    <dialog
      ref={dialogRef}
      className="overlay settings-overlay"
      aria-labelledby="leaderboard-title"
      onClick={(event) => event.target === event.currentTarget && onClose()}
    >
      <div className="panel settings-panel">
        <div className="panel-heading">
          <h2 id="leaderboard-title">{translate(locale, 'leaderboardTitle')}</h2>
          <button ref={closeButtonRef} className="ghost" onClick={onClose}>
            {translate(locale, 'close')}
          </button>
        </div>
        <p className="leaderboard-rule">{translate(locale, 'leaderboardRule')}</p>
        {failed ? (
          <p role="status">{translate(locale, 'leaderboardUnavailable')}</p>
        ) : !board ? (
          <p role="status">{translate(locale, 'leaderboardLoading')}</p>
        ) : (
          <>
            <p className="leaderboard-mine">
              {board.mine ? translate(locale, 'leaderboardMine', board.mine) : translate(locale, 'leaderboardUnranked')}
            </p>
            {board.top.length ? (
              <ol className="leaderboard-list">
                {board.top.map((row) => (
                  <li key={row.rank}>
                    <span className="leaderboard-rank">{row.rank}</span>
                    {/* B站 的图床认来源页，不带来源才取得到 */}
                    {row.avatar ? <img src={row.avatar} alt="" referrerPolicy="no-referrer" onError={(event) => (event.currentTarget.style.visibility = 'hidden')} /> : <span />}
                    <span className="leaderboard-name">{row.nickname}</span>
                    <span className="leaderboard-score">{translate(locale, 'leaderboardScore', { score: row.score })}</span>
                  </li>
                ))}
              </ol>
            ) : (
              <p>{translate(locale, 'leaderboardEmpty')}</p>
            )}
          </>
        )}
      </div>
    </dialog>
  );
}

function CreditsList({ locale }: { locale: Locale }) {
  const [rows, setRows] = useState<{ name: string; contribution: string }[] | null>(null);
  const [failed, setFailed] = useState(false);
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
          {rows.map(({ name, contribution }) => (
            <li key={name}><strong>{name}</strong> · {contribution}</li>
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
    <fieldset className="language-settings">
      <legend>{translate(locale, 'music')}</legend>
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
      <div className="language-options" role="radiogroup" aria-label={translate(locale, 'musicPiece')}>
        {MUSIC_PIECES.map((piece) => (
          <label className="language-option" key={piece}>
            <input
              type="radio"
              name="musicPiece"
              value={piece}
              checked={music.piece === piece}
              onChange={() => onMusicChange({ ...music, piece })}
            />
            <span>{translate(locale, PIECE_NAMES[piece])}</span>
          </label>
        ))}
      </div>
      <label className="language-option">
        <input
          type="checkbox"
          checked={music.duelSong}
          onChange={(event) => onMusicChange({ ...music, duelSong: event.currentTarget.checked })}
        />
        <span>{translate(locale, 'duelSong')}</span>
      </label>
    </fieldset>
  );
}

function SettingsOptions(props: SettingsProps) {
  return (
    <>
      {/* Toy 版只有中文界面 */}
      {!TOY && <fieldset className="language-settings">
        <legend>{translate(props.locale, 'language')}</legend>
        <div className="language-options">
          {LANGUAGE_OPTIONS.map((option) => (
            <label className="language-option" key={option.locale}>
              <input
                type="radio"
                name="locale"
                value={option.locale}
                checked={props.locale === option.locale}
                onChange={() => props.onLocaleChange(option.locale)}
              />
              <span lang={option.locale}>{option.label}</span>
            </label>
          ))}
        </div>
      </fieldset>}
      {props.cardStyle && (
        <fieldset className="language-settings">
          <legend>{translate(props.locale, 'cardStyle')}</legend>
          <div className="language-options">
            {CARD_STYLES.map((style) => (
              <label className="language-option" key={style}>
                <input
                  type="radio"
                  name="cardStyle"
                  value={style}
                  checked={props.cardStyle === style}
                  onChange={() => props.onCardStyleChange(style)}
                />
                <span>{translate(props.locale, style === 'totem' ? 'cardStyleTotem' : 'cardStyleDefault')}</span>
              </label>
            ))}
          </div>
        </fieldset>
      )}
      <MusicOptions locale={props.locale} music={props.music} onMusicChange={props.onMusicChange} />
      {props.shortcuts !== undefined && (
        <fieldset className="language-settings">
          <legend>{translate(props.locale, 'keyboard')}</legend>
          {/* 问号是框里的另一个按钮，不能放进 label：label 里不许有第二个可交互元素 */}
          <div className="shortcut-option">
            <label className="language-option">
              <input type="checkbox" checked={props.shortcuts} onChange={(event) => props.onShortcutsChange(event.currentTarget.checked)} />
              <span>{translate(props.locale, 'shortcuts')}</span>
            </label>
            <button type="button" aria-label={translate(props.locale, 'shortcutsInRules')} title={translate(props.locale, 'shortcutsInRules')} onClick={props.onShowShortcuts}>
              <HelpIcon />
            </button>
          </div>
        </fieldset>
      )}
    </>
  );
}

// 单人模式只有牌局可离开，说「离开牌局」（CONTEXT.md「离开房间」）
export function LeaveConfirmation(props: { locale: Locale; solo: boolean; onConfirm: () => void; onClose: () => void }) {
  const cancelButtonRef = useRef<HTMLButtonElement>(null);
  const dialogRef = useRef<HTMLDialogElement>(null);
  useModalDialog(props.onClose, dialogRef, cancelButtonRef);

  return (
    <dialog
      ref={dialogRef}
      className="overlay"
      role="alertdialog"
      aria-label={translate(props.locale, props.solo ? 'leaveGame' : 'leaveRoom')}
      aria-describedby="leave-confirmation-description"
      onClick={(event) => event.target === event.currentTarget && props.onClose()}
    >
      <div className="panel">
        <p id="leave-confirmation-description">{translate(props.locale, props.solo ? 'leaveGameConfirmation' : 'leaveConfirmation')}</p>
        <button onClick={props.onConfirm}>{translate(props.locale, props.solo ? 'confirmLeaveGame' : 'confirmLeave')}</button>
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
}: {
  locale: Locale;
  onLocaleChange: (locale: Locale) => void;
  onClose: () => void;
  onTutorial?: () => void;
  // 打开时滚到这一节（简要和完整规则里都有的节），例如设置里的快捷键入口给 'keyboard'
  section?: string;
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
              {translate(locale, 'closeRules')}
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
                <RuleSectionBody section={section} />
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

function RuleSectionBody({ section }: { section: RuleSection }) {
  return (
    <>
      <p>{section.body}</p>
      {section.items && (
        <ul>
          {section.items.map((item) => <li key={item}>{item}</li>)}
        </ul>
      )}
    </>
  );
}

// 教程开场的剧情铺垫：「开始」才进教程；「返回」、Esc、点遮罩都退回原处
export function TutorialIntro({ locale, onStart, onClose }: { locale: Locale; onStart: () => void; onClose: () => void }) {
  const startButtonRef = useRef<HTMLButtonElement>(null);
  const dialogRef = useRef<HTMLDialogElement>(null);
  useModalDialog(onClose, dialogRef, startButtonRef);

  return (
    <dialog
      ref={dialogRef}
      className="overlay"
      aria-labelledby="tutorial-intro-title"
      onClick={(event) => event.target === event.currentTarget && onClose()}
    >
      <div className="panel tutorial-dialog">
        <h2 id="tutorial-intro-title">{translate(locale, 'tutorialIntroTitle')}</h2>
        <div className="tutorial-story">
          {translate(locale, 'tutorialIntro').split('\n').map((paragraph) => <p key={paragraph}>{paragraph}</p>)}
        </div>
        <div className="tutorial-dialog-actions">
          <button className="ghost" onClick={onClose}>{translate(locale, 'back')}</button>
          <button ref={startButtonRef} className="primary" onClick={onStart}>{translate(locale, 'beginTutorial')}</button>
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
    body = <RuleSectionBody section={section} />;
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
