import { describe, expect, it } from 'vitest';
import { actionName, aiInvite, roleDescription, roleName, roleShortName, ROLES, rulesFor, TUTORIAL_RULE_TIPS, type RuleLevel } from './rules.ts';

describe('official terminology', () => {
  it('uses the official role names in both locales', () => {
    expect(roleName('zh-CN', 'contessa')).toBe('女伯爵');
    expect(roleName('en', 'contessa')).toBe('Contessa');
  });

  it('uses the official names for all seven actions in both locales', () => {
    expect(['income', 'foreignAid', 'coup', 'tax', 'assassinate', 'steal', 'exchange'].map((action) =>
      actionName('en', action as Parameters<typeof actionName>[1]),
    )).toEqual(['Income', 'Foreign Aid', 'Coup', 'Tax', 'Assassinate', 'Steal', 'Exchange']);
    expect(['income', 'foreignAid', 'coup', 'tax', 'assassinate', 'steal', 'exchange'].map((action) =>
      actionName('zh-CN', action as Parameters<typeof actionName>[1]),
    )).toEqual(['收入', '外援', '政变', '征税', '暗杀', '偷窃', '交换']);
  });

  it('keeps role summaries accurate after Influence is lost', () => {
    expect(roleDescription('en', 'captain')).toContain('up to 2 coins');
    expect(roleDescription('en', 'ambassador')).toContain('keep as many as you had');
    expect(roleDescription('zh-CN', 'captain')).toContain('至多 2 金币');
    expect(roleDescription('zh-CN', 'ambassador')).toContain('保留与原手牌相同数量');
  });

  // 手机大牌只容得下 6 个字母（见 CardName）；更长的名字必须有放得下的缩写
  it('gives every role a card-face name short enough for the mobile card', () => {
    for (const locale of ['zh-CN', 'en'] as const) {
      for (const role of ROLES) {
        expect((roleShortName(locale, role) ?? roleName(locale, role)).length).toBeLessThanOrEqual(6);
      }
    }
  });
});

describe('bilingual rules center', () => {
  const sectionIds = (locale: 'zh-CN' | 'en', level: RuleLevel) =>
    rulesFor(locale, level).map((section) => section.id);

  it('selects localized Quick and Full content independently', () => {
    expect(rulesFor('en', 'quick')[0]).toMatchObject({ id: 'objective', title: 'Objective' });
    expect(rulesFor('zh-CN', 'quick')[0]).toMatchObject({ id: 'objective', title: '目标' });
    expect(rulesFor('en', 'full').some((section) => section.id === 'setup')).toBe(true);
    expect(rulesFor('zh-CN', 'full').some((section) => section.id === 'setup')).toBe(true);
  });

  it('keeps matching rule identifiers in both locales', () => {
    for (const level of ['quick', 'full'] as const) {
      expect(sectionIds('zh-CN', level)).toEqual(sectionIds('en', level));
    }
  });

  it('给了地址才有「AI 玩家」一节，两种语言、两档详细程度都写着地址', () => {
    const url = 'https://coup.example/mcp';
    for (const locale of ['zh-CN', 'en'] as const) {
      for (const level of ['quick', 'full'] as const) {
        expect(rulesFor(locale, level, url).at(-1)).toMatchObject({ id: 'ai-players', items: expect.arrayContaining([expect.stringContaining(`claude mcp add --transport http coup ${url}`)]) });
        expect(sectionIds(locale, level)).not.toContain('ai-players');
      }
      expect(aiInvite(locale, url, 'ABC123')).toContain('ABC123');
      expect(aiInvite(locale, url, null)).toContain(url);
    }
  });

  it('includes every required Quick Rules section and all seven actions', () => {
    expect(sectionIds('en', 'quick')).toEqual(expect.arrayContaining([
      'objective', 'influence-and-turns', 'actions', 'claims', 'challenges', 'blocks', 'mandatory-coup', 'online-play',
    ]));
    // 通用行动列在这一节，四种角色行动在紧挨着的角色速查上
    const actions = rulesFor('en', 'quick').find((section) => section.id === 'actions')!;
    expect(actions.roleReferenceBefore).toBe(true);
    expect(actions.items).toEqual([
      expect.stringMatching(/^Income:/),
      expect.stringMatching(/^Foreign Aid:/),
      expect.stringMatching(/^Coup:/),
    ]);
    expect((['duke', 'assassin', 'captain', 'ambassador'] as const).map((role) => roleDescription('en', role).split(':')[0]))
      .toEqual(['Tax', 'Assassinate', 'Steal', 'Exchange']);
  });

  // 少了角色名，规则中心配不上图标
  it('starts every role-icon rule item with a role name', () => {
    for (const locale of ['zh-CN', 'en'] as const) {
      for (const level of ['quick', 'full'] as const) {
        for (const section of rulesFor(locale, level).filter((s) => s.roleIcons)) {
          for (const item of section.items!) expect(ROLES.some((r) => item.startsWith(roleName(locale, r)))).toBe(true);
        }
      }
    }
  });

  it('includes every required Full Rules section', () => {
    expect(sectionIds('en', 'full')).toEqual(expect.arrayContaining([
      'setup', 'influence', 'turn-flow', 'general-actions', 'role-actions', 'blocks',
      'challenges', 'truthful-claim', 'successful-challenge', 'assassination-danger', 'negotiation', 'online-play',
    ]));
  });

  it('documents the standard two-player starting-coin rule in both locales', () => {
    expect(rulesFor('en', 'full').find((section) => section.id === 'setup')?.body)
      .toContain('starting player begins with 1 coin');
    expect(rulesFor('zh-CN', 'full').find((section) => section.id === 'setup')?.body)
      .toContain('起始玩家以 1 枚金币开局');
  });

  // 教程的规则说明按 id 取简要规则的一节（政变取行动里以「政变」开头的那条和十金币规则），取不到弹窗就是空的
  it('finds the quick rules behind every tutorial rule tip', () => {
    for (const locale of ['zh-CN', 'en'] as const) {
      const ids = rulesFor(locale).map((section) => section.id);
      for (const tip of Object.values(TUTORIAL_RULE_TIPS)) {
        if (tip === 'coup') {
          expect(ids).toContain('mandatory-coup');
          expect(rulesFor(locale).find((s) => s.id === 'actions')!.items!.some((i) => i.startsWith(`${actionName(locale, 'coup')}:`) || i.startsWith(`${actionName(locale, 'coup')}：`))).toBe(true);
        } else if (tip !== 'roles') expect(ids).toContain(tip);
      }
    }
  });

  it('keeps random starting-player selection in online-play rules', () => {
    for (const locale of ['zh-CN', 'en'] as const) {
      const setup = rulesFor(locale, 'full').find((section) => section.id === 'setup')!;
      const online = rulesFor(locale, 'full').find((section) => section.id === 'online-play')!;
      expect(setup.body).not.toMatch(/随机|random/);
      expect(online.items?.join(' ')).toMatch(/随机|random/);
    }
  });
});
