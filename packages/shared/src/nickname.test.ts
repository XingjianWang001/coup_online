import { expect, it } from 'vitest';
import { clampNickname, isValidNickname, MAX_NICKNAME_CHARACTERS } from './nickname.ts';

it('别处来的名字收成合法昵称，收不成就是 null', () => {
  expect(clampNickname('  维和丶生存  ')).toBe('维和丶生存');
  // 超长的按字素截断：一个 emoji 家庭算一个字，不会从中间切开
  const long = clampNickname(`${'👨‍👩‍👧'.repeat(3)}一二三四五六七八九十十一`);
  expect(long).toBe(`${'👨‍👩‍👧'.repeat(3)}一二三四五六七八九`);
  expect(isValidNickname(long)).toBe(true);
  expect(Array.from(new Intl.Segmenter().segment(long!)).length).toBe(MAX_NICKNAME_CHARACTERS);
  expect(clampNickname('a\u0000b\nc')).toBe('abc');
  // 截断处正好是空格：不留尾巴
  expect(clampNickname('abcdefghijk lmn')).toBe('abcdefghijk');
  for (const nothing of ['', '   ', '\n', undefined, null, 42, {}]) expect(clampNickname(nothing)).toBeNull();
});
