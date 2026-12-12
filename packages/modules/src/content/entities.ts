import {
  CONTENT_SET_STATES,
  CONTENT_VERSION_STATES,
  type ContentCheckResults,
  type ContentQa,
} from '@buffcore/contracts/content';
import { defineEntity, p, primaryId } from '@buffcore/db';

/**
 * The versioning pattern (DATA_MODEL.md): an item points at its live version and its one draft;
 * versions are never deleted; a set groups drafts that are reviewed and published together.
 * Rows refer to each other by plain IDs.
 */

/** Anything publishable, in one language: a kind (declared by a module), a key and a locale. */
export const ContentItem = defineEntity({
  name: 'ContentItem',
  tableName: 'content_items',
  uniques: [{ properties: ['kind', 'key', 'locale'] }],
  indexes: [
    // Makes `matchText` on the key fast (needs pg_trgm).
    {
      name: 'content_items_key_trgm_index',
      expression:
        'create index "content_items_key_trgm_index" on "content_items" using gin ("key" gin_trgm_ops)',
    },
  ],
  properties: {
    id: primaryId(),
    kind: p.text(),
    key: p.text(),
    locale: p.text(),
    /** The item this one translates (a locale variant). */
    sourceItemId: p.uuid().nullable(),
    liveVersionId: p.uuid().nullable(),
    draftVersionId: p.uuid().nullable(),
  },
});

/** One state of an item. Drafts change in place; published and previous versions never change. */
export const ContentVersion = defineEntity({
  name: 'ContentVersion',
  tableName: 'content_versions',
  uniques: [{ properties: ['itemId', 'versionNo'] }],
  properties: {
    id: primaryId(),
    itemId: p.uuid(),
    versionNo: p.integer(),
    state: p.enum(CONTENT_VERSION_STATES).default('draft'),
    content: p.json<Record<string, unknown>>(),
    setId: p.uuid().nullable().index(),
    /** The version a translation was made from. */
    sourceVersionId: p.uuid().nullable(),
    editedByHand: p.boolean().default(false),
    /** The kind's code checks at the last save, by code: the reason it fails, or null. */
    checks: p
      .json<ContentCheckResults>()
      .defaultRaw("'{}'")
      .onCreate(() => ({})),
    /** The generation run that wrote this draft (the `generation` module's `generation_runs`). */
    runId: p.uuid().nullable().index(),
    /** The AI QA result for this draft's content; cleared when the content changes. */
    qa: p.json<ContentQa>().nullable(),
    createdBy: p.text(),
    createdAt: p.datetime().onCreate(() => new Date()),
    /** Who saved the draft last, and when (`saveDraft`); null on a version never saved since. */
    updatedBy: p.text().nullable(),
    updatedAt: p.datetime().nullable(),
    publishedAt: p.datetime().nullable(),
  },
});

/** Drafts reviewed and published together; the product decides how they group (`kind`). */
export const ContentSet = defineEntity({
  name: 'ContentSet',
  tableName: 'content_sets',
  properties: {
    id: primaryId(),
    displayId: p.text().unique(),
    kind: p.text(),
    title: p.text(),
    /** Set for a translation set. */
    locale: p.text().nullable(),
    state: p.enum(CONTENT_SET_STATES).default('drafting'),
    /** The reviewer's note when the set was last sent back. */
    note: p.text().nullable(),
    approvedBy: p.text().nullable(),
    approvedAt: p.datetime().nullable(),
    publishedAt: p.datetime().nullable(),
    createdBy: p.text(),
    createdAt: p.datetime().onCreate(() => new Date()),
  },
});
