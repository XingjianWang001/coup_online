import { createHmac, randomBytes } from 'node:crypto';
import { readdir, rm } from 'node:fs/promises';
import { IP2Region } from 'ip2region/node';
import { appendRecord, dataPath } from './data-file.ts';

// 漏斗上的四种事件；进房分经加入链接和手输房间码。开教程另记一种，不在漏斗上。
// 来自 Toy 版的带 edition；不带的是网站版，加这一项之前的记录也都是。device 是按 User-Agent 分的设备类别，加这一项之前的记录没有
export type Visit = ({ event: 'home' | 'createRoom' | 'startGame' | 'tutorial' } | { event: 'joinRoom'; via: 'link' | 'code' | 'quick' | 'claude' }) & { edition?: 'toy'; device?: Device };
type Device = 'desktop' | 'mobile' | 'inapp';
// 访问文件里的一行
export type VisitRecord = Visit & { at: string; region: string; visitor: string };

// 访问按北京时间每天一个文件，只留最近 90 天（含今天）
export const visitsFile = (day: string) => `visits-${day}.jsonl`;
export const VISITS_FILE = /^visits-(\d{4}-\d{2}-\d{2})\.jsonl$/;
export const oldestVisitDay = (now: Date) => beijingDay(new Date(now.getTime() - 89 * 86_400_000));

// 一条访问只有小时、事件、版本、设备类别、地区和当天的访客哈希：不写 IP，也不写昵称、房间码。写失败只打日志
export function recordVisit(ip: string, visit: Visit, now = new Date()): Promise<void> {
  const record: VisitRecord = { at: `${beijingHour(now)}:00+08:00`, ...visit, region: regionOf(ip), visitor: visitorOf(ip, now) };
  return appendRecord(visitsFile(beijingDay(now)), record).catch((error) => console.error('visit write error', error));
}

// 只留电脑、手机、手机上 App 的内置浏览器（微信、QQ 等）三类，User-Agent 本身不写。
// shortcut: iPad 的 Safari 默认报成 Mac，算电脑；BiliApp 这个标记没在真机上核实过，要细分平板或别的 App 时再加
export function deviceOf(userAgent = ''): Device {
  if (!/Mobi|Android|iPhone|iPad|iPod|HarmonyOS/i.test(userAgent)) return 'desktop';
  return /MicroMessenger|\bQQ\/|Weibo|DingTalk|BiliApp/i.test(userAgent) ? 'inapp' : 'mobile';
}

// 北京时间（UTC+8）的日期 YYYY-MM-DD 和精确到小时的 YYYY-MM-DDTHH
const beijing = (now: Date) => new Date(now.getTime() + 8 * 3_600_000).toISOString();
export const beijingDay = (now: Date) => beijing(now).slice(0, 10);
const beijingHour = (now: Date) => beijing(now).slice(0, 13);

// 独立访客：IP 的 HMAC，密钥按北京时间每天一换，只在内存里。跨天、跨重启都认不出同一个人
let key = { day: '', secret: Buffer.alloc(0) };
export function visitorOf(ip: string, now: Date): string {
  const day = beijingDay(now);
  if (key.day !== day) key = { day, secret: randomBytes(32) };
  return createHmac('sha256', key.secret).update(ip).digest('hex').slice(0, 16);
}

// 访问（ADR 0015）：写入时把 IP 换成地区后丢掉。内置的 IPv4 + IPv6 数据库约 48 MB，启动时同步读进内存
const regions = new IP2Region({ mappedIPv6: 'ipv4' });

// 数据库里国外的国名是英文：按国家代码换成中文，和国内的市名一个语言
const countryNames = new Intl.DisplayNames('zh-CN', { type: 'region', fallback: 'none' });

// 国内到市，国外到国家。回环和内网地址（SSH 隧道经 Docker 网关进来）记为本机
export function regionOf(ip: string): string {
  let hit;
  try {
    hit = regions.lookup(ip);
  } catch {
    return '未知'; // 不是合法 IP（如伪造的 X-Forwarded-For）
  }
  if (ip === '::1' || String(hit?.extensions?.region).startsWith('Reserved|')) return '本机';
  if (!hit?.country?.name) return '未知';
  const { code, name } = hit.country;
  if (code === 'CN') return hit.city?.name ?? hit.subdivisions?.[0]?.name ?? name;
  return (code && /^[A-Z]{2}$/.test(code) && countryNames.of(code)) || name; // 格式不对的代码 of() 会抛错
}

// 超过 90 天的按天文件整个删掉。文件名里的日期是北京时间，按字符串比较即可
export async function pruneVisits(now = new Date()): Promise<void> {
  const oldest = oldestVisitDay(now);
  const names = await readdir(dataPath('')).catch(() => []);
  for (const name of names) {
    const day = VISITS_FILE.exec(name)?.[1];
    if (day && day < oldest) await rm(dataPath(name), { force: true });
  }
}
