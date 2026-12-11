import { clampNickname, type GameEvent } from '@coup/shared';
import type { Session } from './session.ts';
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
  // base64 是可以直接当 img.src 的 PNG
  getQrCode(req: { path: string; size: number }): Promise<{ base64: string }>;
  // 图片可以是 data:image/png;base64,… 整串。分享上限 2 MB，存相册 5 MB
  sharePicture(req: { base64Data: string }): Promise<void>;
  saveImageToAlbum(req: { base64Data: string; hintMsg?: string }): Promise<{ localPath: string }>;
  // 一挂上就先收到一次当前状态，之后变了才再收到
  onContainerChange(listener: (state: { safeArea: Record<(typeof SIDES)[number], number> }) => void): () => void;
}
const SIDES = ['top', 'right', 'bottom', 'left'] as const;
declare global {
  interface Window {
    toy?: ToySdk & ToyRank;
  }
}

// B站 App 里 Toy 铺满全屏，状态栏、右上角的胶囊按钮和底部的条压在页面上。四边各要让开多少听平台的（胶囊已经算在 top 里），
// 写成 style.css 里的 --toy-safe-*；旋转、切沉浸时平台会再通知。平台说 App 里不要拿 env(safe-area-inset-*) 估，
// 所以同时标上 data-toy-app，样式据此把 env 那一份归零。只有 App 里支持，别处什么都不做
export async function followToySafeArea(sdk: Pick<ToySdk, 'isSupport' | 'onContainerChange'> | undefined, root: Pick<HTMLElement, 'style' | 'toggleAttribute'> = document.documentElement): Promise<void> {
  try {
    if (!sdk || !(await sdk.isSupport('onContainerChange'))) return;
    sdk.onContainerChange(({ safeArea }) => {
      root.toggleAttribute('data-toy-app', true);
      for (const side of SIDES) {
        if (Number.isFinite(safeArea?.[side])) root.style.setProperty(`--toy-safe-${side}`, `${Math.max(0, safeArea[side])}px`);
      }
    });
  } catch {
    // 让不开就照普通页面排
  }
}

// 分享和二维码给平台的都是相对这个 Toy 的路径，完整链接由平台生成（和 inviteLink 拼出来的是同一个地址）
const roomPath = (roomCode: string) => `index.html?room=${roomCode}`;

// B站 App 里的原生分享面板。只有 App 里支持；浏览器里、没被嵌进 B站 的页面里都是 null，大厅就只有「复制」
export async function toyShare(sdk: Pick<ToySdk, 'isSupport' | 'share'> | undefined): Promise<((roomCode: string) => void) | null> {
  try {
    if (!sdk || !(await sdk.isSupport('share'))) return null;
    // 玩家关掉面板也算 reject，不用管
    return (roomCode) => void sdk.share({ path: roomPath(roomCode) }).catch(() => {});
  } catch {
    return null;
  }
}

// 二维码显示成 240px 见方，按 2 倍屏要图；平台限 80–1024
const QR_SIZE = 480;

// 房间二维码：平台生成编码加入链接的二维码，同桌的朋友用 B站 App 扫一下就进这个房间。
// App 里和浏览器里都支持；预览页上平台判为不支持，没被嵌进 B站 的页面也是 null，大厅就没有「二维码」
export async function toyQrCode(sdk: Pick<ToySdk, 'isSupport' | 'getQrCode'> | undefined): Promise<((roomCode: string) => Promise<string>) | null> {
  try {
    if (!sdk || !(await sdk.isSupport('getQrCode'))) return null;
    return async (roomCode) => {
      const { base64 } = await sdk.getQrCode({ path: roomPath(roomCode), size: QR_SIZE });
      // 文档说给的就能当 img.src；万一只给了编码本身，补上前缀
      return base64.startsWith('data:') ? base64 : `data:image/png;base64,${base64}`;
    };
  } catch {
    return null;
  }
}

// 战绩图（CONTEXT.md）在 B站 App 里的去处：分享图片本身、存进相册。只有 App 里支持；浏览器里两样都没有，战绩图就只能下载
export async function toyPicture(sdk: Pick<ToySdk, 'isSupport' | 'sharePicture' | 'saveImageToAlbum'> | undefined): Promise<{ share?: (image: string) => Promise<void>; save?: (image: string) => Promise<void> }> {
  try {
    if (!sdk) return {};
    const [share, save] = await Promise.all([sdk.isSupport('sharePicture'), sdk.isSupport('saveImageToAlbum')]);
    return {
      ...(share && { share: (image: string) => sdk.sharePicture({ base64Data: image }) }),
      ...(save && { save: async (image: string) => void (await sdk.saveImageToAlbum({ base64Data: image, hintMsg: '保存战绩图需要相册权限' })) }),
    };
  } catch {
    return {};
  }
}

// 取不到 B站 昵称时系统给的名字：平台不许玩家自己填
export const randomNickname = () => `玩家${Math.floor(1000 + Math.random() * 9000)}`;

// 玩家的 B站 昵称，收成合法昵称。SDK 不在（浏览器里直接打开）、不支持、玩家拒绝授权、昵称收不成，都是 null。
// 平台要求第一次取昵称由玩家的操作触发，所以在点「创建房间」「加入房间」的时候取；能不能取（supported）要在页面打开时
// 就问好传进来：点击之后再去问一趟，等回来可能已经不算玩家的操作了
export async function toyNickname(sdk: Pick<ToySdk, 'getUserProfile'> | undefined, supported: Promise<boolean>): Promise<string | null> {
  try {
    if (!sdk || !(await supported)) return null;
    return clampNickname((await sdk.getUserProfile()).nickname);
  } catch {
    return null;
  }
}

// 排行榜（CONTEXT.md）用到的平台排行榜。平台按「Toy + 榜位 + 周期」分开存，每人每个榜位只留交过的最高分
interface ToyRank {
  submitScore(req: { board: number; score: number }): Promise<{ score: number }>;
  // 没上榜时 ranked 为 false，rank 和 score 都是 0
  getMyRank(req: { board: number; period: 'all' }): Promise<{ ranked: boolean; rank: number; score: number }>;
  getRankList(req: { board: number; period: 'all'; limit: number }): Promise<unknown>;
}
const STRONG_WINS = 1; // 榜位 1：进阶胜场
const LEADERBOARD_SIZE = 50;

export interface RankRow {
  rank: number;
  score: number;
  nickname: string;
  avatar: string;
}
export interface Leaderboard {
  top: RankRow[];
  mine: { rank: number; score: number } | null; // 没上榜或没登录读不到
}

// 记进阶胜场的一局：单人模式（教程不算），全桌电脑都是进阶，这批事件里牌局以自己获胜结束。
// 牌局结束的事件只在当时推一次，重连不补发，所以同一局不会记两次
export function strongSoloWin(s: Pick<Session, 'solo' | 'tutorialStep' | 'playerId' | 'players'>, events: GameEvent[]): boolean {
  return (
    s.solo &&
    s.tutorialStep === null &&
    s.players.every((p) => p.id === s.playerId || p.strength === 'strong') &&
    events.some((e) => e.type === 'gameOver' && e.winnerId === s.playerId)
  );
}

// 平台只留最高分，所以交的是累计数：读出自己总榜上的分，加 1 再交。第一次交时平台先弹数据授权。
// 平台不支持（预览页、没被嵌进 B站）、没登录、玩家拒绝授权或网络失败，这一局就不记（有意的简化：不排队重试）
export async function toyRecordStrongWin(sdk: (Pick<ToySdk, 'isSupport'> & Pick<ToyRank, 'getMyRank' | 'submitScore'>) | undefined): Promise<void> {
  try {
    if (!sdk || !(await sdk.isSupport('submitScore'))) return;
    const { score } = await sdk.getMyRank({ board: STRONG_WINS, period: 'all' });
    await sdk.submitScore({ board: STRONG_WINS, score: score + 1 });
  } catch {
    // 见上
  }
}

// 打开排行榜时读一次：前 50 名和自己的名次。榜单来自平台，形状不对的行丢掉
export async function toyLeaderboard(sdk: Pick<ToyRank, 'getMyRank' | 'getRankList'> | undefined): Promise<Leaderboard> {
  if (!sdk) throw new Error('no Toy SDK');
  const [list, mine] = await Promise.all([
    sdk.getRankList({ board: STRONG_WINS, period: 'all', limit: LEADERBOARD_SIZE }),
    sdk.getMyRank({ board: STRONG_WINS, period: 'all' }).catch(() => null),
  ]);
  if (!Array.isArray(list)) throw new Error('leaderboard is not a list');
  const top = list.flatMap((row: Partial<Record<keyof RankRow, unknown>> | null) => {
    const { rank, score, nickname, avatar } = row ?? {};
    return finite(rank) && finite(score) && typeof nickname === 'string' ? [{ rank, score, nickname, avatar: typeof avatar === 'string' ? avatar : '' }] : [];
  });
  return { top, mine: mine?.ranked ? { rank: mine.rank, score: mine.score } : null };
}
const finite = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n);
