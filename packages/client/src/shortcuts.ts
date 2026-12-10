import type { ActionType, Role } from '@coup/shared';

// 键盘快捷键（CONTEXT.md）：控制区的按钮用 aria-keyshortcuts 标出自己的键，按下这个键就是点这个按钮。
// 按钮禁用、教程只放开一个、换内容后的短暂 inert，都跟着按钮走，不用在这里另判
export const ACTION_KEYS: Record<ActionType, string> = { income: 'I', foreignAid: 'F', coup: 'C', tax: 'T', assassinate: 'A', steal: 'S', exchange: 'E' };
// 阻挡按角色的首字母。刺客挡不了任何行动，只为凑齐 Record；队长和女伯爵同是 C，但从来不会同时出现（偷窃挡法是队长、大使，暗杀只有女伯爵）
export const BLOCK_KEYS: Record<Role, string> = { duke: 'D', captain: 'C', ambassador: 'A', contessa: 'C', assassin: 'A' };
export const CHALLENGE_KEY = 'C';
export const PASS_KEY = 'P';
export const REMATCH_KEY = 'R';
export const CANCEL_KEY = 'Escape';
// 选目标：按按钮的先后，1 起
export const targetKey = (index: number) => String(index + 1);

// 这次按键要找的 aria-keyshortcuts 值。带修饰键（浏览器自己的快捷键）、按住连发、正在输入框里打字或有对话框开着时不算
export function shortcutOf(event: Pick<KeyboardEvent, 'key' | 'ctrlKey' | 'metaKey' | 'altKey' | 'repeat'>, busy: boolean): string | null {
  if (busy || event.repeat || event.ctrlKey || event.metaKey || event.altKey) return null;
  if (event.key === CANCEL_KEY) return CANCEL_KEY;
  return /^[a-z0-9]$/i.test(event.key) ? event.key.toUpperCase() : null;
}

// 设置里的开关，默认关：没打开过的人不会因为误按一个字母就行动了。只有电脑上（能悬浮的精确指针）设置里才有这一项：手机和 B站 App 里没有键盘，给个开关也没用
const SHORTCUTS_KEY = 'coup.shortcuts';

export const hasKeyboard = () => matchMedia('(hover: hover) and (pointer: fine)').matches;

export function loadShortcuts(storage: Pick<Storage, 'getItem'> | null): boolean {
  try {
    return storage?.getItem(SHORTCUTS_KEY) === 'on';
  } catch {
    return false;
  }
}

export function persistShortcuts(storage: Pick<Storage, 'setItem'> | null, on: boolean): void {
  try {
    storage?.setItem(SHORTCUTS_KEY, on ? 'on' : 'off');
  } catch {
    // 存不进就只在这个页面生效
  }
}
