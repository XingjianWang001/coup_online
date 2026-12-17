// 教程（ADR 0018）：隐藏房间里照剧本走的一局，你对 Ada 和 Alan，一直打到你获胜
import { assert, afterEach, describe, expect, it, vi } from 'vitest';
import type { GameEvent, Role } from '@coup/engine';
import { DISCONNECT_GRACE_MS, TUTORIAL_LESSONS, TUTORIAL_STEPS, type TutorialLesson } from '@coup/shared';
import { Room } from './room.ts';
import type { GameIntent } from './computer.ts';
import { pushJoined } from './push.ts';
import type { GameRepository } from './repository.ts';

function tutorialRoom(lesson: TutorialLesson = 0) {
  vi.useFakeTimers();
  const repo = { save: vi.fn(), delete: vi.fn() } as unknown as GameRepository;
  const events = { onBroadcast: vi.fn(), onEmpty: vi.fn(), onReaction: vi.fn(), onShowdownFocus: vi.fn(), onGameSummary: vi.fn() };
  // 随机源都给极端值：教程不该用到它们，用到了也不能改变剧本
  const room = new Room('ABC123', '', repo, events, { startingPlayerRandom: () => 0.999_999, computerRandom: () => 0, speechRandom: () => 0 });
  const me = room.seatTutorial('sock1', lesson);
  room.startGame(me.id, 'sock1');
  const card = (role: Role) => room.getPrivateState(me.id)!.hand.find((c) => c.role === role)!.id;
  const seat = (name: string) => room.playerList.find((p) => p.name === name)!.id;
  const act = (intent: GameIntent) => room.dispatch(me.id, 'sock1', intent);
  // 按「继续」，再等电脑玩家出完招、停到下一步
  const next = () => {
    const step = room.tutorialStep;
    room.continueTutorial(me.id, 'sock1');
    for (let i = 0; i < 10 && room.tutorialStep === step; i++) vi.advanceTimersByTime(1_000);
  };
  return { room, me, events, repo, card, seat, act, next };
}

// 你这一侧的整局：每个决定之间不用你决定的步骤都按「继续」
function playToWin(t: ReturnType<typeof tutorialRoom>) {
  const { act, next, card, seat } = t;
  next(); // 发牌
  act({ type: 'chooseAction', action: 'income' });
  next(); // Ada 外援
  act({ type: 'block', role: 'duke' });
  next(); // 没人质疑你的阻挡；Alan 声称公爵征税
  act({ type: 'challenge' });
  next(); // Alan 没有公爵
  act({ type: 'chooseAction', action: 'assassinate', targetId: seat('Ada') });
  next(); // Ada 质疑你的刺客
  act({ type: 'revealShowdownCard', cardId: card('assassin') });
  next(); // Ada 一次丢两点出局；Alan 收入
  act({ type: 'chooseAction', action: 'exchange' });
  next(); // Alan 不质疑
  act({ type: 'resolveExchange', keepIds: [card('duke'), card('assassin')] });
  next(); // Alan 收入
  act({ type: 'chooseAction', action: 'steal', targetId: seat('Alan') });
  next(); // Alan 质疑你的队长
  act({ type: 'revealShowdownCard', cardId: card('assassin') });
  next(); // Alan 暗杀你
  act({ type: 'passChallenge' });
  act({ type: 'block', role: 'contessa' });
  next(); // Alan 不质疑你的女伯爵
  for (let i = 0; i < 3; i++) {
    act({ type: 'chooseAction', action: 'tax' });
    next(); // Alan 不质疑，收入
  }
  act({ type: 'chooseAction', action: 'coup', targetId: seat('Alan') });
  next(); // Alan 失去最后一点影响力
}

// 第二夜（读声称）你这一侧的整局。每一步后面写着这时的金币（你 / Ada / Alan）
function playNightTwo(t: ReturnType<typeof tutorialRoom>) {
  const { act, next, card, seat } = t;
  next(); // 发牌：你两张刺客
  act({ type: 'chooseAction', action: 'foreignAid' });
  next(); // Ada 声称公爵阻挡外援
  act({ type: 'passChallenge' }); // 没把握，放过
  next(); // 阻挡成立；Ada 声称队长偷 Alan（2/2/2）
  act({ type: 'passChallenge' }); // 不是冲你来的
  next(); // Alan 不质疑也不阻挡，被偷走 2 金币；他声称大使交换（2/4/0）
  act({ type: 'challenge' }); // 当众没挡过，又声称能挡的大使：矛盾
  next(); // Alan 翻出刺客，被抓到诈唬
  act({ type: 'chooseAction', action: 'income' }); // 3 张刺客都有了下落（3/4/0）
  next(); // Ada 声称刺客暗杀你（3/1/0）
  act({ type: 'challenge' }); // 确定的诈唬
  next(); // Ada 翻出队长；暗杀作废、退还；Alan 收入（3/4/1）
  act({ type: 'chooseAction', action: 'assassinate', targetId: seat('Ada') }); // 0/4/1
  next(); // Alan 质疑你的刺客
  act({ type: 'revealShowdownCard', cardId: card('assassin') });
  next(); // Alan 出局；Ada 挡不了暗杀，也出局
}

describe('Room 教程', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('坐好普通强度的 Ada 和 Alan，由你先手，不对外', () => {
    const { room, me } = tutorialRoom();
    expect(room.playerList.map((p) => [p.name, p.strength ?? 'human'])).toEqual([
      [me.name, 'human'],
      ['Ada', 'standard'],
      ['Alan', 'standard'],
    ]);
    expect(room.game?.currentPlayerId).toBe(me.id);
    expect(room.tutorialStep).toBe(0);
    expect(() => room.addPlayer('Mallory', 'sock2')).toThrow('roomNotFound');
  });

  it('控制台快照标为教程，普通房间不标', () => {
    const { room, repo, events } = tutorialRoom();
    expect(room.consoleSnapshot()).toMatchObject({ tutorial: true });
    const plain = new Room('DEF456', '', repo, events);
    expect(plain.consoleSnapshot()).toMatchObject({ tutorial: false });
  });

  it('按剧本发全部意图和「继续」，一局走完每个知识点，你获胜；电脑玩家一句表态也不发', () => {
    const t = tutorialRoom();
    const { room, me, events, seat } = t;
    playToWin(t);

    expect(room.game?.winnerId).toBe(me.id);
    expect(room.getDeadlineMs()).toBeNull();
    expect(events.onReaction).not.toHaveBeenCalled();
    expect(events.onShowdownFocus).not.toHaveBeenCalled();

    const ada = seat('Ada');
    const alan = seat('Alan');
    const log = events.onBroadcast.mock.calls.flatMap(([, e]) => e as GameEvent[]);
    const happened = (event: Partial<GameEvent>) => expect(log).toContainEqual(expect.objectContaining(event));
    happened({ type: 'actionChosen', actorId: me.id, action: 'income' });
    happened({ type: 'actionChosen', actorId: ada, action: 'foreignAid' });
    happened({ type: 'blocked', blockerId: me.id, role: 'duke' });
    // 质疑成功：Alan 诈称公爵被抓
    happened({ type: 'challengeResolved', truth: false, claimantId: alan, loserId: alan, role: 'contessa' });
    // 质疑失败：你翻开刺客，Ada 失去影响力，你补到大使；她接着又因暗杀失去一点，一次丢两点出局
    happened({ type: 'challengeResolved', truth: true, claimantId: me.id, loserId: ada, role: 'assassin' });
    expect(log.filter((e) => e.type === 'influenceLost' && e.playerId === ada)).toHaveLength(2);
    happened({ type: 'eliminated', playerId: ada });
    // 诈唬成功：女伯爵阻挡暗杀没人质疑
    happened({ type: 'actionChosen', actorId: alan, action: 'assassinate', targetId: me.id });
    happened({ type: 'blocked', blockerId: me.id, role: 'contessa' });
    happened({ type: 'exchangeDrew', playerId: me.id, count: 2 });
    // 诈唬失败：诈称队长被 Alan 抓到
    happened({ type: 'challengeResolved', truth: false, claimantId: me.id, loserId: me.id });
    happened({ type: 'actionChosen', actorId: me.id, action: 'coup', targetId: alan });
    happened({ type: 'gameOver', winnerId: me.id });
    expect(room.game?.players.find((p) => p.id === me.id)?.revealed.map((c) => c.role)).toEqual(['assassin']);
  });

  it('第二夜从它自己的第一步、照它的起手牌开局，一局走完四个知识点，你获胜', () => {
    const t = tutorialRoom(1);
    const { room, me, events, seat } = t;
    expect(TUTORIAL_STEPS[room.tutorialStep!].id).toBe('nightTwoDeal');
    expect(room.getPrivateState(me.id)!.hand.map((c) => c.role)).toEqual(['assassin', 'assassin']);
    playNightTwo(t);

    expect(TUTORIAL_STEPS[room.tutorialStep!]).toEqual({ id: 'nightTwoWon', end: true });
    expect(room.game?.winnerId).toBe(me.id);
    expect(events.onReaction).not.toHaveBeenCalled();
    const ada = seat('Ada');
    const alan = seat('Alan');
    const log = events.onBroadcast.mock.calls.flatMap(([, e]) => e as GameEvent[]);
    const happened = (event: Partial<GameEvent>) => expect(log).toContainEqual(expect.objectContaining(event));
    // 放过：Ada 的公爵阻挡成立；Alan 当众没挡偷窃
    happened({ type: 'blocked', blockerId: ada, role: 'duke' });
    happened({ type: 'actionChosen', actorId: ada, action: 'steal', targetId: alan });
    happened({ type: 'coinsChanged', playerId: alan, coins: 0 });
    // 矛盾：Alan 诈称大使被抓，亮出第三张刺客
    happened({ type: 'challengeResolved', truth: false, claimantId: alan, loserId: alan, role: 'assassin' });
    // 数牌：Ada 诈称刺客被抓，暗杀作废、金币退还
    happened({ type: 'challengeResolved', truth: false, claimantId: ada, loserId: ada, role: 'captain' });
    happened({ type: 'coinsChanged', playerId: ada, coins: 4 });
    // 代价：Alan 质疑你的刺客输了，出局；暗杀照常让 Ada 出局
    happened({ type: 'challengeResolved', truth: true, claimantId: me.id, loserId: alan, role: 'assassin' });
    happened({ type: 'eliminated', playerId: alan });
    happened({ type: 'eliminated', playerId: ada });
    happened({ type: 'gameOver', winnerId: me.id });
    // 你从没失去影响力；赢下 Alan 的质疑时刺客洗回，补到大使
    expect(room.game?.players.find((p) => p.id === me.id)?.revealed).toEqual([]);
    expect(room.getPrivateState(me.id)!.hand.map((c) => c.role).sort()).toEqual(['ambassador', 'assassin']);
  });

  it('第二夜的起手牌一共只有 3 张刺客：你两张、Alan 一张', () => {
    expect(TUTORIAL_LESSONS[1].hands.flat().filter((role) => role === 'assassin')).toHaveLength(3);
    expect(TUTORIAL_LESSONS[1].hands[0]).toEqual(['assassin', 'assassin']);
  });

  it('走完和中途离开都不写牌局摘要：剧本局不算进胜率', () => {
    const won = tutorialRoom();
    playToWin(won);
    expect(won.room.game?.phase).toBe('gameOver');
    won.room.leavePlayer(won.me.id, 'sock1');
    expect(won.events.onGameSummary).not.toHaveBeenCalled();

    const left = tutorialRoom();
    left.next(); // 发牌
    left.room.leavePlayer(left.me.id, 'sock1');
    expect(left.events.onGameSummary).not.toHaveBeenCalled();
  });

  it('剧本外的意图被拒，错误和不合规则的意图相同，牌局和步骤都不动', () => {
    const { room, me, events, act, next, card, seat } = tutorialRoom();
    // 发牌这一步不用你决定：只能按「继续」
    expect(() => act({ type: 'chooseAction', action: 'income' })).toThrow('invalidGameAction');
    next(); // 发牌
    // 不合规则的意图报的错
    expect(() => act({ type: 'challenge' })).toThrow('invalidGameAction');

    const step = room.tutorialStep;
    const before = structuredClone(room.game);
    events.onBroadcast.mockClear();
    // 这一步该你收入：合规则但不在剧本上的行动、目标都不行，「继续」和表态也不行
    for (const offScript of [
      () => act({ type: 'chooseAction', action: 'tax' }),
      () => act({ type: 'chooseAction', action: 'steal', targetId: seat('Ada') }),
      () => room.continueTutorial(me.id, 'sock1'),
      () => room.react(me.id, 'sock1', { kind: 'phrase', phrase: 'sure' }),
    ]) {
      expect(offScript).toThrow('invalidGameAction');
    }
    expect(room.game).toEqual(before);
    expect(room.tutorialStep).toBe(step);
    expect(events.onBroadcast).not.toHaveBeenCalled();

    // 选牌也锁成剧本上的那一张
    act({ type: 'chooseAction', action: 'income' });
    next(); // Ada 外援
    act({ type: 'block', role: 'duke' });
    next(); // Alan 声称公爵征税
    act({ type: 'challenge' });
    next(); // Alan 没有公爵
    act({ type: 'chooseAction', action: 'assassinate', targetId: seat('Ada') });
    next(); // Ada 质疑你的刺客
    const showdown = structuredClone(room.game);
    expect(() => act({ type: 'revealShowdownCard', cardId: card('duke') })).toThrow('invalidGameAction');
    expect(room.game).toEqual(showdown);
  });

  it('不按「继续」拨多久都不推进、不超时；按下后恰好 1 秒电脑出招，双击不多出', () => {
    const { room, me, act, next } = tutorialRoom();
    next(); // 发牌
    // 轮到你决定时也没有决策倒计时
    vi.advanceTimersByTime(3_600_000);
    expect(room.game?.currentPlayerId).toBe(me.id);
    expect(room.getDeadlineMs()).toBeNull();
    act({ type: 'chooseAction', action: 'income' });

    const step = room.tutorialStep;
    const waiting = structuredClone(room.game);
    vi.advanceTimersByTime(3_600_000);
    expect(room.game).toEqual(waiting);
    expect(room.tutorialStep).toBe(step);

    room.continueTutorial(me.id, 'sock1');
    room.continueTutorial(me.id, 'sock1');
    vi.advanceTimersByTime(999);
    expect(room.game).toEqual(waiting);
    vi.advanceTimersByTime(1);
    expect(room.game?.phase).toBe('awaitingBlock'); // Ada 外援
    expect(room.tutorialStep).toBe(step! + 1);
    // 停在你阻挡的这一步
    vi.advanceTimersByTime(3_600_000);
    expect(room.game?.phase).toBe('awaitingBlock');
  });

  it('凭证重连在宽限期内回到同一步，你的视图带着步骤编号', () => {
    const { room, me, events, act, next } = tutorialRoom();
    next(); // 发牌
    act({ type: 'chooseAction', action: 'income' });
    const step = room.tutorialStep;
    const game = structuredClone(room.game);

    room.markDisconnected(me.id, 'sock1');
    vi.advanceTimersByTime(DISCONNECT_GRACE_MS - 1);
    const back = room.joinPlayer('', 'sock2', me);
    assert(back.kind === 'returning');
    const sent: { to: string; event: string; payload: object }[] = [];
    pushJoined({ to: (to) => ({ emit: (event, payload) => sent.push({ to, event, payload }) }) }, room, back.player, false);

    expect(room.game).toEqual(game);
    expect(sent.find((m) => m.event === 'privateState')?.payload).toMatchObject({ tutorialStep: step });
    vi.advanceTimersByTime(DISCONNECT_GRACE_MS);
    expect(events.onEmpty).not.toHaveBeenCalled();
  });

  it('宽限期过了房间销毁，不走弃权', () => {
    const { room, me, events, repo } = tutorialRoom();
    room.markDisconnected(me.id, 'sock1');
    vi.advanceTimersByTime(DISCONNECT_GRACE_MS);
    expect(events.onEmpty).toHaveBeenCalledWith(room);
    expect(repo.delete).toHaveBeenCalledWith(room.code);
    expect(room.game?.players.every((p) => p.alive)).toBe(true);
  });

  it('离开房间就销毁，不走弃权，剩下的电脑出招也不再发生', () => {
    const { room, me, events, act, next } = tutorialRoom();
    next(); // 发牌
    act({ type: 'chooseAction', action: 'income' });
    room.continueTutorial(me.id, 'sock1'); // Ada 的外援还没出
    room.leavePlayer(me.id, 'sock1');
    expect(events.onEmpty).toHaveBeenCalledWith(room);
    expect(room.game?.players.every((p) => p.alive)).toBe(true);
    events.onBroadcast.mockClear();
    vi.advanceTimersByTime(3_600_000);
    expect(events.onBroadcast).not.toHaveBeenCalled();
  });
});
