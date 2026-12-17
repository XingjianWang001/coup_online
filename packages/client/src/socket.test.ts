import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Socket } from 'socket.io-client';
import { clearIdentity, clearRoomCode, forgetStaleRoomCode, loadIdentity, loadRoomCode, ROOM_CODE_TTL_MS, saveIdentity, saveRoomCode, send } from './socket.ts';

describe('本机保存的身份与房间码', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('打开页面时，上次在房间里已隔了 ROOM_CODE_TTL_MS 就忘掉房间码；旧版本只存了房间码的也忘掉', () => {
    const saved = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => saved.get(k) ?? null,
      setItem: (k: string, v: string) => saved.set(k, v),
      removeItem: (k: string) => saved.delete(k),
    });
    saveRoomCode('ABC123', 0);
    forgetStaleRoomCode(ROOM_CODE_TTL_MS - 1);
    expect(loadRoomCode()).toBe('ABC123');
    forgetStaleRoomCode(ROOM_CODE_TTL_MS);
    expect(loadRoomCode()).toBeNull();
    saved.set('coup_room', 'ABC123');
    expect(loadRoomCode()).toBe('ABC123');
    forgetStaleRoomCode();
    expect(loadRoomCode()).toBeNull();
  });

  it('浏览器禁用存储时读不到按没有处理、写入和清除不抛错', () => {
    const denied = () => { throw new Error('SecurityError'); };
    vi.stubGlobal('localStorage', { getItem: denied, setItem: denied, removeItem: denied });
    expect(loadIdentity()).toBeNull();
    expect(loadRoomCode()).toBeNull();
    expect(() => {
      saveIdentity({ playerId: 'a', name: '张三', secret: 's' });
      saveRoomCode('ABC123');
      clearIdentity();
      clearRoomCode();
    }).not.toThrow();
  });
});

describe('send', () => {
  const fakeSocket = (connected: boolean) => ({ connected, emit: vi.fn() }) as unknown as Socket & { emit: ReturnType<typeof vi.fn> };

  it('断线时丢弃牌局意图，免得重连后先于重新加入补发到不在房间的连接', () => {
    const socket = fakeSocket(false);
    send(socket, { type: 'chooseAction', action: 'income' });
    send(socket, { type: 'continueTutorial' });
    expect(socket.emit).not.toHaveBeenCalled();
  });

  it('断线时只有离开房间照常发出等连上后补发；进房意图不进 socket.io 的缓存', () => {
    const socket = fakeSocket(false);
    expect(send(socket, { type: 'createRoom', name: '张三' })).toBe(false);
    send(socket, { type: 'startSolo', name: '张三', seats: 4, strength: 'standard' });
    send(socket, { type: 'startTutorial', lesson: 0 });
    send(socket, { type: 'joinRoom', roomCode: 'ABC123', name: '张三' });
    expect(socket.emit).not.toHaveBeenCalled();
    send(socket, { type: 'leaveRoom' }); // 服务器对不在房间的连接也回 left，客户端退回入口
    expect(socket.emit).toHaveBeenCalledTimes(1);
  });

  it('在线时直接发出', () => {
    const socket = fakeSocket(true);
    expect(send(socket, { type: 'passChallenge' })).toBe(true);
    expect(socket.emit).toHaveBeenCalledWith('intent', { type: 'passChallenge' });
  });
});
