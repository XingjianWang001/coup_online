// ui-check 场景：设置里的背景音乐（喇叭 + 音量滑块 + 曲目单选 + 决战曲开关，换曲目时的加载提示）与制作人员里的音乐素材，都从入口菜单打开。先截图再断言，在没有背景音乐的分支上也能截到改动前的样子。
// 用法：pnpm ui-check scripts/ui-check-music.mjs [截图目录]
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const mp3s = `performance.getEntriesByType('resource').filter((e) => /\\/assets\\/(?!fx-)[\\w-]+\\.mp3$/.test(e.name) && e.responseEnd > 0).length`;
const duelMp3 = `performance.getEntriesByType('resource').filter((e) => /rain-love-dj-[\\w-]+\\.mp3$/.test(e.name) && e.responseEnd > 0).length`;
const duelBox = `document.querySelector('.music-options ~ .language-option input')`;
const effectsBox = `document.querySelector('input[name="effects"]')`;
const stereoBox = `document.querySelector('input[name="stereo"]')`;
const samples = `performance.getEntriesByType('resource').filter((e) => e.name.includes('/assets/fx-') && e.responseEnd > 0).length`;
const slider = (prop) => `document.querySelector('.music-volume')?.${prop}`;
const muted = `document.querySelector('.music-mute')?.getAttribute('aria-pressed')`;
const piece = (name) => `document.querySelector('.settings-panel input[name="musicPiece"][value="${name}"]')`;
const musicNotice = `document.querySelector('.settings-overlay .music-notice .transient-message')?.textContent ?? ''`;
// 之后每条分轨的下载先等 ms 毫秒；ms 为负时等完直接失败。本机下载太快，不拖慢看不到加载提示
const slowMp3 = (ms) => `(() => {
  window.realFetch ??= window.fetch;
  window.fetch = (url, options) => !/\.mp3$/.test(String(url)) ? window.realFetch(url, options)
    : new Promise((resolve) => setTimeout(resolve, ${Math.abs(ms)})).then(() => ${ms < 0 ? `Promise.reject(new TypeError('offline'))` : 'window.realFetch(url, options)'});
})()`;
const check = (ok, message) => {
  if (!ok) throw new Error(message);
};

async function openSettings(ui) {
  await ui.click('^(设置|Settings)$', '.entry-form');
  await ui.waitFor('.settings-panel');
  await ui.evaluate('document.getAnimations().forEach((a) => a.finish())');
}

export default async function musicScenario(ui) {
  await ui.goto('/');
  await ui.waitFor('.header');
  await openSettings(ui);
  await ui.shot('settings');
  await ui.click('^(关闭设置|Close settings)$', '.settings-panel');
  await ui.click('^(制作人员|Credits)$', '.entry-form');
  await ui.waitFor('.credits-list, .settings-panel p');
  await sleep(300); // 等私有名单的请求落定，免得截到「正在加载」
  await ui.shot('credits');

  // 默认开着、音量 50；没静音时先载入大厅的一条，其余随后在后台载入，一共 7 条（含胜利曲）
  check((await ui.evaluate('!!document.querySelector(".music-credits a[href*=\\"by/4.0\\"]")')), '致谢里没有 MTG 的 CC BY 4.0 署名');
  await ui.click('^(关闭|Close)$', '.settings-panel');
  await openSettings(ui);
  check((await ui.evaluate(slider('getAttribute("aria-valuetext")'))) === '50%', '默认音量不是 50%');
  for (let i = 0; i < 100 && (await ui.evaluate(mp3s)) < 7; i++) await sleep(100);
  check((await ui.evaluate(mp3s)) === 7, '没有载入全部 7 条分轨');
  check((await ui.evaluate(samples)) === 3, '没有载入金币、发牌和翻牌音效');
  check(await ui.evaluate(`${effectsBox}.checked && ${stereoBox}.checked`), '默认没有开启音效和左右定位');
  await ui.evaluate(`${stereoBox}.scrollIntoView({ block: 'center' })`);
  await ui.shot('settings-effects');
  await ui.evaluate(`${stereoBox}.click()`);
  await ui.evaluate(`${effectsBox}.click()`);
  check(await ui.evaluate(`${stereoBox}.disabled`), '关闭音效后仍能调整左右定位');

  // 曲目默认是爵士。换成探戈：它没响起前弹加载提示，响起后收起
  check((await ui.evaluate(`${piece('jazz')}?.checked`)) === true, '默认曲目不是爵士');
  await ui.evaluate(slowMp3(3000));
  await ui.evaluate(`${piece('tango')}.click()`);
  await ui.waitFor('.settings-overlay .music-notice .notice');
  check(/探戈|Tango/.test(await ui.evaluate(musicNotice)), '换曲目时没有弹加载提示');
  await ui.evaluate('document.getAnimations().forEach((a) => a.finish())');
  await ui.shot('settings-loading');
  for (let i = 0; i < 80 && (await ui.evaluate(musicNotice)); i++) await sleep(100);
  check(!(await ui.evaluate(musicNotice)), '探戈响起后加载提示没有收起');
  check((await ui.evaluate(`${piece('tango')}.checked`)) === true, '没有选中探戈');
  // 换回爵士时下载失败：弹红色提示，单选退回仍在放的探戈
  await ui.evaluate(slowMp3(-200));
  await ui.evaluate(`${piece('jazz')}.click()`);
  await ui.waitFor('.settings-overlay .music-notice .error');
  check(/爵士|Jazz/.test(await ui.evaluate(musicNotice)), '加载失败的提示没有点名曲目');
  check((await ui.evaluate(`${piece('tango')}.checked`)) === true, '加载失败后单选没有退回仍在放的曲目');
  await ui.evaluate('document.getAnimations().forEach((a) => a.finish())');
  await ui.shot('settings-load-failed');
  await ui.evaluate(slowMp3(0));

  // 拖到 30，再从 30 拖到 0：记作静音，喇叭划断；取消静音回到 30
  await ui.type('.music-volume', '30');
  // 按下滑块开始新一次拖动（headless 页面没有窗口焦点，focus() 不触发 focus 事件，所以用 pointerdown）
  await ui.evaluate(`document.querySelector('.music-volume').dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }))`);
  await ui.type('.music-volume', '0');
  check((await ui.evaluate(muted)) === 'true', '拖到 0 没有记作静音');
  await ui.evaluate('document.getAnimations().forEach((a) => a.finish())');
  await ui.shot('settings-muted');
  await ui.evaluate(`document.querySelector('.music-mute').click()`);
  check((await ui.evaluate(slider('getAttribute("aria-valuetext")'))) === '30%', '取消静音没有回到拖动前的音量');

  // 决战曲默认关、不下载；打开后才下载
  check((await ui.evaluate(`${duelBox}?.checked`)) === false, '决战曲开关默认不是关的');
  check((await ui.evaluate(duelMp3)) === 0, '决战曲没打开就下载了');
  await ui.evaluate(`${duelBox}.click()`);
  for (let i = 0; i < 100 && (await ui.evaluate(duelMp3)) < 1; i++) await sleep(100);
  check((await ui.evaluate(duelMp3)) === 1, '打开决战曲后没有下载');

  // 静音后刷新：仍是静音，一条分轨都不下
  await ui.evaluate(`document.querySelector('.music-mute').click()`);
  await ui.goto('/');
  await ui.waitFor('.header');
  await sleep(1000);
  check((await ui.evaluate(mp3s)) === 0, '静音时仍在下载分轨');
  check((await ui.evaluate(samples)) === 0, '静音时仍在下载音效');
  await openSettings(ui);
  check(await ui.evaluate(`!${effectsBox}.checked && !${stereoBox}.checked`), '刷新后没有记住音效设置');
  check((await ui.evaluate(muted)) === 'true' && (await ui.evaluate(slider('value'))) === '0', '刷新后没有记住静音');
  check((await ui.evaluate(`${duelBox}?.checked`)) === true, '刷新后没有记住决战曲开关');
  check((await ui.evaluate(`${piece('tango')}?.checked`)) === true, '刷新后没有记住选中的曲目');
}
