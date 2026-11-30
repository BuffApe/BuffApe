import { FLAG_SEVERITIES, INBOX_PRIORITIES, INBOX_STATUSES } from '@buffcore/contracts/inbox';
import { defineEntity, markSensitive, p, primaryId } from '@buffcore/db';

/**
 * One queue for everything that needs a person. Other modules open and resolve items by `ref`
 * (the thing the item is about, e.g. `content_set:<id>`); the item's `detail` is theirs to fill.
 * A flag (`kind: 'flag'`) also has a `severity`, and once decided the person's note.
 */
export const InboxItem = defineEntity({
  name: 'InboxItem',
  tableName: 'inbox_items',
  properties: {
    id: primaryId(),
    displayId: p.text().unique(),
    kind: p.text(),
    subject: p.text(),
    priority: p.enum(INBOX_PRIORITIES).default('normal'),
    severity: p.enum(FLAG_SEVERITIES).nullable(),
    status: p.enum(INBOX_STATUSES).default('open'),
    assigneeId: p.uuid().nullable(),
    ref: p.text().index(),
    detail: p.json<Record<string, unknown>>(),
    accountId: p.uuid().nullable(),
    profileId: p.uuid().nullable(),
    createdAt: p.datetime().onCreate(() => new Date()),
    resolvedAt: p.datetime().nullable(),
    resolvedBy: p.text().nullable(),
    resolution: p.text().nullable(),
    decisionNote: p.text().nullable(),
  },
});

// A name no other row uses: marks redact by key everywhere (logs, stored AI payloads), and `note`
// is a common key.
markSensitive('InboxItem', { decisionNote: 'content' });

/**
 * "Report a problem": what a member, or a profile on a device, sent from the app (`reports.ts`).
 * Its inbox item (`item_id`, ref `report:<id>`) lands in Support or as a flag and holds its state;
 * the text stays here, marked sensitive, and never in the item's detail, a log or an event.
 */
export const ProblemReport = defineEntity({
  name: 'ProblemReport',
  tableName: 'problem_reports',
  properties: {
    id: primaryId(),
    itemId: p.uuid().unique(),
    category: p.text(),
    reportText: p.text(),
    ref: p.text().nullable(),
    locale: p.text(),
    userId: p.uuid().nullable(),
    profileId: p.uuid().nullable(),
    accountId: p.uuid().nullable(),
    createdAt: p.datetime().onCreate(() => new Date()),
  },
});

// Under a name no other row uses, as `decisionNote` is: marks redact by key everywhere.
markSensitive('ProblemReport', { reportText: 'content' });
