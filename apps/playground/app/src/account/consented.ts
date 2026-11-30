import type { Consent } from '@buffcore/contracts/consent';

/** The profiles whose family consent is in force: given and not withdrawn. */
export const consentedProfiles = (consents: readonly Consent[]): ReadonlySet<string> =>
  new Set(
    consents
      .filter((c) => c.kind === 'family' && !c.withdrawnAt && c.profileId)
      .map((c) => c.profileId as string),
  );
