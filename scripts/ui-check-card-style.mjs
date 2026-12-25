// localhost 开放牌面风格。确认图腾按需预载，切换宫廷后大牌、座位牌和牌背一起更新，刷新仍保留选择。
// 用法：pnpm ui-check scripts/ui-check-card-style.mjs [截图目录]
export default async function cardStyleScenario(ui) {
  await ui.goto('/');
  await ui.waitFor('.header');
  await ui.click('^(设置|Settings)$', '.entry-form');
  await ui.waitFor('.settings-panel');
  await ui.evaluate('document.getAnimations().forEach((a) => a.finish())');
  await ui.shot('settings');

  if (!(await ui.evaluate(`!!document.querySelector('input[name="cardStyle"][value="totem"]')`))) throw new Error('设置里没有牌面风格');
  await ui.evaluate(`document.querySelector('input[name="cardStyle"][value="totem"]').click()`);
  await ui.click('^(关闭|Close)', '.settings-panel');
  if ((await ui.evaluate('document.documentElement.dataset.cardStyle')) !== 'totem') throw new Error('牌面风格没有切到图腾');
  // 选中图腾后、发牌前，五张画就该预载完，第一次亮牌不用等下载
  const loaded = `performance.getEntriesByType('resource').filter((e) => /\\/assets\\/\\w+-[\\w-]+\\.webp$/.test(e.name) && e.responseEnd > 0).length`;
  for (let i = 0; i < 50 && (await ui.evaluate(loaded)) < 5; i++) await new Promise((r) => setTimeout(r, 100));
  if ((await ui.evaluate(loaded)) !== 5) throw new Error('发牌前没有预载完五张图腾画');

  const host = ui.bot();
  host.intent({ type: 'createRoom', name: 'Bot' });
  const { roomCode } = await host.next('joined');
  await ui.joinAs('Me', roomCode);
  host.intent({ type: 'startGame' });
  await ui.waitFor('.showcase');
  await ui.evaluate('document.getAnimations().forEach((a) => a.finish())');
  await ui.shot('showcase');
  await ui.evaluate("document.querySelector('.showcase-overlay').click()");
  await ui.waitFor('.seat.self .card');
  async function selectStyle(style) {
    await ui.click('^(设置|Settings)$', '.header-actions');
    await ui.waitFor('.settings-panel');
    await ui.evaluate(`document.querySelector('input[name="cardStyle"][value="${style}"]').click()`);
    await ui.waitFor(`html[data-card-style="${style}"]`);
    await ui.click('^(关闭|Close)', '.settings-panel');
  }
  await selectStyle('court');
  await ui.evaluate("document.documentElement.dataset.beforeReload = 'true'");
  await ui.cdp('Page.reload');
  await ui.waitFor('html[data-card-style="court"]:not([data-before-reload]) .seat.self .card');
  const hasArt = selector => ui.evaluate(`getComputedStyle(document.querySelector(${JSON.stringify(selector)})).backgroundImage.includes('.webp')`);
  const backShine = () => ui.evaluate("getComputedStyle(document.querySelector('.opponent .card-back'), '::after').display !== 'none'");
  if (!(await hasArt('.seat.self .card')) || !(await hasArt('.opponent .card-back'))) throw new Error('宫廷手牌或牌背缺图');
  if (await backShine()) throw new Error('宫廷座位的牌背不应有反光层');
  await ui.evaluate('document.getAnimations().filter(a => a.effect.getComputedTiming().endTime !== Infinity).forEach(a => a.finish())');
  await ui.shot('court');
  await selectStyle('default');
  if (await hasArt('.seat.self .card') || await hasArt('.opponent .card-back')) throw new Error('默认风格仍在使用宫廷插画');
  if (!(await backShine())) throw new Error('切回默认风格后牌背反光没有恢复');
}
