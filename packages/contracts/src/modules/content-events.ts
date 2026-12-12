/**
 * The events every Content piece emits (docs/plans/content-contracts.md, contract 5), in the
 * events module's form: `object_action` in the past tense, a subject type, and props that are
 * IDs, numbers, booleans or enums, never free text. The content module spreads these into its
 * manifest's `events`; each is emitted in the transaction of the write it is about. A record's
 * kind, path and locale aren't props (they are free strings): a subscriber reads them from the
 * item. The cache's purge is one of their subscribers.
 */

/** The shape of `EventDef` in `@buffcore/server` (contracts can't import the server). */
type EventPropType = 'id' | 'number' | 'boolean' | readonly string[];
interface ContentEventDecl {
  subject?: string;
  props?: Readonly<Record<string, EventPropType>>;
}

/** What a record's events are about: a content item (one record in one language). */
export const RECORD_SUBJECT = 'content_item';

/** Why the deploy check refused, by the first problem class found (`BLOCK_PROBLEMS`, fields, or an unknown kind). */
const REFUSAL_REASONS = [
  'unknown_type',
  'newer_version',
  'missing_upgrade',
  'upgrade_failed',
  'invalid_settings',
  'duplicate_id',
  'not_allowed',
  'invalid_fields',
  'unknown_kind',
] as const;

export const CONTENT_EVENTS = {
  /** A version went live: by a person, a machine, or the schedule (`scheduled`). */
  content_published: {
    subject: RECORD_SUBJECT,
    props: { version: 'id', set: 'id', first: 'boolean', scheduled: 'boolean', moved: 'boolean' },
  },
  /** The record was taken down; its versions stay. */
  content_unpublished: { subject: RECORD_SUBJECT, props: { version: 'id' } },
  /**
   * A draft was given a publish time, or its schedule was cleared (`cleared`): by a person, by a
   * save (which cancels it), or by the schedule's job dropping a publish it can't make (`reason`).
   */
  content_scheduled: {
    subject: RECORD_SUBJECT,
    props: { version: 'id', cleared: 'boolean', reason: ['refused', 'stale', 'no_revision'] },
  },
  /** The version live before came back (`restored` is absent when none was: it is now down). */
  content_rolled_back: { subject: RECORD_SUBJECT, props: { set: 'id', restored: 'id' } },
  /** The record and its versions are gone. */
  content_deleted: { subject: RECORD_SUBJECT, props: { first_published: 'boolean' } },
  /**
   * A save stored a record's body with blocks an upgrade changed (upgrades happen on read and on
   * save, never in bulk): `upgraded` blocks of its `blocks`.
   */
  content_blocks_upgraded: {
    subject: RECORD_SUBJECT,
    props: { version: 'id', upgraded: 'number', blocks: 'number' },
  },
  /** A deploy's check found records that wouldn't upgrade or validate, and refused. */
  content_deploy_refused: {
    props: { checked: 'number', failing: 'number', reason: REFUSAL_REASONS },
  },
} as const satisfies Record<string, ContentEventDecl>;

export type ContentEventName = keyof typeof CONTENT_EVENTS;
