import { describe, expect, it } from 'vitest';
import { imeCommit, LIGHT_REST, lightFromTilt, loadSoloChoice, normalizeRoomCode, saveSoloChoice } from './Entry.tsx';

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

describe('单人模式记住上次的人数和强度', () => {
  const memory = () => {
    const items = new Map<string, string>();
    return { getItem: (k: string) => items.get(k) ?? null, setItem: (k: string, v: string) => void items.set(k, v) } as Storage;
  };

  it('存了就按存的来，没存或存储不可用时默认 4 人、普通', () => {
    const storage = memory();
    expect(loadSoloChoice(storage)).toEqual({ seats: 4, strength: 'standard' });
    saveSoloChoice(storage, { seats: 6, strength: 'strong' });
    expect(loadSoloChoice(storage)).toEqual({ seats: 6, strength: 'strong' });
    expect(loadSoloChoice(null)).toEqual({ seats: 4, strength: 'standard' });
  });

  it('存的值不合法时回到默认', () => {
    const storage = memory();
    for (const raw of ['{', '7', JSON.stringify({ seats: 9, strength: 'strong' }), JSON.stringify({ seats: 3, strength: 'godlike' })]) {
      storage.setItem('coup.solo', raw);
      expect(loadSoloChoice(storage), raw).toEqual({ seats: 4, strength: 'standard' });
    }
  });
});

describe('入口大牌的反光跟着设备方向走', () => {
  const held = { beta: 40, gamma: 0 }; // 竖着拿、往后仰 40°
  const tilt = (beta: number, gamma: number, angle = 0) => lightFromTilt(held, { beta: held.beta + beta, gamma: held.gamma + gamma }, angle);

  it('打开时的姿势就是基准：光在左上的停放处', () => {
    expect(lightFromTilt(held, held, 0)).toEqual(LIGHT_REST);
  });

  it('竖屏：光朝转向自己的那条边走', () => {
    expect(tilt(10, 0).y).toBeLessThan(LIGHT_REST.y); // 上边抬起、转向自己：光往上
    expect(tilt(0, 10).x).toBeLessThan(LIGHT_REST.x); // 右边沉下、离开自己：光往左
    expect(tilt(0, -10).x).toBeGreaterThan(LIGHT_REST.x);
  });

  it('横屏：画面的左右是设备的上下，手上同样的动作光走同样的方向', () => {
    // 逆时针转成横屏（angle 90）：画面右边是设备底边，底边沉下就是 beta 变大
    expect(tilt(10, 0, 90).x).toBeLessThan(LIGHT_REST.x);
    // 画面上边是设备右边，右边抬起就是 gamma 变小
    expect(tilt(0, -10, 90).y).toBeLessThan(LIGHT_REST.y);
    expect(tilt(-10, 0, 270).x).toBeLessThan(LIGHT_REST.x);
  });

  it('倾斜再大，光也夹在牌面里', () => {
    const far = tilt(90, 80);
    expect(far.x).toBeGreaterThan(0);
    expect(far.y).toBeGreaterThan(0);
    expect(tilt(-90, -80).x).toBeLessThan(1);
    expect(tilt(-90, -80).y).toBeLessThan(1);
  });

  it('beta 跨过 ±180° 时按最近的方向算，光不跳到另一边', () => {
    expect(lightFromTilt({ beta: 175, gamma: 0 }, { beta: -175, gamma: 0 }, 0)).toEqual(lightFromTilt({ beta: 0, gamma: 0 }, { beta: 10, gamma: 0 }, 0));
  });
});
