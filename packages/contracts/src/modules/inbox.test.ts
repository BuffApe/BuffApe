import { describe, expect, expectTypeOf, it } from 'vitest';
import { Conversation, ConversationMessage, InboxItem } from './inbox.ts';

const message = {
  id: 'extension-message',
  from: 'contact' as const,
  text: 'Hola.',
  at: '2026-11-04T09:00:00.000Z',
};

describe('inbox conversations', () => {
  it('accepts extension IDs, both senders and ISO timestamps, preserving message order', () => {
    const team = { ...message, id: 'second', from: 'team', at: '2026-11-04T05:01:00-04:00' };
    expect(Conversation.parse({ messages: [message, team] })).toEqual({
      messages: [message, team],
    });
    expectTypeOf<ConversationMessage>().toEqualTypeOf<{
      id: string;
      from: 'contact' | 'team';
      text: string;
      at: string;
    }>();
  });

  it('rejects invalid senders, non-ISO dates and missing message fields', () => {
    for (const bad of [
      { ...message, from: 'system' },
      { ...message, at: 'yesterday' },
      { ...message, text: undefined },
    ]) {
      expect(ConversationMessage.safeParse(bad).success).toBe(false);
    }
  });

  it('keeps conversation optional on the item contract', () => {
    const schema = InboxItem.pick({ conversation: true });
    expect(schema.parse({})).toEqual({});
    expect(schema.parse({ conversation: { messages: [message] } })).toEqual({
      conversation: { messages: [message] },
    });
    expect(schema.safeParse({ conversation: null }).success).toBe(false);
  });
});
