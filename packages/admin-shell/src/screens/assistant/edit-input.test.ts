import { describe, expect, it } from 'vitest';
import { editedInput } from './edit-input.ts';
import type { PlanStep } from './types.ts';

const step: PlanStep = {
  id: 'step',
  action: 'Send',
  actionKey: 'messages.send',
  summary: '',
  state: 'proposed',
  aiMicro: 0,
  sendMicro: null,
  when: { kind: 'now' },
  input: {
    params: { messageId: 'kept' },
    query: { version: 1 },
    body: {
      subject: 'Before',
      count: 2,
      active: true,
      recipients: ['one'],
      unseen: { keep: true },
    },
  },
  fields: [
    { key: 'subject', label: 'Subject', kind: 'string', value: 'Before' },
    { key: 'count', label: 'Count', kind: 'number', value: '2' },
    { key: 'active', label: 'Active', kind: 'boolean', value: 'true' },
  ],
};
describe('the labelled step editor', () => {
  it('rebuilds typed body values and preserves params, query, recipients and unseen data', () => {
    expect(
      editedInput(step, {
        subject: 'After',
        count: '3',
        active: 'false',
        recipients: 'injected',
        params: 'changed',
      }),
    ).toEqual({
      ...step.input,
      body: {
        subject: 'After',
        count: 3,
        active: false,
        recipients: ['one'],
        unseen: { keep: true },
      },
    });
  });
  it('rejects an invalid numeric field rather than changing it to zero', () => {
    expect(() => editedInput(step, { count: '' })).toThrow();
    expect(() => editedInput(step, { count: 'NaN' })).toThrow();
  });
  it('edits a structured body field through Advanced without changing addressing', () => {
    const structured = {
      ...step,
      fields: [
        ...step.fields,
        { key: 'options', label: 'Options', kind: 'json' as const, value: '{}' },
      ],
    };
    expect(editedInput(structured, { options: '{"limit":3}' })).toMatchObject({
      params: { messageId: 'kept' },
      body: { options: { limit: 3 }, recipients: ['one'] },
    });
    expect(() => editedInput(structured, { options: '{' })).toThrow();
  });
});
