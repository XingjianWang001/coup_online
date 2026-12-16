// 单人模式（ADR 0017）：一步坐满、不对外、再来一局直接开下一局
import { afterEach, describe, expect, it, vi } from 'vitest';
import { forfeit } from '@coup/engine';
import { Room } from './room.ts';
import type { GameRepository } from './repository.ts';

function soloRoom() {
  vi.useFakeTimers();
  const repo = { save: vi.fn(), delete: vi.fn() } as unknown as GameRepository;
  const events = { onBroadcast: vi.fn(), onEmpty: vi.fn(), onReaction: vi.fn(), onShowdownFocus: vi.fn() };
  const room = new Room('ABC123', '', repo, events, { speechRandom: () => 0.999_999 });
  const me = room.seatSolo('你', 'sock1', 4, 'strong');
  room.startGame(me.id, 'sock1');
  return { room, me, events };
}

describe('Room 单人模式', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('按人数坐满同一强度的电脑玩家，自己当房主', () => {
    const { room, me } = soloRoom();
    expect(room.hostId).toBe(me.id);
    expect(room.playerList.map((p) => p.strength ?? 'human')).toEqual(['human', 'strong', 'strong', 'strong']);
    expect(room.game?.players).toHaveLength(4);
    expect(room.consoleSnapshot().solo).toBe(true);
  });

  it('拒绝新玩家加入，报错和房间不存在相同；凭证重连照常，名字不随客户端带来的昵称改', () => {
    const { room, me } = soloRoom();
    expect(() => room.addPlayer('Mallory', 'sock2')).toThrow('roomNotFound');
    expect(() => room.joinPlayer('Mallory', 'sock2', { id: me.id, secret: 'wrong' })).toThrow('roomNotFound');

    room.markDisconnected(me.id, 'sock1');
    expect(room.joinPlayer('', 'sock3', me)).toMatchObject({ kind: 'returning', player: { id: me.id, name: '你', connected: true } });
  });

  it('再来一局不回大厅阶段，按同样的座位和强度直接开下一局', () => {
    const { room, me, events } = soloRoom();
    room.apply((g) => forfeit(g, me.id));
    events.onBroadcast.mockClear();

    room.rematch(me.id, 'sock1');

    expect(room.gameNumber).toBe(2);
    expect(room.game?.players.map((p) => p.alive)).toEqual([true, true, true, true]);
    expect(room.playerList.map((p) => p.strength ?? 'human')).toEqual(['human', 'strong', 'strong', 'strong']);
    // 每次推送时都已在牌局里：客户端不会闪过大厅阶段
    expect(events.onBroadcast).toHaveBeenCalledWith(room, [expect.objectContaining({ type: 'started' })]);
    expect(events.onBroadcast).toHaveBeenCalledTimes(1);
  });
});
