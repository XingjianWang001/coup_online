import { useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type TransitionEvent as ReactTransitionEvent } from 'react';
import { CALLOUTS, PHRASES, REACTION_MIN_INTERVAL_MS, type ActionType, type Callout, type PublicState, type Reaction } from '@coup/shared';
import { actionName, ACTIONS, roleName, ROLES } from './rules.ts';
import { describeReaction, segmentsText } from './narration.ts';
import { useSmoothHeight } from './motion.ts';
import { translate, type Locale, type MessageKey } from './localization.ts';

// 比服务器的限流多留 0.5 秒给网络抖动，正常冷却后的表态不会被服务器误丢
const REACTION_COOLDOWN_MS = REACTION_MIN_INTERVAL_MS + 500;

const TABS = ['phrase', 'announcement', 'verbalClaim', 'callout'] as const;

// 表态面板：记录上方，收起时只有一行。四类表态在同一块按钮区里切换；点名和需要目标的行动预告沿用控制区「选目标」的做法。
// 发出后收起并冷却 REACTION_COOLDOWN_MS；自己的铭牌等服务器转发回来才亮，与别人看到的一致
export function ReactionTray(props: {
  state: PublicState;
  me: string | undefined;
  locale: Locale;
  // 断线暂停：整块压暗并 inert，不发表态
  suspended: boolean;
  onReact: (reaction: Reaction) => void;
}) {
  type Tab = Reaction['kind'];
  const TAB_LABELS: Record<Tab, MessageKey> = {
    phrase: 'reactionTabPhrase', announcement: 'reactionTabAnnouncement', verbalClaim: 'reactionTabVerbalClaim', callout: 'reactionTabCallout',
  };
  const { state, locale } = props;
  const ended = state.phase === 'gameOver';
  // 牌局结束或自己已出局：不再参与牌局，只剩短语
  const phrasesOnly = ended || !state.players.find((p) => p.id === props.me)?.alive;
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<Tab>('phrase');
  const [pickingTargetFor, setPickingTargetFor] = useState<{ kind: 'announcement'; action: ActionType } | { kind: 'callout'; callout: Callout } | null>(null);
  const [coolingDown, setCoolingDown] = useState(false);
  const toggleRef = useRef<HTMLButtonElement>(null);
  const trayRef = useRef<HTMLDivElement>(null);
  const gridRef = useRef<HTMLDivElement>(null);
  const activeTab: Tab = phrasesOnly ? 'phrase' : tab;
  // 选目标途中牌局结束或自己被淘汰：标签退回短语，选目标随之作废
  const targeting = phrasesOnly ? null : pickingTargetFor;
  const targets = state.players.filter((p) => p.alive && p.id !== props.me);
  useSmoothHeight(gridRef, [activeTab, targeting, phrasesOnly, open, locale], { enabled: open, fade: true });

  useEffect(() => {
    if (!coolingDown) return;
    const timeout = setTimeout(() => setCoolingDown(false), REACTION_COOLDOWN_MS);
    return () => clearTimeout(timeout);
  }, [coolingDown]);

  // 收起只改 open；选目标的状态等收起动画结束再复位，免得面板边收边换内容
  const close = () => {
    setOpen(false);
    toggleRef.current?.focus();
  };
  const send = (reaction: Reaction) => {
    props.onReact(reaction);
    setCoolingDown(true);
    close();
  };
  // 标签页的方向键：←/→ 循环、Home/End 到两端，选中随焦点走（WAI-ARIA 标签页模式）；只剩短语时其余标签禁用、不参与
  const selectTab = (next: Tab) => {
    setTab(next);
    setPickingTargetFor(null);
  };
  const onTabKeyDown = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    const enabled: readonly Tab[] = phrasesOnly ? ['phrase'] : TABS;
    const i = enabled.indexOf(activeTab);
    const next = ({
      ArrowRight: enabled[(i + 1) % enabled.length],
      ArrowLeft: enabled[(i - 1 + enabled.length) % enabled.length],
      Home: enabled[0],
      End: enabled[enabled.length - 1],
    } as Record<string, Tab | undefined>)[e.key];
    if (!next) return;
    e.preventDefault();
    selectTab(next);
    e.currentTarget.querySelector<HTMLElement>(`#reaction-tab-${next}`)?.focus();
  };
  const onCollapseEnd = (e: ReactTransitionEvent) => {
    if (e.target !== e.currentTarget || e.propertyName !== 'grid-template-rows') return;
    // 展开完成后滚进视口；手机上 scroll-margin 让出底部吸附的操作栏
    if (open) trayRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    else setPickingTargetFor(null);
  };

  const buttons = () => {
    if (targeting) {
      return (
        <>
          <p id="reaction-target-heading">
            {targeting.kind === 'announcement' ? translate(locale, 'reactionPickTarget', { action: actionName(locale, targeting.action) }) : translate(locale, 'reactionPickPlayer')}
          </p>
          {targets.map((t, i) => (
            <button key={t.id} autoFocus={i === 0} disabled={coolingDown} onClick={() => send({ ...targeting, targetId: t.id })}>
              <span className="reaction-name">{t.name}</span>
            </button>
          ))}
          <button className="ghost" onClick={() => setPickingTargetFor(null)}>{translate(locale, 'cancel')}</button>
        </>
      );
    }
    if (activeTab === 'phrase') {
      return PHRASES.map((phrase) => (
        <button key={phrase} disabled={coolingDown} onClick={() => send({ kind: 'phrase', phrase })}>
          {segmentsText(describeReaction(locale, { kind: 'phrase', phrase }, () => ''))}
        </button>
      ));
    }
    if (activeTab === 'callout') {
      return CALLOUTS.map((callout) => (
        <button key={callout} disabled={coolingDown} onClick={() => setPickingTargetFor({ kind: 'callout', callout })}>
          {segmentsText(describeReaction(locale, { kind: 'callout', callout, targetId: '' }, () => '…'))}
        </button>
      ));
    }
    if (activeTab === 'announcement') {
      return ACTIONS.map((a) => (
        <button
          key={a.type}
          disabled={coolingDown}
          onClick={() => (a.needsTarget ? setPickingTargetFor({ kind: 'announcement', action: a.type }) : send({ kind: 'announcement', action: a.type }))}
        >
          {actionName(locale, a.type)}
        </button>
      ));
    }
    return [true, false].map((has) => {
      const label = translate(locale, has ? 'reactionHasLabel' : 'reactionHasNotLabel');
      return (
        <div key={String(has)} className="reaction-verbal-row" role="group" aria-label={label}>
          <span className="reaction-verbal-label" aria-hidden="true">{label}</span>
          {ROLES.map((role) => (
            <button key={role} disabled={coolingDown} onClick={() => send({ kind: 'verbalClaim', has, role })}>
              {roleName(locale, role)}
            </button>
          ))}
        </div>
      );
    });
  };

  return (
    <section className={`reaction${open ? ' open' : ''}`} data-suspended={props.suspended || undefined} {...{ inert: props.suspended ? '' : undefined }} onKeyDown={(e) => { if (e.key === 'Escape' && open) { e.preventDefault(); close(); } }}>
      <button
        ref={toggleRef}
        className="reaction-toggle"
        aria-expanded={open}
        aria-controls="reaction-tray"
        onClick={() => (open ? close() : setOpen(true))}
      >
        <span className={`log-chevron${open ? ' open' : ''}`} aria-hidden="true">▸</span>
        {translate(locale, 'reactionToggle')}
      </button>
      {/* 常驻挂载，高度在 0fr ↔ 1fr 之间过渡（同 .notice-region）；收起时 inert，读屏和 Tab 跳过 */}
      <div className={`collapse reaction-collapse${open ? ' open' : ''}`} onTransitionEnd={onCollapseEnd} {...{ inert: open ? undefined : '' }}>
        <div className="reaction-collapse-inner">
          <div id="reaction-tray" ref={trayRef} className="reaction-tray">
            <div className="reaction-tabs" role="tablist" aria-label={translate(locale, 'reactionToggle')} onKeyDown={onTabKeyDown}>
              {TABS.map((t) => (
                <button
                  key={t}
                  type="button"
                  id={`reaction-tab-${t}`}
                  role="tab"
                  aria-selected={activeTab === t}
                  tabIndex={activeTab === t ? 0 : -1}
                  disabled={phrasesOnly && t !== 'phrase'}
                  onClick={() => selectTab(t)}
                >
                  {translate(locale, TAB_LABELS[t])}
                </button>
              ))}
            </div>
            <div
              ref={gridRef}
              className={`reaction-grid reaction-grid--${activeTab}`}
              role="tabpanel"
              aria-labelledby={targeting ? 'reaction-target-heading' : `reaction-tab-${activeTab}`}
            >
              {phrasesOnly && <p className="reaction-hint">{translate(locale, ended ? 'reactionGameOverHint' : 'reactionEliminatedHint')}</p>}
              {buttons()}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
