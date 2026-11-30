import type { EntityManager } from '@buffcore/db';
import type { App } from '@buffcore/server';
import { MINIMAL } from '../identity/index.ts';
import { profilesConfig } from './config.ts';
import { Profile } from './entities.ts';

/** Synthetic people with fixed IDs, on the account `identity` seeds. */
export const PROFILES = {
  first: { id: '01928c6e-0000-7000-8000-000000000021', code: 'SEED01', name: 'Ana Example' },
  second: { id: '01928c6e-0000-7000-8000-000000000022', code: 'SEED02', name: 'Leo Example' },
  test: { id: '01928c6e-0000-7000-8000-000000000023', code: 'TEST01', name: 'Test Profile' },
};

/** `minimal`: two profiles in the seeded account, and one test profile with no account. Profiles
 * that already exist are left alone, so the seed can run again. */
export async function minimal(em: EntityManager, app: App): Promise<void> {
  const { displayPrefix, settings } = profilesConfig(app);
  const starting = settings.parse({});
  for (const [key, who] of Object.entries(PROFILES)) {
    if (await em.findOne(Profile, { id: who.id })) continue;
    em.create(Profile, {
      id: who.id,
      displayId: `${displayPrefix}-${who.code}`,
      accountId: key === 'test' ? null : MINIMAL.account.id,
      displayName: who.name,
      locale: 'en',
      settings: starting,
      isTest: key === 'test',
    });
  }
}
