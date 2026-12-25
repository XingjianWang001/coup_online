import { readdir } from 'node:fs/promises';
import { dataPath, readRecords } from './data-file.ts';
import type { GameSummary } from './room.ts';
import { beijingDay, VISITS_FILE, type VisitRecord } from './visits.ts';

type Summary = Pick<GameSummary, 'startedAt' | 'humans' | 'winner'> & Partial<Pick<GameSummary, 'ais' | 'winnerModel' | 'claude'>> & { computers: unknown[] }; // 只看电脑几位

// 电脑上只分网站版和 Toy 版；手机上的 Toy 版不论在 B站 App 还是浏览器里打开都算手机 Toy
const sourceOf = ({ edition, device }: VisitRecord) =>
  !device ? 'unknown' : edition === 'toy' ? (device === 'desktop' ? 'desktopToy' : 'mobileToy') : ({ desktop: 'desktopWeb', mobile: 'mobileWeb', inapp: 'mobileInApp' } as const)[device];

// 控制台统计。日期都按北京时间；since 为 null 时不限日期：算上所有牌局摘要，访问文件本身只留 90 天。
// 胜率按局：打完的局里真人、电脑、AI 玩家各赢几局，三者相加就是打完的局数。地区按独立访客计，同一访客隔天再来算两次
export function summarizeStats(games: Summary[], visits: VisitRecord[], since: string | null, enabled = false) {
  const daily = new Map<string, { day: string; started: number; finished: number; visitors: Set<string> }>();
  const dayOf = (day: string) => daily.get(day) ?? daily.set(day, { day, started: 0, finished: 0, visitors: new Set() }).get(day)!;
  const humans: Record<number, number> = {};
  const computers: Record<number, number> = {};
  // 自报的模型名 → 打完的局里坐过几个座位、赢过几局。一局里同一个模型可以坐几个座位
  const models = new Map<string, { seats: number; wins: number }>();
  const model = (name: string) => models.get(name) ?? models.set(name, { seats: 0, wins: 0 }).get(name)!;
  const winRate = { finished: 0, human: 0, computer: 0, ai: 0 };
  const claude = { started: 0, ...winRate };
  for (const g of games) {
    const day = beijingDay(new Date(g.startedAt));
    if (since && day < since) continue;
    const d = dayOf(day);
    d.started += 1;
    humans[g.humans] = (humans[g.humans] ?? 0) + 1;
    computers[g.computers.length] = (computers[g.computers.length] ?? 0) + 1;
    if (g.claude) {
      claude.started++;
      if (g.winner) {
        claude.finished++;
        claude[g.winner]++;
      }
    }
    if (!g.winner) continue; // 中途结束：只算开局
    d.finished += 1;
    winRate.finished += 1;
    winRate[g.winner] += 1;
    if (g.claude) continue; // 专房独立统计，同名的自报模型仍留在原表
    for (const name of g.ais ?? []) model(name).seats += 1;
    if (g.winnerModel) model(g.winnerModel).wins += 1;
  }
  // 开教程不在漏斗上，和漏斗各步一样按访问次数另记一行
  const hasClaude = enabled || games.some(g => g.claude) || visits.some(v => v.event === 'joinRoom' && v.via === 'claude');
  const emptyFunnel = () => ({ home: 0, createRoom: 0, joinLink: 0, joinCode: 0, joinQuick: 0, ...(hasClaude && { joinClaude: 0 }), startGame: 0, tutorial: 0 });
  const funnel = emptyFunnel();
  // 按来源（版本 × 设备）拆开的漏斗，各来源相加就是 funnel；只列出现过的来源。没记设备的旧记录归 unknown
  const sources: Partial<Record<ReturnType<typeof sourceOf>, typeof funnel>> = {};
  const regions = new Map<string, Set<string>>();
  for (const v of visits) {
    const day = v.at.slice(0, 10);
    if (since && day < since) continue;
    dayOf(day).visitors.add(v.visitor);
    const step = v.event === 'joinRoom' ? { link: 'joinLink', code: 'joinCode', quick: 'joinQuick', claude: 'joinClaude' }[v.via] : v.event;
    if (step in funnel) {
      funnel[step as keyof typeof funnel] += 1;
      (sources[sourceOf(v)] ??= emptyFunnel())[step as keyof typeof funnel] += 1;
    }
    (regions.get(v.region) ?? regions.set(v.region, new Set()).get(v.region)!).add(`${day} ${v.visitor}`);
  }
  return {
    ...(hasClaude && { claude }),
    daily: [...daily.values()].sort((a, b) => b.day.localeCompare(a.day)).map(({ visitors, ...d }) => ({ ...d, visitors: visitors.size })),
    funnel,
    sources,
    humans,
    computers,
    winRate,
    models: [...models].map(([name, m]) => ({ name, ...m })).sort((a, b) => b.wins - a.wins || b.seats - a.seats),
    regions: [...regions].map(([region, visitors]) => [region, visitors.size] as const).sort((a, b) => b[1] - a[1]),
  };
}

// ponytail: 每次请求都整读 games.jsonl 和 90 个访问文件；朋友圈规模的流量下几 MB 以内，不缓存
// days 是含今天在内的最近几天，null 为不限
export async function readStats(days: number | null, now = new Date(), enabled = false) {
  const names = (await readdir(dataPath('')).catch(() => [] as string[])).filter((name) => VISITS_FILE.test(name));
  const visits = (await Promise.all(names.map((name) => readRecords(name)))).flat() as VisitRecord[];
  const since = days && beijingDay(new Date(now.getTime() - (days - 1) * 86_400_000));
  return { since: since || null, ...summarizeStats((await readRecords('games.jsonl')) as Summary[], visits, since || null, enabled) };
}
