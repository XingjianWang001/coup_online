// 控制台统计（#116、ADR 0015）：由 games.jsonl 与 visits-*.jsonl 的记录汇总
import { expect, it } from 'vitest';
import { summarizeStats } from './stats.ts';
import type { VisitRecord } from './visits.ts';

const game = (startedAt: string, humans: number, computers: string[], winner: 'human' | 'computer' | null) => ({
  startedAt,
  endedAt: startedAt,
  humans,
  computers,
  endedEarly: !winner,
  winner,
});
const games = [
  game('2026-11-23T15:30:00.000Z', 1, ['standard', 'strong'], 'human'), // 北京时间 23:30
  game('2026-11-23T16:30:00.000Z', 2, ['standard'], 'computer'), // 北京时间 24 日 00:30
  game('2026-11-24T02:00:00.000Z', 1, [], null), // 中途结束
  game('2026-08-01T02:00:00.000Z', 3, [], 'human'), // 90 天以前
];
const visits: VisitRecord[] = [
  { at: '2026-11-23T23:00+08:00', event: 'home', region: '深圳市', visitor: 'a' },
  { at: '2026-11-23T23:00+08:00', event: 'createRoom', region: '深圳市', visitor: 'a', device: 'desktop' },
  { at: '2026-11-23T23:00+08:00', event: 'joinRoom', via: 'link', region: '杭州市', visitor: 'b', device: 'inapp' },
  { at: '2026-11-23T23:00+08:00', event: 'startGame', region: '深圳市', visitor: 'a', device: 'desktop' },
  { at: '2026-11-24T10:00+08:00', event: 'home', region: '深圳市', visitor: 'c', edition: 'toy', device: 'desktop' },
  { at: '2026-11-24T10:00+08:00', event: 'joinRoom', via: 'code', region: '深圳市', visitor: 'c', edition: 'toy', device: 'mobile' },
  { at: '2026-11-24T10:00+08:00', event: 'joinRoom', via: 'quick', region: '深圳市', visitor: 'c', edition: 'toy', device: 'inapp' },
  { at: '2026-11-24T11:00+08:00', event: 'tutorial', region: '深圳市', visitor: 'c', device: 'mobile' },
];

it('最近 90 天：每日开局、打完、独立访客，漏斗（另记开教程次数），人数分布，按局的胜率（打完的局里真人、电脑各赢几局），按访客的地区分布；中途结束只算开局', () => {
  expect(summarizeStats(games, visits, '2026-08-27')).toEqual({
    daily: [
      { day: '2026-11-24', started: 2, finished: 1, visitors: 1 },
      { day: '2026-11-23', started: 1, finished: 1, visitors: 2 },
    ],
    funnel: { home: 2, createRoom: 1, joinLink: 1, joinCode: 1, joinQuick: 1, startGame: 1, tutorial: 1 },
    // 来源 = 版本 × 设备：手机上的 Toy 版不论在不在 App 里都算手机 Toy；没记设备的旧记录归 unknown；没出现过的来源不列
    sources: {
      unknown: { home: 1, createRoom: 0, joinLink: 0, joinCode: 0, joinQuick: 0, startGame: 0, tutorial: 0 },
      desktopWeb: { home: 0, createRoom: 1, joinLink: 0, joinCode: 0, joinQuick: 0, startGame: 1, tutorial: 0 },
      mobileInApp: { home: 0, createRoom: 0, joinLink: 1, joinCode: 0, joinQuick: 0, startGame: 0, tutorial: 0 },
      desktopToy: { home: 1, createRoom: 0, joinLink: 0, joinCode: 0, joinQuick: 0, startGame: 0, tutorial: 0 },
      mobileToy: { home: 0, createRoom: 0, joinLink: 0, joinCode: 1, joinQuick: 1, startGame: 0, tutorial: 0 },
      mobileWeb: { home: 0, createRoom: 0, joinLink: 0, joinCode: 0, joinQuick: 0, startGame: 0, tutorial: 1 },
    },
    humans: { 1: 2, 2: 1 },
    computers: { 0: 1, 1: 1, 2: 1 },
    winRate: { finished: 2, human: 1, computer: 1, ai: 0 },
    models: [],
    regions: [['深圳市', 2], ['杭州市', 1]],
  });
});

it('牌局摘要切到「全部」时算上 90 天以前的牌局，访问不变', () => {
  const all = summarizeStats(games, visits, null);
  expect(all.daily.at(-1)).toEqual({ day: '2026-08-01', started: 1, finished: 1, visitors: 0 });
  expect(all.winRate).toEqual({ finished: 3, human: 2, computer: 1, ai: 0 });
  expect(all.funnel.home).toBe(2);
});

it('选了更短的范围：之前的牌局和访问都不算', () => {
  const day = summarizeStats(games, visits, '2026-11-24');
  expect(day.daily).toEqual([{ day: '2026-11-24', started: 2, finished: 1, visitors: 1 }]);
  expect(day.funnel).toEqual({ home: 1, createRoom: 0, joinLink: 0, joinCode: 1, joinQuick: 1, startGame: 0, tutorial: 1 });
  expect(day.regions).toEqual([['深圳市', 1]]);
});

it('AI 玩家：按自报的模型名数打完的局里坐过几个座位、赢过几局', () => {
  const ai = (ais: string[], winnerModel?: string) => ({ ...game('2026-11-24T02:00:00.000Z', 0, [], null), ais, ...(winnerModel && { winner: 'ai' as const, winnerModel }) });
  const { winRate, models } = summarizeStats([ai(['a', 'b'], 'b'), ai(['a', 'a', 'b'], 'a'), ai(['a', 'b'], 'b'), ai(['c'])], [], null);
  expect(winRate).toEqual({ finished: 3, human: 0, computer: 0, ai: 3 });
  expect(models).toEqual([{ name: 'b', seats: 3, wins: 2 }, { name: 'a', seats: 4, wins: 1 }]);
});
