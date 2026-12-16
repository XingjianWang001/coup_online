import { describe, expect, it } from 'vitest';
import type { ClientIntent } from '@coup/shared';
import { createEntryRequests, rejoinIntent } from './entryRequests.ts';

describe('断线重连', () => {
  const id = { playerId: 'a', name: '张三', secret: 's' };
  it.each([
    ['刷新后本机有身份和房间码：回到原座位', id, 'ABC123', null, false, 'ABC123'],
    ['本机没有身份：不自动加入', null, 'ABC123', null, false, null],
    ['链接指定了别的房间：仅预填，不回旧房间', id, 'ABC123', 'DEF456', false, null],
    ['链接就是本机保存的房间：回到原座位', id, 'ABC123', 'ABC123', false, 'ABC123'],
    ['座位已被其他标签页接管：不抢回来', id, 'ABC123', null, true, null],
  ])('%s', (_name, identity, savedRoom, linkRoom, replaced, expected) => {
    expect(rejoinIntent(identity, savedRoom, linkRoom, replaced)?.roomCode ?? null).toBe(expected);
  });

  it('重连带上本机保存的身份', () => {
    expect(rejoinIntent(id, 'ABC123', null, false)).toEqual({ type: 'joinRoom', roomCode: 'ABC123', name: '张三', playerId: 'a', secret: 's' });
  });
});

const create = { type: 'createRoom', name: 'Ada' } as const;
const join = { type: 'joinRoom', name: 'Ada', roomCode: 'ABC123' } as const;

function setup(restoring = false) {
  let online = false;
  let busy = restoring;
  const sent: ClientIntent[] = [];
  const entry = createEntryRequests(restoring, (intent) => {
    if (!online) return false;
    sent.push(intent);
    return true;
  }, (value) => { busy = value; });
  return {
    entry, sent,
    get busy() { return busy; },
    connect(rejoin: typeof join | null = null) {
      online = true;
      entry.connect(rejoin);
    },
  };
}

describe('进房请求', () => {
  it('没有原座位时，离线创建后返回，连上也不补发', async () => {
    const page = setup();
    await page.entry.submit(() => create);
    expect(page.busy).toBe(true);
    page.entry.cancel();
    page.connect();
    expect(page.busy).toBe(false);
    expect(page.sent).toEqual([]);
  });

  it('返回后旧昵称才到，不影响新请求；连上只发一次，回复前不接受其他请求', async () => {
    const page = setup();
    const old = page.entry.submit(async () => create);
    page.entry.cancel();
    await page.entry.submit(() => join);
    await old;
    page.connect();
    page.entry.cancel();
    await page.entry.submit(() => create);
    expect(page.sent).toEqual([join]);
    expect(page.busy).toBe(true);
    expect(page.entry.finish()).toEqual({ roomCode: 'ABC123', restoring: false });
    expect(page.busy).toBe(false);
  });

  it('准备请求时抛错也能重试', async () => {
    const page = setup();
    page.connect();
    await expect(page.entry.submit(async () => { throw new Error('准备失败'); })).rejects.toThrow('准备失败');
    expect(page.busy).toBe(false);
    await page.entry.submit(() => create);
    expect(page.sent).toEqual([create]);
  });

  it('离线排队的创建让位给原座位，恢复失败后也不补发', async () => {
    const page = setup();
    await page.entry.submit(() => create);
    page.connect(join);
    expect(page.entry.finish()).toEqual({ roomCode: null, restoring: true });
    page.connect();
    expect(page.sent).toEqual([join]);
  });

  it('刷新时有原座位就不取新昵称，等待恢复期间返回也不取消', async () => {
    const page = setup(true);
    page.entry.cancel();
    await page.entry.submit(() => { throw new Error('不应请求昵称'); });
    page.connect(join);
    expect(page.busy).toBe(true);
    expect(page.sent).toEqual([join]);
    page.entry.finish();
    expect(page.busy).toBe(false);
  });

  it('发出后断线提示重试，重连不自动再建一次', async () => {
    const page = setup();
    page.connect();
    await page.entry.submit(() => create);
    expect(page.entry.disconnect()).toBe(true);
    expect(page.busy).toBe(false);
    page.connect();
    expect(page.sent).toEqual([create]);
    await page.entry.submit(() => join);
    expect(page.sent).toEqual([create, join]);
  });
});
