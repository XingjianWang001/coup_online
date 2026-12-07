import { expect, it } from 'vitest';
import { followToySafeArea, inviteLink, toyNickname, toyShare } from './edition.ts';
import { normalizeRoomCode } from './Entry.tsx';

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

it('Toy 版的昵称取 B站 昵称并收成合法昵称；SDK 不在、不支持、玩家拒绝或昵称是空的都取不到', async () => {
  const sdk = (nickname: unknown, supported = true) => ({ isSupport: async () => supported, getUserProfile: async () => ({ nickname }), share: async () => {}, onContainerChange: () => () => {} });
  expect(await toyNickname(sdk('维和丶生存'))).toBe('维和丶生存');
  expect(await toyNickname(sdk('一二三四五六七八九十十一十二'))).toBe('一二三四五六七八九十十一');
  expect(await toyNickname(undefined)).toBeNull();
  expect(await toyNickname(sdk('某人', false))).toBeNull();
  expect(await toyNickname(sdk('   '))).toBeNull();
  expect(await toyNickname({ isSupport: async () => true, getUserProfile: () => Promise.reject(new Error('denied')), share: async () => {}, onContainerChange: () => () => {} })).toBeNull();
});

it('B站 App 里跟着平台给的安全区留白，平台再通知就跟着改；不支持的地方什么都不动', async () => {
  const set: Record<string, string> = {};
  const flags: Record<string, boolean | undefined> = {};
  const root = {
    style: { setProperty: (name: string, value: string) => void (set[name] = value) },
    toggleAttribute: (name: string, on?: boolean) => (flags[name] = on),
  } as unknown as Pick<HTMLElement, 'style' | 'toggleAttribute'>;
  let notify: (state: { safeArea: Record<'top' | 'bottom', number> }) => void = () => {};
  const sdk = (supported: boolean) => ({
    isSupport: async () => supported,
    getUserProfile: async () => ({}),
    share: async () => {},
    onContainerChange: (listener: typeof notify) => {
      notify = listener;
      listener({ safeArea: { top: 88, bottom: 34 } });
      return () => {};
    },
  });
  await followToySafeArea(sdk(false), root);
  expect(set).toEqual({});
  await followToySafeArea(sdk(true), root);
  expect(set).toEqual({ '--toy-safe-top': '88px', '--toy-safe-bottom': '34px' });
  // 顶上要让开：房间里的页头挪到胶囊左边
  expect(flags).toEqual({ 'data-toy-capsule': true });
  notify({ safeArea: { top: 0, bottom: 0 } });
  expect(set).toEqual({ '--toy-safe-top': '0px', '--toy-safe-bottom': '0px' });
  expect(flags).toEqual({ 'data-toy-capsule': false });
});
