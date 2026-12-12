// ui-check 场景：战绩图。机器人 Bot 建房，真人 Me（页面）和机器人 Bea 加入；开局后 Bea、Bot 先后离开房间弃权，Me 获胜。
// Me 赛后揭晓一张公爵，点「分享战绩」，等 PNG 画好，点「保存图片」。
// 断言：PNG 宽 1080、高随人数；下载文件名带日期；保存后提示「已保存」。把下载下来的 PNG 存进截图目录（poster.png）以便看图。
// 截图：牌局结束后的控制区（dev 上只截这张作对照）、战绩图对话框。
// 用法：pnpm ui-check scripts/ui-check-poster.mjs [截图目录]；英文加 LOCALE=en；手机加 MOBILE=1 W=375 H=812
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';

export const serverEnv = {
  STARTING_PLAYER_RANDOM: '0',
  HANDS: JSON.stringify([['captain', 'ambassador'], ['duke', 'contessa'], ['assassin', 'captain']]),
};

export default async function posterScenario(ui) {
  const assert = (ok, message) => { if (!ok) throw new Error(message); };
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const until = async (what, ok) => {
    for (let i = 0; i < 100; i += 1) {
      if (await ok()) return;
      await sleep(100);
    }
    throw new Error(`超时：${what}`);
  };

  const bot = ui.bot();
  bot.intent({ type: 'createRoom', name: 'Bot' });
  const { roomCode } = await bot.next('joined');
  await ui.joinAs('Me', roomCode);
  const bea = ui.bot();
  bea.intent({ type: 'joinRoom', roomCode, name: 'Bea' });
  await bea.next('joined');
  await until('三人入座', async () => (await ui.evaluate(`document.querySelectorAll('.playerlist li').length`)) === 3);
  bot.intent({ type: 'startGame' });
  await ui.waitFor('.showcase');
  await ui.evaluate(`document.querySelector('.showcase-overlay').click()`);
  bea.intent({ type: 'leaveRoom' });
  await sleep(500);
  bot.intent({ type: 'leaveRoom' });
  await ui.waitFor('.seat.self.winner');
  if (await ui.evaluate("matchMedia('(prefers-reduced-motion: reduce)').matches")) {
    assert(await ui.evaluate("!document.getAnimations().some(a => a.animationName === 'reveal-breathe')"), '减弱动效下暗牌不应呼吸');
  }
  for (let quiet = 0; quiet < 3; quiet = (await ui.evaluate(`!!document.querySelector('.notice')`)) ? 0 : quiet + 1) await sleep(1_000); // 提示条放完
  await ui.evaluate(`document.querySelector('.seat.self button.post-game-reveal').click()`);
  await sleep(800);
  await ui.evaluate(`document.getAnimations().filter((a) => a.effect?.getComputedTiming().endTime !== Infinity).forEach((a) => a.finish())`);
  await ui.evaluate(`document.querySelector('.controls').scrollIntoView({ block: 'center' })`);
  await ui.shot('game-over');
  const open = await ui.evaluate(`[...document.querySelectorAll('.controls-body button')].some((b) => /^(Share your win|分享战绩)$/.test(b.textContent.trim()))`);
  if (!open) return console.log('没有「分享战绩」（dev），只截牌局结束那张');
  // 再来一局和分享战绩同一行，中间留缝
  const gap = await ui.evaluate(`(() => { const [a, b] = [...document.querySelectorAll('.controls-body button')].map((x) => x.getBoundingClientRect()); return b.left - a.right; })()`);
  if (gap < 8) throw new Error(`再来一局和分享战绩之间应有空隙，实际 ${gap}px`);

  await ui.click('^(Share your win|分享战绩)$', '.controls-body');
  await ui.waitFor('.poster-frame img');
  await ui.evaluate(`HTMLAnchorElement.prototype.click = function () { window.__download = { href: this.href, name: this.download }; }`);
  await ui.click('^(Save image|保存图片)$', '.poster-actions');
  await until('下载', () => ui.evaluate(`!!window.__download`));
  const file = await ui.evaluate(`(async () => {
    const blob = await (await fetch(window.__download.href)).blob();
    const bitmap = await createImageBitmap(blob);
    const bytes = new Uint8Array(await blob.arrayBuffer());
    let binary = '';
    for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    return { name: window.__download.name, type: blob.type, size: blob.size, width: bitmap.width, height: bitmap.height, base64: btoa(binary) };
  })()`);
  writeFileSync(join(ui.out, 'poster.png'), Buffer.from(file.base64, 'base64'));
  console.log('战绩图：', file.name, file.type, `${file.width}×${file.height}`, `${Math.round(file.size / 1024)} KB`);
  assert(file.type === 'image/png' && file.width === 1080 && /^coup-\d{4}-\d{2}-\d{2}\.png$/.test(file.name), `下载的图不对：${JSON.stringify({ ...file, base64: undefined })}`);
  assert(/^(Saved|已保存)$/.test(await ui.evaluate(`document.querySelector('.poster-status').textContent`)), '保存后应提示已保存');
  await ui.evaluate(`document.getAnimations().filter((a) => a.effect?.getComputedTiming().endTime !== Infinity).forEach((a) => a.finish())`);
  await ui.shot('poster-dialog');
}
