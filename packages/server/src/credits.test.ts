import { expect, it } from 'vitest';
import { creditsFor, siteFor, toyIdFor } from './credits.ts';

it('returns only the credits for the requested site and language, with a separate default roster', () => {
  const fallback = { name: 'Example alias', contribution: 'Development' };
  const artist = { name: 'Example artist', contribution: 'Card art' };
  const translated = { name: '示例画师', contribution: '绘制牌面' };
  const roster = {
    '*': { en: [fallback], 'zh-CN': [] },
    'cards.example': { en: [fallback, artist], 'zh-CN': [translated] },
    'game.example': { en: [], 'zh-CN': [] },
  };
  expect(creditsFor(roster, 'CARDS.example:8080', 'en')).toEqual([fallback, artist]);
  expect(creditsFor(roster, 'cards.example', 'zh-CN')).toEqual([translated]);
  expect(creditsFor(roster, 'game.example', 'en')).toEqual([]);
  expect(creditsFor(roster, 'localhost', 'en')).toEqual([fallback]);
  expect(creditsFor({}, 'localhost', 'en')).toEqual([]);
});

it('passes on a Bilibili UID only when it is a string of digits', () => {
  const row = { name: 'Example alias', contribution: 'Development' };
  const roster = { '*': { en: [{ ...row, space: '12345' }, { ...row, space: 'https://example.com' }, { ...row, space: 12345 as unknown as string }], 'zh-CN': [] } };
  expect(creditsFor(roster, 'localhost', 'en')).toEqual([{ ...row, space: '12345' }, row, row]);
});

it('returns the filing and card style switch for the requested site only', () => {
  const filing = { icp: 'ICP-1', police: { code: '123', label: 'Police 123' } };
  const sites = {
    'cards.example': { filing, cardStyles: true },
    'game.example': { filing: { icp: 'ICP-2', police: { code: 4 } } },
  };
  expect(siteFor(sites, 'CARDS.example:8080')).toEqual({ filing, cardStyles: true });
  expect(siteFor(sites, 'game.example')).toEqual({ filing: { icp: 'ICP-2' }, cardStyles: false });
  expect(siteFor(sites, 'other.example')).toEqual({ cardStyles: false });
  expect(siteFor({}, 'localhost:8787')).toEqual({ cardStyles: true });
});

it('reads the Toy ID per site, only as a string of digits, and keeps it out of what siteFor returns', () => {
  const sites = {
    'cards.example': { toyId: '1001', cardStyles: true },
    'game.example': { toyId: 1001 },
    'other.example': { toyId: 'abc' },
    'null.example': null as never,
  };
  expect(toyIdFor(sites, 'CARDS.example:8080')).toBe('1001');
  expect(toyIdFor(sites, 'game.example')).toBeNull();
  expect(toyIdFor(sites, 'other.example')).toBeNull();
  expect(toyIdFor(sites, 'null.example')).toBeNull();
  expect(toyIdFor(sites, 'unknown.example')).toBeNull();
  expect(toyIdFor({}, 'localhost')).toBeNull();
  expect(siteFor(sites, 'cards.example')).toEqual({ cardStyles: true });
});
