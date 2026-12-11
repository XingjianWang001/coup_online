import { expect, it } from 'vitest';
import { followToySafeArea, inviteLink, toyNickname, toyPicture, toyQrCode, toyShare } from './edition.ts';
import { normalizeRoomCode } from './Entry.tsx';
import type { MessageFlows } from '@coup/shared';
import recorded from '@coup/shared/fixtures/message-flows.json';
import { strongSoloWin, toyLeaderboard, toyRecordStrongWin } from './edition.ts';
import { initialSession, reduceSession } from './session.ts';

it('加入链接：网站版是给的地址，Toy 版是 B站 上套着这个包的那个页面，都把房间码跟在 ?room= 后面', () => {
  const web = inviteLink('https://example.com', 'AB12CD', false);
  expect(web).toBe('https://example.com?room=AB12CD');
  const toy = inviteLink(null, 'AB12CD', true, '/toy/court-eve/index.html');
  expect(toy).toBe('https://www.bilibili.com/toy/court-eve/index.html?room=AB12CD');
  expect(normalizeRoomCode(web)).toBe('AB12CD');
  expect(normalizeRoomCode(toy)).toBe('AB12CD');
  // 本机页面还没开隧道：网站版没有链接可给
  expect(inviteLink(null, 'AB12CD', false)).toBe('');
});

it('B站 App 里的分享给平台的是相对这个 Toy 的路径，带着房间码；不支持分享的地方没有这个按钮', async () => {
  const shared: string[] = [];
  const sdk = (supported: boolean) => ({ isSupport: async () => supported, getUserProfile: async () => ({}), share: async ({ path }: { path: string }) => void shared.push(path), onContainerChange: () => () => {} });
  (await toyShare(sdk(true)))?.('AB12CD');
  expect(shared).toEqual(['index.html?room=AB12CD']);
  expect(await toyShare(sdk(false))).toBeNull();
  expect(await toyShare(undefined)).toBeNull();
});

it('战绩图在 B站 App 里交给平台分享、存相册，只给支持的那几样；SDK 不在或出错时一样都没有', async () => {
  const calls: string[] = [];
  const sdk = (supported: string[]) => ({
    isSupport: async (ability: string) => supported.includes(ability),
    sharePicture: async ({ base64Data }: { base64Data: string }) => void calls.push(`share ${base64Data}`),
    saveImageToAlbum: async ({ base64Data }: { base64Data: string }) => (calls.push(`save ${base64Data}`), { localPath: '/x.png' }),
  });
  const both = await toyPicture(sdk(['sharePicture', 'saveImageToAlbum']));
  await both.share?.('data:image/png;base64,AA');
  await both.save?.('data:image/png;base64,BB');
  expect(calls).toEqual(['share data:image/png;base64,AA', 'save data:image/png;base64,BB']);
  expect(Object.keys(await toyPicture(sdk(['sharePicture'])))).toEqual(['share']);
  expect(await toyPicture(sdk([]))).toEqual({});
  expect(await toyPicture(undefined)).toEqual({});
  expect(await toyPicture({ ...sdk([]), isSupport: () => Promise.reject(new Error('[ToySDK] boom')) })).toEqual({});
});

it('房间二维码向平台要的是和分享同一个路径的图；不支持或要不到时大厅没有这个按钮', async () => {
  const asked: { path: string; size: number }[] = [];
  const sdk = (supported: boolean, base64: string) => ({
    isSupport: async (ability: string) => supported && ability === 'getQrCode',
    getQrCode: async (req: { path: string; size: number }) => (asked.push(req), { base64 }),
  });
  expect(await (await toyQrCode(sdk(true, 'data:image/png;base64,AAAA')))?.('AB12CD')).toBe('data:image/png;base64,AAAA');
  expect(asked).toEqual([{ path: 'index.html?room=AB12CD', size: 480 }]);
  // 只给了编码本身也能当 img.src
  expect(await (await toyQrCode(sdk(true, 'AAAA')))?.('AB12CD')).toBe('data:image/png;base64,AAAA');
  expect(await toyQrCode(sdk(false, ''))).toBeNull();
  expect(await toyQrCode(undefined)).toBeNull();
  expect(await toyQrCode({ isSupport: () => Promise.reject(new Error('unsupported')), getQrCode: async () => ({ base64: '' }) })).toBeNull();
});

it('Toy 版的昵称取 B站 昵称并收成合法昵称；SDK 不在、不支持、玩家拒绝或昵称是空的都取不到', async () => {
  const yes = Promise.resolve(true);
  // 能不能取是页面打开时问好的，这里直接给结果：点击里不再问
  const sdk = (nickname: unknown) => ({ isSupport: async () => { throw new Error('点击里不该再问'); }, getUserProfile: async () => ({ nickname }), share: async () => {}, onContainerChange: () => () => {} });
  expect(await toyNickname(sdk('维和丶生存'), yes)).toBe('维和丶生存');
  expect(await toyNickname(sdk('一二三四五六七八九十十一十二'), yes)).toBe('一二三四五六七八九十十一');
  expect(await toyNickname(undefined, yes)).toBeNull();
  expect(await toyNickname(sdk('某人'), Promise.resolve(false))).toBeNull();
  expect(await toyNickname(sdk('   '), yes)).toBeNull();
  expect(await toyNickname({ getUserProfile: () => Promise.reject(new Error('denied')) }, yes)).toBeNull();
});

it('B站 App 里跟着平台给的安全区留白，平台再通知就跟着改；不支持的地方什么都不动', async () => {
  const set: Record<string, string> = {};
  const flags: Record<string, boolean | undefined> = {};
  const root = {
    style: { setProperty: (name: string, value: string) => void (set[name] = value) },
    toggleAttribute: (name: string, on?: boolean) => (flags[name] = on),
  } as unknown as Pick<HTMLElement, 'style' | 'toggleAttribute'>;
  type Area = Record<'top' | 'right' | 'bottom' | 'left', number>;
  let notify: (state: { safeArea: Area }) => void = () => {};
  const sdk = (supported: boolean) => ({
    isSupport: async () => supported,
    getUserProfile: async () => ({}),
    share: async () => {},
    onContainerChange: (listener: typeof notify) => {
      notify = listener;
      listener({ safeArea: { top: 88, right: 0, bottom: 34, left: 44 } });
      return () => {};
    },
  });
  await followToySafeArea(sdk(false), root);
  expect(set).toEqual({});
  await followToySafeArea(sdk(true), root);
  expect(set).toEqual({ '--toy-safe-top': '88px', '--toy-safe-right': '0px', '--toy-safe-bottom': '34px', '--toy-safe-left': '44px' });
  // 在 App 里：样式不再用浏览器自己报的那一份
  expect(flags).toEqual({ 'data-toy-app': true });
  // 不沉浸时平台已经让开了，四边都是 0，但仍然在 App 里
  notify({ safeArea: { top: 0, right: 0, bottom: 0, left: 0 } });
  expect(set).toEqual({ '--toy-safe-top': '0px', '--toy-safe-right': '0px', '--toy-safe-bottom': '0px', '--toy-safe-left': '0px' });
  expect(flags).toEqual({ 'data-toy-app': true });
});

// 进阶胜场榜：会话和事件都取自服务端录下的真实推送（server/src/message-flows.test.ts）
const flows = recorded as unknown as MessageFlows;
const until = (flow: keyof MessageFlows, step: string) => flows[flow].slice(0, flows[flow].findIndex((s) => s.step === step) + 1).flatMap((s) => s.to.a ?? []);
const sessionOf = (flow: keyof MessageFlows, step: string) => until(flow, step).reduce((s, msg) => reduceSession(s, msg, 0), initialSession);
// 二人对局里 a 赢下的那一刻推来的事件
const aWins = until('duel', 'b 翻开女伯爵，出局').flatMap((msg) => (msg.type === 'events' ? msg.events : [])).filter((e) => e.type === 'gameOver');

it('只记单人模式里赢下全桌进阶电脑的那一局；多人、教程、普通电脑都不记', () => {
  expect(aWins).toEqual([{ type: 'gameOver', winnerId: 'a' }]);
  const tutorial = sessionOf('tutorial', 'a 开教程'); // 你和两名普通电脑
  const soloStandard = { ...tutorial, tutorialStep: null };
  const soloStrong = { ...soloStandard, players: tutorial.players.map((p) => (p.isComputer ? { ...p, strength: 'strong' as const } : p)) };
  expect(strongSoloWin(soloStrong, aWins)).toBe(true);
  expect(strongSoloWin(soloStrong, [])).toBe(false);
  expect(strongSoloWin({ ...soloStrong, players: [...soloStrong.players, ...soloStandard.players.slice(1, 2)] }, aWins)).toBe(false);
  expect(strongSoloWin(soloStandard, aWins)).toBe(false);
  expect(strongSoloWin({ ...soloStrong, tutorialStep: tutorial.tutorialStep }, aWins)).toBe(false);
  expect(sessionOf('duel', 'a 开局').solo).toBe(false);
  expect(strongSoloWin(sessionOf('duel', 'a 开局'), aWins)).toBe(false);
});

it('赢一局交的是总榜上的分加 1；平台不支持或读不到自己的分就不交', async () => {
  const submitted: number[] = [];
  const sdk = (supported: boolean, mine: () => Promise<{ ranked: boolean; rank: number; score: number }>) => ({
    isSupport: async (ability: string) => supported && ability === 'submitScore',
    getMyRank: mine,
    submitScore: async ({ board, score }: { board: number; score: number }) => (submitted.push(board * 1000 + score), { score }),
  });
  await toyRecordStrongWin(sdk(true, async () => ({ ranked: false, rank: 0, score: 0 })));
  await toyRecordStrongWin(sdk(true, async () => ({ ranked: true, rank: 3, score: 7 })));
  expect(submitted).toEqual([1001, 1008]); // 榜位 1
  await toyRecordStrongWin(sdk(false, async () => ({ ranked: true, rank: 3, score: 7 })));
  await toyRecordStrongWin(sdk(true, () => Promise.reject(new Error('not_logged_in'))));
  await toyRecordStrongWin(undefined);
  expect(submitted).toEqual([1001, 1008]);
});

it('排行榜丢掉形状不对的行；没上榜或读不到自己的名次时没有自己那一行', async () => {
  const rows = [{ rank: 1, score: 9, nickname: '维和丶生存', avatar: '//i0.hdslb.com/a.jpg' }, { rank: 2, score: 4, nickname: '无头像' }, { rank: 3, nickname: '没分数' }, null];
  const sdk = (mine: () => Promise<{ ranked: boolean; rank: number; score: number }>, list: unknown = rows) => ({ getRankList: async () => list, getMyRank: mine });
  expect(await toyLeaderboard(sdk(async () => ({ ranked: true, rank: 2, score: 4 })))).toEqual({
    top: [
      { rank: 1, score: 9, nickname: '维和丶生存', avatar: '//i0.hdslb.com/a.jpg' },
      { rank: 2, score: 4, nickname: '无头像', avatar: '' },
    ],
    mine: { rank: 2, score: 4 },
  });
  expect((await toyLeaderboard(sdk(async () => ({ ranked: false, rank: 0, score: 0 })))).mine).toBeNull();
  expect((await toyLeaderboard(sdk(() => Promise.reject(new Error('not_logged_in'))))).mine).toBeNull();
  await expect(toyLeaderboard(sdk(async () => ({ ranked: false, rank: 0, score: 0 }), { list: rows }))).rejects.toThrow();
  await expect(toyLeaderboard(undefined)).rejects.toThrow();
});
