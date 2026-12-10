import { describe, expect, it } from 'vitest';
import { ACTION_KEYS, BLOCK_KEYS, loadShortcuts, shortcutOf } from './shortcuts.ts';

const press = (key: string, extra: Partial<KeyboardEvent> = {}) => ({ key, ctrlKey: false, metaKey: false, altKey: false, repeat: false, ...extra });

describe('键盘快捷键', () => {
  it('字母不分大小写，数字和 Esc 照原样', () => {
    expect(shortcutOf(press('c'), false)).toBe('C');
    expect(shortcutOf(press('C'), false)).toBe('C');
    expect(shortcutOf(press('3'), false)).toBe('3');
    expect(shortcutOf(press('Escape'), false)).toBe('Escape');
  });

  it('带修饰键、按住连发、在打字或对话框开着时、其他键都不算', () => {
    expect(shortcutOf(press('c', { ctrlKey: true }), false)).toBeNull();
    expect(shortcutOf(press('r', { metaKey: true }), false)).toBeNull();
    expect(shortcutOf(press('i', { repeat: true }), false)).toBeNull();
    expect(shortcutOf(press('i'), true)).toBeNull();
    expect(shortcutOf(press('Enter'), false)).toBeNull();
    expect(shortcutOf(press(' '), false)).toBeNull();
  });

  it('同一个窗口里的键不重：七种行动各不相同，每种行动的挡法之间也不同', () => {
    expect(new Set(Object.values(ACTION_KEYS)).size).toBe(7);
    expect(BLOCK_KEYS.captain).not.toBe(BLOCK_KEYS.ambassador); // 偷窃的两种挡法
  });
});

describe('快捷键的设置', () => {
  it('默认开，存了 off 才关；读不了存储也当开', () => {
    expect(loadShortcuts(null)).toBe(true);
    expect(loadShortcuts({ getItem: () => 'off' })).toBe(false);
    expect(loadShortcuts({ getItem: () => { throw new Error('blocked'); } })).toBe(true);
  });
});
