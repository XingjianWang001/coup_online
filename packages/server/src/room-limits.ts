import { ClientError } from './errors.ts';

const MAX_ROOMS = 100;
const CREATE_WINDOW_MS = 60_000;
const MAX_CREATES_PER_WINDOW = 5;
// AI 玩家入座（mcp.ts）：云端的 AI 客户端共用出口 IP，比建房宽
const MAX_AI_JOINS_PER_WINDOW = 30;
type Windows = Map<string, { start: number; count: number }>;
const creationWindows: Windows = new Map();
const aiJoinWindows: Windows = new Map();

setInterval(() => {
  const now = Date.now();
  for (const windows of [creationWindows, aiJoinWindows]) {
    for (const [address, window] of windows) {
      if (now - window.start >= CREATE_WINDOW_MS) windows.delete(address);
    }
  }
}, CREATE_WINDOW_MS).unref();

// ponytail: A single process and fixed window allow bursts at minute boundaries; use a shared sliding window if multiple replicas or abuse require it.
// ponytail: 100 live rooms is a conservative cap for 2 GB; raise it from measured memory use if legitimate games hit the limit.
export function reserveRoomCreation(address: string, roomCount: number): void {
  if (roomCount >= MAX_ROOMS) throw new ClientError({ code: 'serverBusy' });
  take(creationWindows, address, MAX_CREATES_PER_WINDOW);
}

// 猜房间码和反复进出都算
export function reserveAiJoin(address: string): void {
  take(aiJoinWindows, address, MAX_AI_JOINS_PER_WINDOW);
}

function take(windows: Windows, address: string, max: number): void {
  const now = Date.now();
  const window = windows.get(address);
  if (!window || now - window.start >= CREATE_WINDOW_MS) {
    windows.set(address, { start: now, count: 1 });
  } else {
    if (window.count >= max) throw new ClientError({ code: 'rateLimited' });
    window.count += 1;
  }
}
