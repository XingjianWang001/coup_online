// ui-check scenario: a join request is sent, the link drops before the reply arrives.
// After the connection returns, the entry form must not stay busy forever.
// Usage: pnpm ui-check scripts/ui-check-ux-lost.mjs
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export default async function uxLostScenario(ui) {
  const network = (offline, latency = 0) =>
    ui.cdp('Network.emulateNetworkConditions', { offline, latency, downloadThroughput: -1, uploadThroughput: -1 });
  await ui.cdp('Network.enable');
  // engine.io only listens to the browser's offline event when the host is not localhost
  await ui.goto(ui.url.replace('localhost', '127.0.0.1'));
  await ui.waitFor('.entry-form button');
  await ui.click('^多人$|^Multiplayer$');
  await ui.waitFor('input');
  await ui.type('input', 'Me');
  await ui.type('.code-cells input', 'ABCDEF');
  await sleep(1100);
  // the request leaves slowly, then the link drops before the reply
  await network(false, 600);
  await ui.click('^加入房间$|^Join room$');
  await network(true);
  await sleep(2400);
  await network(false);
  await sleep(7000);
  const busy = await ui.evaluate("[...document.querySelectorAll('.entry-form button')].filter((b) => b.disabled).map((b) => b.textContent)");
  console.log({ busy });
  if (busy.length) throw new Error('room entry stuck after the reply was lost');
}
