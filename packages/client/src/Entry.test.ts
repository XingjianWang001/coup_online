import { describe, expect, it } from 'vitest';
import { imeCommit, normalizeRoomCode } from './Entry.tsx';

describe('normalizeRoomCode', () => {
  it('从聊天里复制来的空格和标点不占房间码的位数', () => {
    expect(normalizeRoomCode(' ab12cd ')).toBe('AB12CD');
    expect(normalizeRoomCode('ab 12-cd')).toBe('AB12CD');
  });

  it('粘贴整条加入链接时取出房间码', () => {
    expect(normalizeRoomCode('https://coup.example.com/?room=ab12cd')).toBe('AB12CD');
    expect(normalizeRoomCode('来玩 https://coup.example.com/?lang=zh&room=ab12cd&x=1 快')).toBe('AB12CD');
  });

  it('只保留前 6 位', () => {
    expect(normalizeRoomCode('abcdefg')).toBe('ABCDEF');
  });

  it('全角字母数字按半角算', () => {
    expect(normalizeRoomCode('ａｂ１２ｃｄ')).toBe('AB12CD');
    expect(normalizeRoomCode('https://coup.example.com/？room＝ab12cd')).toBe('AB12CD');
  });
});

describe('imeCommit', () => {
  it('拼音组字被空格选成汉字时，换回敲下的字母', () => {
    expect(imeCommit('阿布', "a'b", 'Space')).toBe("a'b");
  });

  it('按数字选词时，那个数字也算一位', () => {
    expect(imeCommit('啊', 'a', 'Digit1')).toBe('a1');
    expect(imeCommit('啊', 'a', 'Numpad3')).toBe('a3');
  });

  it('回车提交的字母、全角字母和 Esc 取消照原样', () => {
    expect(imeCommit('ab', 'ab', 'Enter')).toBe('ab');
    expect(imeCommit('ａｂ', 'ab', 'Space')).toBe('ａｂ');
    expect(imeCommit('', 'ab', 'Escape')).toBe('');
  });
});
