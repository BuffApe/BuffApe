import { defineEntity, p, primaryId } from '@buffcore/db';

/**
 * A consent record: legal evidence of who agreed to which text, in which language and version,
 * verified how, and when; withdrawal is its only change. Rows refer to accounts, profiles,
 * people and content versions by plain IDs.
 */
export const Consent = defineEntity({
  name: 'Consent',
  tableName: 'consents',
  indexes: [
    // One record in force per account, profile (or none) and kind: a second give is refused.
    {
      name: 'consents_in_force_unique',
      expression:
        'create unique index "consents_in_force_unique" on "consents" ("account_id", "kind", "profile_id") nulls not distinct where "withdrawn_at" is null',
    },
  ],
  properties: {
    id: primaryId(),
    accountId: p.uuid().index(),
    /** Set when the kind is about a profile. */
    profileId: p.uuid().nullable().index(),
    kind: p.text(),
    method: p.text(),
    /** The method's reference to its evidence (never card data). */
    reference: p.text(),
    /** The exact `content_versions` row the person read, its number and its language. */
    textVersionId: p.uuid(),
    textVersionNo: p.integer(),
    textLocale: p.text(),
    givenBy: p.uuid(),
    givenAt: p.datetime().onCreate(() => new Date()),
    withdrawnAt: p.datetime().nullable(),
    withdrawnBy: p.uuid().nullable(),
  },
});
