import { defineEntity, p, primaryId } from '@buffcore/db';

/**
 * One table for first-party usage events, each about a subject (`subject_type`, `subject_id`: a
 * package's noun, e.g. `note`, or none). Plain table; partitions only when volume needs them.
 */
export const Event = defineEntity({
  name: 'Event',
  tableName: 'events',
  indexes: [{ properties: ['name', 'at'] }],
  properties: {
    id: primaryId(),
    name: p.text(),
    at: p.datetime(),
    receivedAt: p.datetime(),
    actorKind: p.text(),
    actorId: p.text(),
    accountId: p.uuid().nullable(),
    subjectType: p.text().nullable(),
    subjectId: p.text().nullable(),
    sessionId: p.uuid().nullable(),
    surface: p.text(),
    appVersion: p.text(),
    platform: p.text(),
    locale: p.text(),
    props: p.json<Record<string, string | number | boolean>>(),
  },
});
