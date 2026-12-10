import { afterEach, describe, expect, it, vi } from 'vitest';
import { Room } from './room.ts';
import type { GameRepository } from './repository.ts';

describe('本局战报', () => {
  afterEach(() => vi.useRealTimers());

  it('牌局结束后按名次列出每人的声称、被抓到诈唬、质疑和质疑成功', () => {
    vi.useFakeTimers();
    const repo = { save: vi.fn(), delete: vi.fn() } as unknown as GameRepository;
    const room = new Room('ABC123', '', repo, { onBroadcast: vi.fn(), onEmpty: vi.fn(), onReaction: vi.fn(), onShowdownFocus: vi.fn() }, {
      startingPlayerRandom: () => 0,
      hands: [['duke', 'contessa'], ['captain', 'captain'], ['assassin', 'ambassador']],
    });
    const [alice, bob, cara] = ['Alice', 'Bob', 'Cara'].map((name, i) => room.addPlayer(name, `s${i}`));
    room.startGame(alice.id, 's0');
    const card = (id: string, role: string) => room.game!.players.find((p) => p.id === id)!.hand.find((c) => c.role === role)!.id;

    // Alice 真有公爵征税，Bob 质疑输了
    room.dispatch(alice.id, 's0', { type: 'chooseAction', action: 'tax' });
    room.dispatch(bob.id, 's1', { type: 'challenge' });
    room.dispatch(alice.id, 's0', { type: 'revealShowdownCard', cardId: card(alice.id, 'duke') });
    room.dispatch(bob.id, 's1', { type: 'resolveLoss', cardId: card(bob.id, 'captain') });
    // Bob 诈称公爵征税，Cara 质疑抓到，Bob 出局
    room.dispatch(bob.id, 's1', { type: 'chooseAction', action: 'tax' });
    room.dispatch(cara.id, 's2', { type: 'challenge' });
    room.dispatch(bob.id, 's1', { type: 'revealShowdownCard', cardId: card(bob.id, 'captain') });
    // Cara 拿外援，Alice 声称公爵阻挡，没人质疑
    room.dispatch(cara.id, 's2', { type: 'chooseAction', action: 'foreignAid' });
    room.dispatch(alice.id, 's0', { type: 'block', role: 'duke' });
    room.dispatch(cara.id, 's2', { type: 'passChallenge' });
    expect(room.game!.currentPlayerId).toBe(alice.id);
    expect(room.getRecap()).toBeNull();
    // Alice 离开房间弃权，Cara 获胜
    room.leavePlayer(alice.id, 's0');

    expect(room.getRecap()).toEqual([
      { playerId: cara.id, claims: 0, caughtBluffing: 0, challenges: 1, challengesWon: 1 },
      { playerId: alice.id, claims: 2, caughtBluffing: 0, challenges: 0, challengesWon: 0 },
      { playerId: bob.id, claims: 1, caughtBluffing: 1, challenges: 1, challengesWon: 0 },
    ]);
  });
});
