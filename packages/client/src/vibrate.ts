import type { PublicState } from '@coup/shared';
import type { LocaleStorage } from './localization.ts';

// 震动提醒（CONTEXT.md）：非你不可的决定刚落到你头上时，手机轻震一下：轮到你行动、你被指定为目标、你的声称被质疑要翻牌。
// 只是提醒你看一眼，哪种情况都一样轻。人人都能回应的问询窗口不震，不然每次有人声称全桌都在震；
// 失去影响力之前总是你刚被针对过或刚亲手质疑过，也不另震
export const BUZZ_MS = 30;

const myTurn = (s: PublicState | null, me: string) => s?.phase === 'choosingAction' && s.currentPlayerId === me;
// 待结算的行动以你为目标：从声称起，经问询、阻挡，到你选失去哪张，都是同一件事。
// 政变不能质疑也不能阻挡，一宣布就直接轮到你选失去哪张，公开状态里没有待结算的行动
const targetsMe = (s: PublicState | null, me: string) =>
  s?.phase !== 'gameOver' && (s?.pending?.targetId === me || (s?.phase === 'choosingLoss' && s.lossPlayerId === me && !s.pending));
const challengesMe = (s: PublicState | null, me: string) => s?.phase === 'showdown' && s.showdown?.claimantId === me;

// 两份相邻的牌局状态之间该不该震：只看刚成立的，同一件事不震第二次。prev 为 null 是刚进房（开局、重连）
export function buzzFor(prev: PublicState | null, next: PublicState, me: string, remainingMs: number | null): boolean {
  // 时限和公开状态一起到。教程没有时限，不能等下一条手牌消息里的教程标记。
  if (remainingMs == null || remainingMs <= 0) return false;
  if (!next.players.find((p) => p.id === me)?.alive) return false;
  return [myTurn, targetsMe, challengesMe].some((now) => now(next, me) && !now(prev, me));
}

// 设置里的开关，默认开。只有触屏设备上的浏览器支持震动时设置里才有这一项：iOS 的浏览器都不支持；
// 桌面 Chrome 有这个接口却没有震动马达，给个开关也没用
const VIBRATE_KEY = 'coup.vibrate';

export const canVibrate = () => typeof navigator.vibrate === 'function' && matchMedia('(pointer: coarse)').matches;

export function loadVibrate(storage: LocaleStorage | null): boolean {
  try {
    return storage?.getItem(VIBRATE_KEY) !== 'off';
  } catch {
    return true;
  }
}

export function persistVibrate(storage: LocaleStorage | null, on: boolean): void {
  try {
    storage?.setItem(VIBRATE_KEY, on ? 'on' : 'off');
  } catch {
    // 存不进就只在这个页面生效
  }
}
