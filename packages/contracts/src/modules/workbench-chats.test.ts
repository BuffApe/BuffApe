import { describe, expect, it } from 'vitest';
import {
  AGENT_IDS,
  attachmentSchema,
  chatEventSchema,
  chatIdSchema,
  chatSchema,
  newChatBody,
  sendBody,
  stopAnswer,
  stopBody,
  WORK,
} from './workbench.ts';

it('marks a taken fresh finding with a boolean only (SFX)', () => {
  expect(sendBody.parse({ text: 'Fix it.', fresh: true }).fresh).toBe(true);
  expect(sendBody.parse({ text: 'Fix it.' }).fresh).toBeUndefined();
  for (const fresh of ['true', 1, null, {}])
    expect(sendBody.safeParse({ text: 'Fix it.', fresh }).success).toBe(false);
});

it('shares a boolean Stop confirmation and its answer', () => {
  expect(stopBody.parse({})).toEqual({});
  expect(stopBody.parse({ confirm: true })).toEqual({ confirm: true });
  expect(stopBody.parse({ confirm: false })).toEqual({ confirm: false });
  expect(stopBody.safeParse({ confirm: 'true' }).success).toBe(false);
  expect(stopAnswer.parse({ ok: true, confirmation: 'Confirm' })).toEqual({
    ok: true,
    confirmation: 'Confirm',
  });
});

describe('chat contracts', () => {
  it('preserves optional drawn line facts and older plain messages without migration', () => {
    const base = { from: 'system', text: 'Plain fallback', at: '2026-11-06T12:00:00Z' };
    const messages = [
      base,
      { ...base, tool: { verb: 'read', targets: ['src/file.ts'], refused: true } },
      { ...base, tool: { verb: 'other', targets: ['Monitor'], refused: true, reason: 'monitor' } },
      {
        ...base,
        permission: {
          path: '../reference',
          setting: 'permissions.additionalDirectories',
          file: '.claude/settings.local.json',
        },
      },
      { ...base, end: { seconds: 125, refused: 1, failed: true } },
    ];
    const chat = {
      id: 'lines',
      title: '',
      work: 'loop',
      page: 'plan',
      agent: 'claude',
      state: 'idle',
      messages,
    };
    expect(chatSchema.parse(chat)).toEqual(chat);
    for (const tool of [
      { verb: 'unknown', targets: [] },
      { verb: 'read', targets: [], refused: true, reason: 'arbitrary text' },
      { verb: 'read', targets: ['a'.repeat(2001)] },
      { verb: 'read', targets: Array(51).fill('a') },
    ])
      expect(chatSchema.safeParse({ ...chat, messages: [{ ...base, tool }] }).success).toBe(false);
    for (const end of [{ seconds: -1 }, { seconds: 1.5 }, { seconds: 1, refused: -1 }])
      expect(chatSchema.safeParse({ ...chat, messages: [{ ...base, end }] }).success).toBe(false);
  });

  it('keeps call identity, normalized verbs and later refusals in internal events', () => {
    const tool = {
      kind: 'tool',
      name: 'Read',
      id: 'call-1',
      verb: 'read',
      targets: ['src/file.ts'],
      refused: true,
    };
    expect(chatEventSchema.parse(tool)).toEqual(tool);
    expect(chatEventSchema.parse({ kind: 'refused', id: 'call-1' })).toEqual({
      kind: 'refused',
      id: 'call-1',
    });
    const redirect = { kind: 'refused', id: 'call-1', reason: 'redirect' };
    expect(chatEventSchema.parse(redirect)).toEqual(redirect);
    expect(chatEventSchema.safeParse({ ...redirect, reason: 'arbitrary text' }).success).toBe(
      false,
    );
  });

  it.each(['image/png', 'image/jpeg', 'image/webp'])(
    'accepts a base64 %s image and optional mixed attachments',
    (type) => {
      const image = { kind: 'image', type, data: 'aGVsbG8=' };
      const transcript = { kind: 'transcript', text: 'My spoken idea' };
      expect(attachmentSchema.parse(image)).toEqual(image);
      expect(
        sendBody.parse({ text: 'Look', attachments: [image, transcript] }).attachments,
      ).toEqual([image, transcript]);
    },
  );

  it('accepts eight attachments, the image limit and the transcript limit', () => {
    const transcript = { kind: 'transcript', text: 'x'.repeat(20_000) };
    expect(
      sendBody.parse({ text: 'Look', attachments: Array(8).fill(transcript) }).attachments,
    ).toHaveLength(8);
    expect(
      attachmentSchema.safeParse({
        kind: 'image',
        type: 'image/png',
        data: 'A'.repeat(5 * 1024 * 1024),
      }).success,
    ).toBe(true);
  });

  it.each([
    ['bad MIME', { kind: 'image', type: 'image/svg+xml', data: 'aGVsbG8=' }],
    ['empty image', { kind: 'image', type: 'image/png', data: '' }],
    ['bad base64', { kind: 'image', type: 'image/png', data: '../file' }],
    ['bad padding', { kind: 'image', type: 'image/png', data: 'a===' }],
    ['empty transcript', { kind: 'transcript', text: '' }],
    ['long transcript', { kind: 'transcript', text: 'x'.repeat(20_001) }],
    ['long image', { kind: 'image', type: 'image/png', data: 'A'.repeat(5 * 1024 * 1024 + 4) }],
    ['audio', { kind: 'audio', data: 'aGVsbG8=' }],
  ])('refuses %s', (_name, attachment) => {
    expect(attachmentSchema.safeParse(attachment).success).toBe(false);
  });

  it('refuses more than eight attachments', () => {
    expect(
      sendBody.safeParse({
        text: 'Look',
        attachments: Array(9).fill({ kind: 'transcript', text: 'idea' }),
      }).success,
    ).toBe(false);
  });

  it('preserves a hosted comment author while accepting older messages without one', () => {
    const message = { from: 'you', text: 'Please review.', at: '2026-11-03T10:00:00Z' };
    const chat = {
      id: 'review',
      title: 'Prototype',
      work: 'design',
      page: 'prototype',
      agent: 'claude',
      state: 'idle',
      messages: [message, { ...message, by: 'Rae Reviewer' }],
    };
    expect(chatSchema.parse(chat)).toEqual(chat);
    expect(chatSchema.safeParse({ ...chat, messages: [{ ...message, by: '' }] }).success).toBe(
      false,
    );
  });
  it.each([
    { kind: 'text', text: 'Hello' },
    { kind: 'tool', name: 'Read', target: 'a.ts' },
    { kind: 'tool', name: 'Read' },
    { kind: 'file', path: 'a.ts' },
    { kind: 'error', message: 'Failed', signedOut: true },
    { kind: 'error', message: 'Failed' },
    { kind: 'done', session: 'session-1' },
    { kind: 'done' },
  ])('accepts a normalized event: %j', (event) => {
    expect(chatEventSchema.parse(event)).toEqual(event);
  });

  it.each([
    { kind: 'text' },
    { kind: 'error', message: 1 },
    { kind: 'unknown' },
    { kind: 'file', path: null },
  ])('refuses an invalid event: %j', (event) => {
    expect(chatEventSchema.safeParse(event).success).toBe(false);
  });

  it.each(['../outside', 'a/b', 'a\\b', 'A', '', 'x'.repeat(41), '%2f', '..'])(
    'refuses unsafe ids: %s',
    (id) => {
      expect(chatIdSchema.safeParse(id).success).toBe(false);
    },
  );

  it('accepts the work and agents shared with BR31a and ISO message times', () => {
    for (const work of [...WORK, 'loop'])
      for (const agent of AGENT_IDS) {
        const chat = {
          id: 'chat-1',
          title: 'Plan',
          work,
          page: 'plan',
          change: 'C-003',
          agent,
          session: 'session-1',
          state: 'idle',
          messages: [{ from: 'agent', text: 'Hello', agent, at: '2026-11-03T10:00:00Z' }],
        };
        expect(chatSchema.parse(chat)).toEqual(chat);
      }
    expect(
      chatSchema.safeParse({
        id: 'c',
        title: '',
        work: 'loop',
        page: '',
        agent: 'claude',
        state: 'healthy',
        messages: [],
      }).success,
    ).toBe(false);
    expect(
      chatSchema.safeParse({
        id: 'c',
        title: '',
        work: 'loop',
        page: '',
        agent: 'claude',
        state: 'idle',
        messages: [{ from: 'you', text: '', at: 'yesterday' }],
      }).success,
    ).toBe(false);
  });

  it('bounds create and send requests, including a loop without a change', () => {
    expect(newChatBody.parse({ work: 'loop', page: '' })).toEqual({ work: 'loop', page: '' });
    expect(newChatBody.safeParse({ work: 'coding', page: 'x'.repeat(41) }).success).toBe(false);
    expect(newChatBody.safeParse({ work: 'coding', page: 'plan', change: 'C-12' }).success).toBe(
      false,
    );
    expect(sendBody.parse({ text: 'x'.repeat(20_000) }).text.length).toBe(20_000);
    expect(sendBody.safeParse({ text: '' }).success).toBe(false);
    expect(sendBody.safeParse({ text: 'x'.repeat(20_001) }).success).toBe(false);
  });
});

describe('a waiting question', () => {
  const chat = {
    id: 'asked',
    title: 'brand',
    work: 'design',
    page: 'brand',
    agent: 'claude',
    state: 'idle',
    messages: [],
  };
  const waiting = {
    question: 'Warm or Bold?',
    at: '2026-12-01T10:00:00Z',
    turn: '6f0f3c1e-8f7a-4e8e-9d1b-2b8c2f9e2a11',
  };

  it('parses on a chat and stays optional for older chats', () => {
    expect(chatSchema.parse({ ...chat, waiting })).toEqual({ ...chat, waiting });
    expect(chatSchema.parse(chat)).toEqual(chat);
  });

  it('refuses an empty, overlong or untimed question', () => {
    for (const bad of [
      { ...waiting, question: '' },
      { ...waiting, question: 'x'.repeat(501) },
      { ...waiting, at: 'yesterday' },
      { question: waiting.question, at: waiting.at },
    ])
      expect(chatSchema.safeParse({ ...chat, waiting: bad }).success).toBe(false);
    expect(
      chatSchema.safeParse({ ...chat, waiting: { ...waiting, question: 'x'.repeat(500) } }).success,
    ).toBe(true);
  });
});
