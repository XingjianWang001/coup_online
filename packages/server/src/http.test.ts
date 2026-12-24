import { spawn, type ChildProcess } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { connect, createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PROTOCOL_VERSION, VERSION_MISMATCH } from '@coup/shared';

// 起真的服务器进程：要验证的正是「一个坏请求不会让进程退出」
const SERVER_DIR = fileURLToPath(new URL('..', import.meta.url));
let server: ChildProcess;
let port: number;
let consolePort: number;
const dataDir = mkdtempSync(join(tmpdir(), 'coup-http-'));

const freePort = () =>
  new Promise<number>((resolve) => {
    const probe = createServer().listen(0, () => {
      const { port } = probe.address() as { port: number };
      probe.close(() => resolve(port));
    });
  });

// fetch 会先规范化 URL，坏的请求目标只能按原样写进 socket
const rawGet = (target: string, to = port, host = 'localhost') =>
  new Promise<string>((resolve, reject) => {
    const socket = connect(to, '127.0.0.1', () => socket.end(`GET ${target} HTTP/1.1\r\nHost: ${host}\r\nConnection: close\r\n\r\n`));
    let response = '';
    socket.on('data', (chunk) => (response += chunk));
    socket.on('end', () => resolve(response.split('\r\n')[0]));
    socket.on('error', reject);
  });

beforeAll(async () => {
  port = await freePort();
  consolePort = await freePort();
  server = spawn(process.execPath, ['--import', 'tsx', 'src/index.ts'], { cwd: SERVER_DIR, env: { ...process.env, PORT: String(port), CONSOLE_PORT: String(consolePort), DATA_DIR: dataDir } });
  await new Promise<void>((resolve, reject) => {
    let out = '';
    server.stdout!.on('data', (chunk) => {
      out += chunk;
      if (out.includes('Coup server listening') && out.includes('Console listening')) resolve();
    });
    server.on('exit', (code) => reject(new Error(`server exited (${code}) before listening`)));
  });
}, 20_000);

afterAll(() => {
  server?.kill();
  rmSync(dataDir, { recursive: true, force: true });
});

describe('http server', () => {
  it('answers a malformed request target with 400 and keeps serving', async () => {
    expect(await rawGet('/\\[')).toBe('HTTP/1.1 400 Bad Request');
    expect(await rawGet('/healthz')).toBe('HTTP/1.1 200 OK');
    expect(server.exitCode).toBeNull();
  });

  it('serves the console state only on the console port', async () => {
    const state = await fetch(`http://127.0.0.1:${consolePort}/api/state`);
    expect(state.status).toBe(200);
    expect(await state.json()).toEqual({ rooms: [] });
    expect((await fetch(`http://127.0.0.1:${port}/api/state`)).status).toBe(404);
  });

  it('refuses the console to a page on another host name (DNS rebinding)', async () => {
    expect(await rawGet('/api/state', consolePort, `rebind.example:${consolePort}`)).toBe('HTTP/1.1 403 Forbidden');
    expect(await rawGet('/', consolePort, 'rebind.example')).toBe('HTTP/1.1 403 Forbidden');
    expect(await rawGet('/api/state', consolePort, `localhost:${consolePort}`)).toBe('HTTP/1.1 200 OK');
    expect(await rawGet('/api/state', consolePort, '[::1]:18888')).toBe('HTTP/1.1 200 OK');
  });

  it('serves the console page and stats only on the console port', async () => {
    const page = await fetch(`http://127.0.0.1:${consolePort}/`);
    expect(page.headers.get('content-type')).toContain('text/html');
    expect(await page.text()).toContain('/api/stats');
    const stats = await fetch(`http://127.0.0.1:${consolePort}/api/stats?games=all`);
    expect(((await stats.json()) as { since: unknown }).since).toBeNull();
    const since = async (query: string) => ((await (await fetch(`http://127.0.0.1:${consolePort}/api/stats${query}`)).json()) as { since: string }).since;
    expect(Date.parse(await since('?days=1')) - Date.parse(await since('?days=7'))).toBe(6 * 86_400_000);
    expect(await since('?days=oops')).toBe(await since('?days=90'));
    expect((await fetch(`http://127.0.0.1:${port}/api/stats`)).status).toBe(404);
    expect(await (await fetch(`http://127.0.0.1:${port}/`)).text()).not.toContain('/api/stats');
  });
});

// 服务器里没有 socket.io-client：直接在 WebSocket 上说 socket.io 协议（4 开头是消息，0 连上命名空间，2 发事件）
function openTutorial() {
  return new Promise<void>((resolve, reject) => {
    const ws = new WebSocket(`ws://127.0.0.1:${port}/socket.io/?EIO=4&transport=websocket`);
    ws.onerror = () => reject(new Error('websocket error'));
    ws.onmessage = ({ data }) => {
      const packet = String(data);
      if (packet.startsWith('0')) ws.send('40');
      else if (packet.startsWith('40')) ws.send(`42${JSON.stringify(['intent', { type: 'startTutorial' }])}`);
      else if (packet.startsWith('42["joined"')) {
        ws.close();
        resolve();
      }
    };
  });
}

// 运营者通知（ADR 0021）：控制台页面 POST 过来，服务器转给全体或一个房间
describe('运营者通知', () => {
  const post = (body: unknown, headers: Record<string, string> = {}) =>
    fetch(`http://127.0.0.1:${consolePort}/api/notice`, {
      method: 'POST',
      headers: { Origin: `http://127.0.0.1:${consolePort}`, 'Content-Type': 'application/json', ...headers },
      body: JSON.stringify(body),
    });

  // 坐进一个教程房间，记下房间码，之后收到的 operatorNotice 依次放进 notices
  const seated = () =>
    new Promise<{ ws: WebSocket; roomCode: string; notices: unknown[] }>((resolve, reject) => {
      const ws = new WebSocket(`ws://127.0.0.1:${port}/socket.io/?EIO=4&transport=websocket`);
      const notices: unknown[] = [];
      ws.onerror = () => reject(new Error('websocket error'));
      ws.onmessage = ({ data }) => {
        const packet = String(data);
        if (packet === '2') ws.send('3');
        else if (packet.startsWith('0')) ws.send('40');
        else if (packet.startsWith('40')) ws.send(`42${JSON.stringify(['intent', { type: 'startTutorial' }])}`);
        else if (packet.startsWith('42["joined"')) resolve({ ws, roomCode: JSON.parse(packet.slice(2))[1].roomCode, notices });
        else if (packet.startsWith('42["operatorNotice"')) notices.push(JSON.parse(packet.slice(2))[1]);
      };
    });

  it('只收控制台页面自己发来的 JSON：别的来源、没带来源、不是 JSON 的一律 403', async () => {
    expect((await post({ text: 'hi' }, { Origin: 'https://evil.example' })).status).toBe(403);
    expect((await post({ text: 'hi' }, { Origin: 'http://localhost:5173' })).status).toBe(403);
    expect((await post({ text: 'hi' }, { 'Content-Type': 'text/plain' })).status).toBe(403);
    expect((await fetch(`http://127.0.0.1:${consolePort}/api/notice`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"text":"hi"}' })).status).toBe(403);
    expect((await fetch(`http://127.0.0.1:${port}/api/notice`, { method: 'POST' })).status).toBe(404);
  });

  it('空的、过长的、房间码不是字符串的回 400，没有这个房间回 404', async () => {
    expect((await post({ text: '   ' })).status).toBe(400);
    expect((await post({ text: '字'.repeat(201) })).status).toBe(400);
    expect((await post({ text: 'hi', room: 42 })).status).toBe(400);
    expect((await post('not an object')).status).toBe(400);
    expect((await post({ text: 'hi', room: 'NOPE' })).status).toBe(404);
  });

  it('发给全体时每条连接都收到，发给房间时只有房里的收到；文字去掉首尾空白，回报发给了几条连接', async () => {
    const a = await seated();
    const b = await seated();
    try {
      const toRoom = await post({ text: '  只给 A  ', room: a.roomCode });
      expect(await toRoom.json()).toEqual({ sent: 1 });
      const toAll = await post({ text: '字'.repeat(200) });
      expect(((await toAll.json()) as { sent: number }).sent).toBeGreaterThanOrEqual(2);
      await expect.poll(() => a.notices).toEqual([{ text: '只给 A' }, { text: '字'.repeat(200) }]);
      await expect.poll(() => b.notices).toEqual([{ text: '字'.repeat(200) }]);
    } finally {
      a.ws.close();
      b.ws.close();
    }
  });
});

// Toy 版（ADR 0019）：页面开在 B站 的域名下，跨域连到这里
describe('Toy 版', () => {
  const TOY = 'https://www.bilibili.com';
  const connectWith = (auth: string) =>
    new Promise<string>((resolve, reject) => {
      const ws = new WebSocket(`ws://127.0.0.1:${port}/socket.io/?EIO=4&transport=websocket`);
      ws.onerror = () => reject(new Error('websocket error'));
      ws.onmessage = ({ data }) => {
        const packet = String(data);
        if (packet.startsWith('0')) return ws.send(`40${auth}`);
        ws.close();
        resolve(packet);
      };
    });

  it('协议版本对不上的连接被拒绝，对得上或没带的照常连上', async () => {
    expect(await connectWith(JSON.stringify({ protocol: PROTOCOL_VERSION + 1 }))).toBe(`44${JSON.stringify({ message: VERSION_MISMATCH })}`);
    expect(await connectWith(JSON.stringify({ protocol: PROTOCOL_VERSION }))).toMatch(/^40\{"sid"/);
    expect(await connectWith('')).toMatch(/^40\{"sid"/);
  });

  it('只对 Toy 版的域名放行跨域，它取站点设置记一次带来源的打开首页', async () => {
    const other = await fetch(`http://127.0.0.1:${port}/api/site`, { headers: { Origin: 'https://example.com' } });
    expect(other.headers.get('access-control-allow-origin')).toBeNull();
    const site = await fetch(`http://127.0.0.1:${port}/api/site`, { headers: { Origin: TOY } });
    expect(site.headers.get('access-control-allow-origin')).toBe(TOY);
    const polling = await fetch(`http://127.0.0.1:${port}/socket.io/?EIO=4&transport=polling`, { headers: { Origin: TOY } });
    expect(polling.headers.get('access-control-allow-origin')).toBe(TOY);
    const homes = () =>
      readdirSync(dataDir)
        .filter((name) => name.startsWith('visits-'))
        .flatMap((name) => readFileSync(join(dataDir, name), 'utf8').trim().split('\n').map((line) => JSON.parse(line)))
        .filter((v) => v.event === 'home')
        .map((v) => v.edition);
    await expect.poll(homes).toContain('toy');
  });
});

describe('访问', () => {
  it('开教程记一个教程事件，不记建房和开局', async () => {
    await openTutorial();
    // 主页那次访问也在文件里，只看事件名
    const events = () =>
      readdirSync(dataDir)
        .filter((name) => name.startsWith('visits-'))
        .flatMap((name) => readFileSync(join(dataDir, name), 'utf8').trim().split('\n').map((line) => JSON.parse(line).event));
    await expect.poll(events).toContain('tutorial');
    expect(events()).not.toContain('createRoom');
    expect(events()).not.toContain('startGame');
  });
});

// AI 玩家的入口（ADR 0022）：官方客户端从真的端口连进来。牌局里的规矩在 mcp.test.ts
describe('/mcp', () => {
  // 真人开一个房间，留着连接
  const openRoom = () =>
    new Promise<{ ws: WebSocket; roomCode: string }>((resolve, reject) => {
      const ws = new WebSocket(`ws://127.0.0.1:${port}/socket.io/?EIO=4&transport=websocket`);
      ws.onerror = () => reject(new Error('websocket error'));
      ws.onmessage = ({ data }) => {
        const packet = String(data);
        if (packet.startsWith('0')) ws.send('40');
        else if (packet.startsWith('40')) ws.send(`42${JSON.stringify(['intent', { type: 'createRoom', name: 'Host' }])}`);
        else if (packet.startsWith('42["joined"')) resolve({ ws, roomCode: (JSON.parse(packet.slice(2)) as [string, { roomCode: string }])[1].roomCode });
      };
    });

  it.each([
    ['新协议', { mode: { pin: '2026-07-28' } }],
    ['旧协议', { mode: 'legacy' }],
  ] as const)('%s的客户端：列出工具、入座、等待、离开，规则错误作为结果返回', async (_, versionNegotiation) => {
    const { ws, roomCode } = await openRoom();
    const client = new Client({ name: 'test', version: '1' }, { versionNegotiation });
    await client.connect(new StreamableHTTPClientTransport(new URL(`http://127.0.0.1:${port}/mcp`)));
    const call = async (name: string, args: Record<string, unknown>) => {
      const { content, isError } = await client.callTool({ name, arguments: args });
      const { text } = (content as { text: string }[])[0];
      return isError ? { error: text } : (JSON.parse(text) as Record<string, unknown>);
    };
    expect((await client.listTools()).tools.map((t) => t.name)).toEqual(['join_room', 'wait', 'act', 'react', 'leave_room']);
    expect(await call('join_room', { room_code: 'FFFFFF', name: 'A', model: 'm' })).toEqual({ error: expect.stringContaining('No room has this code') });
    const { ticket, players, howToPlay } = await call('join_room', { room_code: roomCode.toLowerCase(), name: 'A', model: 'test-model' });
    // 有的客户端不把服务器说明交给模型：用法也在结果里
    expect(howToPlay).toBe(client.getInstructions());
    expect(players).toEqual([{ name: 'Host', kind: 'human' }, { name: 'A', kind: 'ai', you: true }]);
    expect(await call('act', { ticket, decision: 1, move: 'income' })).toEqual({ error: expect.stringContaining('no longer open') });
    // 别家模型的习惯：用不上的可选参数填 null 或空的，数字写成字符串
    expect(await call('act', { ticket, decision: '1', move: 'income', target: null, role: '', cards: [] })).toEqual({ error: expect.stringContaining('no longer open') });
    expect(await call('react', { ticket, kind: 'phrase', phrase: 'sure', action: null, target: '', has: null, role: null })).toEqual({ error: 'That is not possible right now. Call wait.' }); // 还在大厅，不能表态
    expect(await call('leave_room', { ticket })).toMatchObject({ status: 'left' });
    expect(await call('wait', { ticket })).toEqual({ error: expect.stringContaining('Unknown ticket') });
    await client.close();
    ws.close();
  });

  it('太大的请求不收，服务器照常', async () => {
    const body = JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: { pad: 'x'.repeat(17 * 1024) } });
    const res = await fetch(`http://127.0.0.1:${port}/mcp`, { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' }, body });
    expect(res.status).toBe(413);
    expect(await rawGet('/healthz')).toBe('HTTP/1.1 200 OK');
  });
});
