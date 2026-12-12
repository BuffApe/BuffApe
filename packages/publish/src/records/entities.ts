import { defineEntity, p, primaryId } from '@buffcore/db';

/**
 * A record's own rows beside content's item (contract 2). Content keeps the versions; these keep
 * what a record adds: the paths it holds, the redirects its moves left, and its schedule.
 */

/**
 * A path a record holds in a language: its live version's and its draft's. One holder per path
 * and locale across every record kind, kept by the unique constraint.
 */
export const PathEntity = defineEntity({
  name: 'PublishPath',
  tableName: 'publish_paths',
  uniques: [{ properties: ['locale', 'path'] }],
  properties: {
    id: primaryId(),
    locale: p.text(),
    path: p.text(),
    itemId: p.uuid().index(),
  },
});

/**
 * A permanent redirect: one a record left when a publish moved it, pointing at the item (so a
 * second move needs no chain), or one a person made (`update_redirects`), pointing at a path on
 * the site in the same language. Exactly one of `itemId` and `toPath` is set.
 */
export const RedirectEntity = defineEntity({
  name: 'PublishRedirect',
  tableName: 'publish_redirects',
  uniques: [{ properties: ['locale', 'fromPath'] }],
  properties: {
    id: primaryId(),
    locale: p.text(),
    fromPath: p.text(),
    itemId: p.uuid().nullable().index(),
    /** A person's redirect: where it leads, a record's path in the same language. */
    toPath: p.text().nullable(),
    createdAt: p.datetime().onCreate(() => new Date()),
  },
});

/**
 * When a record's draft publishes. One per item; a job publishes it at its time, as the person
 * who set it (the queued job carries who that was, so this row holds no one).
 */
export const ScheduleEntity = defineEntity({
  name: 'PublishSchedule',
  tableName: 'publish_schedules',
  properties: {
    id: primaryId(),
    itemId: p.uuid().unique(),
    /** The draft it publishes: a draft published or replaced by then cancels it. */
    versionId: p.uuid(),
    /**
     * The draft's revision the editor scheduled: the job publishes only that text. Null for a
     * schedule no revision was found for: its job drops it.
     */
    revision: p.text().nullable(),
    publishAt: p.datetime(),
  },
});

/**
 * A record's draft revision: a random token replaced on every save, never derived from the text,
 * so nobody can make two texts share one. A write names the revision its caller read.
 */
export const RevisionEntity = defineEntity({
  name: 'PublishRevision',
  tableName: 'publish_revisions',
  properties: {
    id: primaryId(),
    itemId: p.uuid().unique(),
    /** The draft it is the revision of: a row for an earlier draft is no revision of this one. */
    versionId: p.uuid(),
    revision: p.text(),
  },
});

export const entities = [PathEntity, RedirectEntity, ScheduleEntity, RevisionEntity];
