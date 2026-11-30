import { defineProduct } from '@buffcore/config';
import { marksFor } from '@buffcore/db';
import { redact } from '@buffcore/server';
import { describe, expect, it } from 'vitest';
import { buffcoreModules } from '../index.ts';

const product = defineProduct({
  name: 'assistant-test',
  buffcore: '0.8.0',
  platforms: ['web'],
  locales: ['en'],
  features: ['assistant', 'ai', 'automation', 'api-keys'],
});
const settings = (personal?: boolean) => ({
  assistant: { class: 'personal' },
  ai: {
    classes: {
      personal: { providers: [] as const, ...(personal === undefined ? {} : { personal }) },
    },
    profiles: {},
  },
  automation: { classes: { 'ops.weekly_summary': 'personal', 'support.draft_reply': 'personal' } },
});

describe('assistant composition', () => {
  it.each([undefined, false])('refuses to start with an unaudited AI class: %s', (personal) => {
    expect(() => buffcoreModules(product, settings(personal))).toThrow(
      /assistant class "personal" must declare personal: true/,
    );
  });
  it('requires its own config, and composes its declared dependencies with a personal class', () => {
    const { assistant: _assistant, ...missing } = settings(true);
    expect(() => buffcoreModules(product, missing)).toThrow(
      /assistant feature is on: pass its configuration/,
    );
    const modules = buffcoreModules(product, settings(true));
    expect(modules.find((m) => m.key === 'assistant')?.requires?.modules).toEqual([
      'ai',
      'automation',
    ]);
    expect(modules.map((m) => m.key)).toEqual(
      expect.arrayContaining(['ai', 'automation', 'assistant', 'connect']),
    );
  });
  it('turns on no machine door: without api-keys, connect stays out and the assistant still composes', () => {
    const bare = defineProduct({ ...product, features: ['assistant', 'ai', 'automation'] });
    const keys = buffcoreModules(bare, settings(true)).map((m) => m.key);
    expect(keys).toContain('assistant');
    expect(keys).not.toContain('connect');
  });
  it('leaves the assistant out when the feature is off', () => {
    const off = defineProduct({ ...product, features: [] });
    expect(buffcoreModules(off).some((m) => m.key === 'assistant')).toBe(false);
  });
  it('marks only unique payload properties, preserving lesson question and answer keys', () => {
    expect(marksFor('AssistantAskEntity')).toEqual({
      askText: 'content',
      askAnswer: 'content',
      askPlan: 'content',
    });
    const result = redact({
      question: 'Lesson question',
      answer: 'Lesson answer',
      askText: 'PRIVATE',
      askAnswer: 'PRIVATE',
      askPlan: 'PRIVATE',
      operatorId: 'an-id',
    });
    expect(result).toMatchObject({
      question: 'Lesson question',
      answer: 'Lesson answer',
      operatorId: 'an-id',
    });
    expect(result).not.toMatchObject({ askText: 'PRIVATE' });
    expect(result).not.toMatchObject({ askAnswer: 'PRIVATE' });
    expect(result).not.toMatchObject({ askPlan: 'PRIVATE' });
  });
});
