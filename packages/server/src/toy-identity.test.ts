import { generateKeyPairSync, sign, type KeyObject } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import { cachedKeys, verifyToyToken } from './toy-identity.ts';

const NOW = new Date('2026-12-17T08:00:00Z');
const ISSUER = 'https://api.bilibili.com/x/toy';
const seconds = (date: Date) => Math.floor(date.getTime() / 1000);

const b64 = (value: object | Buffer) => Buffer.from(value instanceof Buffer ? value : JSON.stringify(value)).toString('base64url');
const pair = () => generateKeyPairSync('ec', { namedCurve: 'P-256' });
const jwkOf = (publicKey: KeyObject, kid: string) => ({ ...publicKey.export({ format: 'jwk' }), kid, use: 'sig', alg: 'ES256' });

function token(privateKey: KeyObject, { header = {}, claims = {} }: { header?: object; claims?: object } = {}) {
  const head = b64({ alg: 'ES256', kid: 'k1', typ: 'JWT', ...header });
  const body = b64({ iss: ISSUER, aud: 'toy:1001', sub: 'open-id-1', exp: seconds(NOW) + 600, ...claims });
  return `${head}.${body}.${b64(sign('sha256', Buffer.from(`${head}.${body}`), { key: privateKey, dsaEncoding: 'ieee-p1363' }))}`;
}

function setup() {
  const { privateKey, publicKey } = pair();
  const load = vi.fn(async () => [jwkOf(publicKey, 'k1')]);
  return { privateKey, load, keys: cachedKeys(load) };
}

it('专房入场令牌只可使用一次，普通控制台标记不消费它', async () => {
  const { privateKey, keys } = setup();
  const claims = { jti: 'one', exp: seconds(new Date()) + 300 };
  const signed = token(privateKey, { claims });
  expect(await verifyToyToken(signed, '1001', new Date(), keys)).toBe('open-id-1');
  const enter = () => verifyToyToken(signed, '1001', new Date(), keys, true);
  expect(await Promise.all([enter(), enter()])).toEqual(['open-id-1', null]);
});

describe('verifyToyToken', () => {
  it('returns sub for a token signed by the platform key for this Toy', async () => {
    const { privateKey, keys } = setup();
    expect(await verifyToyToken(token(privateKey), '1001', NOW, keys)).toBe('open-id-1');
    // aud 也可以是数组
    expect(await verifyToyToken(token(privateKey, { claims: { aud: ['toy:9', 'toy:1001'] } }), '1001', NOW, keys)).toBe('open-id-1');
  });

  it.each([
    ['another Toy', { claims: { aud: 'toy:2002' } }],
    ['another issuer', { claims: { iss: 'https://example.com' } }],
    ['an expired token', { claims: { exp: seconds(NOW) - 1 } }],
    ['no expiry', { claims: { exp: undefined } }],
    ['a missing sub', { claims: { sub: undefined } }],
    ['an empty sub', { claims: { sub: '' } }],
    ['an over-long sub', { claims: { sub: 'x'.repeat(129) } }],
    ['alg none', { header: { alg: 'none' } }],
    ['alg HS256', { header: { alg: 'HS256' } }],
    ['a kid the keys do not have', { header: { kid: 'other' } }],
    ['no kid', { header: { kid: undefined } }],
  ])('rejects %s', async (_, parts) => {
    const { privateKey, keys } = setup();
    expect(await verifyToyToken(token(privateKey, parts), '1001', NOW, keys)).toBeNull();
  });

  it('rejects a token signed by another key and one whose payload was changed', async () => {
    const { privateKey, keys } = setup();
    expect(await verifyToyToken(token(pair().privateKey), '1001', NOW, keys)).toBeNull();
    const [head, , signature] = token(privateKey).split('.');
    const forged = `${head}.${b64({ iss: ISSUER, aud: 'toy:1001', sub: 'someone-else', exp: seconds(NOW) + 600 })}.${signature}`;
    expect(await verifyToyToken(forged, '1001', NOW, keys)).toBeNull();
  });

  it('rejects a key that is not a P-256 EC key', async () => {
    const { privateKey } = setup();
    const keys = cachedKeys(async () => [{ kty: 'RSA', kid: 'k1', n: 'AQAB', e: 'AQAB' }]);
    expect(await verifyToyToken(token(privateKey), '1001', NOW, keys)).toBeNull();
  });

  it.each([
    ['a non-string', 42],
    ['nothing', undefined],
    ['two segments', 'aaa.bbb'],
    ['four segments', 'a.b.c.d'],
    ['non base64url characters', 'a b.c.d'],
    ['an over-long string', `${'a'.repeat(4097)}.b.c`],
  ])('returns null for %s without fetching the keys', async (_, input) => {
    const { load, keys } = setup();
    expect(await verifyToyToken(input, '1001', NOW, keys)).toBeNull();
    expect(load).not.toHaveBeenCalled();
  });

  it('returns null for garbage that has the right shape', async () => {
    const { keys } = setup();
    expect(await verifyToyToken('e30.e30.e30', '1001', NOW, keys)).toBeNull();
    expect(await verifyToyToken('###.e30.e30'.replace('###', 'bm90LWpzb24'), '1001', NOW, keys)).toBeNull();
  });
});

describe('cachedKeys', () => {
  it('fetches once for five minutes, then again', async () => {
    const { load, keys } = setup();
    await keys(NOW.getTime());
    await keys(NOW.getTime() + 299_000);
    expect(load).toHaveBeenCalledTimes(1);
    await keys(NOW.getTime() + 300_000);
    expect(load).toHaveBeenCalledTimes(2);
  });

  it('does not fetch again for 30 seconds after a failure', async () => {
    const load = vi.fn(async (): Promise<never> => { throw new Error('down'); });
    const keys = cachedKeys(load);
    expect(await keys(NOW.getTime())).toBeNull();
    expect(await keys(NOW.getTime() + 29_000)).toBeNull();
    expect(load).toHaveBeenCalledTimes(1);
    await keys(NOW.getTime() + 30_000);
    expect(load).toHaveBeenCalledTimes(2);
  });

  it('shares one fetch between calls that arrive together', async () => {
    const { load, keys } = setup();
    await Promise.all([keys(NOW.getTime()), keys(NOW.getTime())]);
    expect(load).toHaveBeenCalledTimes(1);
  });

  it('keeps using the last keys it got when a refresh fails', async () => {
    const { privateKey, publicKey } = pair();
    const load = vi.fn(async () => [jwkOf(publicKey, 'k1')]);
    const keys = cachedKeys(load);
    await keys(NOW.getTime());
    load.mockRejectedValue(new Error('down'));
    const later = new Date(NOW.getTime() + 300_000);
    expect(await verifyToyToken(token(privateKey, { claims: { exp: seconds(later) + 600 } }), '1001', later, keys)).toBe('open-id-1');
    await keys(later.getTime() + 29_000);
    expect(load).toHaveBeenCalledTimes(2);
  });

  it('treats a response without a key list as a failure', async () => {
    expect(await cachedKeys(async () => undefined as never)(NOW.getTime())).toBeNull();
  });
});
