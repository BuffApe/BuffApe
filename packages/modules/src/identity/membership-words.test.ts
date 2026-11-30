import { describe, expect, it } from 'vitest';
import rulesEn from '../rules/locales/en.ts';
import rulesEs from '../rules/locales/es.json' with { type: 'json' };
import en from './locales/en.ts';
import es from './locales/es.json' with { type: 'json' };

describe('membership refusals explain the lost role', () => {
  it('says nobody else can remove the primary member or change their role in both languages', () => {
    expect(en['identity.errors.ownAccount']).toContain('or change their role');
    expect(es['identity.errors.ownAccount']).toContain('ni cambiar su rol');
  });

  it('includes losing an account role among the reasons an asker is gone in both languages', () => {
    expect(rulesEn['rules.errors.requesterGone']).toContain('lost their account role');
    expect(rulesEs['rules.errors.requesterGone']).toContain('perdió su rol en la cuenta');
  });
});
