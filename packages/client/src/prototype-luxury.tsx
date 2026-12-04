/// <reference types="vite/client" />
// PROTOTYPE, throwaway: 牌桌材质（?variant=0|A|B|C，0 是现状）。Run: pnpm proto:luxury. Not in the app build.
// 问题：同一套「材质与光」语言（房间颗粒与暗角、座位受光、牌面圆顶光泽、牌背雕版纹、黄铜质感的金色）
// 开到多浓才算精致而不吵？椭圆绒布桌（桌沿穿过各座位中点）试过，已去掉。
// 牌桌是真实的 GameBoard + 假的公开状态；三档只差 luxury-prototype.css 里的一组变量。
import { useEffect, useState } from 'react';
import ReactDOM from 'react-dom/client';
import type { PublicState, Role } from '@coup/shared';
import { GameBoard } from './RoomView.tsx';
import './style.css';
import './luxury-prototype.css';

const VARIANTS = { '0': '现状', A: '克制', B: '中等', C: '浓郁' } as const;
type Variant = keyof typeof VARIANTS;
const KEYS = Object.keys(VARIANTS) as Variant[];

// 颗粒的透明度烤进 SVG（背景层不能单独设透明度）：暗点、亮点各一层，均值约为 0
const noise = (a: number) =>
  `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='180' height='180'%3E%3Cfilter id='d'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.85' numOctaves='3' stitchTiles='stitch'/%3E%3CfeColorMatrix values='0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 ${2 * a} 0 0 0 ${-a}'/%3E%3C/filter%3E%3Cfilter id='l'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.85' numOctaves='3' stitchTiles='stitch'/%3E%3CfeColorMatrix values='0 0 0 0 1 0 0 0 0 1 0 0 0 0 1 ${-2 * a} 0 0 0 ${a}'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23d)'/%3E%3Crect width='100%25' height='100%25' filter='url(%23l)'/%3E%3C/svg%3E")`;
const GRAIN: Record<Exclude<Variant, '0'>, number> = { A: 0.06, B: 0.1, C: 0.16 };

const NAMES = ['我', 'Van', 'Mio', 'Kai', 'Rin', 'Zoe'];
const HAND = [{ id: 'c1', role: 'duke' as Role }, { id: 'c2', role: 'contessa' as Role }];

function makeState(count: number): PublicState {
  const players = NAMES.slice(0, count).map((name, i) => ({
    id: `p${i}`, name, coins: [3, 5, 2, 7, 1, 4][i], handCount: i === 2 ? 1 : 2,
    revealed: i === 2 ? (['assassin'] as Role[]) : [], alive: true, postGameRevealed: [],
  }));
  return {
    phase: 'awaitingChallenge', players, currentPlayerId: 'p1',
    pending: { action: 'steal', actorId: 'p1', targetId: 'p0', claimedRole: 'captain' },
    challengeSubject: 'action', showdown: null, lossPlayerId: null, exchangeKeepCount: null, passed: [], winnerId: null,
  };
}

function setParam(key: string, value: string) {
  const p = new URLSearchParams(location.search);
  p.set(key, value);
  history.replaceState(null, '', `?${p}`);
}

function Prototype() {
  const params = new URLSearchParams(location.search);
  const [variant, setVariant] = useState<Variant>((params.get('variant') as Variant) in VARIANTS ? params.get('variant') as Variant : 'B');
  const [count, setCount] = useState(Number(params.get('n')) || 5);
  const [bar, setBar] = useState(params.get('bar') !== '0');

  useEffect(() => {
    const root = document.documentElement;
    if (variant === '0') {
      delete root.dataset.lux;
      root.style.removeProperty('--lux-noise');
    } else {
      root.dataset.lux = variant;
      root.style.setProperty('--lux-noise', noise(GRAIN[variant]));
    }
  }, [variant]);

  const cycle = (d: number) => {
    const next = KEYS[(KEYS.indexOf(variant) + d + KEYS.length) % KEYS.length];
    setVariant(next);
    setParam('variant', next);
  };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'ArrowLeft') cycle(-1);
      if (e.key === 'ArrowRight') cycle(1);
    };
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  });

  const noop = () => {};
  return (
    <div className="app">
      {/* 金币图标的黄铜渐变；stop 颜色由 luxury-prototype.css 按档位给 */}
      <svg width="0" height="0" style={{ position: 'absolute' }} aria-hidden="true">
        <linearGradient id="lux-brass" x1="0" y1="0" x2="0" y2="1">
          <stop className="hi" offset="0" /><stop className="mid" offset="0.5" /><stop className="lo" offset="1" />
        </linearGradient>
      </svg>
      <header className="header"><h1>政变 Coup</h1></header>
      <GameBoard
        state={makeState(count)} hand={HAND} me="p0" hostId="p0" lesson={null} lessonInStage={false}
        computers={new Map()} notice={null} reactions={{}} latestReaction={null} onDismissReaction={noop}
        selectedAction={null} setSelectedAction={noop} onAction={noop} onLeave={noop} onIntent={noop}
        clock={null} log={[]} motions={[]} onMotionDone={noop} locale="zh-CN"
      />
      {/* 主按钮样张：牌局里只有终局「再来一局」才是金色主按钮 */}
      <div className="proto-specimen">
        <button className="primary">再来一局</button>
        <button>普通按钮</button>
        <button className="primary" disabled>不可点的主按钮</button>
      </div>
      {bar && (
        <div className="proto-bar">
          <button onClick={() => cycle(-1)} aria-label="上一个变体">←</button>
          <strong>{variant}（{VARIANTS[variant]}）</strong>
          <button onClick={() => cycle(1)} aria-label="下一个变体">→</button>
          <span className="proto-sep" />
          {[2, 3, 4, 5, 6].map((n) => (
            <button key={n} aria-pressed={n === count} onClick={() => { setCount(n); setParam('n', String(n)); }}>{n}人</button>
          ))}
          <span className="proto-sep" />
          <button onClick={() => setBar(false)}>隐藏</button>
        </div>
      )}
    </div>
  );
}

const css = document.createElement('style');
css.textContent = `
.proto-specimen { display: flex; flex-wrap: wrap; gap: 12px; justify-content: center; padding: 24px 0 48px; }
.proto-bar { position: fixed; z-index: 100; left: 50%; bottom: 8px; translate: -50% 0; display: flex; flex-wrap: wrap; align-items: center; gap: 6px;
  max-width: calc(100vw - 24px); padding: 6px 10px; border-radius: 14px; background: #fff; color: #111; font: 13px/1.2 system-ui; box-shadow: 0 4px 16px #0006; }
.proto-bar button { min-height: 28px; padding: 2px 8px; border-radius: 999px; border: 1px solid #bbb; background: #f4f4f4; color: #111; font: inherit; }
.proto-bar button[aria-pressed='true'] { background: #111; color: #fff; border-color: #111; }
.proto-sep { width: 1px; height: 18px; background: #ccc; }
`;
document.head.append(css);

ReactDOM.createRoot(document.getElementById('root')!).render(<Prototype />);
