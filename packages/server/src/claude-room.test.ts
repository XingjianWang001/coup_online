import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { forfeit } from '@coup/engine';
import { DISCONNECT_GRACE_MS } from '@coup/shared';
import { AiSeats } from './mcp.ts';
import { Room, pickQuickJoinRoom, type GameSummary } from './room.ts';
import { InMemoryGameRepository } from './repository.ts';
import { summarizeStats } from './stats.ts';
import { choose } from './sonnet.ts';

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

function setup() {
  const summaries: GameSummary[] = [];
  const rooms = new Map<string, Room>();
  const seats = new AiSeats(rooms);
  const room = new Room('C0FFEE', '', new InMemoryGameRepository(), {
    onEmpty: vi.fn(), onBroadcast: r => seats.roomChanged(r),
    onGameSummary: s => summaries.push(s), onShowdownFocus: vi.fn(), onReaction: vi.fn(),
  }, { startingPlayerRandom: () => 0 });
  rooms.set(room.code, room);
  const c = room.reserveClaude();
  const { ticket } = seats.claimClaude(room);
  const join = (name: string) => {
    const result = room.joinClaude('account-' + name, name, name);
    if (result.kind !== 'new') throw Error();
    return result.player;
  };
  const a = join('Alice');
  const start = () => room.startGame(room.hostId, room.players.get(room.hostId)!.socketId);
  return { room, c, ticket, seats, a, join, start, summaries };
}

it('专房只接受绑定的账号重连，普通入口和房主不能改动保留席', () => {
  const { a, room, seats, join, c } = setup();
  const b = join('Bob');
  expect(pickQuickJoinRoom([room])).toBeUndefined();
  expect(() => room.setOpen(a.id, a.socketId, true)).toThrow();
  expect(() => room.addPlayer('guest', 'socket')).toThrow();
  expect(() => seats.join(room.code, 'Claude', 'Sonnet 5.6', 'local')).toThrow();
  expect(() => seats.claimClaude(room)).toThrow();
  for (const p of [b, c.ai]) expect(() => room.kickPlayer(a.id, a.socketId, p.id)).toThrow();
  expect(() => join('Alice')).toThrow();
  const credentials = { id: a.id, secret: a.secret };
  expect(() => room.joinClaude('account-Bob', 'Bob', 'x', credentials)).toThrow();
  expect(room.joinClaude('account-Alice', 'Alice', 'x', credentials).kind).toBe('returning');
  expect(JSON.stringify(room.consoleSnapshot())).not.toContain('account-');
});

it('满桌允许十人观战，报名顺序决定下局座位与房主，冷却和开局倒计时独立', () => {
  const { a, room, c, start, join } = setup();
  const others = ['B','C','D','E'].map(join);
  start();
  const viewers = Array.from({ length: 10 }, (_, i) => join('W' + i));
  expect(() => join('extra')).toThrow();
  const next = viewers[3];
  room.setWatching(next.id, next.socketId, false);
  expect(c.view().queue).toEqual([next.id]);
  expect(room.isSpectator(next.id)).toBe(true);
  for (const p of others) room.apply(g => forfeit(g, p.id));
  room.apply(g => forfeit(g, a.id));
  expect(room.game?.phase).toBe('gameOver');
  vi.advanceTimersByTime(6000);
  expect(room.game).toBeNull();
  expect(() => start()).toThrow();
  vi.advanceTimersByTime(14000);
  expect(room.hostId).toBe(next.id);
  expect(a.watching).toBe(true);
  expect(room.playerList.filter(p => !p.watching)).toHaveLength(6);
  vi.advanceTimersByTime(30000);
  expect(room.hostId).not.toBe(next.id);
  expect(room.players.has(next.id)).toBe(true);
});

it('只观战的人不能开局，满座后电脑给真人让位，房主加减电脑不延长时限', () => {
  const { a, c, room, join, start } = setup();
  room.setWatching(a.id, a.socketId, true);
  expect(room.hostId).toBe('');
  expect(() => room.startGame(a.id, a.socketId)).toThrow();
  room.setWatching(a.id, a.socketId, false);
  const deadline = c.view().hostUntil;
  vi.advanceTimersByTime(10000);
  for (let i = 0; i < 4; i++) room.addComputer(a.id, a.socketId);
  const b = join('B');
  expect(room.playerList.filter(p => p.isComputer)).toHaveLength(3);
  expect(c.view().hostUntil).toBe(deadline);
  vi.advanceTimersByTime(20000);
  expect(room.hostId).toBe(b.id);
  start();
});

it('相邻两局有重合则延续，入座者全部更换时即使房间没空过也清空', () => {
  const { a, c, room, join, start } = setup();
  const b = join('B');
  start();
  const first = c.generation;
  for (const p of [a,b]) room.apply(g => forfeit(g, p.id));
  vi.advanceTimersByTime(6000);
  room.setWatching(a.id, a.socketId, true);
  const d = join('D');
  vi.advanceTimersByTime(14000);
  start();
  expect(c.generation).toBe(first);
  for (const p of [b,d]) room.apply(g => forfeit(g, p.id));
  vi.advanceTimersByTime(6000);
  room.setWatching(a.id, a.socketId, false);
  for (const p of [b,d]) room.setWatching(p.id, p.socketId, true);
  vi.advanceTimersByTime(14000);
  start();
  expect(c.generation).toBeGreaterThan(first);
});

it('轮换后仍有真人重合则延续，第三局结束清空。提前结束不记胜率', () => {
  const { room, c, a, start, summaries } = setup();
  start();
  const generation = c.generation;
  for (let game = 1; game <= 3; game++) {
    expect(c.generation).toBe(generation);
    room.apply(g => forfeit(g, a.id));
    vi.advanceTimersByTime(20000);
    if (game < 3) start();
  }
  expect(c.generation).toBeGreaterThan(generation);
  room.addComputer(a.id, a.socketId);
  start();
  room.apply(g => forfeit(g, a.id));
  const before = c.generation;
  room.rematch(a.id, a.socketId);
  expect(c.generation).toBeGreaterThan(before);
  expect(() => start()).toThrow();
  const stats = summarizeStats([...summaries, { ...summaries[0], claude: undefined }], [], null);
  expect(stats.claude).toMatchObject({ started: 4, finished: 3, ai: 3 });
  expect(stats.models).toEqual([{ name: 'Sonnet 5.6', seats: 1, wins: 1 }]);
});

it('专房 MCP 隐藏昵称，停用后旧凭证失效，Claude 超时弃权后能重开', async () => {
  const { room, c, start, join, seats, ticket } = setup();
  start();
  vi.advanceTimersByTime(3000);
  const report = await seats.wait(ticket);
  expect(JSON.stringify(report)).not.toMatch(/Alice|account-|ticket/);
  expect(report.status).toBe('your_decision');
  seats.releaseClaude(ticket, '赠额不可用');
  expect(() => join('new')).toThrow();
  await expect(seats.wait(ticket)).rejects.toThrow();
  vi.advanceTimersByTime(DISCONNECT_GRACE_MS);
  expect(room.game?.phase).toBe('gameOver');
  vi.advanceTimersByTime(20000);
  expect(() => start()).toThrow();
  seats.claimClaude(room);
  expect(c.online).toBe(true);
  start();
});

it('只在有选择时调用模型，并在换桌后丢弃全部旧对话', async () => {
  const request = vi.fn(async (_url: string, _init: RequestInit) => Response.json({ content: [{ type: 'text', text: '0' }] }));
  vi.stubGlobal('fetch', request);
  const decide = choose('test', 'rules', new AbortController().signal);
  await decide({ status: 'lobby', generation: 0 });
  expect(request).not.toHaveBeenCalled();
  const decision = { id: 1, options: [{ move: 'income' }] };
  const report = { status: 'your_decision', generation: 1, decision };
  expect(await decide(report)).toEqual({ decision: 1, move: 'income' });
  await decide(report);
  await decide({ status: 'game_over', generation: 2, events: ['old game'] });
  await decide({ ...report, generation: 2 });
  expect(request.mock.calls[2][1].body).not.toContain('old game');
  expect(request.mock.calls.map(([, init]) => JSON.parse(String(init.body)).messages.length)).toEqual([1,3,1]);
});
