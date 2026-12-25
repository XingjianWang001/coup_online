import { describe, expect, it } from 'vitest';
import { parseClientIntent, parseServerError } from './protocol.ts';

it('专房进房只接受令牌和重连凭据，不接受自报的账号或房主身份', () => {
  const intent = { type: 'joinClaude', name: '甲', token: 'signature' };
  expect(parseClientIntent({ ...intent, toyOpenId: 'other', host: true })).toEqual(intent);
  expect(parseClientIntent({ ...intent, token: 123 })).toBeNull();
  expect(parseClientIntent({ ...intent, token: 'x'.repeat(4097) })).toBeNull();
});

describe('server error protocol', () => {
  it('preserves the required parameters for known parameterized errors', () => {
    expect(parseServerError({ code: 'minimumPlayers', params: { minimum: 2 } })).toEqual({
      code: 'minimumPlayers',
      params: { minimum: 2 },
    });
    expect(parseServerError({ code: 'roomFull', params: { maximum: 6 } })).toEqual({
      code: 'roomFull',
      params: { maximum: 6 },
    });
  });

  it('falls back to unexpected for unknown codes and invalid parameter shapes', () => {
    expect(parseServerError({ code: 'futureError', message: 'internal detail' })).toEqual({
      code: 'unexpected',
    });
    expect(parseServerError({ code: 'roomFull', params: { maximum: 'six' } })).toEqual({
      code: 'unexpected',
    });
  });
});

describe('client intent protocol', () => {
  it('keeps well-formed intents and drops fields it does not know', () => {
    expect(parseClientIntent({ type: 'chooseAction', action: 'steal', targetId: 'p2', extra: 1 })).toEqual({
      type: 'chooseAction',
      action: 'steal',
      targetId: 'p2',
    });
    expect(parseClientIntent({ type: 'react', reaction: { kind: 'phrase', phrase: 'sure', text: '自写文字' } })).toEqual({
      type: 'react',
      reaction: { kind: 'phrase', phrase: 'sure' },
    });
    expect(parseClientIntent({ type: 'react', reaction: { kind: 'callout', callout: 'bluff', targetId: 'p2', text: '自写文字' } })).toEqual({
      type: 'react',
      reaction: { kind: 'callout', callout: 'bluff', targetId: 'p2' },
    });
    expect(parseClientIntent({ type: 'focusShowdownCard', slot: null })).toEqual({ type: 'focusShowdownCard', slot: null });
    expect(parseClientIntent({ type: 'resolveExchange', keepIds: ['a', 'b'] })).toEqual({ type: 'resolveExchange', keepIds: ['a', 'b'] });
    expect(parseClientIntent({ type: 'startSolo', name: '你', seats: 6, strength: 'strong', extra: 1 })).toEqual({ type: 'startSolo', name: '你', seats: 6, strength: 'strong' });
    expect(parseClientIntent({ type: 'startTutorial', name: '你' })).toEqual({ type: 'startTutorial', lesson: 0 }); // 旧客户端不带 lesson：第一课
    expect(parseClientIntent({ type: 'startTutorial', lesson: 1 })).toEqual({ type: 'startTutorial', lesson: 1 });
    expect(parseClientIntent({ type: 'startTutorial', lesson: 7 })).toEqual({ type: 'startTutorial', lesson: 0 });
    expect(parseClientIntent({ type: 'continueTutorial', step: 3 })).toEqual({ type: 'continueTutorial' });
  });

  it('reads a join without a valid source as one by Room Code, so older clients still join', () => {
    expect(parseClientIntent({ type: 'joinRoom', roomCode: 'ABC123', name: 'Alice', via: 'link' })).toMatchObject({ via: 'link' });
    expect(parseClientIntent({ type: 'joinRoom', roomCode: 'ABC123', name: 'Alice' })).toMatchObject({ via: 'code' });
    expect(parseClientIntent({ type: 'joinRoom', roomCode: 'ABC123', name: 'Alice', via: 'qr' })).toMatchObject({ via: 'code' });
  });

  it('reads a quick join as a nickname and nothing else', () => {
    expect(parseClientIntent({ type: 'quickJoin', name: 'Alice', roomCode: 'ABC123' })).toEqual({ type: 'quickJoin', name: 'Alice' });
    expect(parseClientIntent({ type: 'quickJoin' })).toBeNull();
    expect(parseClientIntent({ type: 'quickJoin', name: 7 })).toBeNull();
  });

  it('reads a kick as the player to remove', () => {
    expect(parseClientIntent({ type: 'kickPlayer', playerId: 'p2', reason: 'afk' })).toEqual({ type: 'kickPlayer', playerId: 'p2' });
    expect(parseClientIntent({ type: 'kickPlayer' })).toBeNull();
  });

  it('reads a visibility change only as a boolean', () => {
    expect(parseClientIntent({ type: 'setRoomOpen', open: true })).toEqual({ type: 'setRoomOpen', open: true });
    expect(parseClientIntent({ type: 'setRoomOpen', open: 'yes' })).toBeNull();
    expect(parseClientIntent({ type: 'setRoomOpen' })).toBeNull();
    expect(parseClientIntent({ type: 'setWatching', watching: true })).toEqual({ type: 'setWatching', watching: true });
    expect(parseClientIntent({ type: 'setWatching', watching: 'yes' })).toBeNull();
  });

  it.each([
    null,
    'createRoom',
    { type: 'futureIntent' },
    { type: 'createRoom' },
    { type: 'joinRoom', roomCode: 123456, name: 'Alice' },
    { type: 'chooseAction', action: 'nap' },
    { type: 'chooseAction', action: 'steal', targetId: 7 },
    { type: 'block', role: 'king' },
    { type: 'setComputerStrength', playerId: 'c1', strength: 'godlike' },
    { type: 'startSolo', name: '你', seats: 1, strength: 'standard' },
    { type: 'startSolo', name: '你', seats: 7, strength: 'standard' },
    { type: 'startSolo', name: '你', seats: 2.5, strength: 'standard' },
    { type: 'startSolo', name: '你', seats: '4', strength: 'standard' },
    { type: 'startSolo', name: '你', seats: 4, strength: 'godlike' },
    { type: 'revealShowdownCard' },
    { type: 'focusShowdownCard', slot: '0' },
    { type: 'focusShowdownCard', slot: -1 },
    { type: 'focusShowdownCard', slot: 0.5 },
    { type: 'resolveExchange', keepIds: null },
    { type: 'resolveExchange', keepIds: 'ab' },
    { type: 'resolveExchange', keepIds: { length: 2 } },
    { type: 'resolveExchange', keepIds: ['a', 2] },
    { type: 'react', reaction: null },
    { type: 'react', reaction: 'sure' },
    { type: 'react', reaction: { kind: 'phrase', phrase: '随便写点什么' } },
    { type: 'react', reaction: { kind: 'phrase', phrase: 'framed' } },
    { type: 'react', reaction: { kind: 'phrase' } },
    { type: 'react', reaction: { kind: 'chat', text: 'hello' } },
    { type: 'react', reaction: { kind: 'announcement', action: 'nap' } },
    { type: 'react', reaction: { kind: 'verbalClaim', has: true, role: 'king' } },
    { type: 'react', reaction: { kind: 'verbalClaim', has: 'yes', role: 'duke' } },
    { type: 'react', reaction: { kind: 'callout', callout: 'truce', targetId: 'p2' } },
    { type: 'react', reaction: { kind: 'callout', callout: 'stop' } },
  ])('rejects malformed intent %j', (raw) => {
    expect(parseClientIntent(raw)).toBeNull();
  });
});
