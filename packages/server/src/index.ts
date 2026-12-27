import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { randomBytes } from 'node:crypto';
import { readFileSync, existsSync, statSync } from 'node:fs';
import { join, extname, normalize, relative, isAbsolute, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Server, type Socket } from 'socket.io';
import { InMemoryGameRepository } from './repository.ts';
import { countQuickJoinRooms, pickQuickJoinRoom, Room, type RoomOptions, type RoomPlayer } from './room.ts';
import { canStartTunnel, isLoopbackHost, startTunnel, stopTunnel } from './tunnel.ts';
import { parseClientIntent, PROTOCOL_VERSION, VERSION_MISMATCH, type ClientIntent, type ServerError } from '@coup/shared';
import { ClientError, toServerError } from './errors.ts';
import { reserveRoomCreation } from './room-limits.ts';
import { publish, pushJoined } from './push.ts';
import { creditsFor, readRoster, readSites, siteFor, toyIdFor } from './credits.ts';
import { verifyToyToken } from './toy-identity.ts';
import { appendRecord } from './data-file.ts';
import { deviceOf, pruneVisits, recordVisit, type Visit } from './visits.ts';
import { readStats } from './stats.ts';
import { AiSeats, serveClaudeMcp, serveMcp } from './mcp.ts';

const PORT = Number(process.env.PORT ?? 8787);
// 控制台单开一个端口、默认只听本机：能连上就是运营者，不做认证（ADR 0015）。容器里改听 0.0.0.0，由 compose 只映射到宿主的 127.0.0.1
const CONSOLE_PORT = Number(process.env.CONSOLE_PORT ?? 8788);
const CONSOLE_HOST = process.env.CONSOLE_HOST ?? '127.0.0.1';
const __dirname = fileURLToPath(new URL('.', import.meta.url));
// 前端构建产物路径（相对 packages/server）
const CLIENT_DIST = join(__dirname, '../../client/dist');

// 以下环境变量只供测试：由 scripts/ui-check.mjs 按场景的 serverEnv 设置，生产环境从不设置。
// SPEECH_RANDOM=0 让电脑表态的随机源恒为这个数，每个能开口的时刻都开口、按最短延迟说
const SPEECH_RANDOM = process.env.SPEECH_RANDOM === undefined ? undefined : Number(process.env.SPEECH_RANDOM);
// COMPUTER_DELAY_MS=300 让电脑每一步都只等这么久（替换默认区间和旁观加速），要打完一整局的场景放得进 ui-check 的时限
const COMPUTER_DELAY_MS = process.env.COMPUTER_DELAY_MS === undefined ? undefined : Number(process.env.COMPUTER_DELAY_MS);
// STARTING_PLAYER_RANDOM=0 让最先入座的人先手；HANDS 按入座顺序发牌（JSON，如 [["duke","duke"],["contessa","captain"]]）
const STARTING_PLAYER_RANDOM = process.env.STARTING_PLAYER_RANDOM === undefined ? undefined : Number(process.env.STARTING_PLAYER_RANDOM);
const HANDS = process.env.HANDS === undefined ? undefined : (JSON.parse(process.env.HANDS) as RoomOptions['hands']);
// COMPUTER_RANDOM=0.999 让电脑行动的随机源恒为这个数：几乎从不质疑，有真牌就阻挡
const COMPUTER_RANDOM = process.env.COMPUTER_RANDOM === undefined ? undefined : Number(process.env.COMPUTER_RANDOM);
const roomOptions: RoomOptions = {
  ...(SPEECH_RANDOM !== undefined && { speechRandom: () => SPEECH_RANDOM }),
  ...(COMPUTER_DELAY_MS !== undefined && { computerDelayMs: () => COMPUTER_DELAY_MS }),
  ...(STARTING_PLAYER_RANDOM !== undefined && { startingPlayerRandom: () => STARTING_PLAYER_RANDOM }),
  ...(HANDS && { hands: HANDS }),
  ...(COMPUTER_RANDOM !== undefined && { computerRandom: () => COMPUTER_RANDOM }),
};

const repo = new InMemoryGameRepository();
const rooms = new Map<string, Room>();
const aiSeats = new AiSeats(rooms);
const mcp = serveMcp(aiSeats);
function roomKey(value?: string) {
  return value && value.length >= 32 && value === value.trim() ? value : undefined;
}
const workerKey = roomKey(process.env.CLAUDE_ROOM_KEY);
const t3Key = roomKey(process.env.CLAUDE_T3_KEY);
const claude = workerKey || t3Key ? makeRoom() : null;

function roomStatus() {
  return claude?.claude?.online ? claude.claude.status() : null;
}
let lastStatus = '';

// socket 传 socket.handshake，HTTP 请求传 { headers, address: remoteAddress }
function clientAddress({ headers, address }: { headers: IncomingMessage['headers']; address?: string }): string {
  if (process.env.TRUST_PROXY === '1') {
    const forwarded = headers['x-forwarded-for'];
    if (typeof forwarded === 'string' && forwarded.trim()) return forwarded.split(',')[0].trim();
  }
  return address ?? '';
}

// Toy 版（ADR 0019）的页面开在 B站 的这两个域名下，跨域连到这里：只对它们放行，访问也按 Origin 认出来自 Toy 版。
// Origin 由浏览器填，页面改不了；不是浏览器的客户端能伪造，但这里只用来放行跨域和分开计数，不当身份用
// TOY_ORIGINS（逗号分隔）换掉这份名单：本地验证 Toy 版的包时指到本机，平台换了域名时不用改代码
const TOY_ORIGINS = (process.env.TOY_ORIGINS ?? 'https://www.bilibili.com,https://www.bilibilitoy.com').split(',');
type From = { headers: IncomingMessage['headers']; address?: string };
const fromToy = ({ headers }: From) => TOY_ORIGINS.includes(headers.origin ?? '');
const visit = (from: From, v: Visit) => recordVisit(clientAddress(from), { ...v, ...(fromToy(from) && { edition: 'toy' }), device: deviceOf(from.headers['user-agent']) });

function genCode(): string {
  let code: string;
  do {
    code = randomBytes(3).toString('hex').toUpperCase(); // 6 位房间码
  } while (rooms.has(code));
  return code;
}

// 和 socket 意图一样，一个请求出错只影响这个请求：漏出去的异常会让进程退出，内存里的所有房间随之丢失
const httpServer = createServer((req, res) => {
  serveHttp(req, res).catch((error) => {
    console.error('http request error', error);
    if (!res.headersSent) res.writeHead(500);
    res.end();
  });
});

async function serveHttp(req: IncomingMessage, res: ServerResponse): Promise<void> {
  let url: URL;
  try {
    url = new URL(req.url ?? '/', 'http://localhost'); // 请求目标来自网络，/\[ 这类目标会让它抛错
  } catch {
    res.writeHead(400);
    res.end('bad request');
    return;
  }
  const from: From = { headers: req.headers, address: req.socket.remoteAddress };
  // 这两个接口 Toy 版跨域来取，按的仍是它连的这个域名的名单和站点设置
  const json = { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', Vary: 'Origin', ...(fromToy(from) && { 'Access-Control-Allow-Origin': req.headers.origin }) };
  if (url.pathname === '/api/credits') {
    res.writeHead(200, json);
    res.end(JSON.stringify(creditsFor(await readRoster(), req.headers.host ?? '', url.searchParams.get('locale'))));
    return;
  }
  if (url.pathname === '/api/site') {
    res.writeHead(200, json);
    res.end(JSON.stringify(siteFor(await readSites(), req.headers.host ?? '')));
    // Toy 版的页面不是这里发出去的：它打开时取一次站点设置，算它的那次「打开首页」
    if (fromToy(from) && req.method === 'GET') visit(from, { event: 'home' });
    return;
  }
  if (url.pathname === '/healthz') {
    res.writeHead(200, { 'Content-Type': 'text/plain' });
    res.end('ok');
    return;
  }
  // AI 玩家的入口（ADR 0022）。不记访问：来源往往是云厂商的地址
  // 凭证仅在请求头里传递。开通专房与公开的 MCP join_room 隔离。
  if (url.pathname === '/claude/mcp') {
    res.setHeader('Cache-Control', 'no-store');
    if (!claude || !t3Key || t3Key === workerKey || req.headers.authorization !== `Bearer ${t3Key}`) {
      res.writeHead(404).end();
      return;
    }
    return serveClaudeMcp(aiSeats, claude, req, res);
  }
  if (url.pathname === '/claude/session' && req.method === 'POST' && claude && workerKey && req.headers.authorization === `Bearer ${workerKey}`) {
    const ticket = req.headers['x-seat-ticket'];
    if (typeof ticket === 'string') {
      aiSeats.releaseClaude(ticket, req.headers['x-credit-stop'] === '1' ? '赠额不可用' : '客户端离线');
      res.writeHead(204).end();
    } else if (claude.claude?.online) res.writeHead(409).end();
    else res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }).end(JSON.stringify(aiSeats.claimClaude(claude)));
    return;
  }
  if (url.pathname === '/mcp') return mcp(req, res, clientAddress(from));
  let path: string;
  try {
    path = decodeURIComponent(url.pathname);
  } catch {
    res.writeHead(400);
    res.end('bad request');
    return;
  }
  // 打开首页记一次访问；静态资源、/healthz、/api/credits 都不记
  const home = path === '/' && req.method === 'GET';
  if (path === '/') path = '/index.html';
  path = normalize(path);

  const filePath = join(CLIENT_DIST, path);
  const relativePath = relative(CLIENT_DIST, filePath);
  if (relativePath === '..' || relativePath.startsWith(`..${sep}`) || isAbsolute(relativePath) || !existsSync(filePath) || !statSync(filePath).isFile()) {
    res.writeHead(404);
    res.end('not found');
    return;
  }
  const ext = extname(filePath);
  const types: Record<string, string> = {
    '.html': 'text/html',
    '.js': 'text/javascript',
    '.css': 'text/css',
    '.svg': 'image/svg+xml',
    '.png': 'image/png',
    '.webp': 'image/webp',
    '.json': 'application/json',
    '.woff2': 'font/woff2',
  };
  const headers: Record<string, string> = { 'Content-Type': types[ext] ?? 'application/octet-stream' };
  // Vite 给 assets/ 下的文件名带内容哈希：内容变了文件名就变，浏览器可以一直缓存，不必每次打开或刷新都重新下载
  if (relativePath.startsWith(`assets${sep}`)) headers['Cache-Control'] = 'public, max-age=31536000, immutable';
  res.writeHead(200, headers);
  res.end(readFileSync(filePath));
  if (home) visit(from, { event: 'home' });
}

// 运营者通知的请求体：{ text, room? }，没有 room 就是发给所有连接。文字去掉首尾空白后 1–200 个字
function parseOperatorNotice(body: string): { text: string; room?: string } | null {
  let raw: unknown;
  try {
    raw = JSON.parse(body);
  } catch {
    return null;
  }
  const { text, room } = (raw ?? {}) as Record<string, unknown>;
  const trimmed = typeof text === 'string' ? text.trim() : '';
  if (!trimmed || [...trimmed].length > 200) return null;
  if (room === undefined) return { text: trimmed };
  return typeof room === 'string' ? { text: trimmed, room } : null;
}

// 控制台：页面、所有房间的完整状态和统计，外加发运营者通知（ADR 0021）。游戏端口上没有这些路由
const CONSOLE_PAGE = readFileSync(join(__dirname, 'console.html'));
const consoleServer = createServer((req, res) => {
  const [path, query = ''] = (req.url ?? '').split('?');
  const json = (body: unknown) => {
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify(body));
  };
  // 只听本机挡不住 DNS 重绑定：运营者的浏览器打开别的域名的网页，它解析到 127.0.0.1 后能同源读走全部暗牌
  if (!isLoopbackHost(req.headers.host)) {
    res.writeHead(403);
    res.end();
  } else if (req.method === 'GET' && path === '/') {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(CONSOLE_PAGE);
  } else if (req.method === 'GET' && path === '/api/state') {
    json({ rooms: [...rooms.values()].map((room) => room.consoleSnapshot()) });
  } else if (req.method === 'POST' && path === '/api/notice') {
    // 能写的接口还要挡 CSRF：别的网页往 127.0.0.1 提交的表单 Host 也是本机。只收控制台页面自己 fetch 来的 JSON
    if (req.headers.origin !== `http://${req.headers.host}` || req.headers['content-type']?.split(';')[0] !== 'application/json') {
      res.writeHead(403);
      res.end();
      return;
    }
    let body = '';
    req.setEncoding('utf8');
    req.on('data', (chunk: string) => {
      body += chunk;
      if (body.length > 4096) req.destroy();
    });
    req.on('end', () => {
      const notice = parseOperatorNotice(body);
      if (!notice || (notice.room !== undefined && !rooms.has(notice.room))) {
        res.writeHead(notice ? 404 : 400);
        res.end();
        return;
      }
      (notice.room === undefined ? io : io.to(notice.room)).emit('operatorNotice', { text: notice.text });
      json({ sent: notice.room === undefined ? io.of('/').sockets.size : (io.sockets.adapter.rooms.get(notice.room)?.size ?? 0) });
    });
  } else if (req.method === 'GET' && path === '/api/stats') {
    const params = new URLSearchParams(query);
    const days = Number(params.get('days'));
    readStats(params.get('games') === 'all' ? null : Number.isInteger(days) && days >= 1 && days <= 90 ? days : 90, new Date(), !!claude).then(json, (error) => {
      console.error('console stats error', error);
      res.writeHead(500);
      res.end();
    });
  } else {
    res.writeHead(404);
    res.end('not found');
  }
});

const io = new Server(httpServer, { cors: { origin: TOY_ORIGINS } });

// ponytail: 不带版本号的连接照常放行（ui-check 的机器人、smoke 脚本、加这项检查之前打开的页面）；带了且对不上的才拒绝
io.use((socket, next) => {
  const version: unknown = socket.handshake.auth.protocol;
  next(version === undefined || version === PROTOCOL_VERSION ? undefined : new Error(VERSION_MISMATCH));
});

// 所有错误都从这里发：带上这条连接是否还在房间里，客户端据此决定会话是否结束
function emitError(socket: Socket, error: ServerError): void {
  socket.emit('error', { ...error, inRoom: rooms.has(socket.data.roomCode) });
}

function emitJoined(socket: Socket, room: Room, player: RoomPlayer): void {
  socket.join(room.code);
  socket.data.roomCode = room.code;
  socket.data.playerId = player.id;
  if (!room.claude && socket.data.toyOpenId) player.toyOpenId = socket.data.toyOpenId;
  pushJoined(io, room, player, canStartTunnel(socket.handshake));
}

if (claude) {
  claude.reserveClaude();
  rooms.set(claude.code, claude);
}

io.on('connection', (socket) => {
  if (claude && fromToy(socket.handshake)) {
    void readSites().then(sites => {
      if (!socket.connected || !toyIdFor(sites, socket.handshake.headers.host ?? '')) return;
      socket.join('toy-claude-entry');
      socket.emit('claudeStatus', roomStatus());
    }).catch(() => {});
  }
  socket.on('timeSync', (ack: (serverNow: number) => void) => {
    if (typeof ack === 'function') ack(Date.now());
  });
  // 入口每隔几秒来问一次，显示「N 个公开房间在等人」
  socket.on('openRooms', (ack: (count: number) => void) => {
    if (typeof ack === 'function') ack(countQuickJoinRooms(rooms.values(), socket.data.kickedFrom));
  });

  // 不是 intent：Toy 版客户端拿到 B站 昵称后顺手发来的身份令牌，晚到、不发、验不过都不影响玩（ADR 0019），失败不回任何消息
  socket.on('toyIdentity', async (token: unknown) => {
    if (socket.data.toyOpenId || socket.data.toyVerifying) return;
    socket.data.toyVerifying = true;
    try {
      const toyId = toyIdFor(await readSites(), socket.handshake.headers.host ?? '');
      const toyOpenId = toyId && await verifyToyToken(token, toyId);
      if (!toyOpenId) return;
      socket.data.toyOpenId = toyOpenId;
      // 验完时这条连接可能已经入座，座位补上；还没入座的由 emitJoined 补
      const player = rooms.get(socket.data.roomCode)?.players.get(socket.data.playerId);
      if (player && !rooms.get(socket.data.roomCode)?.claude) player.toyOpenId = toyOpenId;
    } catch {
      // 现在抛不出来；留着是因为这里没人接，漏出去一个 rejection 就是进程退出
    } finally {
      socket.data.toyVerifying = false;
    }
  });

  socket.on('intent', async (raw: unknown) => {
    try {
      const intent = parseClientIntent(raw);
      if (!intent) throw new ClientError({ code: 'illegalIntent' });
      if (socket.data.claiming) throw new ClientError({ code: 'illegalIntent' });
      if (intent.type === 'joinClaude') {
        if (!claude || socket.data.roomCode || !fromToy(socket.handshake)) throw new ClientError({ code: 'toyAuth' });
        socket.data.claiming = true;
        try {
          const toyId = toyIdFor(await readSites(), socket.handshake.headers.host ?? '');
          const account = toyId && await verifyToyToken(intent.token, toyId, new Date(), undefined, true);
          if (!socket.connected) return;
          if (!account) throw new ClientError({ code: 'toyAuth' });
          handleIntent(socket, intent, account);
        } finally {
          socket.data.claiming = false;
        }
      } else handleIntent(socket, intent);
    } catch (e) {
      emitError(socket, toServerError(e));
    }
  });

  socket.on('disconnect', () => {
    const roomCode = socket.data.roomCode as string | undefined;
    const playerId = socket.data.playerId as string | undefined;
    if (roomCode && playerId) {
      const room = rooms.get(roomCode);
      room?.markDisconnected(playerId, socket.id);
    }
  });
});

function newRoom(socket: Socket): Room {
  if (socket.data.roomCode) throw new ClientError({ code: 'illegalIntent' });
  return makeRoom();
}

function makeRoom(): Room {
  return new Room(genCode(), '', repo, {
    onBroadcast: (r, events) => {
      publish(io, r, events);
      if (r.claude) refreshEntry();
      aiSeats.roomChanged(r);
    },
    onEmpty: (r) => {
      rooms.delete(r.code);
      aiSeats.roomChanged(r);
    },
    // 发给整个房间（含发送者）：自己的座位也要亮起，且只在服务器接受后才亮
    onReaction: (r, reaction) => io.to(r.code).emit('reaction', reaction),
    onShowdownFocus: (r, focus) => io.to(r.code).emit('showdownFocus', focus),
    // 写失败只打日志，不影响牌局
    onGameSummary: (summary) => appendRecord('games.jsonl', summary).catch((error) => console.error('game summary write error', error)),
  }, roomOptions);
}

// 入座成功后才占建房额度、登记房间：入座失败（昵称不合法等）不留下房间
// 教程只记教程事件，不把建房、开局数吹大
function openRoom(socket: Socket, room: Room, player: RoomPlayer, event: 'createRoom' | 'tutorial' = 'createRoom'): void {
  reserveRoomCreation(clientAddress(socket.handshake), rooms.size);
  rooms.set(room.code, room);
  emitJoined(socket, room, player);
  visit(socket.handshake, { event });
}

// 被房主移出：页面回到入口、清掉身份；快速加入不再把这条连接分回这个房间（刷新页面后就不记得了，有意的简化）
function sendKicked(socket: Socket, roomCode: string): void {
  socket.data.kickedFrom = new Set([...(socket.data.kickedFrom ?? []), roomCode]);
  socket.emit('left', { reason: 'kicked' });
}

function refreshEntry() {
  const status = roomStatus();
  const next = JSON.stringify(status);
  if (next === lastStatus) return;
  lastStatus = next;
  io.to('toy-claude-entry').emit('claudeStatus', status);
}

function handleIntent(socket: Socket, raw: ClientIntent, account?: string): void {
  switch (raw.type) {
    case 'createRoom': {
      const room = newRoom(socket);
      room.open = true;
      openRoom(socket, room, room.addPlayer(raw.name, socket.id));
      break;
    }
    // 快速加入（CONTEXT.md）：进一个正在等人的公开房间；没有就开一个公开房间，自己当房主等别人来
    case 'quickJoin': {
      if (socket.data.roomCode) throw new ClientError({ code: 'illegalIntent' });
      const waiting = pickQuickJoinRoom(rooms.values(), socket.data.kickedFrom);
      if (waiting) {
        emitJoined(socket, waiting, waiting.addPlayer(raw.name, socket.id));
        visit(socket.handshake, { event: 'joinRoom', via: 'quick' });
        break;
      }
      const room = newRoom(socket);
      room.open = true;
      openRoom(socket, room, room.addPlayer(raw.name, socket.id));
      break;
    }
    // 单人模式（ADR 0017）：建房、坐满、开局一步完成，访问记一次建房加一次开局
    case 'startSolo': {
      const room = newRoom(socket);
      const p = room.seatSolo(raw.name, socket.id, raw.seats, raw.strength);
      openRoom(socket, room, p);
      room.startGame(p.id, socket.id);
      visit(socket.handshake, { event: 'startGame' });
      break;
    }
    // 教程（ADR 0018）：建房、坐好 Ada 和 Alan、照剧本开局一步完成
    case 'startTutorial': {
      const room = newRoom(socket);
      const p = room.seatTutorial(socket.id, raw.lesson);
      openRoom(socket, room, p, 'tutorial');
      room.startGame(p.id, socket.id);
      break;
    }
    case 'continueTutorial': {
      const room = rooms.get(socket.data.roomCode);
      if (!room) throw new ClientError({ code: 'roomNotFound' });
      room.continueTutorial(socket.data.playerId, socket.id);
      break;
    }
    case 'joinClaude':
    case 'joinRoom': {
      if (socket.data.roomCode) throw new ClientError({ code: 'illegalIntent' });
      if (raw.type === 'joinRoom' && !/^[0-9a-f]{6}$/i.test(raw.roomCode)) {
        throw new ClientError({ code: 'roomNotFound' });
      }
      const room = raw.type === 'joinClaude' ? claude : rooms.get(raw.roomCode.toUpperCase());
      if (!room || (!!room.claude !== !!account)) throw new ClientError({ code: 'roomNotFound' });
      const reconnect = raw.playerId && raw.secret ? { id: raw.playerId, secret: raw.secret } : undefined;
      const result = account ? room.joinClaude(account, raw.name, socket.id, reconnect) : room.joinPlayer(raw.name, socket.id, reconnect);
      if (result.kind === 'kicked') {
        sendKicked(socket, room.code);
        break;
      }
      if (result.kind === 'returning') {
        const previous = io.sockets.sockets.get(result.previousSocketId);
        if (previous && previous.id !== socket.id && previous.data.roomCode === room.code && previous.data.playerId === result.player.id) {
          previous.leave(room.code);
          previous.data.roomCode = undefined;
          previous.data.playerId = undefined;
          previous.emit('left', { reason: 'replaced' });
        }
      }
      emitJoined(socket, room, result.player);
      if (account) refreshEntry();
      // 回到自己原来的座位（断线重连、刷新）不算又进了一次房
      if (result.kind === 'new') visit(socket.handshake, { event: 'joinRoom', via: raw.type === 'joinClaude' ? 'claude' : raw.via ?? 'code' });
      break;
    }
    case 'startTunnel': {
      if (!canStartTunnel(socket.handshake)) throw new ClientError({ code: 'tunnelUnauthorized' });
      // 隧道断了：所有页面收起失效的加入链接，房主可以重新生成
      startTunnel(PORT, () => io.emit('tunnelUrl', { url: null }))
        .then((url) => socket.emit('tunnelUrl', { url }))
        .catch((error) => {
          console.error('tunnel startup error', error);
          emitError(socket, { code: 'tunnelStartup' });
        });
      break;
    }
    case 'startGame': {
      const room = rooms.get(socket.data.roomCode);
      if (!room) throw new ClientError({ code: 'roomNotFound' });
      room.startGame(socket.data.playerId, socket.id);
      visit(socket.handshake, { event: 'startGame' });
      break;
    }
    case 'rematch': {
      const room = rooms.get(socket.data.roomCode);
      if (!room) throw new ClientError({ code: 'roomNotFound' });
      room.rematch(socket.data.playerId, socket.id);
      break;
    }
    case 'addComputer': {
      const room = rooms.get(socket.data.roomCode);
      if (!room) throw new ClientError({ code: 'roomNotFound' });
      room.addComputer(socket.data.playerId, socket.id);
      break;
    }
    case 'removeComputer': {
      const room = rooms.get(socket.data.roomCode);
      if (!room) throw new ClientError({ code: 'roomNotFound' });
      room.removeComputer(socket.data.playerId, socket.id, raw.playerId);
      break;
    }
    case 'kickPlayer': {
      const room = rooms.get(socket.data.roomCode);
      if (!room) throw new ClientError({ code: 'roomNotFound' });
      const kicked = room.kickPlayer(socket.data.playerId, socket.id, raw.playerId);
      // 他还连着就让这条连接退出房间、回到入口；离线的等他重连时在 joinRoom 里告诉他
      const target = io.sockets.sockets.get(kicked.socketId);
      if (target?.data.roomCode === room.code && target.data.playerId === kicked.id) {
        target.leave(room.code);
        target.data.roomCode = undefined;
        target.data.playerId = undefined;
        sendKicked(target, room.code);
      }
      break;
    }
    case 'setComputerStrength': {
      const room = rooms.get(socket.data.roomCode);
      if (!room) throw new ClientError({ code: 'roomNotFound' });
      room.setComputerStrength(socket.data.playerId, socket.id, raw.playerId, raw.strength);
      break;
    }
    case 'setRoomOpen': {
      const room = rooms.get(socket.data.roomCode);
      if (!room) throw new ClientError({ code: 'roomNotFound' });
      room.setOpen(socket.data.playerId, socket.id, raw.open);
      break;
    }
    case 'setWatching': {
      const room = rooms.get(socket.data.roomCode);
      if (!room) throw new ClientError({ code: 'roomNotFound' });
      room.setWatching(socket.data.playerId, socket.id, raw.watching);
      break;
    }
    case 'leaveRoom': {
      // 房间已被超时回收（或服务器重启）时，离开视为已完成，让客户端能清掉残留的房间状态。
      const room = rooms.get(socket.data.roomCode);
      if (room) {
        room.leavePlayer(socket.data.playerId, socket.id);
        socket.leave(room.code);
      }
      socket.data.roomCode = undefined;
      socket.data.playerId = undefined;
      socket.emit('left', { reason: 'left' });
      break;
    }
    case 'focusShowdownCard': {
      const room = rooms.get(socket.data.roomCode);
      if (!room) throw new ClientError({ code: 'roomNotFound' });
      const focus = room.focusShowdownCard(socket.data.playerId, socket.id, raw.slot);
      if (focus) socket.to(room.code).emit('showdownFocus', focus);
      break;
    }
    case 'react': {
      const room = rooms.get(socket.data.roomCode);
      if (!room) throw new ClientError({ code: 'roomNotFound' });
      room.react(socket.data.playerId, socket.id, raw.reaction);
      break;
    }
    default: {
      const room = rooms.get(socket.data.roomCode);
      if (!room) throw new ClientError({ code: 'roomNotFound' });
      room.dispatch(socket.data.playerId, socket.id, raw);
    }
  }
}

httpServer.listen(PORT, () => {
  console.log(`Coup server listening on http://localhost:${PORT}`);
  console.log('暴露到公网: cloudflared tunnel --url http://localhost:' + PORT);
});
// 超过 90 天的访问文件：启动时删一次，之后每天检查一次
const prune = () => pruneVisits().catch((error) => console.error('visit prune error', error));
prune();
setInterval(prune, 86_400_000).unref();

consoleServer.listen(CONSOLE_PORT, CONSOLE_HOST, () => {
  console.log(`Console listening on http://${CONSOLE_HOST}:${CONSOLE_PORT}/`);
});

// 服务器退出时终止 cloudflared 子进程
for (const sig of ['SIGINT', 'SIGTERM'] as const) {
  process.on(sig, () => {
    stopTunnel();
    process.exit(0);
  });
}
// 兜底：普通退出 / 未捕获异常退出时也清理子进程（SIGKILL、段错误等无法拦截）。
process.on('exit', () => stopTunnel());
