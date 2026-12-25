// 独立进程。只在运营者已核实纯赠额组织、有效期及支持地区后启动，游戏服务器不持有模型密钥。
import * as z from 'zod';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { setTimeout as sleep } from 'node:timers/promises';
import { choose } from './sonnet.ts';

const { CLAUDE_ROOM_KEY: key, ANTHROPIC_API_KEY: apiKey, CLAUDE_SERVER_URL: origin } = process.env;
const expires = Date.parse(process.env.CLAUDE_GRANT_ONLY_UNTIL ?? '');
if (!origin || !key || key.length < 32 || !apiKey || !(expires > Date.now()) || process.env.CLAUDE_GRANT_ONLY !== 'confirmed') {
  throw new Error('缺少专房配置或纯赠额确认已过期，拒绝启动');
}
const server = new URL(origin);
if (server.protocol !== 'https:' && !['localhost', '127.0.0.1'].includes(server.hostname)) throw new Error('需要 HTTPS');
const session = new URL('/claude/session', server);
const headers = { Authorization: 'Bearer ' + key };
let stopping = false;
let creditStop = false;
let client: Client | undefined;
const abort = new AbortController();
function stop() {
  stopping = true;
  abort.abort();
  void client?.close();
}
process.once('SIGINT', stop);
process.once('SIGTERM', stop);
setInterval(() => {
  if (Date.now() >= expires) {
    creditStop = true;
    stop();
  }
}, 1000).unref();

while (!stopping) {
  let ticket: string | undefined;
  try {
    client = new Client({ name: 'toy-claude', version: '1' });
    await client.connect(new StreamableHTTPClientTransport(new URL('/mcp', server)));
    const res = await fetch(session, { method: 'POST', headers, redirect: 'error', signal: AbortSignal.timeout(10000) });
    if (!res.ok) throw new Error('seat unavailable');
    const seat = z.object({ ticket: z.string(), rules: z.string() }).parse(await res.json());
    ticket = seat.ticket;
    const decide = choose(apiKey, seat.rules, abort.signal);
    let action: Record<string, unknown> | null = null;
    while (!stopping) {
      const reply = await client.callTool({ name: action ? 'act' : 'wait', arguments: { ...action, ticket } });
      const message = reply.content[0];
      if (reply.isError && action) { action = null; continue; } // 决定已变，重新等局面
      if (reply.isError || message?.type !== 'text') throw new Error('seat lost');
      if (Date.now() >= expires || stopping) { creditStop = true; stop(); break; }
      try {
        action = await decide(JSON.parse(message.text));
      } catch {
        // 不重试余额不明的请求，避免重启后反复开放入口。
        creditStop = true;
        stop();
      }
    }
  } catch {
    if (!stopping) console.warn('专房连接中断，稍后重连');
  } finally {
    if (ticket) await fetch(session, {
      method: 'POST', redirect: 'error', signal: AbortSignal.timeout(5000),
      headers: { ...headers, 'x-seat-ticket': ticket, 'x-credit-stop': creditStop ? '1' : '0' },
    }).catch(() => {});
    await client?.close().catch(() => {});
  }
  if (!stopping) await sleep(5000);
}
if (creditStop) console.warn('模型或赠额不可用。核实赠额后再启动。');
