import type { EntityManager } from '@buffcore/db';
import { seedConsent } from '@buffcore/modules/consent';
import { seedPin } from '@buffcore/modules/devices';
import { MINIMAL } from '@buffcore/modules/identity';
import { PROFILES } from '@buffcore/modules/profiles';
import type { App } from '@buffcore/server';

/** The seeded account's profile PIN after `household`: made up, like the seeded passwords. */
export const HOUSEHOLD_PIN = '2468';

/**
 * `household`, after `minimal` (`ape seed household`): the seeded account ready for profile mode,
 * its PIN set and the family consent given for both its profiles by the seeded member, so a
 * device is set up without the app's first steps. The records say they came from a seed.
 */
export async function household(em: EntityManager, app: App): Promise<void> {
  const accountId = MINIMAL.account.id;
  await seedPin(em, app, accountId, HOUSEHOLD_PIN);
  for (const { id } of [PROFILES.first, PROFILES.second]) {
    const consent = { accountId, profileId: id, kind: 'family', givenBy: MINIMAL.member.id };
    await seedConsent(em, app, consent);
  }
}
