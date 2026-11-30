import { expect, it } from 'vitest';
import { chatSchema, persistedChatSchema } from './workbench-chats.ts';
import { readTurnChoice, turnChoiceSchema } from './workbench-turn-choice.ts';

const record = {
  agent: 'codex',
  started: true,
  model: { requested: 'gpt-6.1-sol', used: 'gpt-6.1-sol', source: 'fixed' },
  effort: { requested: 'auto', used: 'high', source: 'auto' },
  reports: [{ effort: 'high' }, { effort: 'low' }],
};
const chat = {
  id: 'chat-1',
  title: '',
  work: 'tests',
  page: '',
  agent: 'codex',
  state: 'idle',
  messages: [{ from: 'you', text: 'Check', at: '2026-11-17T12:00:00.000Z' }],
};

it('round trips optional per-field launch facts on a message', () => {
  const current = { ...chat, messages: [{ ...chat.messages[0], turn: record }] };
  expect(chatSchema.parse(JSON.parse(JSON.stringify(current)))).toEqual(current);
  expect(persistedChatSchema.parse(current)).toEqual(current);
});

it('keeps old chats valid and reads missing evidence as unreported', () => {
  expect(chatSchema.parse(chat)).toEqual(chat);
  expect(readTurnChoice({})).toEqual({
    model: { requested: null, used: null, source: 'unreported' },
    effort: { requested: null, used: null, source: 'unreported' },
  });
  expect(readTurnChoice({ turn: turnChoiceSchema.parse(record) })).toEqual(record);
});

it.each(['auto', 'fixed', 'default', 'unreported'])(
  'accepts source %s independently per field',
  (source) => {
    expect(
      turnChoiceSchema.parse({ ...record, model: { requested: null, used: null, source } }),
    ).toMatchObject({
      model: { requested: null, used: null, source },
      effort: record.effort,
    });
  },
);

it.each([
  { ...record, started: 'yes' },
  { ...record, model: { ...record.model, used: 'bad;command' } },
  { ...record, effort: { ...record.effort, used: 'ultra' } },
  { ...record, model: { ...record.model, source: 'confirmed' } },
  { ...record, reason: 'x'.repeat(81) },
])('rejects invalid launch metadata %j', (turn) => {
  expect(turnChoiceSchema.safeParse(turn).success).toBe(false);
  const saved = { ...chat, messages: [{ ...chat.messages[0], turn }] };
  expect(chatSchema.safeParse(saved).success).toBe(false);
  const loaded = persistedChatSchema.parse(saved);
  expect(loaded.messages[0]?.turn).toBeUndefined();
  expect(loaded.messages[0]?.text).toBe('Check');
});
