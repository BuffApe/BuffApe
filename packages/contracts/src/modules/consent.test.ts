import { describe, expect, it } from 'vitest';
import type { RouteDef } from '../route.ts';
import {
  adminListConsents,
  giveConsent,
  LegalContent,
  listConsentKinds,
  listConsents,
  readLegalText,
  withdrawConsent,
} from './consent.ts';

describe('consent routes', () => {
  it('read legal texts publicly; consent is for signed-in members, never a device', () => {
    expect(readLegalText.access).toBe('public');
    for (const r of [listConsentKinds, giveConsent, listConsents, withdrawConsent] as RouteDef[]) {
      expect(r.access).toBeUndefined();
      expect(r.roles).toBeUndefined();
      expect(r.actors).toBeUndefined();
    }
    expect(adminListConsents.roles).toEqual(['owner']);
  });

  it('take the text read as a language and a version number', () => {
    const body = giveConsent.body;
    const given = { kind: 'parental', method: 'test', text: { locale: 'es-US', versionNo: 2 } };
    expect(body.safeParse(given).success).toBe(true);
    for (const text of [
      { locale: 'es' },
      { locale: 'Spanish', versionNo: 1 },
      { locale: 'es', versionNo: 0 },
    ]) {
      expect(body.safeParse({ ...given, text }).success).toBe(false);
    }
    expect(body.safeParse({ ...given, profileId: 'not-an-id' }).success).toBe(false);
  });

  it('keep a legal text to a title and a plain body', () => {
    expect(LegalContent.parse({ title: ' Terms ', body: 'The wording.' }).title).toBe('Terms');
    expect(LegalContent.safeParse({ title: 'Terms' }).success).toBe(false);
    expect(LegalContent.safeParse({ title: '', body: 'x' }).success).toBe(false);
  });
});
