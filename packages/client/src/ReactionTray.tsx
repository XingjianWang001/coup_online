import { useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from 'react';
import { CALLOUTS, PHRASES, REACTION_MIN_INTERVAL_MS, type ActionType, type Callout, type PublicState, type Reaction } from '@coup/shared';
import { actionName, ACTIONS, roleName, ROLES } from './rules.ts';
import { describeReaction, segmentsText } from './narration.ts';
import { useModalDialog } from './dialog.ts';
import { PlayerName } from './PlayerName.tsx';
import { translate, type Locale, type MessageKey } from './localization.ts';

// 比服务器的限流多留 0.5 秒给网络抖动，正常冷却后的表态不会被服务器误丢
const REACTION_COOLDOWN_MS = REACTION_MIN_INTERVAL_MS + 500;

const TABS = ['phrase', 'announcement', 'verbalClaim', 'callout'] as const;

// 发出后收起并冷却 REACTION_COOLDOWN_MS；自己的铭牌等服务器转发回来才亮，与别人看到的一致
export function ReactionTray(props: {
  state: PublicState;
  me: string | undefined;
  locale: Locale;
  open: boolean;
  onClose: () => void;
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
  const { open, onClose } = props;
  const [tab, setTab] = useState<Tab>('phrase');
  const [pickingTargetFor, setPickingTargetFor] = useState<{ kind: 'announcement'; action: ActionType } | { kind: 'callout'; callout: Callout } | null>(null);
  const [coolingDown, setCoolingDown] = useState(false);
  const activeTab: Tab = phrasesOnly ? 'phrase' : tab;
  // 选目标途中牌局结束或自己被淘汰：标签退回短语，选目标随之作废
  const targeting = phrasesOnly ? null : pickingTargetFor;
  const targets = state.players.filter((p) => p.alive && p.id !== props.me);

  useEffect(() => {
    if (!coolingDown) return;
    const timeout = setTimeout(() => setCoolingDown(false), REACTION_COOLDOWN_MS);
    return () => clearTimeout(timeout);
  }, [coolingDown]);

  const send = (reaction: Reaction) => {
    props.onReact(reaction);
    setCoolingDown(true);
    onClose();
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
  if (!open) {
    if (pickingTargetFor) setPickingTargetFor(null);
    return null;
  }

  const buttons = () => {
    if (targeting) {
      return (
        <>
          <p id="reaction-target-heading">
            {targeting.kind === 'announcement' ? translate(locale, 'reactionPickTarget', { action: actionName(locale, targeting.action) }) : translate(locale, 'reactionPickPlayer')}
          </p>
          {targets.map((t, i) => (
            <button key={t.id} autoFocus={i === 0} disabled={coolingDown} onClick={() => send({ ...targeting, targetId: t.id })}>
              <span className="reaction-name"><PlayerName name={t.name} /></span>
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
    <ReactionSheet locale={locale} onClose={onClose}>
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
        className={`reaction-grid reaction-grid--${activeTab}`}
        role="tabpanel"
        aria-labelledby={targeting ? 'reaction-target-heading' : `reaction-tab-${activeTab}`}
      >
        {phrasesOnly && <p className="reaction-hint">{translate(locale, ended ? 'reactionGameOverHint' : 'reactionEliminatedHint')}</p>}
        {buttons()}
      </div>
    </ReactionSheet>
  );
}

function ReactionSheet({ locale, onClose, children }: { locale: Locale; onClose: () => void; children: ReactNode }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const close = useRef<HTMLButtonElement>(null);
  useModalDialog(onClose, dialog, close);
  return (
    <dialog ref={dialog} className="reaction-tray" aria-labelledby="reaction-title" onClick={event => {
      if (event.target !== event.currentTarget) return;
      const rect = event.currentTarget.getBoundingClientRect();
      if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) onClose();
    }}>
      <div className="reaction-title">
        <strong id="reaction-title">{translate(locale, 'reactionToggle')}</strong>
        <button className="ghost icon-button" aria-label={translate(locale, 'close')} ref={close} onClick={onClose}>×</button>
      </div>
      {children}
    </dialog>
  );
}
