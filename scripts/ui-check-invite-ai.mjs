// ui-check 场景：邀请 AI（#210）。入口的设置里复制的邀请只有地址；多人房间里还带房间码；问号弹出说明气泡，点别处收起。
// 用法：pnpm ui-check scripts/ui-check-invite-ai.mjs [截图目录]；中文加 LOCALE=zh-CN，手机宽度加 MOBILE=1 W=393 H=780
export default async function inviteAiScenario(ui) {
  const assert = (ok, message) => { if (!ok) throw new Error(message); };
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const close = (panel) => ui.click('^(Close|关闭)$', panel);
  // 记下「复制」写进剪贴板的文字，不碰真的剪贴板
  const copyInvite = async () => {
    await ui.waitFor('.invite-ai');
    await ui.evaluate(`document.execCommand = () => ((window.copied = document.activeElement.value), true)`);
    await ui.evaluate(`document.querySelector('.invite-ai').scrollIntoView({ block: 'end' })`);
    await ui.evaluate(`document.querySelector('.invite-ai button:last-child').focus()`);
    await ui.click('^(Copy invite|复制邀请)$', '.invite-ai');
    await sleep(100);
    assert(/^(Copied|已复制)$/.test(await ui.evaluate(`document.querySelector('.invite-ai button:last-child').textContent`)), '复制后按钮应写已复制');
    assert(await ui.evaluate(`document.activeElement === document.querySelector('.invite-ai button:last-child')`), '复制后焦点应留在按钮上');
    return ui.evaluate('window.copied');
  };
  const mcp = new URL('/mcp', ui.url).href;

  await ui.goto('/');
  await ui.waitFor('.entry-stage button');
  await ui.click('^(设置|Settings)$');
  const atEntry = await copyInvite();
  assert(atEntry.includes(`codex mcp add coup --url ${mcp}`) && !/Room code:|房间码：/.test(atEntry), `入口的邀请只有地址：${atEntry}`);
  await close('.settings-panel');

  await ui.click('^(多人|Multiplayer)$', '.entry-form');
  await ui.waitFor('input');
  await ui.type('input', 'Me');
  await ui.click('Create room|创建房间');
  await ui.waitFor('.roomcode');
  const roomCode = await ui.evaluate(`document.querySelector('.roomcode b').textContent.trim()`);
  await ui.click('^(设置|Settings)$');
  const inRoom = await copyInvite();
  assert(inRoom.includes(mcp) && inRoom.includes(roomCode), `房间里的邀请应带房间码：${inRoom}`);
  await sleep(300);
  await ui.shot('invite-settings');

  const tip = `document.querySelector('.settings-tip')`;
  const shown = () => ui.evaluate(`getComputedStyle(${tip}).opacity === '1'`);
  assert(!(await shown()), '没碰问号时不该有气泡');
  await ui.evaluate(`document.querySelector('.invite-ai .settings-help').click()`);
  await sleep(400);
  assert(await shown(), '点问号应弹出说明');
  assert(await ui.evaluate(`(() => { const body = document.querySelector('.settings-body').getBoundingClientRect(); const r = ${tip}.getBoundingClientRect(); return r.top >= body.top && r.left >= body.left && r.right <= body.right; })()`), '气泡不该被设置面板裁掉');
  assert(await ui.evaluate(`!document.querySelector('.rules')`), '问号不该打开规则中心');
  await ui.shot('invite-tip');
  await ui.evaluate(`document.querySelector('.settings-panel h2').dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }))`);
  await sleep(400);
  assert(!(await shown()), '点别处应收起');
  console.log('✔ 邀请 AI：复制的内容和说明都对');
}
