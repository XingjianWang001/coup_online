// AI 玩家（#210、ADR 0022）：座位这一层直接测 AiSeats 配真的 Room；协议那一层在 http.test.ts 里用官方客户端连真的服务器
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { AI_ACTION_TIMEOUT_MS, AI_IDLE_MS, AI_WINDOW_TIMEOUT_MS, DISCONNECT_GRACE_MS } from '@coup/shared';
import type { Role } from '@coup/engine';
import { AiSeats, MAX_AI_SEATS, WAIT_MS } from './mcp.ts';
import type { GameRepository } from './repository.ts';
import { pickQuickJoinRoom, Room, type RoomOptions } from './room.ts';

let ip = 0; // 每次入座换一个来源地址，不碰限流
function setup(options?: RoomOptions) {
  const rooms = new Map<string, Room>();
  const seats = new AiSeats(rooms);
  const onGameSummary = vi.fn();
  const repo = { save: vi.fn(), delete: vi.fn() } as unknown as GameRepository;
  const room: Room = new Room('ABC123', '', repo, {
    onBroadcast: (r) => seats.roomChanged(r),
    onEmpty: (r) => {
      rooms.delete(r.code);
      seats.roomChanged(r);
    },
    onReaction: vi.fn(),
    onShowdownFocus: vi.fn(),
    onGameSummary,
  }, { startingPlayerRandom: () => 0, speechRandom: () => 0.999_999, ...options });
  rooms.set(room.code, room);
  const host = room.addPlayer('Host', 'sock1');
  const join = (name: string) => seats.join('abc123', name, `model-${name}`, `ip${(ip += 1)}`).ticket;
  const watchAndStart = () => {
    if (!room.players.get(host.id)!.watching) room.setWatching(host.id, 'sock1', true);
    room.startGame(host.id, 'sock1');
    vi.advanceTimersByTime(3_000); // 发牌展示放完，才轮到 AI 作决定
  };
  return { rooms, seats, room, host, join, watchAndStart, onGameSummary };
}

type Decision = { id: number; secondsLeft: number; options: { move: string; target?: string; role?: Role; cards?: Role[] }[]; defaultMove: { move: string; target?: string; role?: string; cards?: Role[] } };
type Move = Parameters<AiSeats['act']>[2];
const decisionOf = (view: object) => (view as { decision?: Decision }).decision;

beforeEach(() => void vi.useFakeTimers({ now: 0 }));
afterEach(() => vi.useRealTimers());

describe('AI 玩家的座位', () => {
  it('入座后名单标出模型名；不当房主、不算在场，快速加入不把人分进只有 AI 的房间', () => {
    const { room, seats, host, join, rooms } = setup();
    room.open = true;
    const ticket = join('Opus');
    expect(room.playerList.at(-1)).toMatchObject({ name: 'Opus', model: 'model-Opus', connected: true, isComputer: false, isHost: false });
    expect(pickQuickJoinRoom([room])).toBe(room);
    room.leavePlayer(host.id, 'sock1');
    expect(room.playerList.some((p) => p.isHost)).toBe(false);
    expect(pickQuickJoinRoom([room])).toBeUndefined();
    vi.advanceTimersByTime(5 * 60_000);
    expect(rooms.size).toBe(0);
    return expect(seats.wait(ticket)).rejects.toThrow('no longer have a seat');
  });

  it('房间码不对、单人模式、名字或模型名不合法、AI 座位用完都进不来；同一地址太密也进不来', () => {
    const { seats, room, rooms, join } = setup();
    const solo = new Room('SO1000', '', {} as GameRepository, { onBroadcast: vi.fn(), onEmpty: vi.fn(), onReaction: vi.fn(), onShowdownFocus: vi.fn() });
    solo.seatSolo('你', 's', 3, 'standard');
    rooms.set(solo.code, solo);
    expect(() => seats.join('FFFFFF', 'A', 'm', 'x1')).toThrow('roomNotFound');
    expect(() => seats.join('SO1000', 'A', 'm', 'x1')).toThrow('roomNotFound');
    expect(() => seats.join(room.code, 'A', '', 'x1')).toThrow('invalidName');
    expect(() => seats.join(room.code, 'A', 'm'.repeat(25), 'x1')).toThrow('invalidName');
    expect(() => seats.join(room.code, 'A name that is too long', 'm', 'x1')).toThrow('invalidName');
    for (let i = 5; i < 30; i++) expect(() => seats.join('FFFFFF', 'A', 'm', 'x1')).toThrow('roomNotFound');
    expect(() => seats.join(room.code, 'A', 'm', 'x1')).toThrow('rateLimited');
    for (let i = 0; i < MAX_AI_SEATS; i++) {
      const r = new Room(`R${i}`, '', {} as GameRepository, { onBroadcast: vi.fn(), onEmpty: vi.fn(), onReaction: vi.fn(), onShowdownFocus: vi.fn() });
      rooms.set(r.code, r);
      seats.join(r.code, 'A', 'm', `y${i}`);
    }
    expect(() => join('Late')).toThrow('serverBusy');
    rooms.delete('R0'); // 房间没了，座位就空出来
    expect(join('Late')).toBeTruthy();
  });

  it('太久没来调用：离线，过了宽限期弃权；宽限期内再来调用就回来。挂着的 wait 一直算在线', async () => {
    const { room, seats, join, watchAndStart } = setup();
    const [a, b] = [join('A'), join('B')];
    const player = (name: string) => [...room.players.values()].find((p) => p.name === name)!;
    vi.advanceTimersByTime(AI_IDLE_MS);
    expect(player('A').connected).toBe(false);
    const waiting = seats.wait(a);
    expect(player('A').connected).toBe(true);
    void seats.wait(b);
    await vi.advanceTimersByTimeAsync(WAIT_MS);
    expect(await waiting).toMatchObject({ status: 'lobby' });
    watchAndStart();
    await vi.advanceTimersByTimeAsync(AI_IDLE_MS + DISCONNECT_GRACE_MS);
    expect(room.game!.phase).toBe('gameOver');
  });

  it('被房主移出：挂着的 wait 立刻得知，凭证作废', async () => {
    const { room, seats, host, join } = setup();
    const ticket = join('A');
    const waiting = seats.wait(ticket);
    const failed = expect(waiting).rejects.toThrow('no longer have a seat');
    room.kickPlayer(host.id, 'sock1', room.playerList.at(-1)!.id);
    await failed;
    await expect(seats.wait(ticket)).rejects.toThrow('Unknown ticket');
  });
});

describe('AI 玩家的牌局', () => {
  it('发牌展示放完才拿到要作的决定；时限放宽；只看得到自己的牌', async () => {
    const { room, seats, host, join } = setup({ hands: [['duke', 'duke'], ['contessa', 'captain']] });
    const [a, b] = [join('A'), join('B')];
    room.setWatching(host.id, 'sock1', true);
    let first: object | undefined;
    void seats.wait(a).then((view) => (first = view));
    room.startGame(host.id, 'sock1');
    expect(room.getDeadlineMs()).toBe(AI_ACTION_TIMEOUT_MS);
    await vi.advanceTimersByTimeAsync(2_900);
    expect(first).toBeUndefined();
    await vi.advanceTimersByTimeAsync(200);
    expect(first).toMatchObject({ status: 'your_decision', you: 'P1', yourCards: ['duke', 'duke'], decision: { secondsLeft: 117 } });
    expect(JSON.stringify(first)).not.toMatch(/contessa|captain"/);
    expect(decisionOf(first!)!.options.map((o) => o.move)).toEqual(['income', 'foreignAid', 'tax', 'steal', 'exchange']);

    const { id } = decisionOf(first!)!;
    await expect(seats.act(a, id, { move: 'coup', target: 'P2' })).rejects.toThrow('Not a legal move');
    await expect(seats.act(b, id, { move: 'income' })).rejects.toThrow('no longer open');
    void seats.act(a, id, { move: 'steal', target: 'P2' });
    expect(room.getDeadlineMs()).toBe(AI_WINDOW_TIMEOUT_MS);
    // 来晚了的一招：带着旧编号，不会落到眼下这个决定上
    const claim = await seats.wait(b);
    expect(claim).toMatchObject({ status: 'your_decision', pending: { action: 'steal', actor: 'P1', target: 'P2', claimedRole: 'captain' }, events: [{ type: 'actionChosen', actor: 'P1', action: 'steal', target: 'P2', claimedRole: 'captain' }] });
    await expect(seats.act(b, id, { move: 'pass' })).rejects.toThrow('no longer open');
    void seats.act(b, decisionOf(claim)!.id, { move: 'challenge' });
    // A 手里两张公爵：翻哪张都一样，只有一个选择
    const showdown = await seats.wait(a);
    expect(decisionOf(showdown)!.options).toEqual([{ move: 'reveal', role: 'duke' }]);
  });

  it('对质揭晓的动画播完才拿到下一个决定', async () => {
    const { seats, join, watchAndStart } = setup({ hands: [['duke', 'captain'], ['contessa', 'captain']] });
    const [a, b] = [join('A'), join('B')];
    watchAndStart();
    const act = async (ticket: string, move: Move) => void seats.act(ticket, decisionOf(await seats.wait(ticket))!.id, move);
    await act(a, { move: 'tax' });
    await act(b, { move: 'challenge' });
    await act(a, { move: 'reveal', role: 'duke' });
    let loss: object | undefined;
    void seats.wait(b).then((view) => (loss = view));
    await vi.advanceTimersByTimeAsync(5_900);
    expect(loss).toBeUndefined();
    await vi.advanceTimersByTimeAsync(200);
    expect(decisionOf(loss!)!.options).toEqual([{ move: 'lose', role: 'contessa' }, { move: 'lose', role: 'captain' }]);
  });

  it('没轮到时 wait 到时限返回；新的 wait 顶掉旧的；连接断了的不算告诉过它；表态夹在经过里', async () => {
    const { seats, join, watchAndStart } = setup();
    const [a, b] = [join('A'), join('B')];
    watchAndStart();
    await seats.react(a, { kind: 'announcement', action: 'steal', target: 'P2' });
    await seats.react(b, { kind: 'phrase', phrase: 'sure' });
    const gone = new AbortController();
    const cut = seats.wait(b, gone.signal);
    gone.abort();
    expect(await cut).toMatchObject({ status: 'aborted' });
    const old = seats.wait(b);
    const latest = seats.wait(b);
    expect(await old).toMatchObject({ status: 'replaced' });
    await vi.advanceTimersByTimeAsync(WAIT_MS);
    // 自己说的不重复告诉自己
    expect(await latest).toMatchObject({ status: 'waiting', events: [{ type: 'reaction', player: 'P1', kind: 'announcement', action: 'steal', target: 'P2' }] });
    await seats.react(a, { kind: 'callout', callout: 'bluff', target: 'P2' });
    const told = seats.wait(b);
    await vi.advanceTimersByTimeAsync(WAIT_MS);
    expect(await told).toMatchObject({ events: [{ type: 'reaction', player: 'P1', kind: 'callout', callout: 'bluff', target: 'P2' }] });
    await expect(seats.react(b, { kind: 'verbalClaim', role: 'duke' })).rejects.toThrow('Incomplete reaction');
    await expect(seats.react(b, { kind: 'callout', callout: 'stop' })).rejects.toThrow('Incomplete reaction');
  });

  it('列出的选择引擎都收：随机选着打完一批牌局，胜者记房间胜场和摘要，再来一局后接着打', async () => {
    let seed = 7;
    const random = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
    // 洗牌也走这个随机源：引擎洗牌用 Math.random，不固定时偶尔 25 局都没人攒到 7 枚，凑不齐政变（CI 上出现过）
    const deal = vi.spyOn(Math, 'random').mockImplementation(() => random(2147483647) / 2147483647);
    onTestFinished(() => deal.mockRestore());
    const { room, seats, host, join, watchAndStart, onGameSummary } = setup();
    const tickets = ['A', 'B', 'C', 'D'].map(join);
    const moves = new Set<string>();
    const GAMES = 25;
    for (let game = 1; game <= GAMES; game++) {
      watchAndStart();
      for (let step = 0; room.game!.phase !== 'gameOver'; step++) {
        expect(step).toBeLessThan(2_000);
        vi.advanceTimersByTime(8_000); // 动画都放完
        for (const ticket of tickets) {
          const waiting = seats.wait(ticket);
          await vi.advanceTimersByTimeAsync(0);
          const next = seats.wait(ticket); // 没轮到它的那一条挂着：顶掉它，不等 45 秒
          const view = await waiting;
          void next;
          const decision = decisionOf(view);
          if (!decision) continue;
          // 随机乱打攒不到 7 枚金币就结束了：能政变就政变
          const move = decision.options.find((o) => o.move === 'coup') ?? decision.options[random(decision.options.length)];
          moves.add(move.move);
          void seats.act(ticket, decision.id, move as Move); // 接着等的那一段由下一次 wait 顶掉
        }
      }
      room.rematch(host.id, 'sock1');
    }
    expect([...moves].sort()).toEqual(['assassinate', 'block', 'challenge', 'coup', 'exchange', 'foreignAid', 'income', 'keep', 'lose', 'pass', 'reveal', 'steal', 'tax']);
    expect(room.playerList.reduce((sum, p) => sum + (p.wins ?? 0), 0)).toBe(GAMES);
    expect(onGameSummary).toHaveBeenCalledTimes(GAMES);
    expect(onGameSummary.mock.calls[0][0]).toMatchObject({ humans: 0, computers: [], ais: ['model-A', 'model-B', 'model-C', 'model-D'], winner: 'ai', winnerModel: expect.stringMatching(/^model-/), endedEarly: false });
  });

  it('牌局结束和再来一局都叫醒 wait，各一次', async () => {
    const { room, seats, host, join, watchAndStart } = setup();
    const [a, b] = [join('A'), join('B')];
    watchAndStart();
    await seats.wait(a);
    const over = seats.wait(b);
    await seats.leave(a);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(await over).toMatchObject({ status: 'game_over', winner: 'P2' });
    const lobby = seats.wait(b);
    await vi.advanceTimersByTimeAsync(1_000);
    room.rematch(host.id, 'sock1');
    expect(await lobby).toMatchObject({ status: 'lobby', players: [{ name: 'B', kind: 'ai', you: true }] });
  });

  it('act 出招后接着等，直接返回下一个决定；挂着时算在线', async () => {
    const { seats, join, watchAndStart } = setup();
    const [a, b] = [join('A'), join('B')];
    watchAndStart();
    const acted = seats.act(a, decisionOf(await seats.wait(a))!.id, { move: 'income' });
    void seats.act(b, decisionOf(await seats.wait(b))!.id, { move: 'income' });
    const view = await acted;
    expect(view).toMatchObject({ status: 'your_decision', events: [{ type: 'actionChosen', actor: 'P1', action: 'income' }, { type: 'coinsChanged' }, { type: 'actionChosen', actor: 'P2' }, { type: 'coinsChanged' }] });
    // 没人出招：到时限也返回
    const idle = seats.act(a, decisionOf(view)!.id, { move: 'income' });
    await vi.advanceTimersByTimeAsync(WAIT_MS);
    expect(await idle).toMatchObject({ status: 'waiting' });
  });

  it('只剩两人时质疑和阻挡一次决定，人更多时分开；多填的参数不算错', async () => {
    const two = setup();
    const [a, b] = [two.join('A'), two.join('B')];
    two.watchAndStart();
    void two.seats.act(a, decisionOf(await two.seats.wait(a))!.id, { move: 'steal', target: 'P2' });
    const claim = decisionOf(await two.seats.wait(b))!;
    expect(claim.options).toEqual([{ move: 'challenge' }, { move: 'block', role: 'captain' }, { move: 'block', role: 'ambassador' }, { move: 'pass' }]);
    void two.seats.act(b, claim.id, { move: 'block', role: 'captain' });
    const blocked = await two.seats.wait(a);
    expect(blocked).toMatchObject({ pending: { blockedBy: 'P2', blockRole: 'captain' } });
    expect(decisionOf(blocked)!.options).toEqual([{ move: 'challenge' }, { move: 'pass' }]);
    void two.seats.act(a, decisionOf(blocked)!.id, { move: 'pass', role: 'duke' });
    void two.seats.act(b, decisionOf(await two.seats.wait(b))!.id, { move: 'steal', target: 'P1' });
    void two.seats.act(a, decisionOf(await two.seats.wait(a))!.id, { move: 'pass' });
    // 放弃质疑和阻挡：直接偷成，轮到 A
    expect(two.room.game).toMatchObject({ phase: 'choosingAction', players: [{ coins: 0 }, { coins: 3 }] });

    const three = setup();
    const [c, d] = ['C', 'D', 'E'].map(three.join);
    three.watchAndStart();
    void three.seats.act(c, decisionOf(await three.seats.wait(c))!.id, { move: 'steal', target: 'P2' });
    const asked = decisionOf(await three.seats.wait(d))!;
    expect(asked.options).toEqual([{ move: 'challenge' }, { move: 'pass' }]);
    // 问过之后第三个人弃权，只剩两人：这时的 pass 会连阻挡一起放弃，所以要它重新看过
    three.room.leavePlayer([...three.room.players.values()].find((p) => p.name === 'E')!.id, 'mcp:3');
    await expect(three.seats.act(d, asked.id, { move: 'pass' })).rejects.toThrow('Someone left the game');
    expect(decisionOf(await three.seats.wait(d))!.options).toHaveLength(4);
  });

  it('没得选就替它出：翻开或失去最后一张暗牌，只剩一个对手时的强制政变；两张同样的牌照样问它，免得泄露手牌', async () => {
    const { room, seats, join, watchAndStart } = setup({ hands: [['duke', 'duke'], ['contessa', 'captain']] });
    const [a, b] = [join('A'), join('B')];
    watchAndStart();
    const act = async (ticket: string, move: Move) => void seats.act(ticket, decisionOf(await seats.wait(ticket))!.id, move);
    await act(a, { move: 'exchange' });
    const challenged = seats.act(b, decisionOf(await seats.wait(b))!.id, { move: 'challenge' });
    const showdown = decisionOf(await seats.wait(a))!;
    expect(showdown.options).toEqual([{ move: 'reveal', role: 'duke' }]);
    await vi.advanceTimersByTimeAsync(5_000);
    expect(room.game!.phase).toBe('showdown');
    void seats.act(a, showdown.id, { move: 'reveal', role: 'duke' });
    await vi.advanceTimersByTimeAsync(6_100);
    // 诈称大使被抓：声称的和亮出的分开写
    const caught = await challenged;
    expect(caught).toMatchObject({ status: 'your_decision', events: expect.arrayContaining([{ type: 'challengeResolved', truth: false, loser: 'P1', claimant: 'P1', claimedRole: 'ambassador', revealedRole: 'duke' }]) });
    void seats.act(b, decisionOf(caught)!.id, { move: 'tax' });
    await act(a, { move: 'pass' });
    await act(a, { move: 'tax' });
    const over = seats.wait(a);
    await act(b, { move: 'challenge' });
    // A 只剩一张公爵：不用它翻，约 2 秒后自动翻开
    await vi.advanceTimersByTimeAsync(1_900);
    expect(room.game!.phase).toBe('showdown');
    await vi.advanceTimersByTimeAsync(200);
    expect(room.game!.phase).toBe('choosingLoss');
    await vi.advanceTimersByTimeAsync(6_100);
    await act(b, { move: 'lose', role: 'contessa' });
    room.game!.players[0].coins = 10;
    await act(b, { move: 'income' });
    // A 必须政变、B 只剩一张：两步都不用问，A 一直挂着的那次调用直接等到牌局结束
    void seats.wait(b);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(await over).toMatchObject({ status: 'game_over', winner: 'P1' });
  });

  it('defaultMove 就是超时后服务器替它走的一步', async () => {
    let seed = 11;
    const random = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
    // 同上：洗牌不固定时，40 局里可能凑不齐四种超时
    const deal = vi.spyOn(Math, 'random').mockImplementation(() => random(2147483647) / 2147483647);
    onTestFinished(() => deal.mockRestore());
    const { room, seats, host, join, watchAndStart } = setup();
    const tickets = ['A', 'B', 'C'].map(join);
    const checked = new Set<string>();
    for (let game = 0; game < 40; game++) {
      watchAndStart();
      while (room.game!.phase !== 'gameOver') {
        vi.advanceTimersByTime(8_000);
        for (const [i, ticket] of tickets.entries()) {
          const waiting = seats.wait(ticket);
          await vi.advanceTimersByTimeAsync(0);
          void seats.wait(ticket);
          const decision = decisionOf(await waiting);
          if (!decision) continue;
          const { phase } = room.game!;
          // 质疑和阻挡的放弃不是公开事件，默认值固定是 pass；其余四种抽着超时，拿真的结果对
          if (phase === 'awaitingChallenge' || phase === 'awaitingBlock') expect(decision.defaultMove).toEqual({ move: 'pass' });
          else if (random(3) === 0) {
            const { move, role, cards } = decision.defaultMove;
            const id = room.game!.players[i].id;
            const before = room.history.length;
            for (const t of tickets) void seats.wait(t); // 都算在线，快进时没人弃权
            vi.advanceTimersByTime(room.getDeadlineMs()!);
            const [event] = room.history.slice(before);
            if (phase === 'choosingAction') expect(event).toMatchObject({ type: 'actionChosen', action: move });
            if (phase === 'showdown') expect(event).toMatchObject({ type: 'challengeResolved', ...(role !== 'random' && { role }) });
            if (phase === 'choosingLoss') expect(event).toMatchObject({ type: 'influenceLost', ...(role !== 'random' && { role }) });
            if (phase === 'choosingExchange') expect(room.getPrivateState(id)!.hand.map((c) => c.role).sort()).toEqual(cards);
            if (role === 'random') expect(decision.options.length).toBeGreaterThan(1);
            checked.add(phase);
            break;
          }
          void seats.act(ticket, decision.id, (decision.options.find((o) => o.move === 'coup') ?? decision.options[random(decision.options.length)]) as Move);
        }
      }
      room.rematch(host.id, 'sock1');
    }
    expect([...checked].sort()).toEqual(['choosingAction', 'choosingExchange', 'choosingLoss', 'showdown']);
  });

  it('响应丢了：用之前的 cursor 重取之后的经过，表态也在；0 是整局', async () => {
    const { seats, join, watchAndStart } = setup();
    const [a, b] = [join('A'), join('B')];
    watchAndStart();
    const first = (await seats.wait(a)) as { cursor: number; decision?: Decision };
    void seats.act(a, first.decision!.id, { move: 'income' });
    await seats.react(b, { kind: 'phrase', phrase: 'sure' });
    void seats.act(b, decisionOf(await seats.wait(b))!.id, { move: 'income' });
    const missed = (await seats.wait(a, undefined, first.cursor)) as { events: object[] };
    expect(missed.events.map((e) => (e as { type: string }).type)).toEqual(['actionChosen', 'coinsChanged', 'reaction', 'actionChosen', 'coinsChanged']);
    expect(await seats.wait(a)).toMatchObject({ events: [] });
    expect(await seats.wait(a, undefined, first.cursor)).toMatchObject({ events: missed.events });
    expect(await seats.wait(a, undefined, 0)).toMatchObject({ events: missed.events });
  });

  it('没有 AI 玩家的牌局：时限照旧，不记胜场', () => {
    const { room, host } = setup();
    const bob = room.addPlayer('Bob', 'sock2');
    room.startGame(host.id, 'sock1');
    expect(room.getDeadlineMs()).toBe(60_000);
    room.leavePlayer(bob.id, 'sock2');
    expect(room.game!.phase).toBe('gameOver');
    expect(room.playerList.every((p) => p.wins === undefined)).toBe(true);
  });
});
