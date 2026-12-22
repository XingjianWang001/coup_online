import { describe, expect, it } from 'vitest';
import { AI_ACTION_TIMEOUT_MS, AI_WINDOW_TIMEOUT_MS, type MessageFlows, type ServerMessage } from '@coup/shared';
import recorded from '@coup/shared/fixtures/message-flows.json';
import { clockPlaces, closeShowdown, dropMotion, initialSession, lossCause, lossFromCoup, openStages, reduceSession, sessionReducer, type Session, type SessionAction } from './session.ts';

// 服务端真实推送的消息序列，由 server/src/message-flows.test.ts 录下（`pnpm fixtures` 重新生成）。
// 各流程演的是什么见那里的注释
type Flow = keyof MessageFlows;
const flows = recorded as unknown as MessageFlows;

// viewer 在 flow 里收到的消息：after 那一步之后（不给时从头）到 until 那一步为止（含）
function received(flow: Flow, viewer: string, until: string, after?: string): ServerMessage[] {
  const steps = flows[flow];
  const index = (step: string) => {
    const i = steps.findIndex((s) => s.step === step);
    if (i < 0) throw new Error(`${flow} 里没有「${step}」这一步`);
    return i;
  };
  return steps.slice(after === undefined ? 0 : index(after) + 1, index(until) + 1).flatMap((s) => s.to[viewer] ?? []);
}

function run(messages: ServerMessage[], from: Session = initialSession): Session {
  return messages.reduce((s, msg) => reduceSession(s, msg, 0), from);
}

// 本地动作（关闭发牌展示、放出提示条等），按顺序派发
function act(s: Session, ...actions: SessionAction[]): Session {
  return actions.reduce(sessionReducer, s);
}

describe('房间会话', () => {
  const inGame = run(received('duel', 'a', 'a 开局'));
  // 提示条和表态的 id 计数跨会话延续（见下方提示条一节）
  const entry = { ...initialSession, nextNoticeId: expect.any(Number), nextReactionId: expect.any(Number) };
  // a 的回合刚开始，已选了偷窃、还没选目标
  const myTurn = { ...run(received('turns', 'a', 'a 开局')), selectedAction: 'steal' as const };

  it('自己的回合内收到新的牌局状态时保留目标选择', () => {
    // b 断线又重连：每次都给 a 再推一遍牌局状态，回合没变
    expect(run(received('turns', 'a', 'b 重连', 'a 开局'), myTurn).selectedAction).toBe('steal');
  });

  it('默认行动替你收入、轮到下一位后，收起没提交的目标选择', () => {
    expect(run(received('turns', 'a', 'a 超时，默认收入', 'a 开局'), myTurn).selectedAction).toBeNull();
  });

  it('断线重连后即使又轮到自己，也收起离线前的目标选择', () => {
    const choosing = { ...run(received('turns', 'a', 'b 收入')), selectedAction: 'steal' as const };
    const s = run(received('turns', 'a', 'a 重连', 'b 收入'), choosing);
    expect(s.publicState?.currentPlayerId).toBe('a');
    expect(s.selectedAction).toBeNull();
  });

  it('再来一局回到大厅阶段：清空牌桌与选择，保留房间信息', () => {
    const seated = run([{ type: 'tunnelUrl', url: 'https://t' }], run(received('duel', 'b', 'b 加入')));
    // 牌局结束后 b 还选着政变，房主 b 随即再来一局
    const ended = { ...run(received('duel', 'b', 'a 再次断线', 'b 加入'), seated), selectedAction: 'coup' as const };
    const s = run(received('duel', 'b', 'b 再来一局', 'a 再次断线'), ended);
    expect(s).toMatchObject({ roomCode: 'ABC123', tunnelUrl: 'https://t', publicState: null, countdown: null, hand: [], log: [], selectedAction: null, showcase: null });
  });

  it('离开后回到初始会话', () => {
    expect(run([{ type: 'left', reason: 'replaced' }], inGame)).toEqual(entry);
  });

  it('房间已被释放时回到初始会话，其它错误不影响会话', () => {
    expect(run([{ type: 'error', code: 'roomNotFound', inRoom: false }], inGame)).toEqual(entry);
    expect(run([{ type: 'error', code: 'hostOnly', inRoom: true }], inGame).roomCode).toBe('ABC123');
  });

  it('大厅里离线超过宽限期被移出、房主随后开局：重连时自动加入失败，退回入口；房主双击开始的报错不影响会话', () => {
    const lobby = run(received('duel', 'b', 'b 加入'));
    // 服务器顺序：b 的新连接发 joinRoom → 座位已不在、牌局已开始 → 只回一条 error，不发 joined
    expect(run([{ type: 'error', code: 'gameAlreadyStarted', inRoom: false }], lobby)).toEqual(entry);
    // 房主双击「开始」：第一次开局的 gameStarted → publicState → privateState 之后，第二次回 error
    expect(run([{ type: 'error', code: 'gameAlreadyStarted', inRoom: true }], inGame)).toMatchObject({ roomCode: 'ABC123', publicState: inGame.publicState });
  });

  it('开局重置记录，后续事件的记录 id 从 0 递增', () => {
    // b 看完上一局，再来一局开局后两人各收入一次
    const s = run(received('duel', 'b', 'b 收入'));
    expect(s.log.map((e) => e.id)).toEqual([0, 1, 2, 3, 4, 5]);
  });

  it('牌局状态记录收到时刻供倒计时使用', () => {
    // 开局后 a 的回合开始计时
    const msg = received('turns', 'a', 'a 开局').filter((m) => m.type === 'publicState').at(-1)!;
    const { remainingMs, deadlineAt } = msg;
    expect(remainingMs).not.toBeNull();
    expect(reduceSession(initialSession, msg, 42).countdown).toEqual({ remainingMs, deadlineAt, receivedAt: 42 });
  });

  it('有 AI 玩家的牌局带来放宽的时限，每个阶段各用各的', () => {
    expect(run(received('ai', 'a', 'a 开局'))).toMatchObject({ countdown: { limitMs: AI_ACTION_TIMEOUT_MS }, players: [{ id: 'a' }, { id: 'Opus', model: 'test-model' }] });
    expect(run(received('ai', 'a', 'a 征税')).countdown?.limitMs).toBe(AI_WINDOW_TIMEOUT_MS);
  });

  it('开局后收到手牌即发牌展示；刷新重连只收到手牌时不展示', () => {
    const dealt = run(received('duel', 'b', 'b 开局'));
    expect(dealt.hand).toHaveLength(2);
    expect(dealt.showcase).toEqual({ kind: 'deal', cards: dealt.hand });
    // a 重连时 b 又收到一份手牌：展示不变
    expect(run(received('duel', 'b', 'a 在新一局重连', 'b 开局'), dealt).showcase).toEqual(dealt.showcase);
    // a 刷新页面后从空会话重连进这一局
    expect(run(received('duel', 'a', 'a 在新一局重连', 'a 再次断线')).showcase).toBeNull();
  });

  it('离线期间上一局结束、再来一局已开局：重连后不沿用上一局的记录；同一局内重连仍保留', () => {
    const ended = run(received('duel', 'a', 'b 翻开女伯爵，出局'));
    const sameGame = run(received('duel', 'a', 'a 赛后重连', 'b 翻开女伯爵，出局'), ended);
    expect(sameGame.log).toEqual(ended.log);
    // 再次断线后房主 b 再来一局并开局，a 错过 lobby 与 gameStarted
    expect(run(received('duel', 'a', 'a 在新一局重连', 'a 赛后重连'), sameGame).log).toEqual([]);
  });

  it('牌局中有人进来观战：在场的玩家排一条提示，断线重连不再提示，离开后名单清空', () => {
    const before = run(received('bystander', 'a', 'b 失去公爵'));
    const joined = run(received('bystander', 'a', 'd 中途加入观战', 'b 失去公爵'), before);
    expect(joined.spectators).toEqual([{ id: 'd', name: '赵六' }]);
    const spectatorNotices = (s: Session) => [...(s.notice ? [s.notice] : []), ...s.noticeQueue].map((n) => n.descriptor).filter((d) => d.key === 'spectatorJoined');
    expect(spectatorNotices(joined).length - spectatorNotices(before).length).toBe(1);
    const back = run(received('bystander', 'a', 'd 重连', 'd 中途加入观战'), joined);
    expect(spectatorNotices(back)).toEqual(spectatorNotices(joined));
    expect(run(received('bystander', 'a', 'd 离开', 'd 重连'), back).spectators).toEqual([]);
  });

  it('观战的人看到牌桌，没有手牌和发牌展示，也不提示自己进来观战', () => {
    const s = run(received('bystander', 'd', 'd 中途加入观战'));
    expect(s.publicState?.phase).toBe('choosingAction');
    expect(s.publicState?.players.some((p) => p.id === 'd')).toBe(false);
    expect(s).toMatchObject({ hand: [], showcase: null, noticeQueue: [], spectators: [{ id: 'd', name: '赵六' }] });
  });

  it('只观战的房主：开局后看到牌桌、没有手牌和发牌展示，在座的人也不当他是刚进来的；再来一局仍只观战', () => {
    const s = run(received('watch', 'a', 'b 离开'));
    expect(s.publicState?.players.map((p) => p.id)).toEqual(['b', 'Opus']);
    expect(s).toMatchObject({ hand: [], showcase: null, spectators: [{ id: 'a' }] });
    const notices = (x: Session) => [...(x.notice ? [x.notice] : []), ...x.noticeQueue].map((n) => n.descriptor.key);
    expect(notices(run(received('watch', 'b', 'b 收入')))).not.toContain('spectatorJoined');
    const lobby = run(received('watch', 'a', 'a 再来一局'));
    expect(lobby.players.map((p) => [p.id, !!p.watching])).toEqual([['a', true], ['Opus', false]]);
  });

  it('中途进房补发的记录和一路在场的人一样，补发的事件不弹提示、不播动效', () => {
    const s = run(received('bystander', 'd', 'd 中途加入观战'));
    expect(s.log).not.toEqual([]);
    const seated = run(received('bystander', 'a', 'd 中途加入观战'));
    expect(s.log).toEqual(seated.log);
    expect(s.stories).toEqual(seated.stories);
    expect(s.stories.a).toContain('assassin');
    expect(s).toMatchObject({ notice: null, noticeQueue: [], motions: [], heldMotions: [] });
  });

  it('牌局结束或自己被淘汰时，收起仍开着的发牌展示', () => {
    // 牌局结束：a 获胜
    expect(run(received('duel', 'a', 'a 质疑')).showcase).not.toBeNull();
    expect(run(received('duel', 'a', 'b 翻开女伯爵，出局')).showcase).toBeNull();
    // 三人局里 b 出局，牌局继续
    const beforeOut = run(received('trio', 'b', 'c 质疑偷窃'));
    expect(beforeOut.showcase).not.toBeNull();
    const out = run(received('trio', 'b', 'b 翻开最后一张，出局', 'c 质疑偷窃'), beforeOut);
    expect(out.publicState?.phase).toBe('choosingAction');
    expect(out.showcase).toBeNull();
  });
});

describe('对质', () => {
  // a 征税被 b 质疑，a 是被质疑者。a 已收起开局的发牌展示
  const holding = { ...run(received('duel', 'a', 'a 开局')), showcase: null };
  const open = run(received('duel', 'a', 'b 质疑', 'a 开局'), holding);

  it('进入对质即打开舞台：被质疑者记下翻牌前的手牌，旁观者收到同步的悬停牌位', () => {
    expect(open.showdown).toEqual({ challengerId: 'b', claimantId: 'a', role: 'duke', id: expect.any(Number), slots: 2, hand: open.hand, focus: null, reveal: null, newCard: null, suddenDeath: false });
    const watching = run(received('duel', 'b', 'b 质疑'));
    expect(watching.showdown).toMatchObject({ slots: 2, hand: null });
    expect(run([{ type: 'showdownFocus', slot: 0 }], watching).showdown?.focus).toBe(0);
  });

  it('被质疑者在对质中刷新重连，手牌到达后仍能选牌', () => {
    const rejoined = run(received('turns', 'a', 'a 对质中重连', 'a 对质中断线'));
    expect(rejoined.showdown?.hand?.map((c) => c.role)).toEqual(['duke', 'captain']);
  });

  it('旁观对质时断线、离线期间换了一场对质：重连后打开新的对质', () => {
    // 三人局：a 旁观 c 质疑 b 时断线；离线期间 b 属实、c 失去影响力，轮到 c 征税被 b 质疑
    const watching = run(received('trio', 'a', 'c 质疑'));
    expect(watching.showdown).toMatchObject({ challengerId: 'c', claimantId: 'b' });
    const rejoined = run(received('trio', 'a', 'a 重连', 'c 质疑'), watching);
    expect(rejoined.showdown).toMatchObject({ challengerId: 'b', claimantId: 'c', role: 'duke', slots: 1, hand: null, reveal: null });
  });

  it('揭晓动画期间下一场对质也已揭晓：舞台保留第一场的结果，动画播完即收起', () => {
    // 被质疑者切到后台标签页时动画停住，期间又有一场对质开始并结束
    const first = run(received('duel', 'a', 'a 翻开公爵', 'b 质疑'), open);
    const s = run(received('duel', 'a', 'b 翻开女伯爵，出局', 'a 翻开公爵'), first);
    expect(s.showdown?.reveal).toBe(first.showdown?.reveal);
    expect(closeShowdown(s).showdown).toBeNull();
  });

  it('揭晓后舞台留到动画播完；换来的新牌记在原牌位，不再另弹换牌展示', () => {
    const s = run(received('duel', 'a', 'a 翻开公爵', 'b 质疑'), open);
    expect(s.showdown).toMatchObject({ reveal: { slot: 0, role: 'duke', truth: true }, newCard: s.hand[0] });
    expect(s.showdown?.newCard?.id).not.toBe(open.hand[0].id);
    expect(s.showcase).toBeNull();
  });

  it('动画播完关闭舞台时，若下一场对质已经开始则接着打开它', () => {
    // a 的公爵属实：b 失去影响力 → a 征税结算 → 轮到 b 征税，被 a 质疑
    const animating = run(received('duel', 'a', 'a 质疑', 'b 质疑'), open);
    expect(animating.showdown?.reveal).not.toBeNull();
    expect(closeShowdown(animating).showdown).toMatchObject({ challengerId: 'a', claimantId: 'b', role: 'duke', reveal: null });
    expect(closeShowdown(run(received('duel', 'a', 'b 失去刺客', 'b 质疑'), open)).showdown).toBeNull();
  });

  it('对质没有揭晓就结束（被质疑者离开、弃权）时收起舞台', () => {
    expect(run(received('turns', 'b', 'a 对质中重连')).showdown).not.toBeNull();
    expect(run(received('turns', 'b', 'a 对质中离开')).showdown).toBeNull();
  });
});

describe('舞台', () => {
  const closed = { deal: false, showdown: false, loss: false, exchange: false };

  it('开局的发牌展示开着，关闭后收起', () => {
    const dealt = run(received('duel', 'a', 'a 开局'));
    expect(openStages(dealt)).toEqual({ ...closed, deal: true });
    expect(openStages(act(dealt, { type: 'closeShowcase' }))).toEqual(closed);
  });

  it('交换舞台等抽到的牌进了手牌才开，选完收起；别人的屏幕上不开', () => {
    // a 交换：公开状态先到、手牌后到
    const before = act(run(received('seats', 'a', 'a 交换')), { type: 'closeShowcase' });
    const [drew, choosing, hand] = received('seats', 'a', 'b 不质疑交换', 'a 交换');
    expect(openStages(run([drew, choosing], before)).exchange).toBe(false);
    const open = run([drew, choosing, hand], before);
    expect(openStages(open)).toEqual({ ...closed, exchange: true });
    expect(openStages(run(received('seats', 'a', 'a 留下原来的牌', 'b 不质疑交换'), open)).exchange).toBe(false);
    for (const step of ['b 不质疑交换', 'a 留下原来的牌']) expect(openStages(run(received('seats', 'b', step))).exchange).toBe(false);
  });

  it('轮到自己选要失去的牌时开失去影响力舞台，选完收起；旁观者不开', () => {
    const choosing = act(run(received('bystander', 'b', 'b 不阻挡暗杀')), { type: 'closeShowcase' });
    expect(openStages(choosing)).toEqual({ ...closed, loss: true });
    expect(openStages(run(received('bystander', 'b', 'b 失去公爵', 'b 不阻挡暗杀'), choosing)).loss).toBe(false);
    for (const viewer of ['a', 'c']) expect(openStages(run(received('bystander', viewer, 'b 不阻挡暗杀'))).loss).toBe(false);
  });

  it('对质舞台还开着时不开失去影响力舞台，舞台播完才开', () => {
    // 三人局：c 质疑 b 的公爵，b 翻开公爵属实，轮到 c 选要失去的牌
    const revealed = act(run(received('trio', 'c', 'b 翻开公爵')), { type: 'closeShowcase' });
    expect(revealed.publicState).toMatchObject({ phase: 'choosingLoss', lossPlayerId: 'c' });
    expect(openStages(revealed)).toEqual({ ...closed, showdown: true });
    expect(openStages(act(revealed, { type: 'closeShowdown' }))).toEqual({ ...closed, loss: true });
  });
});

describe('决策倒计时', () => {
  it('发牌展示里只在轮到自己时显示，开着时控制区不显示', () => {
    expect(clockPlaces(run(received('duel', 'a', 'a 开局')))).toEqual({ deal: true, showdown: false, loss: false, exchange: false, controls: false, panel: true });
    expect(clockPlaces(run(received('duel', 'b', 'a 开局')))).toEqual({ deal: false, showdown: false, loss: false, exchange: false, controls: false, panel: false });
    expect(clockPlaces(act(run(received('duel', 'b', 'a 开局')), { type: 'closeShowcase' }))).toMatchObject({ controls: true });
  });

  it('对质舞台里只在对质阶段显示，揭晓后不显示', () => {
    const challenged = act(run(received('duel', 'b', 'b 质疑')), { type: 'closeShowcase' });
    expect(clockPlaces(challenged)).toMatchObject({ showdown: true, controls: false });
    expect(clockPlaces(run(received('duel', 'b', 'a 翻开公爵', 'b 质疑'), challenged))).toMatchObject({ showdown: false, controls: false });
  });

  it('私下选牌的舞台总是显示，控制区照常显示', () => {
    const choosing = act(run(received('bystander', 'b', 'b 不阻挡暗杀')), { type: 'closeShowcase' });
    expect(clockPlaces(choosing)).toEqual({ deal: false, showdown: false, loss: true, exchange: false, controls: true, panel: true });
  });

  it('规则中心和设置里只在等自己作决定时显示', () => {
    const panel = (viewer: string, until: string) => clockPlaces(run(received('bystander', viewer, until))).panel;
    expect(panel('a', 'b 加入')).toBe(false); // 大厅阶段
    expect([panel('a', 'a 开局'), panel('b', 'a 开局')]).toEqual([true, false]); // 轮到 a 选行动
    expect([panel('a', 'a 暗杀 b'), panel('b', 'a 暗杀 b'), panel('c', 'a 暗杀 b')]).toEqual([false, true, true]); // 问询窗口不等声称者
    expect([panel('b', 'b 不质疑暗杀'), panel('c', 'b 不质疑暗杀')]).toEqual([false, true]); // 已放弃的不再等
    expect([panel('b', 'c 不质疑暗杀'), panel('c', 'c 不质疑暗杀')]).toEqual([true, false]); // 进入阻挡窗口，只等目标
    expect([panel('b', 'b 不阻挡暗杀'), panel('c', 'b 不阻挡暗杀')]).toEqual([true, false]); // b 选失去的影响力
  });
});

describe('提示条', () => {
  const queued = (s: Session) => s.noticeQueue.map((n) => n.descriptor);
  const release: SessionAction = { type: 'releaseNotice' };

  it('开局排入「牌局开始」；发牌展示开着时先不放，关闭后才放', () => {
    const dealt = run(received('duel', 'a', 'a 开局'));
    expect(queued(dealt)).toEqual([{ key: 'gameStarted' }]);
    expect(act(dealt, release).notice).toBeNull();
    const s = act(dealt, { type: 'closeShowcase' }, release);
    expect(s.notice?.descriptor).toEqual({ key: 'gameStarted' });
    expect(s.noticeQueue).toEqual([]);
  });

  it('再来一局开局时清空上一局没放完的提示条', () => {
    const ended = run(received('duel', 'b', 'b 再来一局'));
    expect(ended.noticeQueue).not.toEqual([]);
    expect(queued(run(received('duel', 'b', 'b 开局', 'b 再来一局'), ended))).toEqual([{ key: 'gameStarted' }]);
  });

  it('选完要失去的牌后排入「失去影响力」；自己弃的不提示', () => {
    expect(queued(run(received('bystander', 'a', 'b 失去公爵'))).at(-1)).toEqual({ key: 'influenceLostNotice', playerId: 'b' });
    expect(queued(run(received('bystander', 'b', 'b 失去公爵')))).not.toContainEqual({ key: 'influenceLostNotice', playerId: 'b' });
  });

  it('同一批里先失去影响力、再被淘汰时只报淘汰；对质舞台开着时排着不放，播完后按顺序放出', () => {
    const before = act(run(received('trio', 'a', 'c 质疑偷窃')), { type: 'closeShowcase' });
    const out = run(received('trio', 'a', 'b 翻开最后一张，出局', 'c 质疑偷窃'), before);
    expect(queued(out).slice(before.noticeQueue.length)).toEqual([{ key: 'playerEliminated', playerId: 'b' }]);
    expect(act(out, release)).toEqual(out);
    const released = act(out, { type: 'closeShowdown' }, release);
    expect(released.notice).toEqual(out.noticeQueue[0]);
    expect(released.noticeQueue).toEqual(out.noticeQueue.slice(1));
  });

  it('终局那一批不排提示条', () => {
    const before = run(received('duel', 'a', 'b 征税'));
    expect(run(received('duel', 'a', 'b 翻开女伯爵，出局', 'b 征税'), before).noticeQueue).toEqual(before.noticeQueue);
  });

  it('一条滑走后才放下一条；到点收起只收起仍在显示的那一条', () => {
    // a 看着 b 失去刺客：队列里是「牌局开始」和「b 失去影响力」
    const s = act(run(received('duel', 'a', 'b 失去刺客')), { type: 'closeShowcase' }, { type: 'closeShowdown' });
    const first = act(s, release);
    expect(act(first, release)).toEqual(first);
    const second = act(first, { type: 'dismissNotice', id: first.notice!.id }, release);
    expect(second.notice?.descriptor).toEqual({ key: 'influenceLostNotice', playerId: 'b' });
    // 上一条的计时器晚到：不误收刚顶上来的这一条
    expect(act(second, { type: 'dismissNotice', id: first.notice!.id })).toEqual(second);
    expect(act(second, { type: 'dismissNotice', id: second.notice!.id }).notice).toBeNull();
  });

  it('离开或重连时清空提示条', () => {
    const showing = act(run(received('duel', 'a', 'b 失去刺客')), { type: 'closeShowcase' }, { type: 'closeShowdown' }, release);
    const rejoined = run(received('duel', 'a', 'a 赛后重连', 'a 赛后断线'), run(received('duel', 'a', 'a 赛后断线')));
    expect(showing.notice).not.toBeNull();
    expect(run([{ type: 'left', reason: 'left' }], showing)).toMatchObject({ notice: null, noticeQueue: [] });
    expect(rejoined).toMatchObject({ notice: null, noticeQueue: [] });
  });

  it('离开或重连后新的提示条与表态不沿用旧 id：旧的可能还在滑走，同 id 不会重新挂载', () => {
    const say: ServerMessage = { type: 'reaction', playerId: 'b', reaction: { kind: 'phrase', phrase: 'doubt' } };
    const showing = run([say], act(run(received('duel', 'a', 'b 失去刺客')), { type: 'closeShowcase' }, { type: 'closeShowdown' }, release));
    const oldNoticeIds = [showing.notice, ...showing.noticeQueue].map((n) => n!.id);
    const left = run([{ type: 'left', reason: 'left' }], showing);
    const again = run([say], act(run(received('duel', 'a', 'a 开局'), left), { type: 'closeShowcase' }, release));
    expect(oldNoticeIds).not.toContain(again.notice!.id);
    expect(again.reactions.b.id).not.toBe(showing.reactions.b.id);
    const offline = run([say], run(received('duel', 'a', 'a 赛后断线')));
    const rejoined = run([say], run(received('duel', 'a', 'a 赛后重连', 'a 赛后断线'), offline));
    expect(rejoined.reactions.b.id).not.toBe(offline.reactions.b.id);
  });
});

describe('表态', () => {
  // reaction 由传输层单发，不经过 publish()，可以手写
  const say = (playerId: string, phrase: 'doubt' | 'sure'): ServerMessage => ({ type: 'reaction', playerId, reaction: { kind: 'phrase', phrase } });
  const inGame = run(received('duel', 'a', 'a 开局'));
  const phrases = (s: Session) => Object.fromEntries(Object.entries(s.reactions).map(([id, b]) => [id, b.reaction.kind === 'phrase' && b.reaction.phrase]));

  it('同一座位新的表态替换旧的；最近一条留给读屏', () => {
    const s = run([say('b', 'doubt'), say('a', 'sure'), say('b', 'sure')], inGame);
    expect(phrases(s)).toEqual({ a: 'sure', b: 'sure' });
    expect(s.latestReaction).toMatchObject({ playerId: 'b', id: s.reactions.b.id });
  });

  it('到点只收起仍是自己的那一条，读屏的最近一条随它清掉', () => {
    const first = run([say('b', 'doubt')], inGame);
    const replaced = run([say('b', 'sure')], first);
    // 旧的那条到点：不误删刚顶上来的
    expect(act(replaced, { type: 'dismissReaction', playerId: 'b', id: first.reactions.b.id })).toEqual(replaced);
    const expired = act(replaced, { type: 'dismissReaction', playerId: 'b', id: replaced.reactions.b.id });
    expect(expired.reactions).toEqual({});
    expect(expired.latestReaction).toBeNull();
  });

  it('别人的表态到点不清掉读屏的最近一条', () => {
    const s = run([say('a', 'sure'), say('b', 'doubt')], inGame);
    const expired = act(s, { type: 'dismissReaction', playerId: 'a', id: s.reactions.a.id });
    expect(phrases(expired)).toEqual({ b: 'doubt' });
    expect(expired.latestReaction).toEqual(s.latestReaction);
  });

  it('玩家点掉时不论是哪一条都收起', () => {
    const s = run([say('b', 'doubt'), say('b', 'sure')], inGame);
    expect(act(s, { type: 'dismissReaction', playerId: 'b' })).toMatchObject({ reactions: {}, latestReaction: null });
  });

  it('开局、离开和重连时清空', () => {
    const ended = run([say('a', 'sure')], run(received('duel', 'b', 'b 再来一局')));
    expect(run(received('duel', 'b', 'b 开局', 'b 再来一局'), ended)).toMatchObject({ reactions: {}, latestReaction: null });
    expect(run([{ type: 'left', reason: 'left' }], ended)).toMatchObject({ reactions: {}, latestReaction: null });
    const offline = run([say('b', 'sure')], run(received('duel', 'a', 'a 赛后断线')));
    expect(run(received('duel', 'a', 'a 赛后重连', 'a 赛后断线'), offline)).toMatchObject({ reactions: {}, latestReaction: null });
  });
});

describe('教程', () => {
  it('停在剧本的哪一步跟着手牌到；教程外没有这一步', () => {
    expect(run(received('tutorial', 'a', 'a 开教程')).tutorialStep).toBe(0);
    expect(run(received('tutorial', 'a', 'a 继续：Ada 外援')).tutorialStep).toBe(3);
    expect(run(received('duel', 'a', 'a 开局')).tutorialStep).toBeNull();
  });

  it('断线重连时 joined 先到，手牌之前也不丢掉这一步', () => {
    let s = run(received('tutorial', 'a', 'a 断线'));
    for (const msg of received('tutorial', 'a', 'a 重连', 'a 断线')) {
      s = reduceSession(s, msg, 0);
      expect(s.tutorialStep, msg.type).toBe(3);
    }
  });

  // 「继续」按过的记号留过了进房，「继续」就一直置灰、教程卡住：断线时按下（被 send 丢弃）、重开一次教程撞上同号的步
  it('「继续」按过的记号在每次（重新）进房时清掉', () => {
    const offline = act(run(received('tutorial', 'a', 'a 断线')), { type: 'continueTutorial' });
    expect(offline.continuedStep).toBe(3);
    expect(run(received('tutorial', 'a', 'a 重连', 'a 断线'), offline).continuedStep).toBeNull();
    const atDeal = act(run(received('tutorial', 'a', 'a 开教程')), { type: 'continueTutorial' });
    expect(run(received('tutorial', 'a', 'a 开教程'), atDeal).continuedStep).toBeNull();
  });
});

describe('座位动效', () => {
  // 两人局，自己是 a（手里女伯爵 + 公爵），开局金币 a 1、b 2
  const upTo = (step: string) => run(received('seats', 'a', step));
  const brief = (s: Session) => s.motions.map(({ id: _id, ...m }) => m);
  const coins = (s: Session) => brief(s).filter((m) => m.kind === 'coins');
  const ghosts = (s: Session, playerId: string) => s.motions.filter((m) => m.kind === 'ghost' && m.playerId === playerId);

  it('金币差额按变化前的状态计算，0 不显示', () => {
    // b 偷走 a 的 2 枚
    const robbed = upTo('a 不阻挡偷窃');
    expect(coins(robbed)).toContainEqual({ playerId: 'a', kind: 'coins', delta: -2, total: 0, to: 'b' });
    expect(coins(robbed)).toContainEqual({ playerId: 'b', kind: 'coins', delta: 2, total: 4, from: 'a' });
    // b 偷窃没钱的 a：两人金币都没变，不新增金币动效
    expect(coins(upTo('a 不阻挡落空的偷窃'))).toEqual(coins(upTo('a 不质疑落空的偷窃')));
  });

  it('同一座位的新动效替换还没播完的旧动效', () => {
    expect(coins(upTo('a 收入'))).toEqual([{ playerId: 'a', kind: 'coins', delta: 1, total: 2 }]);
    expect(coins(upTo('a 不阻挡偷窃')).filter((m) => m.playerId === 'a')).toEqual([{ playerId: 'a', kind: 'coins', delta: -2, total: 0, to: 'b' }]);
  });

  it('偷窃的两条金币动效各记对方，金币从被偷者飞向偷窃者；别的金币变动不带方向', () => {
    // a 偷回 b 的 2 枚：方向反过来
    expect(coins(upTo('b 不阻挡偷窃'))).toEqual(expect.arrayContaining([
      { playerId: 'b', kind: 'coins', delta: -2, total: 2, to: 'a' },
      { playerId: 'a', kind: 'coins', delta: 2, total: 2, from: 'b' },
    ]));
    // 诈唬暗杀被拆穿、退回的 3 枚：不是偷窃
    expect(coins(closeShowdown(upTo('b 翻开队长')))).toContainEqual({ playerId: 'b', kind: 'coins', delta: 3, total: 4 });
  });

  it('新声称才放背后灵：故事里已有的角色不重放，实际交换后从头讲', () => {
    expect(brief(upTo('b 偷窃 a'))).toContainEqual({ playerId: 'b', kind: 'ghost', role: 'captain', honest: false });
    // b 第二次声称队长：故事里已有，b 的背后灵还是上次的刺客
    expect(ghosts(upTo('b 再偷窃 a'), 'b')).toEqual(ghosts(upTo('a 不阻挡再偷窃'), 'b'));
    expect(ghosts(upTo('b 再偷窃 a'), 'b')).toMatchObject([{ role: 'assassin' }]);
    // a 声称大使交换、实际交换后故事从头讲，之后又声称队长；再声称大使时重新放背后灵
    const again = upTo('a 再交换');
    expect(ghosts(again, 'a')).not.toEqual(ghosts(upTo('a 不阻挡再偷窃'), 'a'));
    expect(ghosts(again, 'a')).toMatchObject([{ role: 'ambassador', honest: false }]);
  });

  it('阻挡也是声称；自己手里有这张才算真声称', () => {
    expect(brief(upTo('a 以公爵阻挡'))).toContainEqual({ playerId: 'a', kind: 'ghost', role: 'duke', honest: true });
    expect(brief(upTo('a 偷窃 b'))).toContainEqual({ playerId: 'a', kind: 'ghost', role: 'captain', honest: false });
  });

  it('对质那一批的动效等舞台收起后才放出来', () => {
    // b 诈唬暗杀被 a 质疑，翻开队长：退回的 3 枚金币和失去影响力同一批到达
    const resolved = upTo('b 翻开队长');
    expect(coins(resolved)).not.toContainEqual({ playerId: 'b', kind: 'coins', delta: 3, total: 4 });
    expect(coins(closeShowdown(resolved))).toContainEqual({ playerId: 'b', kind: 'coins', delta: 3, total: 4 });
  });

  it('播完的动效可以移除；重连不补播，开新局清空故事', () => {
    const s = upTo('b 偷窃 a');
    const [ghost] = ghosts(s, 'b');
    expect(ghosts(dropMotion(s, ghost.id), 'b')).toEqual([]);
    const ended = run(received('duel', 'a', 'a 赛后断线'));
    expect(ended.motions).not.toEqual([]);
    expect(run(received('duel', 'a', 'a 赛后重连', 'a 赛后断线'), ended).motions).toEqual([]);
    // a 上一局声称过公爵；b 看到再来一局后 a 又声称公爵，重新放背后灵
    expect(brief(run(received('duel', 'b', 'a 新一局征税')))).toContainEqual({ playerId: 'a', kind: 'ghost', role: 'duke', honest: false });
  });
});

describe('政变', () => {
  // 两人局，自己是被政变的 b；a 两次攒够金币对 b 政变
  const coups = (s: Session) => s.motions.filter((m) => m.kind === 'coup');
  const struck = run(received('coup', 'b', 'a 政变 b'));

  it('发起者的座位每次政变都放背后灵，不看故事', () => {
    const [first] = coups(struck);
    expect(first).toMatchObject({ playerId: 'a', targetId: 'b' });
    const again = coups(run(received('coup', 'b', 'a 再政变 b', 'a 政变 b'), dropMotion(struck, first.id)));
    expect(again).toMatchObject([{ playerId: 'a' }]);
    expect(again[0].id).not.toBe(first.id);
  });

  it('被政变的人等背后灵收掉才看到选牌界面', () => {
    expect(openStages(struck).loss).toBe(false);
    expect(openStages(act(struck, { type: 'motionDone', id: coups(struck)[0].id })).loss).toBe(true);
  });

  it('只有被政变的选牌算政变：被暗杀、质疑失败的不算，也不用等', () => {
    expect(lossFromCoup(struck.publicState!)).toBe(true);
    const assassinated = run(received('bystander', 'b', 'b 不阻挡暗杀'));
    expect(openStages(assassinated).loss).toBe(true);
    expect(lossFromCoup(assassinated.publicState!)).toBe(false);
    // b 质疑 a 的征税失败：舞台收起后轮到 b 选牌
    const caught = closeShowdown(run(received('duel', 'b', 'a 翻开公爵')));
    expect(openStages(caught).loss).toBe(true);
    expect(lossFromCoup(caught.publicState!)).toBe(false);
  });

  it('选牌舞台的标题按原因：被政变、被暗杀、质疑失败', () => {
    expect(lossCause(struck)).toEqual({ kind: 'coup', by: 'a' });
    expect(lossCause(run(received('bystander', 'b', 'b 不阻挡暗杀')))).toEqual({ kind: 'assassinate', by: 'a' });
    expect(lossCause(closeShowdown(run(received('duel', 'b', 'a 翻开公爵'))))).toEqual({ kind: 'challenge', role: 'duke' });
    // 不是自己在选牌时没有原因
    expect(lossCause(run(received('bystander', 'a', 'b 不阻挡暗杀')))).toBeNull();
  });

  // 匕首只落在刺杀得手造成的那次弃牌上（App 按 lossCause 是暗杀来播）
  it('刺杀得手时被刺的人选牌带落刀；被阻挡、被拆穿时不用选牌', () => {
    expect(lossCause(run(received('bystander', 'b', 'b 不阻挡暗杀')))?.kind).toBe('assassinate');
    expect(openStages(run(received('stab', 'b', 'a 不质疑阻挡'))).loss).toBe(false);
    // a 质疑 b 的暗杀，b 没有刺客：翻牌就丢了那张，a 不用选牌
    expect(openStages(closeShowdown(run(received('seats', 'a', 'b 翻开队长')))).loss).toBe(false);
  });

  it('质疑暗杀失败时，先为质疑丢的那张不带落刀，接着为暗杀丢的那张带', () => {
    const challengeLost = closeShowdown(run(received('stab', 'b', 'a 翻开刺客')));
    expect(lossCause(challengeLost)).toEqual({ kind: 'challenge', role: 'assassin' });
    expect(lossCause(run(received('stab', 'b', 'b 不阻挡暗杀', 'a 翻开刺客'), challengeLost))).toEqual({ kind: 'assassinate', by: 'a' });
  });
});
