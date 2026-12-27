import type { LocaleStorage } from './localization.ts';

// 公告（CONTEXT.md）：只有 Toy 版显示，所以只写中文。新的加在最前面，旧的留着
export interface News {
  date: string; // YYYY-MM-DD，写提交 Toy 更新的那天
  title: string;
  body: string[];
}

export const NEWS: readonly News[] = [
  {
    date: '2026-12-27',
    title: '牌桌焕新',
    body: ['优化了牌桌布局，手牌和可选行动更容易看清了。'],
  },
  {
    date: '2026-12-27',
    title: '创建的房间现在默认公开',
    body: [
      '根据玩家的反馈，「创建房间」开出的房间由默认私密改为默认公开，使用「快速加入」的玩家可能会进来一起玩。',
      '只想和朋友玩？房主可以在开局前，用玩家名单上方的「私密 / 公开」开关改回私密。',
      '欢迎在评论区留下宝贵的建议！',
    ],
  },
];

// 记的是读到第几条：公告只增不减，条数比记下的多就是有没读过的
const NEWS_KEY = 'coup.newsRead';

export function hasUnreadNews(storage: LocaleStorage | null): boolean {
  try {
    return Number(storage?.getItem(NEWS_KEY) ?? 0) < NEWS.length;
  } catch {
    return false; // 记不住读没读过，就不一直标着没读
  }
}

export function markNewsRead(storage: LocaleStorage | null): void {
  try {
    storage?.setItem(NEWS_KEY, String(NEWS.length));
  } catch {
    // 存不进就只在这个页面生效
  }
}
