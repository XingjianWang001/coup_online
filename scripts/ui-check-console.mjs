// ui-check 场景：控制台的房间搜索与筛选、统计范围和地区搜索。
// 用法：pnpm ui-check scripts/ui-check-console.mjs [截图目录]；手机布局加 MOBILE=1 W=390 H=844
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function check(ok, what) {
  if (!ok) throw new Error(`断言失败：${what}`);
  console.log('✔', what);
}

export default async (ui) => {
  const open = async (intent) => {
    const bot = ui.bot();
    const joined = bot.next('joined');
    bot.intent(intent);
    return (await joined).roomCode;
  };
  const lobby = await open({ type: 'createRoom', name: 'Momo' });
  const solo = await open({ type: 'startSolo', name: '小林', seats: 3, strength: 'standard' });
  const tutorial = await open({ type: 'startTutorial', lesson: 0 });

  const codes = () => ui.evaluate(`[...document.querySelectorAll('#rooms > .room')].map((r) => r.dataset.code).join()`);
  const change = (selector, value, event) => ui.evaluate(`(() => {
    const el = document.querySelector(${JSON.stringify(selector)});
    el.value = ${JSON.stringify(value)};
    el.dispatchEvent(new Event('${event}', { bubbles: true }));
  })()`);
  const press = (selector) => ui.evaluate(`document.querySelector(${JSON.stringify(selector)}).click()`);

  await ui.goto(ui.consoleUrl);
  await ui.waitFor('#rooms > .room');
  await ui.waitFor('#regions');
  check((await codes()) === [lobby, solo, tutorial].join(), '不筛选时列出全部房间');
  await change('#room-search', 'momo', 'input');
  check((await codes()) === lobby, '按玩家名搜索，不分大小写');
  await change('#room-search', solo.toLowerCase(), 'input');
  check((await codes()) === solo, '按房间码搜索');
  await sleep(5500);
  check((await codes()) === solo, '轮询之后筛选还在');
  await press('[data-tier="waiting"]');
  check((await codes()) === '', '搜索和状态同时生效');
  await ui.shot('empty');
  await press('#room-reset');
  check((await codes()) === [lobby, solo, tutorial].join(), '清除筛选');
  await press('[data-tier="busy"]');
  check((await codes()) === [solo, tutorial].join(), '按状态筛选');
  await change('#room-type', 'tutorial', 'change');
  check((await codes()) === tutorial, '再按类型筛选');
  await ui.shot('filtered');

  await press('[data-range="days=1"]');
  await ui.waitFor('#stats[aria-busy="false"]');
  check((await ui.evaluate(`document.querySelectorAll('.scroll')[0].querySelectorAll('tr').length`)) === 2, '「今天」只列一天');
  const regions = () => ui.evaluate(`[...document.querySelectorAll('#regions tr:not(:first-child)')].filter((r) => !r.hidden).length`);
  await change('#region-search', '本机', 'input');
  check((await regions()) === 1, '按名字搜地区');
  await change('#region-search', '没有这个地方', 'input');
  check((await regions()) === 0 && !(await ui.evaluate(`document.getElementById('region-none').hidden`)), '搜不到时说明没有匹配的地区');
  check(await ui.evaluate(`document.documentElement.scrollWidth <= innerWidth`), '页面不横向溢出');
};
