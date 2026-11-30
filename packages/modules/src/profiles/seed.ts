import type { EntityManager } from '@buffcore/db';
import { type App, forbidden, notFound } from '@buffcore/server';
import { findAccount } from '../identity/index.ts';
import { newDisplayId } from '../shared/display-id.ts';
import { profilesConfig } from './config.ts';
import { Profile } from './entities.ts';

export interface ProfileSeed {
  id?: string;
  accountId: string | null;
  displayName: string;
  locale: string;
  settings: Record<string, unknown>;
  isTest?: boolean;
}

/**
 * Trusted synthetic seeds only. The app supplies its display prefix and settings schema.
 * Updates require matching ownership and test status. Test profiles belong to no account;
 * other new profiles need a live account. Display IDs stay fixed; the caller flushes writes.
 */
export async function seedProfile(em: EntityManager, seed: ProfileSeed, app: App): Promise<string> {
  const config = profilesConfig(app);
  const settings = config.settings.parse(seed.settings);
  const isTest = seed.isTest ?? false;
  if (isTest && seed.accountId !== null) throw forbidden();
  const existing = seed.id ? await em.findOne(Profile, { id: seed.id }) : null;
  if (existing) {
    if ((existing.accountId ?? null) !== seed.accountId || existing.isTest !== isTest) {
      throw forbidden();
    }
    existing.displayName = seed.displayName;
    existing.locale = seed.locale;
    existing.settings = settings;
    return existing.id;
  }
  if (seed.accountId === null) {
    if (!isTest) throw forbidden();
  } else if (!(await findAccount(em, seed.accountId, { live: true }))) {
    throw notFound();
  }
  const displayId = await newDisplayId(em, Profile, config.displayPrefix);
  const profile = em.create(Profile, {
    ...seed,
    displayId,
    settings,
    isTest,
  });
  return profile.id;
}
