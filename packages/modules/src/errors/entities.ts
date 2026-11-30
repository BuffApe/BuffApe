import { ERROR_SOURCES, ERROR_STATUSES } from '@buffcore/contracts/errors';
import { defineEntity, p, primaryId } from '@buffcore/db';

/** One row per kind of error, found by its fingerprint. */
export const ErrorGroup = defineEntity({
  name: 'ErrorGroup',
  tableName: 'error_groups',
  properties: {
    id: primaryId(),
    fingerprint: p.text().unique(),
    title: p.text(),
    source: p.enum(ERROR_SOURCES),
    where: p.text().nullable(),
    status: p.enum(ERROR_STATUSES).default('open'),
    count: p.integer().default(0),
    firstSeenAt: p.datetime(),
    lastSeenAt: p.datetime().index(),
    firstRelease: p.text().nullable(),
    lastRelease: p.text().nullable(),
  },
});

/** Recent occurrences, scrubbed: kept 30 days, at most 100 per group. */
export const ErrorEvent = defineEntity({
  name: 'ErrorEvent',
  tableName: 'error_events',
  indexes: [{ properties: ['groupId', 'at'] }],
  properties: {
    id: primaryId(),
    groupId: p.uuid(),
    at: p.datetime(),
    release: p.text().nullable(),
    source: p.enum(ERROR_SOURCES),
    where: p.text().nullable(),
    requestId: p.text().nullable(),
    actorId: p.text().nullable(),
    message: p.text(),
    stack: p.text().nullable(),
    tags: p.json<Record<string, unknown>>(),
  },
});
