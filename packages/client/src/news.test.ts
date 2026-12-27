import { expect, it } from 'vitest';
import type { LocaleStorage } from './localization.ts';
import { hasUnreadNews, markNewsRead, NEWS } from './news.ts';

it('有没读过的公告才标出来：读过就不标，又多一条再标', () => {
  const values = new Map<string, string>();
  const storage: LocaleStorage = { getItem: (key) => values.get(key) ?? null, setItem: (key, value) => values.set(key, value) };
  expect(hasUnreadNews(storage)).toBe(true);
  markNewsRead(storage);
  expect(hasUnreadNews(storage)).toBe(false);
  storage.setItem([...values.keys()][0], String(NEWS.length - 1));
  expect(hasUnreadNews(storage)).toBe(true);
});

it('公告新的在前', () => {
  const dates = NEWS.map((n) => n.date);
  expect(dates).toEqual([...dates].sort().reverse());
});
