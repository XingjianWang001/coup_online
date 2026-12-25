// 仅供 ui-check-claude 的子进程模拟 Toy 公钥与本机站点设置，仍走真正的验签。
import fs from 'node:fs/promises';
import { syncBuiltinESMExports } from 'node:module';
const read = fs.readFile;
const request = globalThis.fetch;
fs.readFile = (file, ...args) => String(file).endsWith('/.private-credits/sites.json')
  ? Promise.resolve(JSON.stringify({localhost: {toyId: '1'}})) : read(file, ...args);
syncBuiltinESMExports();
globalThis.fetch = (url, ...args) => {
  if (url === 'https://api.anthropic.com/v1/messages') {
    const { messages } = JSON.parse(args[0].body);
    if (/小林|test-player|ticket/.test(JSON.stringify(messages))) throw new Error('身份泄漏');
    return Response.json({ content: [{ type: 'text', text: '0' }] });
  }
  return url === 'https://api.bilibili.com/x/toy/open/identity/jwks'
  ? Promise.resolve(Response.json({keys:[JSON.parse(process.env.UI_TEST_JWK)]})) : request(url, ...args);
};
