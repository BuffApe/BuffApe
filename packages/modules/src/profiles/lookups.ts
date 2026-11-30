import { type EntityManager, type InferEntity, markSensitive } from '@buffcore/db';
import { Profile } from './entities.ts';

/**
 * What other packages read and set of profiles (kernel contract §7): plain rows, never the
 * entity. In SQL, they join `PROFILES_SQL`'s relations, never the table.
 */

export interface FoundProfile {
  id: string;
  /** Null for a test profile. */
  accountId: string | null;
  displayName: string;
  locale: string;
  settings: Record<string, unknown>;
  isTest: boolean;
  paused: boolean;
}

export interface ProfileFilter {
  accountId?: string | null;
  isTest?: boolean;
  /** Exclude profiles waiting to be deleted; paused profiles still count as live. */
  live?: boolean;
}

const whereProfiles = (filter: ProfileFilter) => ({
  ...(filter.accountId !== undefined ? { accountId: filter.accountId } : {}),
  ...(filter.accountId != null ? { $and: [{ isTest: false }] } : {}),
  ...(filter.isTest !== undefined ? { isTest: filter.isTest } : {}),
  ...(filter.live ? { deletedAt: null } : {}),
});

const foundProfile = (p: InferEntity<typeof Profile>): FoundProfile => ({
  id: p.id,
  accountId: p.accountId ?? null,
  displayName: p.displayName,
  locale: p.locale,
  settings: structuredClone(p.settings),
  isTest: p.isTest,
  paused: Boolean(p.pausedAt),
});

/**
 * Profiles by ID, the oldest first. An `accountId` excludes tests (`null`: accountless only);
 * `live` leaves out those waiting to be deleted. Explicit test filters still apply.
 */
export async function findProfiles(
  em: EntityManager,
  ids: readonly string[],
  filter: ProfileFilter = {},
): Promise<FoundProfile[]> {
  if (!ids.length) return [];
  const rows = await em.find(
    Profile,
    {
      id: { $in: [...ids] },
      ...whereProfiles(filter),
    },
    { orderBy: { createdAt: 'asc' } },
  );
  return rows.map(foundProfile);
}

/** Trusted server reads without an ID list; callers enforce their account/operator access. */
export async function listProfiles(
  em: EntityManager,
  filter: ProfileFilter = {},
): Promise<FoundProfile[]> {
  const rows = await em.find(Profile, whereProfiles(filter), { orderBy: { createdAt: 'asc' } });
  return rows.map(foundProfile);
}

/** Mark a profile deleted while its deletion waits, or (`null`) in use again. */
export async function setProfileDeleted(em: EntityManager, id: string, at: Date | null) {
  await em.nativeUpdate(Profile, { id }, { deletedAt: at });
}

// SQL aliases carry the same sensitive kind as the entity property, including in joined rows.
markSensitive('ProfilesSql', { display_name: 'contact' });

/** Profiles as another package's SQL may join them (a device's check on every request). */
export const PROFILES_SQL = {
  /** Profiles not waiting to be deleted. */
  live: `(select id, account_id, locale, paused_at, display_name, settings, is_test
    from profiles where deleted_at is null)`,
  /** The same columns, including profiles waiting to be deleted (historical list joins). */
  all: '(select id, account_id, locale, paused_at, display_name, settings, is_test from profiles)',
} as const;
