import { defineEntity, markSensitive, p, primaryId } from '@buffcore/db';

/**
 * A managed profile: a person without credentials (a tutoring app: a child), in one account. A test
 * profile has no account and holds synthetic data only. The product's own settings live in the
 * JSONB `settings`, checked by the product's Zod schema; fields a product needs to query live in
 * its own table keyed by `profile_id`.
 */
export const Profile = defineEntity({
  name: 'Profile',
  tableName: 'profiles',
  indexes: [
    // Trigram indexes make "contains" search on a name or display ID fast (needs pg_trgm).
    {
      name: 'profiles_display_name_trgm_index',
      expression:
        'create index "profiles_display_name_trgm_index" on "profiles" using gin ("display_name" gin_trgm_ops)',
    },
    {
      name: 'profiles_display_id_trgm_index',
      expression:
        'create index "profiles_display_id_trgm_index" on "profiles" using gin ("display_id" gin_trgm_ops)',
    },
  ],
  properties: {
    id: primaryId(),
    displayId: p.text().unique(),
    /** Null only for test profiles. */
    accountId: p.uuid().nullable().index(),
    displayName: p.text(),
    locale: p.text(),
    settings: p.json<Record<string, unknown>>(),
    isTest: p.boolean().default(false),
    /** Paused by the Owner (v0.6): no device acts as it, no live session starts. Null while active. */
    pausedAt: p.datetime().nullable(),
    deletedAt: p.datetime().nullable(),
    createdAt: p.datetime().onCreate(() => new Date()),
    updatedAt: p
      .datetime()
      .onCreate(() => new Date())
      .onUpdate(() => new Date()),
  },
});
markSensitive('Profile', { displayName: 'contact' });
