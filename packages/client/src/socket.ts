import { io, type Socket } from 'socket.io-client';
import { PROTOCOL_VERSION, type ClientIntent, type ServerMessage } from '@coup/shared';
import { SERVER } from './edition.ts';

export type { ClientIntent, ServerMessage };

export function connect(): Socket {
  // 版本对不上时服务器拒绝连接（connect_error 的 message 是 VERSION_MISMATCH），socket.io 不会自己重试
  const options = { autoConnect: true, auth: { protocol: PROTOCOL_VERSION } };
  return SERVER ? io(SERVER, options) : io(options);
}

export function send(socket: Socket, intent: ClientIntent): void {
  // 断线时 socket.io 会缓存 emit，重连后先于自动重新加入补发：服务器把它当成不在房间的连接（roomNotFound 清掉会话）。只有进房意图（含单人开局、开始教程）可以等重连；
  // 离开房间也等重连：服务器对不在房间的连接照样回 left，客户端借此退回入口（房间号已先清掉，不会自动重新加入）
  if (socket.connected || intent.type === 'createRoom' || intent.type === 'quickJoin' || intent.type === 'startSolo' || intent.type === 'startTutorial' || intent.type === 'joinRoom' || intent.type === 'leaveRoom') socket.emit('intent', intent);
}

// 注册消息监听，返回清理函数（移除全部监听）
export function onMessage(socket: Socket, handler: (msg: ServerMessage) => void): () => void {
  const events = ['joined', 'lobby', 'gameStarted', 'publicState', 'privateState', 'events', 'history', 'showdownFocus', 'reaction', 'error', 'tunnelUrl', 'left'] as const;
  const listeners = events.map((event) => {
    const listener = (payload: Record<string, unknown>) => handler({ type: event, ...payload } as ServerMessage);
    socket.on(event, listener);
    return [event, listener] as const;
  });
  return () => {
    for (const [event, listener] of listeners) socket.off(event, listener);
  };
}

const STORAGE_KEY = 'coup_identity';
const ROOM_KEY = 'coup_room';

export interface Identity {
  playerId: string;
  name: string;
  secret: string;
}

// 浏览器可能禁用存储（隐私设置、内嵌页面），连访问 localStorage 都会抛错：读不到按没有处理，写不进就只是这次不记住，页面照常可用
function storage<T>(use: (store: Storage) => T): T | null {
  try {
    return use(localStorage);
  } catch {
    return null;
  }
}

export function loadIdentity(): Identity | null {
  return storage((store) => {
    const raw = store.getItem(STORAGE_KEY);
    return raw ? (JSON.parse(raw) as Identity) : null;
  });
}

export function saveIdentity(id: Identity): void {
  storage((store) => store.setItem(STORAGE_KEY, JSON.stringify(id)));
}

// 房间码和最后还在房间里的时刻存在一起（「房间码 时刻」）。打开页面时离那一刻超过这么久，就当没玩了，忘掉房间码：
// 断线的座位 DISCONNECT_GRACE_MS 后就让出，人走光房间就散，留着只会预填一个进不去的码
export const ROOM_CODE_TTL_MS = 30 * 60_000;

export function loadRoomCode(): string | null {
  return storage((store) => store.getItem(ROOM_KEY)?.split(' ')[0] || null);
}

export function saveRoomCode(code: string, now = Date.now()): void {
  storage((store) => store.setItem(ROOM_KEY, `${code} ${now}`));
}

// 只在打开页面时调一次：页面开着时的断线重连不看时间。旧版本存的只有房间码、没有时刻，一并忘掉
export function forgetStaleRoomCode(now = Date.now()): void {
  storage((store) => {
    const at = Number(store.getItem(ROOM_KEY)?.split(' ')[1]);
    if (!(now - at < ROOM_CODE_TTL_MS)) store.removeItem(ROOM_KEY);
  });
}

export function clearRoomCode(): void {
  storage((store) => store.removeItem(ROOM_KEY));
}

export function clearIdentity(): void {
  storage((store) => store.removeItem(STORAGE_KEY));
}

