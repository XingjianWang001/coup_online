// 先用 VITE_SERVER_URL=http://localhost:41831 构建 Toy 版。仅在本机给 ui-check 的独立子进程注入测试平台。
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { generateKeyPairSync, randomUUID, sign } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { setTimeout as pause } from 'node:timers/promises';

const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
const b64 = obj => Buffer.from(JSON.stringify(obj)).toString('base64url');
let account = 'test-player';
function token() {
  const body = b64({ alg: 'ES256', kid: 'test' }) + '.' + b64({ iss: 'https://api.bilibili.com/x/toy', sub: account, aud: 'toy:1', exp: Date.now()/1000 + 300, jti: randomUUID() });
  return body + '.' + sign('sha256', Buffer.from(body), {key: privateKey, dsaEncoding:'ieee-p1363'}).toString('base64url');
}
const app = createServer();
await new Promise(resolve => app.listen(0, '127.0.0.1', resolve));
const host = 'http://127.0.0.1:' + app.address().port;
const direct = process.env.T3_DIRECT === '1';
export const serverEnv = {
  DATA_DIR: join(tmpdir(), 'coup-toy-' + randomUUID()), CLAUDE_ROOM_KEY: randomUUID(), TOY_ORIGINS: host, STARTING_PLAYER_RANDOM: '0',
  CLAUDE_T3_KEY: direct ? randomUUID() : '',
  NODE_OPTIONS: '--import=' + new URL('./ui-toy-platform.mjs', import.meta.url).href,
  UI_TEST_JWK: JSON.stringify({ ...publicKey.export({ format: 'jwk' }), kid: 'test' }),
};

// 代替 T3 会话连接真实的专房 MCP，模型决策在这里固定为收入。工具发现本身不能开房。
async function connectDirect(ui) {
  const { Client, StreamableHTTPClientTransport } = createRequire(new URL('../packages/server/package.json', import.meta.url))('@modelcontextprotocol/client');
  const client = new Client({ name: 'test-claude', version: '1' }, { versionNegotiation: { mode: 'legacy' } });
  const requestInit = { headers: { authorization: 'Bearer ' + serverEnv.CLAUDE_T3_KEY } };
  assert.equal((await fetch(ui.url + '/claude/session', { ...requestInit, method:'POST' })).ok, false);
  await client.connect(new StreamableHTTPClientTransport(new URL(ui.url + '/claude/mcp'), { requestInit }));
  assert.deepEqual((await client.listTools()).tools.map(t => t.name), ['take_seat','play','leave']);
  const online = async () => (await (await fetch(ui.consoleUrl + 'api/state')).json()).rooms[0].claude.online;
  assert.equal(await online(), false);
  const call = (name, args) => client.callTool({ name, arguments: args });
  const { session } = JSON.parse((await call('take_seat', {})).content[0].text);
  assert.ok(session);
  assert.equal((await call('take_seat', {})).isError, true);
  const acting = call('play', { session }).then(async response => {
    const text = response.content[0].text;
    assert.doesNotMatch(text, /小林|test-player|ticket/);
    const { decision } = JSON.parse(text);
    const { choice } = decision.options.find(o => o.move === 'income');
    return call('play', { session, decision: decision.id, choice });
  });
  return async () => {
    assert.equal((await call('leave', { session })).isError, undefined);
    await acting;
    assert.equal(await online(), false);
    await client.close();
  };
}

function connectWorker(ui) {
  const worker = spawn(process.execPath, ['--import','tsx','src/claude-worker.mts'], {
    cwd: new URL('../packages/server/', import.meta.url), stdio: 'inherit', windowsHide: true,
    env: { ...process.env, ...serverEnv, CLAUDE_SERVER_URL:ui.url, ANTHROPIC_API_KEY:'local-test',
      CLAUDE_GRANT_ONLY:'confirmed', CLAUDE_GRANT_ONLY_UNTIL:new Date(Date.now()+60000).toISOString() }
  });
  process.once('exit', () => worker.kill());
  return () => worker.kill();
}

export default async function (ui) {
  app.on('request', (req, res) => {
    if (req.url === '/') return res.setHeader('Content-Type','text/html').end('<meta name="viewport" content="width=device-width, initial-scale=1"><style>body{margin:0}</style><iframe style="border:0;width:100%;height:100%" src="/index.html"></iframe>');
    if (req.url === '/token') return res.end(token());
    if (!/^\/(index\.html|(assets|fonts)\/[\w.-]+)$/.test(req.url)) return res.writeHead(404).end();
    const asset = readFileSync(new URL('../packages/client/dist-toy' + req.url, import.meta.url));
    if (req.url.endsWith('.html')) return res.setHeader('Content-Type','text/html; charset=utf-8').end(asset.toString().replace(/<script src="https:.*toy-sdk.js"><\/script>/,
      `<script>
        window.toy = {
          isSupport: async k => ['getUserProfile','getIdentityToken','onContainerChange'].includes(k),
          getUserProfile: async () => ({nickname:'小林'}),
          getIdentityToken: async () => ({token:await (await fetch('/token')).text()}),
          getContainerState: async () => ({safeArea: {top:88, right:0, bottom:34, left:0}}),
          onContainerChange: listener => { window.changeInsets = safeArea => listener({safeArea}); }
        };
      </script>`));
    if (req.url.endsWith('.js')) return res.setHeader('Content-Type','text/javascript').end(asset.toString().replaceAll('http://localhost:41831', ui.url));
    if (req.url.endsWith('.css')) res.setHeader('Content-Type','text/css');
    res.end(asset);
  });
  const session = ui.url + '/claude/session';
  const headers = { authorization: 'Bearer ' + serverEnv.CLAUDE_ROOM_KEY };
  assert.equal((await fetch(session, {method:'POST'})).ok, false);
  for (const auth of [{}, headers]) {
    assert.equal((await fetch(ui.url + '/claude/mcp', {method:'POST', headers:auth})).status, 404);
  }
  const stop = direct ? await connectDirect(ui) : connectWorker(ui);
  const frame = expr => ui.evaluate(`((d)=>${expr})(document.querySelector('iframe')?.contentDocument)`);
  async function wait(selector) {
    for(let i=0;i<80;i++) {
      if (await frame(`!!d?.querySelector('${selector}')`)) return;
      await pause(100);
    }
    throw Error(selector + ' ' + await frame('d?.body?.innerText ?? document.body.innerText'));
  }
  await ui.goto(host);
  await wait('.claude-entry');
  assert.equal((await fetch(session, {method:'POST', headers})).status, 409);
  await pause(1500);
  async function checkInsets(top, left, right) {
    const entry = await frame(`(() => {
      const panel = d.querySelector('.claude-entry');
      const box = panel.getBoundingClientRect();
      const rules = d.querySelector('.header-actions').getBoundingClientRect();
      return {
        flask: !!panel.querySelector('svg') && !panel.innerText.includes('实验'),
        top: Math.min(box.top, rules.top), left: box.left, right: d.documentElement.clientWidth - rules.right,
        separate: box.right < rules.left && Math.max(box.bottom, rules.bottom) <= d.querySelector('h1').getBoundingClientRect().top,
        clickable: box.height >= 44 && d.elementFromPoint(box.left + 12, box.top + 22) === panel.querySelector('button')
      };
    })()`);
    assert.ok(entry.top >= top && entry.left >= left && entry.right >= right &&
      entry.flask && entry.separate && entry.clickable, JSON.stringify(entry));
  }
  await checkInsets(88, 0, 0);
  await frame('d.defaultView.changeInsets({top:48, left:52, right:40, bottom:20})');
  await checkInsets(48, 52, 40);
  if (await frame('d.documentElement.clientWidth > d.documentElement.clientHeight')) await ui.shot('landscape');
  await frame('d.defaultView.changeInsets({top:88, left:0, right:0, bottom:34})');
  await checkInsets(88, 0, 0);
  await ui.shot('entry');
  assert.equal(await frame('d.body.scrollWidth<=d.documentElement.clientWidth'), true);
  await frame("d.querySelector('.claude-entry button').click()");
  await wait('.playerlist');
  assert.equal(await frame("!!d.querySelector('.roomcode,.invite,.roster-controls')"), false);
  await pause(400);
  await ui.shot('lobby');
  await frame("d.querySelector('.start-game').click()");
  await wait('.table');
  // 模拟模型选第一项（收入），轮到真人，验证完整的 MCP wait → 模型 → act。
  let room;
  for (let i=0;i<80;i++) {
    room = (await (await fetch(ui.consoleUrl + 'api/state')).json()).rooms[0];
    if (room.game.currentPlayerId === room.hostId) break;
    await pause(100);
  }
  assert.equal(room.game.currentPlayerId, room.hostId);
  assert.equal(room.game.players[0].coins, 2);
  // 保留原玩家连接，在第二个独立的 Toy 页面验证局中观战与报名。
  account = 'test-spectator';
  await ui.evaluate(`(() => {
    localStorage.removeItem('coup_identity');
    localStorage.removeItem('coup_room');
    const first = document.querySelector('iframe');
    const next = first.cloneNode();
    first.hidden = true;
    first.before(next);
  })()`);
  await wait('.claude-entry');
  assert.match(await frame("d.querySelector('.claude-entry').innerText"), /正在对战中/);
  await pause(1500);
  await checkInsets(88, 0, 0);
  await ui.shot('spectate');
  await frame("d.querySelector('.claude-entry button').click()");
  await wait('.claude-queue button');
  await frame("d.querySelector('.claude-queue button').click()");
  await wait('.claude-queue [role=status]');
  assert.match(await frame("d.querySelector('.claude-queue').innerText"), /排队第 1 位/);
  await pause(500);
  await ui.shot('queue');
  await ui.goto(ui.consoleUrl);
  await ui.waitFor('details.room');
  await ui.evaluate("document.querySelector('details.room').open=true");
  await pause(500);
  assert.match(await ui.evaluate('document.body.innerText'),/Claude 对战房/);
  await ui.shot('console');
  await ui.evaluate("document.querySelector('#stats .wide').scrollIntoView({block:'center'})");
  await ui.shot('stats');
  assert.match(await ui.evaluate('document.querySelector("#stats").innerText'), /Claude 对战房/);
  await stop();
  app.close();
}
