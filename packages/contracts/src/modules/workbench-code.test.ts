import { describe, expect, it } from 'vitest';
import {
  codeExchangeBodySchema,
  codeExchangeReplySchema,
  localTokenRefusalSchema,
  workbenchApi,
} from './workbench.ts';

describe('the local studio recovery contract', () => {
  it('declares the exchange path and validates only a bounded code body', () => {
    expect(workbenchApi.code).toBe('/api/code');
    expect(codeExchangeBodySchema.parse({ code: ' abc-def ' })).toEqual({ code: ' abc-def ' });
    for (const body of [
      {},
      { code: 123 },
      { code: 'x'.repeat(201) },
      { code: 'ABCDEF', token: 'old' },
    ])
      expect(codeExchangeBodySchema.safeParse(body).success).toBe(false);
  });
  it('answers with only the new token, and distinguishes the local token refusal from rights or host refusals', () => {
    expect(codeExchangeReplySchema.parse({ token: 'new' })).toEqual({ token: 'new' });
    expect(codeExchangeReplySchema.safeParse({ token: 'new', code: 'ABCDEF' }).success).toBe(false);
    expect(
      localTokenRefusalSchema.safeParse({ error: 'Open the address.', reason: 'local-token' })
        .success,
    ).toBe(true);
    for (const body of [{ error: 'Sign in.' }, { error: 'No right.', reason: 'rights' }])
      expect(localTokenRefusalSchema.safeParse(body).success).toBe(false);
  });
});
