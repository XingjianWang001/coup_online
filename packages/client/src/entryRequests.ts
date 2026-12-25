import type { ClientIntent } from '@coup/shared';
import type { Identity } from './socket.ts';

// socket 每次（重新）连上时：凭本机保存的身份自动回到保存的房间；不该自动加入时返回 null
export function rejoinIntent(identity: Identity | null, savedRoom: string | null, linkRoom: string | null, replaced: boolean): Extract<ClientIntent, { type: 'joinRoom' }> | null {
  if (!identity || !savedRoom) return null;
  if (replaced) return null; // 座位已被其他标签页接管：共用的本机身份属于那个标签页，自动加入会把它踢下线
  if (linkRoom && linkRoom !== savedRoom) return null; // 链接指定了别的房间：仅预填，不自动重连旧房间
  return { type: 'joinRoom', roomCode: savedRoom, name: identity.name, playerId: identity.playerId, secret: identity.secret };
}

type EntryIntent = Extract<ClientIntent, { type: 'createRoom' | 'quickJoin' | 'joinClaude' | 'joinRoom' | 'startSolo' | 'startTutorial' }>;
type Pending =
  | { kind: 'restoring' }
  | { kind: 'preparing' }
  | { kind: 'queued' | 'sent'; intent: EntryIntent };

// 点击、昵称回调和连接事件可能在同一次渲染前发生。只在这里决定谁占着入口，界面只读忙闲。
export function createEntryRequests(restoring: boolean, send: (intent: EntryIntent) => boolean, setBusy: (busy: boolean) => void) {
  let pending: Pending | null = restoring ? { kind: 'restoring' } : null;

  function finish() {
    const sent = pending?.kind === 'sent' ? pending.intent : null;
    const result = { restoring: pending?.kind === 'restoring', roomCode: sent?.type === 'joinRoom' ? sent.roomCode : null };
    pending = null;
    setBusy(false);
    return result;
  }

  function dispatch(intent: EntryIntent) {
    pending = { kind: send(intent) ? 'sent' : 'queued', intent };
  }

  return {
    async submit(build: () => EntryIntent | Promise<EntryIntent>) {
      if (pending) return;
      const request: Pending = { kind: 'preparing' };
      pending = request;
      setBusy(true);
      try {
        const intent = await build();
        // 等昵称时可能已返回、另发请求，或由恢复原座位抢先。
        if (pending === request) dispatch(intent);
      } catch (error) {
        if (pending === request) finish();
        throw error;
      }
    },
    cancel() {
      if (pending?.kind === 'preparing' || pending?.kind === 'queued') finish();
    },
    connect(rejoin: Extract<EntryIntent, { type: 'joinRoom' | 'joinClaude' }> | null) {
      if (rejoin) {
        pending = { kind: 'restoring' };
        setBusy(true);
        send(rejoin);
      } else if (pending?.kind === 'queued') {
        dispatch(pending.intent);
      } else if (pending?.kind === 'restoring') {
        finish();
      }
    },
    disconnect() {
      // 请求可能已在服务器生效，不能重放。自动回原座位则在下次连接时重新判断。
      if (pending?.kind !== 'sent') return false;
      finish();
      return true;
    },
    finish,
  };
}
