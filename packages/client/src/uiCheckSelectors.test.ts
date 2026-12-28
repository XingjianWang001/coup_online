import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// ui-check 场景认的 class 改名或删掉后，「没有 X」的断言什么都没测也照样通过，「有 X」的断言要等有人手动跑才发现（#207、#227）
const read = (dir: URL, pattern: RegExp) =>
  readdirSync(dir, { recursive: true, encoding: 'utf8' })
    .filter((file) => pattern.test(file) && !file.includes('.test.'))
    .map((file) => readFileSync(new URL(file, dir), 'utf8'));
const src = new URL('./', import.meta.url);
const styles = [
  ...read(src, /\.css$/),
  readFileSync(new URL('../index.html', import.meta.url), 'utf8'),
  readFileSync(new URL('../../server/src/console.html', import.meta.url), 'utf8'),
].join('\n');
// 只写在 className 上、没有样式的 class，例如 .timeout-pick
const classNameLines = read(src, /\.tsx?$/).join('\n').split('\n').filter((line) => /className|classList/.test(line)).join('\n');
const exists = (cls: string) =>
  new RegExp(`\\.${cls}(?![\\w-])`).test(styles) || new RegExp(`[\\s'"\`]${cls}[\\s'"\`]`).test(classNameLines);
const SELECTOR_ARGUMENT = /(?:querySelector(?:All)?|waitFor|count|closest|matches)\(\s*(['"`])((?:(?!\1).)*)\1/g;

describe('ui-check 场景', () => {
  it('选择器里的 class 界面里都还有', () => {
    const scripts = new URL('../../../scripts/', import.meta.url);
    const stale = readdirSync(scripts)
      .filter((file) => /^ui-.*\.mjs$/.test(file))
      .flatMap((file) =>
        [...readFileSync(new URL(file, scripts), 'utf8').matchAll(SELECTOR_ARGUMENT)]
          .flatMap(([, , selector]) => [...selector.replace(/\$\{[^}]*\}/g, '').matchAll(/\.([A-Za-z_][\w-]*)/g)])
          .filter(([, cls]) => !exists(cls))
          .map(([, cls]) => `${file} .${cls}`),
      );
    expect([...new Set(stale)]).toEqual([]);
  });
});
