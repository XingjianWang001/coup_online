import { useRef, useState, type CSSProperties } from 'react';
import { roleDescription } from './rules.ts';
import { useModalDialog } from './dialog.ts';
import type { Showcase } from './session.ts';
import { translate, type Locale } from './localization.ts';
import { DecisionTimer, type Clock } from './clock.tsx';
import { BigCard } from './icons.tsx';
import { LessonBlock, useLessonFocus, type Lesson } from './RoomView.tsx';
import { TutorialRuleTip } from './panels.tsx';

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
  useModalDialog(onClose, dialogRef, confirmRef);
  useLessonFocus(dialogRef, lesson);
  // 教程发牌这一步不用你决定：「继续」收起展示并往下走，取代「确定」
  const continues = !!lesson && 'computers' in lesson.step;

  return (
    <dialog
      ref={dialogRef}
      className="overlay showcase-overlay"
      aria-label={translate(locale, 'showcaseDeal')}
      onClick={(event) => event.target === event.currentTarget && onClose()}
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
                    if (event.animationName === 'flip-up') playEffect('flip');
                  }}
                  onAnimationEnd={(event) => {
                    if (i === showcase.cards.length - 1 && event.target === event.currentTarget && event.animationName !== 'deal-in') setLanded(true);
                  }}
                >
                  <div className="card-back" aria-hidden="true" />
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
            <button ref={confirmRef} onClick={onClose}>{translate(locale, 'confirm')}</button>
          </div>
        )}
      </div>
      {lesson?.ruleTip && landed && <TutorialRuleTip tip={lesson.ruleTip} locale={locale} onClose={lesson.onRuleTipRead} />}
    </dialog>
  );
}
