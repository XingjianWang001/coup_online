import { useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode, type RefObject } from 'react';
import { COUP_SEAL_MS, type Card, type PublicState } from '@coup/shared';
import { roleName } from './rules.ts';
import { nameOf } from './narration.ts';
import { useModalDialog } from './dialog.ts';
import { animate, EASE_IN, EASE_OUT, motionOff, REVEAL_STEPS_MS, SEAL_STEPS_MS } from './motion.ts';
import type { LossCause, ShowdownView } from './session.ts';
import { translate, translateParts, type Locale } from './localization.ts';
import { DecisionTimer, type Clock } from './clock.tsx';
import { BigCard, RoleIcon, RoseIcon } from './icons.tsx';
import { dust, petals, shards, stab, STAB_EXIT_MS, STAB_MS } from './fx.ts';
import { inertWhen, LessonBlock, useLessonFocus, type Lesson } from './RoomView.tsx';

// ---------- 对质舞台与私下选牌（动效：聚光、静止的牌带发热边框、快速翻牌、盖章；原型分支未归档） ----------
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

// 翻牌器从 180°（牌背朝外）转到 0°（牌面朝外）
const flipTo = (deg: number): Keyframe => ({ transform: `perspective(1000px) rotateY(${deg}deg)` });

const FOCUS_SEND_MS = 100;

// 揭晓开始后按住舞台（或按住空格）就这么多倍速播，松手回到原速。服务器的计时不变，只是自己这边早点看完
const FAST_FORWARD = 3;
const REVEAL_ANIMATION = 'showdown-reveal';

// 放大展示的一张牌：down 是翻开前朝外的一面，up 是翻开后的牌面；incoming 是质疑失败后换来的新牌
function StageCard(props: {
  down: ReactNode;
  up: ReactNode;
  incoming?: ReactNode;
  // 盖在牌上的印（被政变时的火漆和纹章玫瑰）：平时看不见，确认时由 LossStage 播放
  seal?: ReactNode;
  focus: boolean;
  picked: boolean;
  interactive: boolean;
  label?: string;
  onFocus?: (on: boolean) => void;
  onPick?: () => void;
  slotRef: (el: HTMLElement | null) => void;
}) {
  const body = (
    <>
      <span className="stage-ring" />
      <span className="stage-card">
        <span className="stage-heat" />
        <span className="stage-flipper">
          <span className="stage-down">{props.down}</span>
          <span className="stage-up">{props.up}</span>
        </span>
      </span>
      {props.seal && <span className="stage-seal" aria-hidden="true">{props.seal}</span>}
      {props.incoming && <span className="stage-incoming">{props.incoming}</span>}
    </>
  );
  const data = { 'data-focus': props.focus || undefined, 'data-picked': props.picked || undefined };
  // 标签在整场里不能变，否则揭晓动画会落在被卸载的旧节点上：交互与否只看 aria-disabled
  if (props.label === undefined) {
    return <div ref={props.slotRef} className="stage-slot" {...data}>{body}</div>;
  }
  return (
    <button
      ref={props.slotRef as (el: HTMLButtonElement | null) => void}
      type="button"
      className="stage-slot"
      {...data}
      aria-pressed={props.picked}
      aria-disabled={!props.interactive}
      aria-label={props.label}
      onMouseEnter={() => props.interactive && props.onFocus?.(true)}
      onMouseLeave={() => props.interactive && props.onFocus?.(false)}
      onFocus={() => props.interactive && props.onFocus?.(true)}
      onBlur={() => props.interactive && props.onFocus?.(false)}
      onClick={() => props.interactive && props.onPick?.()}
    >
      {body}
    </button>
  );
}

const StageBack = () => <span className="card-back stage-back" aria-hidden="true" />;

// 对质：全场可见。被质疑者在放大的暗牌中选一张翻开，其他人看到牌背、同步的悬停和翻牌。
// 揭晓后舞台留到动画播完再调用 onDone（会话的 showdown 由此清空）。
export function ShowdownStage(props: {
  playEffect: (name: 'deal' | 'flip', playerId: string) => void;
  view: ShowdownView;
  state: PublicState;
  me: string | undefined;
  locale: Locale;
  clock: Clock | null;
  onFocus: (slot: number | null) => void;
  onReveal: (cardId: string) => void;
  onDone: () => void;
  lesson?: Lesson | null;
  suspended: boolean;
}) {
  const { view, state, locale, lesson } = props;
  const mine = view.claimantId === props.me;
  const hand = mine ? view.hand ?? [] : [];
  const [hover, setHover] = useState<number | null>(null);
  const [picked, setPicked] = usePickedSlot(hand, lesson, 'revealShowdownCard');
  const [asking, setAsking] = useState(false);
  const [sent, setSent] = useState(false);
  const root = useRef<HTMLDialogElement>(null);
  const slots = useRef<(HTMLElement | null)[]>([]);
  const backRef = useRef<HTMLButtonElement>(null);
  const firstFocus = useRef<HTMLElement | null>(null);
  const onDone = useRef(props.onDone);
  onDone.current = props.onDone;
  useModalDialog(() => {}, root, firstFocus as RefObject<HTMLElement>);
  useLessonFocus(root, lesson);

  const choosing = !view.reveal && !sent;
  // 被质疑者对准的牌：悬停优先，其次点选；旁观者看服务器转发的。揭晓时被翻开的那张保持抬起，牌不再动
  const focus = view.reveal ? (mine ? null : view.reveal.slot) : mine ? (sent ? null : hover ?? picked) : view.focus;
  // 悬停同步每 FOCUS_SEND_MS 最多发一次，尾随补发最后的位置（服务器丢弃更密的消息，丢掉末次会让旁观者看到错的牌抬着）
  const sentFocus = useRef<{ slot: number | null; at: number; timer?: ReturnType<typeof setTimeout> }>({ slot: null, at: 0 });
  useEffect(() => {
    if (!mine || !choosing) return;
    const relay = sentFocus.current;
    clearTimeout(relay.timer);
    const flush = () => {
      if (relay.slot === focus) return;
      relay.slot = focus;
      relay.at = Date.now();
      props.onFocus(focus);
    };
    const wait = FOCUS_SEND_MS - (Date.now() - relay.at);
    if (wait <= 0) flush();
    else relay.timer = setTimeout(flush, wait);
    return () => clearTimeout(relay.timer);
  }, [mine, choosing, focus]);

  useEffect(() => {
    if (asking) backRef.current?.focus();
  }, [asking]);
  // 超时由服务器默认选择后，二次确认随之作废
  useEffect(() => {
    if (view.reveal) setAsking(false);
  }, [view.reveal]);

  // 快进：动画都经 play() 建，按当时的倍速播；换倍速时把舞台里正在播的一起改掉。等待也是一段空动画，跟着变快
  const rate = useRef(1);
  const fastForward = (on: boolean) => {
    if (!played.current || rate.current === (on ? FAST_FORWARD : 1)) return;
    rate.current = on ? FAST_FORWARD : 1;
    for (const animation of root.current?.getAnimations({ subtree: true }) ?? []) {
      if (animation.id === REVEAL_ANIMATION && animation.playState === 'running') animation.updatePlaybackRate(rate.current);
    }
  };

  // 揭晓：暗场 → 牌静止、牌框升温 → 快翻 → 盖印 → 换牌或落回座位
  const played = useRef(false);
  useEffect(() => {
    const reveal = view.reveal;
    if (!reveal || played.current || !root.current) return;
    played.current = true;
    let alive = true;
    const el = root.current;
    const slot = slots.current[reveal.slot];
    if (!slot) {
      onDone.current();
      return;
    }
    const $ = (sel: string, from: Element = el) => from.querySelector<HTMLElement>(sel)!;
    const animate = (target: Element, frames: Keyframe[], options: KeyframeAnimationOptions) => {
      const run = target.animate(frames, { id: REVEAL_ANIMATION, fill: 'forwards', ...options });
      run.playbackRate = rate.current;
      return run.finished;
    };
    const sleep = (ms: number) => animate(el, [], { duration: ms });
    const card = $('.stage-card', slot);
    const heat = $('.stage-heat', slot);
    const others = slots.current.filter((s, i) => s && i !== reveal.slot) as HTMLElement[];
    const reduced = motionOff();
    // 焦点从牌上移回舞台本身，免得已不可选的牌还留着焦点外圈
    el.focus();
    // 切到别的窗口后松开空格，舞台收不到 keyup。
    const resetRate = () => fastForward(false);
    window.addEventListener('blur', resetRate);
    document.addEventListener('visibilitychange', resetRate);

    (async () => {
      const r = slot.getBoundingClientRect();
      const spot = $('.stage-spot');
      spot.style.setProperty('--sx', `${r.left + r.width / 2}px`);
      spot.style.setProperty('--sy', `${r.top + r.height / 2}px`);
      for (const other of others) animate(other, [{ opacity: 0.15 }], { duration: 450 });
      animate($('.stage-title'), [{ opacity: 0.5 }], { duration: 450 });
      animate(spot, [{ opacity: 1 }], { duration: 600, easing: 'ease-out' });
      animate(heat, [{ opacity: 0 }, { opacity: 1 }], { duration: REVEAL_STEPS_MS.suspense, easing: 'cubic-bezier(0.6, 0, 0.9, 0.5)' });
      await sleep(REVEAL_STEPS_MS.suspense);
      if (!alive) return;
      const flipper = $('.stage-flipper', slot);
      props.playEffect('flip', view.claimantId);
      // 属实：牌面露出的那一刻（同下面光带起扫），角色色从牌后由内向外漫开，700ms 到顶，保持到换牌结束，只随整个舞台淡出。
      // 关闭档仍用翻完后漫开、回落到一半的旧样子
      const glow = reveal.truth && !reduced;
      if (glow) {
        animate($('.stage-flood', slot.parentElement!), [
          { opacity: 0, transform: 'scale(0.35)' },
          { opacity: 0.95, transform: 'scale(1)' },
        ], { delay: REVEAL_STEPS_MS.flip * 0.275, duration: 700, easing: 'cubic-bezier(0.3, 0.1, 0.3, 1)' });
      }
      if (reduced) flipper.animate([flipTo(0)], { duration: 0, fill: 'forwards' });
      else {
        // 牌面的光带（style.css 的 .big-card::after）：这条缓动走到 27.5% 时牌面刚转过来，从那时扫起，落定后 250ms 走完
        animate($('.stage-up .big-card', slot), [{ backgroundPosition: '0 0, 0 0' }], {
          pseudoElement: '::after',
          delay: REVEAL_STEPS_MS.flip * 0.275,
          duration: REVEAL_STEPS_MS.flip * 0.725 + 250,
          easing: 'ease-out',
        });
        // 线条的立体光（style.css 的 .big-card-lit）：同发牌翻面，从翻起就亮着，240ms 后用 400ms 淡回；不留终值，之后悬停照样能点亮
        for (const lit of flipper.querySelectorAll('.big-card-lit')) {
          animate(lit, [{ opacity: 1 }, { opacity: 1, offset: 0.375 }, { opacity: 0 }], { duration: 640, fill: 'none' });
        }
        flipper.classList.add('flipping');
        await animate(flipper, [flipTo(0)], { duration: REVEAL_STEPS_MS.flip, easing: 'cubic-bezier(0.3, 0, 0.1, 1)' });
        flipper.classList.remove('flipping');
      }
      animate(heat, [{ opacity: 0 }], glow ? { duration: 950, easing: 'ease-in-out' } : { duration: 500 });
      if (reveal.truth) {
        // 属实：角色色从牌后漫开（完整和精简档在翻牌时已经起了）
        if (!glow) animate($('.stage-flood', slot.parentElement!), [{ opacity: 0.95, transform: 'scale(0.3)' }, { opacity: 0.45, transform: 'scale(1)' }], {
          duration: 1100,
          easing: 'cubic-bezier(0.16, 1, 0.3, 1)',
        });
      } else {
        animate($('.stage-up', slot), [{ filter: 'saturate(0.25) brightness(0.65)' }], { duration: 800, easing: 'ease-out' });
        if (!reduced) animate(card, [{ transform: 'translateY(14px)' }], { duration: 700, easing: 'cubic-bezier(0.16, 1, 0.3, 1)' });
      }
      const verdict = $('.stage-verdict');
      animate(verdict, [{ opacity: 0 }, { opacity: 1 }], { duration: 200 });
      // 判定落下的那一刻，被揭穿的牌迸出暗红碎屑（属实只靠角色色光晕）
      if (!reveal.truth) shards(card);
      if (!reduced) {
        animate($('.stage-stamp'), [{ transform: 'scale(1.3)' }, { transform: 'scale(1)' }], { duration: 260, easing: 'cubic-bezier(0.2, 0.9, 0.3, 1)' });
      }
      await sleep(REVEAL_STEPS_MS.verdict);
      if (!alive) return;

      if (reveal.truth) {
        // 证明牌洗回牌堆，新牌从牌堆发回：旁观者看到牌背，本人看到牌面
        const incoming = $('.stage-incoming', slot);
        if (reduced) await animate(card, [{ opacity: 0 }], { duration: 250 });
        else await animate(card, [{ transform: 'translateY(-80vh) rotate(14deg)' }], { duration: REVEAL_STEPS_MS.toss, easing: EASE_IN });
        if (!alive) return;
        props.playEffect('deal', view.claimantId);
        if (reduced) {
          await animate(incoming, [{ opacity: 0 }, { opacity: 1 }], { duration: 250 });
        } else {
          await animate(incoming, [
            { opacity: 1, transform: 'translateY(-80vh) rotate(-16deg)', easing: 'cubic-bezier(0.16, 1, 0.3, 1)' },
            { opacity: 1, transform: 'translateY(24px) rotate(-5deg)', offset: 0.65, easing: 'cubic-bezier(0.45, 0, 0.55, 1)' },
            { opacity: 1, transform: 'none' },
          ], { duration: REVEAL_STEPS_MS.deal });
        }
        await sleep(REVEAL_STEPS_MS.settle);
        if (!alive) return;
        await animate(el, [{ opacity: 0 }], { duration: REVEAL_STEPS_MS.fade });
      } else {
        // 翻开的牌缩回被质疑者座位，成为明牌
        for (const fading of [$('.stage-backdrop'), spot, $('.stage-title'), verdict, ...others]) {
          animate(fading, [{ opacity: 0 }], { duration: 450, easing: 'ease-out' });
        }
        const target = document.querySelector(`[data-seat="${view.claimantId}"] .cards-row > :last-child`)?.getBoundingClientRect();
        const cur = card.getBoundingClientRect();
        if (target && !reduced) {
          const dx = target.left + target.width / 2 - (cur.left + cur.width / 2);
          const dy = target.top + target.height / 2 - (cur.top + cur.height / 2);
          await animate(card, [{ transform: `translate(${dx}px, ${dy}px) scale(${target.width / cur.width})`, opacity: 0.4 }], {
            duration: REVEAL_STEPS_MS.shrink,
            easing: 'cubic-bezier(0.65, 0, 0.35, 1)',
          });
          // 落到座位上扬起几粒浮尘：挂在座位那张牌上，不挂舞台（舞台马上就关，粒子会跟着没了）
          const landed = document.querySelector(`[data-seat="${CSS.escape(view.claimantId)}"] .cards-row > :last-child`);
          if (landed) dust(landed);
        } else {
          await animate(card, [{ opacity: 0 }], { duration: 300 });
        }
      }
      if (alive) onDone.current();
    })();
    return () => {
      alive = false;
      window.removeEventListener('blur', resetRate);
      document.removeEventListener('visibilitychange', resetRate);
    };
  }, [view.reveal]);

  function confirm() {
    if (picked === null) return;
    if (hand.some((c) => c.role === view.role) && hand[picked].role !== view.role) setAsking(true);
    else reveal();
  }
  function reveal() {
    setAsking(false);
    setSent(true);
    props.onReveal(hand[picked!].id);
  }

  const truth = view.reveal?.truth ?? false;
  const roleLabel = roleName(locale, view.role);
  const challenger = nameOf(state, view.challengerId);
  const claimant = nameOf(state, view.claimantId);
  const titleKey = mine ? 'showdownTitleYou' : view.challengerId === props.me ? 'showdownTitleByYou' : 'showdownTitle';
  const title = translate(locale, titleKey, { challenger, claimant });
  // 昵称是玩家自己起的，子集化的衬线不可能覆盖：标题其余是衬线，昵称回到无衬线
  const titleParts = translateParts<ReactNode>(locale, titleKey, {
    challenger: <span key="challenger" className="stage-name">{challenger}</span>,
    claimant: <span key="claimant" className="stage-name">{claimant}</span>,
  });

  return (
    <dialog
      ref={root}
      className="overlay stage-overlay"
      aria-label={`${title} ${roleLabel}`}
      tabIndex={-1}
      data-revealing={sent || !!view.reveal || undefined}
      {...inertWhen(props.suspended)}
      onPointerDown={(event) => {
        if (!played.current) return;
        event.currentTarget.setPointerCapture(event.pointerId);
        fastForward(true);
      }}
      onLostPointerCapture={() => fastForward(false)}
      onPointerUp={() => fastForward(false)}
      onPointerCancel={() => fastForward(false)}
      onContextMenu={(event) => played.current && event.preventDefault()}
      onKeyDown={(event) => {
        if (event.key !== ' ' || !played.current) return;
        event.preventDefault();
        if (!event.repeat) fastForward(true);
      }}
      onKeyUp={(event) => event.key === ' ' && fastForward(false)}
    >
      <div className="stage-backdrop" />
      <div className="stage-spot" />
      <div className="stage">
        <h2 className="stage-title">
          <span>{titleParts}</span>
          <span className={`stage-claim role--${view.role}`}><RoleIcon role={view.role} />{roleLabel}</span>
        </h2>
        <div className="stage-cards">
          {Array.from({ length: view.slots }, (_, i) => {
            const own = hand[i];
            const upRole = own?.role ?? (view.reveal?.slot === i ? view.reveal.role : null);
            const swapped = view.reveal?.truth && view.reveal.slot === i;
            return (
              <div key={i} className="stage-cell" style={upRole ? ({ '--role': `var(--${upRole})` } as CSSProperties) : undefined}>
                <span className="stage-flood" />
                <StageCard
                  slotRef={(el) => {
                    slots.current[i] = el;
                    if (i === 0 && mine) firstFocus.current = el;
                  }}
                  down={own ? <BigCard role={own.role} locale={locale} /> : <StageBack />}
                  up={upRole ? <BigCard role={upRole} locale={locale} /> : <StageBack />}
                  incoming={swapped ? (mine && view.newCard ? <BigCard role={view.newCard.role} locale={locale} /> : <StageBack />) : undefined}
                  focus={focus === i}
                  picked={!view.reveal ? picked === i : mine && view.reveal.slot === i}
                  interactive={choosing && !lesson}
                  label={own && roleName(locale, own.role)}
                  onFocus={(on) => setHover((h) => (on ? i : h === i ? null : h))}
                  onPick={() => setPicked(i)}
                />
              </div>
            );
          })}
        </div>
        <div className="stage-foot">
          {view.reveal ? (
            <div className="stage-verdict" data-truth={truth || undefined}>
              <span className="stage-stamp">{translate(locale, truth ? 'challengeFailed' : 'challengeSucceeded')}</span>
            </div>
          ) : (
            <div className="stage-status">
              {/* 旁观者必须看到在等谁，否则会以为要自己操作 */}
              {lesson ? <LessonBlock lesson={lesson} locale={locale} /> : !mine && <p>{translate(locale, 'waitingForShowdown', { name: claimant })}</p>}
              <div className="stage-actions">
                {!asking && <DecisionTimer clock={props.clock} locale={locale} />}
                {mine && (
                  <button className="primary" disabled={picked === null || sent} onClick={confirm}>
                    {/* 翻开的不是被声称的角色，那张就丢了 */}
                    {translate(locale, picked !== null && hand[picked]?.role !== view.role ? 'discardThis' : 'revealThis')}
                  </button>
                )}
              </div>
            </div>
          )}
          {asking && (
            <div className="stage-ask" role="alertdialog" aria-labelledby="stage-ask-text">
              <p id="stage-ask-text">{translate(locale, 'showdownRevealOther', { role: roleLabel })}</p>
              <div className="stage-actions">
                <DecisionTimer clock={props.clock} locale={locale} />
                {/* 返回才是推荐的那一个：弃掉另一张等于故意输掉这场本来能赢的质疑 */}
                <button ref={backRef} className="primary" onClick={() => setAsking(false)}>{translate(locale, 'back')}</button>
                <button className="ghost" onClick={reveal}>{translate(locale, 'discardAnyway')}</button>
              </div>
            </div>
          )}
        </div>
      </div>
    </dialog>
  );
}

// 失去影响力（政变、暗杀、质疑失败的质疑者）：只有本人看到的放大选牌；翻开的牌褪色下沉后才发出意图
// coup：被政变。确认后先在牌中心附近随机一处滴下一滴金色火漆，再盖上纹章玫瑰；印落下的那一刻溅出几点金屑，
// 整个选牌界面震一下，牌原地褪色（不下沉，印留在落下的地方）；停一会儿再发出意图。各段时长见 SEAL_STEPS_MS
const SEAL_SPARKS = 9;
// 刺杀落刀前，选牌界面的标题和按钮先淡出的时长（算在落刀的总长里：120 + 1790 = 1910）
const STAB_LEAD_MS = 120;
// 这次弃牌要不要落刀（选牌舞台和 App 共用这一处）：刺杀造成的弃牌，档位不是关闭
export const stabsOnLoss = (cause: LossCause | null | undefined) => cause?.kind === 'assassinate' && !motionOff();

// cause、byName：标题说为什么要失去（谁政变、谁暗杀了你，或你的质疑失败了），认不出时退回泛泛的一句。
// 被刺杀（cause 是暗杀、档位不是关闭）：确认后弃牌意图立刻发出，界面留着播完落刀，再调 onSettled 收起；其余情况发出意图后马上调。
// interrupt：落刀播着时又要你回应新决定，立刻收掉让路
export function LossStage(props: { hand: Card[]; locale: Locale; clock: Clock | null; onLose: (cardId: string) => void; onSettled?: () => void; interrupt?: boolean; lesson?: Lesson | null; suspended: boolean; coup?: boolean; cause?: LossCause | null; byName?: string }) {
  const { locale, lesson } = props;
  // 意图发出后手牌会少掉那一张，落刀播着时牌定格在发出那一刻
  const [kept, setKept] = useState<Card[] | null>(null);
  const hand = kept ?? props.hand;
  // 被政变时倒计时不显示留给落印的那一段：归零前点了确认，落印播完时服务器还没超时
  const clock = useMemo(() => {
    const snapshot = props.clock?.snapshot;
    if (!props.coup || !props.clock || !snapshot) return props.clock;
    const early = (ms: number | null) => (ms === null ? null : ms - COUP_SEAL_MS);
    return { ...props.clock, snapshot: { ...snapshot, remainingMs: early(snapshot.remainingMs), deadlineAt: early(snapshot.deadlineAt) } };
  }, [props.clock, props.coup]);
  const [picked, setPicked] = usePickedSlot(hand, lesson, 'resolveLoss');
  const [sent, setSent] = useState(false);
  const root = useRef<HTMLDialogElement>(null);
  const firstFocus = useRef<HTMLElement | null>(null);
  const slots = useRef<(HTMLElement | null)[]>([]);
  useModalDialog(() => {}, root, firstFocus as RefObject<HTMLElement>);
  useLessonFocus(root, lesson);
  const stabbing = useRef<{ cancel: () => void; timers: ReturnType<typeof setTimeout>[] } | null>(null);
  const settle = () => {
    stabbing.current?.cancel();
    stabbing.current?.timers.forEach(clearTimeout);
    stabbing.current = null;
    props.onSettled?.();
  };
  useEffect(() => {
    if (props.interrupt && stabbing.current) settle();
  }, [props.interrupt]);
  // 卸载（换实例、离开房间）时动画和定时器一起收掉，免得旧实例的定时器替新实例调 onSettled
  useEffect(() => () => {
    stabbing.current?.cancel();
    stabbing.current?.timers.forEach(clearTimeout);
  }, []);

  async function lose() {
    if (picked === null || sent) return;
    setSent(true);
    const slot = slots.current[picked];
    // 刺杀：标题和按钮先在 STAB_LEAD_MS 里淡出（牌不动），刀落下时不穿过标题；然后匕首钉进这张牌，和牌一起退场时整个界面跟着淡出
    const card = stabsOnLoss(props.cause) ? slot?.querySelector<HTMLElement>('.stage-card') : null;
    if (card) {
      setKept(props.hand);
      props.onLose(hand[picked].id);
      const stage = root.current!.querySelector<HTMLElement>('.stage')!;
      stage.querySelectorAll('.stage-title, .stage-foot').forEach((el) => animate(el, [{ opacity: 0 }], { duration: STAB_LEAD_MS, easing: 'ease-out' }));
      const run = { cancel: () => {}, timers: [] as ReturnType<typeof setTimeout>[] };
      stabbing.current = run;
      run.timers.push(setTimeout(() => {
        run.cancel = stab(card)?.cancel ?? run.cancel;
        animate(stage, [{ opacity: 0 }], { delay: STAB_EXIT_MS, duration: STAB_MS - STAB_EXIT_MS, easing: 'ease-in' });
      }, STAB_LEAD_MS), setTimeout(settle, STAB_LEAD_MS + STAB_MS));
      return;
    }
    const seal = slot?.querySelector<HTMLElement>('.stage-seal');
    const part = (name: string) => seal!.querySelector(name)!;
    const spread = (max: number) => (Math.random() * 2 - 1) * max;
    if (seal) {
      // 每次落点和朝向都不一样：偏离牌心至多牌宽的 12%、牌高的 8%，转至多 15°
      seal.style.setProperty('--dx', `${spread(12)}%`);
      seal.style.setProperty('--dy', `${spread(8)}%`);
      seal.style.setProperty('--rot', `${spread(15)}deg`);
    }
    if (slot && !motionOff()) {
      const step = SEAL_STEPS_MS;
      const stampAt = step.drop + step.spread;
      const impactAt = stampAt + step.stamp;
      const fade = { filter: 'saturate(0.25) brightness(0.65)' };
      const width = slot.getBoundingClientRect().width;
      // 只等牌褪完色（SEAL_STEPS_MS 的最后一段动画）：金屑各自多飞一会儿才熄，等它们的话落印会比留给它的时长更长
      const [faded] = [
        animate(slot.querySelector('.stage-card')!, [seal ? fade : { transform: 'translateY(14px)', ...fade }], {
          delay: seal ? impactAt : 0, duration: step.fade, easing: EASE_OUT,
        }),
        ...(!seal ? [] : [
          // 漆滴：拉长着加速落下，碰到牌面就化开
          animate(part('.seal-drop'), [
            { opacity: 1, transform: 'translateY(-110px) scale(0.7, 1.4)', easing: EASE_IN },
            { opacity: 1, transform: 'translateY(0) scale(1)', offset: 0.85 },
            { opacity: 0, transform: 'translateY(0) scale(2.4)' },
          ], { duration: step.drop + 40 }),
          animate(part('.seal-wax'), [{ opacity: 1, transform: 'scale(0.15)' }, { opacity: 1, transform: 'scale(1)' }], {
            delay: step.drop, duration: 240, easing: EASE_OUT,
          }),
          // 印加速砸下；落到漆上时漆被挤开一圈，整个选牌界面（标题、牌、按钮）震几下
          animate(part('.seal-stamp'), [{ opacity: 0, transform: 'scale(1.7)' }, { opacity: 1, transform: 'scale(1)' }], {
            delay: stampAt, duration: step.stamp, easing: EASE_IN,
          }),
          animate(part('.seal-wax'), [{ transform: 'scale(1)' }, { transform: 'scale(1.1)', offset: 0.3 }, { transform: 'scale(1.05)' }], {
            delay: impactAt, duration: 300, easing: 'ease-out',
          }),
          // 印落下时，五片金色花瓣从印心沿单弧散开、减速飘落
          sleep(impactAt).then(() => petals(part('.seal-stamp'), 1.3)),
          // 金屑：从印的边缘朝四周溅出几点，先快后慢，飞到一半开始熄灭。大小、方向、远近各不相同
          ...Array.from({ length: SEAL_SPARKS }, (_, i) => {
            const spark = document.createElement('span');
            spark.className = 'seal-spark';
            spark.style.width = `${2.5 + Math.random() * 2.5}px`;
            seal.append(spark);
            const angle = ((i + spread(0.4)) / SEAL_SPARKS) * 2 * Math.PI;
            const at = (r: number) => `translate(${Math.cos(angle) * r * width}px, ${Math.sin(angle) * r * width}px)`;
            const reach = 0.42 + Math.random() * 0.26;
            return animate(spark, [
              { opacity: 1, transform: at(0.22) },
              { opacity: 1, transform: at(0.22 + (reach - 0.22) * 0.75), offset: 0.4 },
              { opacity: 0, transform: `${at(reach)} scale(0.4)` },
            ], { delay: impactAt, duration: 420 + Math.random() * 180 });
          }),
          animate(root.current!.querySelector('.stage')!, [
            { transform: 'translate(0, 0)' },
            { transform: 'translate(-7px, 5px)' },
            { transform: 'translate(6px, -3px)' },
            { transform: 'translate(-4px, 2px)' },
            { transform: 'translate(2px, -1px)' },
            { transform: 'translate(0, 0)' },
          ], { delay: impactAt, duration: 320 }),
        ]),
      ];
      await faded;
      if (!seal) dust(slot.querySelector('.stage-card')!);
    } else if (seal) {
      await Promise.all([part('.seal-wax'), part('.seal-stamp')].map((el) => animate(el, [{ opacity: 1 }], { duration: 250 })));
    }
    if (seal) await sleep(SEAL_STEPS_MS.hold);
    props.onLose(hand[picked].id);
    props.onSettled?.();
  }

  const { cause, byName = '' } = props;
  const byKey = cause?.kind === 'coup' ? 'lossTitleCoup' : 'lossTitleAssassinate';
  const title = !cause ? translate(locale, 'lossTitle') : cause.kind === 'challenge' ? translate(locale, 'challengeFailed') : translate(locale, byKey, { name: byName });
  // 昵称回到无衬线，同对质舞台的标题
  const titleParts = !cause || cause.kind === 'challenge' ? title : translateParts<ReactNode>(locale, byKey, { name: <span key="name" className="stage-name">{byName}</span> });
  const causeRole = cause?.kind === 'assassinate' ? 'assassin' : cause?.kind === 'challenge' ? cause.role : null;
  return (
    <dialog ref={root} className="overlay stage-overlay" aria-label={title} {...inertWhen(props.suspended)}>
      <div className="stage-backdrop" />
      <div className="stage">
        <h2 className="stage-title">
          {cause?.kind === 'coup' && <span className="stage-claim stage-claim--coup"><RoseIcon /></span>}
          {causeRole && <span className={`stage-claim role--${causeRole}`}><RoleIcon role={causeRole} /></span>}
          <span>{titleParts}</span>
        </h2>
        <div className="stage-cards">
          {hand.map((card, i) => (
            <div key={card.id} className="stage-cell">
              <StageCard
                slotRef={(el) => {
                  slots.current[i] = el;
                  if (i === 0) firstFocus.current = el;
                }}
                down={<BigCard role={card.role} locale={locale} />}
                up={<BigCard role={card.role} locale={locale} />}
                seal={props.coup ? <><span className="seal-drop" /><span className="seal-wax" /><span className="seal-stamp"><RoseIcon /></span></> : undefined}
                focus={false}
                picked={picked === i}
                interactive={!sent && !lesson}
                label={roleName(locale, card.role)}
                onPick={() => setPicked(i)}
              />
            </div>
          ))}
        </div>
        <div className="stage-foot">
          {lesson && <LessonBlock lesson={lesson} locale={locale} />}
          <div className="stage-actions">
            <DecisionTimer clock={clock} locale={locale} />
            <button className="primary" disabled={picked === null || sent} onClick={lose}>{translate(locale, 'discardThis')}</button>
          </div>
        </div>
      </div>
    </dialog>
  );
}

// 教程里翻开或失去哪张由剧本定：那张已选好、牌不可换，金色的只剩确认按钮；教程外是自己点选的那张
function usePickedSlot(hand: Card[], lesson: Lesson | null | undefined, type: 'revealShowdownCard' | 'resolveLoss') {
  const [chosen, setChosen] = useState<number | null>(null);
  const move = lesson && 'you' in lesson.step ? lesson.step.you : null;
  const slot = move?.type === type && 'role' in move ? hand.findIndex((c) => c.role === move.role) : -1;
  return [lesson ? (slot < 0 ? null : slot) : chosen, setChosen] as const;
}

// 大使交换：只有本人看到的放大选牌；弃牌像对质换牌一样飞回牌堆后才发出意图
export function ExchangeStage(props: {
  hand: Card[];
  keepCount: number;
  locale: Locale;
  clock: Clock | null;
  onKeep: (cardIds: string[]) => void;
  lesson?: Lesson | null;
  suspended: boolean;
}) {
  const { hand, keepCount, locale, lesson } = props;
  const [chosen, setChosen] = useState<string[]>([]);
  // 教程里留哪几张由剧本定：已选好、不可换，同一角色有两张时取第一张
  const scripted = lesson && 'you' in lesson.step && lesson.step.you.type === 'resolveExchange' ? lesson.step.you.keep : null;
  const left = [...hand];
  const kept = !lesson ? chosen : (scripted ?? []).flatMap((role) => {
    const i = left.findIndex((c) => c.role === role);
    return i < 0 ? [] : left.splice(i, 1).map((c) => c.id);
  });
  const [sent, setSent] = useState(false);
  const root = useRef<HTMLDialogElement>(null);
  const firstFocus = useRef<HTMLElement | null>(null);
  const slots = useRef<(HTMLElement | null)[]>([]);
  useModalDialog(() => {}, root, firstFocus as RefObject<HTMLElement>);
  useLessonFocus(root, lesson);

  // 选满后再点未选的牌：不换，那张轻晃一下表示已经选满，须先取消一张
  const toggle = (id: string, i: number) => {
    if (!chosen.includes(id) && chosen.length >= keepCount) {
      const slot = slots.current[i];
      if (motionOff()) {
        const ring = slot?.querySelector('.stage-ring');
        if (ring) animate(ring, [{ opacity: 1, borderColor: 'var(--err)' }, { opacity: 1, borderColor: 'var(--err)' }], { duration: 500, fill: 'none' });
      } else {
        const card = slot?.querySelector('.stage-card');
        const shake = [0, -3, 3, -2, 0].map((deg) => ({ transform: `rotate(${deg}deg)` }));
        if (card) animate(card, shake, { duration: 260, easing: 'ease-in-out', fill: 'none' });
      }
      return;
    }
    setChosen((k) => (k.includes(id) ? k.filter((x) => x !== id) : [...k, id]));
  };

  async function keep() {
    if (kept.length !== keepCount || sent) return;
    setSent(true);
    const reduced = motionOff();
    await Promise.all(
      hand.flatMap((card, i) => {
        const el = kept.includes(card.id) ? null : slots.current[i]?.querySelector('.stage-card');
        if (!el) return [];
        return reduced
          ? animate(el, [{ opacity: 0 }], { duration: 250 })
          : animate(el, [{ transform: 'translateY(-80vh) rotate(14deg)' }], { duration: 420, easing: EASE_IN });
      }),
    );
    props.onKeep(hand.filter((c) => kept.includes(c.id)).map((c) => c.id));
  }

  const title = translate(locale, 'exchangePrompt', { count: keepCount });
  return (
    <dialog ref={root} className="overlay stage-overlay" aria-label={title} {...inertWhen(props.suspended)}>
      <div className="stage-backdrop" />
      <div className="stage">
        <h2 className="stage-title">{title}</h2>
        <div className="stage-cards">
          {hand.map((card, i) => (
            <div key={card.id} className="stage-cell">
              <StageCard
                slotRef={(el) => {
                  slots.current[i] = el;
                  if (i === 0) firstFocus.current = el;
                }}
                down={<BigCard role={card.role} locale={locale} />}
                up={<BigCard role={card.role} locale={locale} />}
                focus={false}
                picked={kept.includes(card.id)}
                interactive={!sent && !lesson}
                label={roleName(locale, card.role)}
                onPick={() => toggle(card.id, i)}
              />
            </div>
          ))}
        </div>
        <div className="stage-foot">
          {lesson && <LessonBlock lesson={lesson} locale={locale} />}
          <div className="stage-actions">
            <DecisionTimer clock={props.clock} locale={locale} />
            <button className="primary" disabled={kept.length !== keepCount || sent} onClick={keep}>{translate(locale, 'confirmKeep')}</button>
          </div>
        </div>
      </div>
    </dialog>
  );
}
