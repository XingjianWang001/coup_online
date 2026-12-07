import { clampNickname } from '@coup/shared';
import { TOY_TITLE } from './toyTitle.ts';

// Toy 版（CONTEXT.md、ADR 0019）是同一个客户端的另一种构建：`pnpm build:toy`，即 vite 的 toy 模式
export const TOY = import.meta.env.MODE === 'toy';
// Toy 版的页面不在服务器的域名下，接口和 socket 都要写全地址；网站版同源，留空
export const SERVER: string = import.meta.env.VITE_SERVER_URL ?? '';
// Toy 版有自己的名字，页面标题和页头都用它；网站版没有，按界面语言取 appTitle
export const TITLE = TOY ? TOY_TITLE : undefined;

// 加入链接。Toy 版的包开在 www.bilibilitoy.com 的 iframe 里，外面套着 www.bilibili.com 上同一路径的页面：
// 发给朋友的得是外面那个地址。外层页面把查询参数原样带给 iframe，锚点不带（2026-12 在线上的 Toy 页面核实过）
export function inviteLink(base: string | null, roomCode: string, toy = TOY, pathname?: string): string {
  if (toy) return `https://www.bilibili.com${pathname ?? window.location.pathname}?room=${roomCode}`;
  return base ? `${base}?room=${roomCode}` : '';
}

// Toy SDK（toy 模式下由 vite.config.ts 写进 index.html）里用到的那一点
interface ToySdk {
  isSupport(ability: string): Promise<boolean>;
  getUserProfile(): Promise<{ nickname?: unknown }>;
  share(req: { path: string }): Promise<void>;
  // 一挂上就先收到一次当前状态，之后变了才再收到
  onContainerChange(listener: (state: { safeArea: Record<'top' | 'bottom', number> }) => void): () => void;
}
declare global {
  interface Window {
    toy?: ToySdk;
  }
}

// B站 App 里 Toy 铺满全屏，状态栏、右上角的胶囊按钮和底部的条压在页面上。要让开多少听平台的（胶囊已经算在 top 里），
// 写成 style.css 里的 --toy-safe-top / --toy-safe-bottom；旋转、切沉浸时平台会再通知。只有 App 里支持，别处什么都不做。
// 顶上要让开时再标一个 data-toy-capsule：房间里的页头据此挪到胶囊左边（style.css）
// ponytail: 只管上下：这个游戏竖着玩，横屏时左右的让位没做
export async function followToySafeArea(sdk: ToySdk | undefined, root: Pick<HTMLElement, 'style' | 'toggleAttribute'> = document.documentElement): Promise<void> {
  try {
    if (!sdk || !(await sdk.isSupport('onContainerChange'))) return;
    sdk.onContainerChange(({ safeArea }) => {
      for (const side of ['top', 'bottom'] as const) {
        if (Number.isFinite(safeArea?.[side])) root.style.setProperty(`--toy-safe-${side}`, `${Math.max(0, safeArea[side])}px`);
      }
      root.toggleAttribute('data-toy-capsule', safeArea?.top > 0);
    });
  } catch {
    // 让不开就照普通页面排
  }
}

// B站 App 里的原生分享面板：只给相对这个 Toy 的路径，完整链接由平台生成（和 inviteLink 拼出来的是同一个地址）。
// 只有 App 里支持；浏览器里、没被嵌进 B站 的页面里都是 null，大厅就只有「复制」
export async function toyShare(sdk: ToySdk | undefined): Promise<((roomCode: string) => void) | null> {
  try {
    if (!sdk || !(await sdk.isSupport('share'))) return null;
    // 玩家关掉面板也算 reject，不用管
    return (roomCode) => void sdk.share({ path: `index.html?room=${roomCode}` }).catch(() => {});
  } catch {
    return null;
  }
}

// 取不到 B站 昵称时系统给的名字：平台不许玩家自己填
export const randomNickname = () => `玩家${Math.floor(1000 + Math.random() * 9000)}`;

// 玩家的 B站 昵称，收成合法昵称。SDK 不在（浏览器里直接打开）、不支持、玩家拒绝授权、昵称收不成，都是 null。
// getUserProfile 要在玩家的点击里调，所以放在点「创建房间」「加入房间」的时候
export async function toyNickname(sdk: ToySdk | undefined): Promise<string | null> {
  try {
    if (!sdk || !(await sdk.isSupport('getUserProfile'))) return null;
    return clampNickname((await sdk.getUserProfile()).nickname);
  } catch {
    return null;
  }
}
