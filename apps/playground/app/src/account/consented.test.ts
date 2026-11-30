import type { Consent } from '@buffcore/contracts/consent';
import { describe, expect, it } from 'vitest';
import { consentedProfiles } from './consented.ts';

const consent = (over: Partial<Consent>): Consent => ({
  id: 'c1',
  accountId: 'a1',
  profileId: 'p1',
  kind: 'family',
  method: 'test',
  reference: 'test',
  text: { versionId: 'v1', versionNo: 1, locale: 'en' },
  givenBy: 'm1',
  givenAt: '2026-10-01T09:00:00.000Z',
  withdrawnAt: null,
  withdrawnBy: null,
  ...over,
});

describe('consentedProfiles', () => {
  it('holds the profiles whose family consent is in force', () => {
    const given = consentedProfiles([
      consent({}),
      consent({ profileId: 'p2', withdrawnAt: '2026-10-02T09:00:00.000Z', withdrawnBy: 'm1' }),
      consent({ profileId: 'p3', kind: 'photos' }),
      consent({ profileId: null }),
    ]);
    expect([...given]).toEqual(['p1']);
  });
});
