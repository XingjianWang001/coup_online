import { createPublicKey, verify, type JsonWebKey } from 'node:crypto';

// Toy 平台的身份令牌（ADR 0019）：本地验签，不用平台的回源接口（按来源 IP 限流）。
// 验过的 toyOpenId 平台说不是鉴权凭证、不得写进埋点和公开日志：调用方只放内存，这里也不打日志。
const JWKS_URL = 'https://api.bilibili.com/x/toy/open/identity/jwks';
const ISSUER = 'https://api.bilibili.com/x/toy';
const MAX_TOKEN_LENGTH = 4096;
const KEYS_TTL_MS = 5 * 60_000;
// 取失败也缓存一小会儿：别让一串坏令牌把请求一条条打到平台
const FAILED_TTL_MS = 30_000;
const BASE64URL = /^[A-Za-z0-9_-]+$/;

type Jwk = JsonWebKey & { kid?: string };
// 返回 null 表示取不到公钥
export type KeySource = (now: number) => Promise<Jwk[] | null>;

export function cachedKeys(load: () => Promise<Jwk[]>): KeySource {
  let entry: { until: number; keys: Promise<Jwk[] | null> } | undefined;
  // 上一份取到的公钥：重取失败时接着用，平台抖一下不至于谁都认不上
  let good: Jwk[] | null = null;
  return (now) => {
    if (!entry || now >= entry.until) {
      // entry 要在等结果之前换掉：同时来的调用拿同一个在途请求，不各取一次
      const fresh: NonNullable<typeof entry> = {
        until: now + KEYS_TTL_MS,
        keys: load().then((list) => {
          if (!Array.isArray(list)) throw new Error('no key list');
          return (good = list);
        }).catch(() => {
          fresh.until = now + FAILED_TTL_MS;
          return good;
        }),
      };
      entry = fresh;
    }
    return entry.keys;
  };
}

async function fetchJwks(): Promise<Jwk[]> {
  // 不跟重定向：公钥只认这个地址给的，被引到别处就等于谁都能签发令牌
  const res = await fetch(JWKS_URL, { signal: AbortSignal.timeout(5000), redirect: 'error' });
  if (!res.ok) throw new Error(`jwks ${res.status}`);
  return ((await res.json()) as { keys: Jwk[] }).keys;
}

// shortcut: 缓存里没有令牌的 kid 时不提前重取，平台换钥后最多晚 5 分钟认得；换钥频繁时再加一次按 kid 的重取
const platformKeys = cachedKeys(fetchJwks);

const decode = (part: string): Record<string, unknown> | null => {
  const value: unknown = JSON.parse(Buffer.from(part, 'base64url').toString('utf8'));
  return value && typeof value === 'object' ? value as Record<string, unknown> : null;
};

// 令牌验过就返回 toyOpenId（sub），任何一步不过都是 null，不抛。
// 专房入场令牌只消费一次。普通房只作控制台标记，不会占用专房的入场机会。
const consumed = new Map<string, number>();
export async function verifyToyToken(token: unknown, toyId: string, now = new Date(), keys: KeySource = platformKeys, consume = false): Promise<string | null> {
  if (typeof token !== 'string' || token.length > MAX_TOKEN_LENGTH) return null;
  const parts = token.split('.');
  if (parts.length !== 3 || !parts.every((part) => BASE64URL.test(part))) return null;
  try {
    const header = decode(parts[0]);
    if (header?.alg !== 'ES256' || typeof header.kid !== 'string') return null;
    const jwk = (await keys(now.getTime()))?.find((key) => key.kid === header.kid);
    if (jwk?.kty !== 'EC' || jwk.crv !== 'P-256') return null;
    const key = createPublicKey({ key: jwk, format: 'jwk' });
    if (!verify('sha256', Buffer.from(`${parts[0]}.${parts[1]}`), { key, dsaEncoding: 'ieee-p1363' }, Buffer.from(parts[2], 'base64url'))) return null;
    const claims = decode(parts[1]);
    if (!claims || claims.iss !== ISSUER) return null;
    const audience = `toy:${toyId}`;
    if (!(Array.isArray(claims.aud) ? claims.aud.includes(audience) : claims.aud === audience)) return null;
    if (typeof claims.exp !== 'number' || claims.exp * 1000 <= now.getTime()) return null;
    if (consume) {
      const { jti, exp } = claims;
      if (typeof jti !== 'string' || !jti || !Number.isFinite(exp) || exp * 1000 <= Date.now()) return null;
      for (const [id, until] of consumed) if (until <= Date.now()) consumed.delete(id);
      if (consumed.has(jti) || consumed.size >= 10000) return null;
      consumed.set(jti, exp * 1000);
    }
    const { sub } = claims;
    return typeof sub === 'string' && sub.length >= 1 && sub.length <= 128 ? sub : null;
  } catch {
    return null;
  }
}
