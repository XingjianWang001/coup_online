import { useRef, useState, type CSSProperties, type RefObject } from 'react';
import { roleDescription } from './rules.ts';
import { useModalDialog } from './dialog.ts';
import type { Showcase } from './session.ts';
import { translate, type Locale } from './localization.ts';
import { DecisionTimer, type Clock } from './clock.tsx';
import { BigCard, followPointer } from './icons.tsx';
import { LessonBlock, useLessonFocus, type Lesson } from './RoomView.tsx';
import { TutorialRuleTip } from './panels.tsx';
import { motionOff } from './motion.ts';

// 发牌展示：大牌取自 prototype/role-icons 分支（1868656）的方案 C（线描图标 + 圆章 + 扑克式角标），只在这里出现。
// 动画全在 CSS：--i 为牌位、--n 为牌数，用来算出各牌飞向屏幕上方同一个牌堆点的位移。
export function DealShowcase({ showcase, locale, clock, onClose, lesson, playEffect }: {
  playEffect: (name: 'deal' | 'flip') => void;
  showcase: Showcase;
  locale: Locale;
  clock: Clock | null;
  onClose: () => void;
  lesson?: Lesson | null;
}) {
  const confirmRef = useRef<HTMLButtonElement>(null);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [openTip, setOpenTip] = useState<number | null>(null);
  // 最后一张牌翻开（减弱动效时淡入）后才弹教程的角色速查
  const [landed, setLanded] = useState(false);
  const close = useFlyHome(dialogRef, onClose);
  useModalDialog(close, dialogRef, confirmRef);
  useLessonFocus(dialogRef, lesson);
  // 教程发牌这一步不用你决定：「继续」收起展示并往下走，取代「确定」
  const continues = !!lesson && 'computers' in lesson.step;

  return (
    <dialog
      ref={dialogRef}
      className="overlay showcase-overlay"
      aria-label={translate(locale, 'showcaseDeal')}
      onClick={(event) => event.target === event.currentTarget && close()}
    >
      <div
        className="showcase"
        style={{ '--n': showcase.cards.length } as CSSProperties}
        onClick={() => setOpenTip(null)}
      >
        <div className="showcase-cards">
          {showcase.cards.map((card, i) => {
            const tipId = `showcase-tip-${i}`;
            return (
              <div key={i} className="showcase-slot" style={{ '--i': i, '--order': i, '--tip': `var(--${card.role})` } as CSSProperties}>
                <div
                  className="showcase-flipper dealt"
                  onAnimationStart={(event) => {
                    if (event.target !== event.currentTarget) return;
                    // 减弱动效时所有牌一起淡入，只响一次。
                    if (event.animationName === 'deal-in' || (event.animationName === 'fade-in' && i === 0)) playEffect('deal');
                    if (event.animationName === 'flip-up') {
                      event.currentTarget.classList.add('flipping');
                      playEffect('flip');
                    }
                  }}
                  onAnimationEnd={(event) => {
                    if (event.target !== event.currentTarget) return;
                    if (event.animationName === 'flip-up') event.currentTarget.classList.remove('flipping');
                    if (i === showcase.cards.length - 1 && event.animationName !== 'deal-in') setLanded(true);
                  }}
                >
                  <div className="card-back" aria-hidden="true" onPointerMove={followPointer} />
                  <button
                    type="button"
                    className="showcase-face"
                    aria-describedby={tipId}
                    onClick={(event) => {
                      event.stopPropagation();
                      setOpenTip(openTip === i ? null : i);
                    }}
                  >
                    <BigCard role={card.role} locale={locale} />
                  </button>
                </div>
                <span id={tipId} role="tooltip" className={`showcase-tip${openTip === i ? ' open' : ''}`}>
                  {roleDescription(locale, card.role)}
                </span>
              </div>
            );
          })}
        </div>
        {lesson && <LessonBlock lesson={lesson} locale={locale} onContinue={() => { onClose(); lesson.onContinue?.(); }} />}
        {!continues && (
          <div className="showcase-actions">
            <DecisionTimer clock={clock} locale={locale} />
            <button ref={confirmRef} onClick={close}>{translate(locale, 'confirm')}</button>
          </div>
        )}
      </div>
      {lesson?.ruleTip && landed && <TutorialRuleTip tip={lesson.ruleTip} locale={locale} onClose={lesson.onRuleTipRead} />}
    </dialog>
  );
}

// 收起展示时，大牌缩小飞回自己座位上对应的那张牌，遮罩和模糊同时退掉，落定后才真的关（关闭档直接关）。
// 只是本机的展示，服务器不等；座位上的牌在飞的这段里先藏着，大牌落上去时再露出来
const FLY_HOME_MS = 460;
const FLY_HOME_GAP_MS = 60;
// 飞行这段里落定的时刻（之后大牌在座位上那张牌的上面淡掉）
const LANDED_AT = 0.9;
function useFlyHome(dialogRef: RefObject<HTMLDialogElement>, onClose: () => void) {
  const closing = useRef(false);
  return () => {
    const dialog = dialogRef.current;
    if (closing.current) return;
    if (!dialog || motionOff()) return onClose();
    closing.current = true;
    const slots = [...dialog.querySelectorAll<HTMLElement>('.showcase-slot')];
    const homes = [...document.querySelectorAll<HTMLElement>('.seat.self .cards-row > *')];
    const total = FLY_HOME_MS + (slots.length - 1) * FLY_HOME_GAP_MS;
    const runs = slots.map((slot, i) => {
      const home = homes[i];
      if (!home) return slot.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 200, fill: 'forwards' });
      const a = slot.getBoundingClientRect();
      const b = home.getBoundingClientRect();
      const landed = `translate(${b.left + b.width / 2 - (a.left + a.width / 2)}px, ${b.top + b.height / 2 - (a.top + a.height / 2)}px) scale(${b.width / a.width})`;
      // 座位上的牌藏到这张大牌落定的那一刻再露出来，之后大牌才在它上面淡掉，中间没有空档
      home.animate([{ opacity: 0 }, { opacity: 0 }], { duration: i * FLY_HOME_GAP_MS + FLY_HOME_MS * LANDED_AT });
      return slot.animate([
        // 缓动只给飞行这一段：放在整条动画上的话，第 90% 的关键帧会提前到，大牌落定前就开始淡掉
        { transform: 'none', opacity: 1, easing: 'cubic-bezier(0.45, 0, 0.2, 1)' },
        { transform: landed, opacity: 1, offset: LANDED_AT },
        { transform: landed, opacity: 0 },
      ], { duration: FLY_HOME_MS, delay: i * FLY_HOME_GAP_MS, fill: 'forwards' });
    });
    dialog.querySelectorAll('.showcase-actions, .lesson').forEach((el) => el.animate([{ opacity: 0 }], { duration: 120, fill: 'forwards' }));
    const from = getComputedStyle(dialog);
    dialog.animate([{ backgroundColor: from.backgroundColor, backdropFilter: from.backdropFilter }, { backgroundColor: 'transparent', backdropFilter: 'blur(0px)' }], { duration: total, easing: 'ease-out', fill: 'forwards' });
    Promise.all(runs.map((r) => r.finished)).then(onClose, onClose);
  };
}
