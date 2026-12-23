// 控制台页面（#116）：每个牌局阶段都有中文名，不把 choosingAction 之类原样显示出来；房间搜索和类型筛选
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import type { Phase } from '@coup/engine';

// Record 的键必须恰好是全部阶段：引擎加了新阶段，这里先编译不过
const phases: Record<Phase | 'lobby', true> = {
  lobby: true, choosingAction: true, awaitingChallenge: true, showdown: true, awaitingBlock: true, choosingLoss: true, choosingExchange: true, gameOver: true,
};

const page = readFileSync(new URL('./console.html', import.meta.url), 'utf8');

it('页面给每个阶段一个中文名', () => {
  const PHASE = new Function(`return ${/const PHASE = (\{[^}]*\});/.exec(page)?.[1]}`)() as Record<string, string>;
  for (const phase of Object.keys(phases)) expect(PHASE[phase], phase).toMatch(/^[一-鿿]+$/);
});

it('搜索认房间码、玩家名和 AI 模型名，不分大小写；教程房间只算教程', () => {
  const matchRoom = new Function(`return ${/const matchRoom = ([\s\S]*?\n\});/.exec(page)?.[1]}`)() as (room: object, query: string, type: string) => boolean;
  const room = { code: 'AB12CD', solo: false, tutorial: false, players: [{ name: '小林' }, { name: 'Bot', model: 'Claude Opus' }] };
  for (const query of ['', ' ab12 ', '小林', 'opus']) expect(matchRoom(room, query, ''), query).toBe(true);
  expect(matchRoom(room, 'nobody', '')).toBe(false);
  expect(matchRoom(room, '小林', 'solo')).toBe(false);
  const tutorial = { ...room, solo: true, tutorial: true };
  expect([matchRoom(tutorial, '', 'solo'), matchRoom(tutorial, '', 'tutorial'), matchRoom(room, '', 'multi')]).toEqual([false, true, true]);
});
