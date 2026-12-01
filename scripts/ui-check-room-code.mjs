// ui-check 场景：入口的房间码六格。用 CDP 的输入法接口模拟拼音组字，断言组字中六格先显示字母、
// 空格或数字选成汉字后换回字母（数字也算一位）、粘贴整个房间码替换已填内容、全角转半角；截一张组字中的图。
// 用法：pnpm ui-check scripts/ui-check-room-code.mjs [截图目录]
export default async function roomCodeScenario(ui) {
  const failures = [];
  const input = '.code-cells input';
  const cells = () => ui.evaluate(`[...document.querySelectorAll('.code-cells .cell')].map((c) => c.textContent).join('')`);
  const expectCells = async (want, what) => {
    const got = await cells();
    if (got !== want) failures.push(`${what}：六格是 ${JSON.stringify(got)}，应为 ${JSON.stringify(want)}`);
  };
  const compose = (text) => ui.cdp('Input.imeSetComposition', { text, selectionStart: text.length, selectionEnd: text.length });
  const commit = (text) => ui.cdp('Input.insertText', { text });
  // 输入法里按下的键：keyCode 229、key 为 Process，只带物理键位
  const imeKey = async (code) => {
    await ui.cdp('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: 'Process', code, windowsVirtualKeyCode: 229 });
    await ui.cdp('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Process', code, windowsVirtualKeyCode: 229 });
  };

  await ui.cdp('Emulation.setFocusEmulationEnabled', { enabled: true });
  await ui.goto('/');
  await ui.waitFor('.entry-form');
  await ui.click('^(多人|Multiplayer)$', '.entry-form');
  await ui.waitFor(input);
  await ui.evaluate(`document.querySelector(${JSON.stringify(input)}).focus()`);

  // 拼音组字中：框里是 a'b，六格只显示字母
  await compose('a');
  await compose("a'b");
  await expectCells('AB', '组字中');
  await ui.shot('composing');
  // 空格选成汉字：换回 AB
  await imeKey('Space');
  await commit('阿布');
  await expectCells('AB', '空格选词后');
  // 接着敲 c，按 1 选词：C 和 1 都留下
  await compose('c');
  await imeKey('Digit1');
  await commit('从');
  await expectCells('ABC1', '数字选词后');
  // 回车提交字母原样，全角转半角
  await compose('ｄ');
  await imeKey('Enter');
  await commit('ｄ');
  await expectCells('ABC1D', '全角提交后');
  // Esc 取消组字：什么都不加
  await compose('e');
  await imeKey('Escape');
  await ui.cdp('Input.imeSetComposition', { text: '', selectionStart: 0, selectionEnd: 0 });
  await commit('');
  await expectCells('ABC1D', '取消组字后');

  // 粘贴一整条加入链接：替换已填的几位
  await ui.evaluate(`(() => {
    const dt = new DataTransfer();
    dt.setData('text/plain', '来玩 https://coup.example.com/?room=ff09ab');
    document.querySelector(${JSON.stringify(input)}).dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
  })()`);
  await expectCells('FF09AB', '粘贴链接后');

  if (failures.length) throw new Error(failures.join('\n'));
}
