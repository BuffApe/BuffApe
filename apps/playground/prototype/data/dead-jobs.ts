// Made-up failed jobs and audit rows for the E5 scenes (Riverbend Bakery's console, as in
// `approvals.ts`): the dead-letter list, and the audit log where approved calls name who asked
// and who approved. Every name and ID here is invented.
import type * as admin from '../../admin/src/prototype/views.ts';

const id = (n: number) => `01928c6e-9500-7000-8000-${String(n).padStart(12, '0')}`;

export const deadJobs: admin.DeadJobRow[] = [
  {
    id: id(21),
    name: 'automation.draft_reply',
    attempts: 5,
    lastError: 'AI provider timed out after 30 s (purpose support.draft_reply)',
    failedAt: '2026-10-21T22:14:00.000Z',
  },
  {
    id: id(22),
    name: 'notifications.send',
    attempts: 5,
    lastError: 'Email provider refused the message: 550 mailbox unavailable',
    failedAt: '2026-10-20T07:31:00.000Z',
  },
  {
    id: id(23),
    name: 'uploads.make_thumbnails',
    attempts: 3,
    lastError: null,
    failedAt: '2026-10-02T13:08:00.000Z',
  },
];
export const droppingId = id(22);

const row = (
  n: number,
  at: string,
  rest: Partial<admin.AuditLogRow> & Pick<admin.AuditLogRow, 'actorKind' | 'action'>,
): admin.AuditLogRow => ({
  id: id(40 + n),
  at,
  actorId: id(90 + n),
  via: null,
  objectType: null,
  objectId: null,
  screen: null,
  result: 'ok',
  approvedBy: null,
  ...rest,
});

export const auditRows: admin.AuditLogRow[] = [
  row(1, '2026-10-22T11:30:00.000Z', {
    actorKind: 'client',
    via: 'api-key',
    action: 'billing.refund',
    objectType: 'payment',
    objectId: 'R-2307',
    approval: { askedBy: 'Bookkeeping sync', approvedBy: 'Marco Bellini' },
  }),
  row(2, '2026-10-22T10:02:00.000Z', {
    actorKind: 'agent',
    action: 'inbox.reply_to_report',
    objectType: 'report',
    objectId: 'R-318',
    approval: { askedBy: 'Support replies', approvedBy: 'Priya Shah' },
  }),
  row(3, '2026-10-22T09:15:00.000Z', {
    actorKind: 'operator',
    action: 'rules.set_rules',
    objectType: 'action',
    objectId: 'billing.refund',
    screen: 'automation.rules',
  }),
  row(4, '2026-10-22T08:41:00.000Z', {
    actorKind: 'client',
    via: 'mcp',
    action: 'billing.refund',
    objectType: 'payment',
    objectId: 'R-2291',
  }),
  row(5, '2026-10-21T17:45:00.000Z', {
    actorKind: 'operator',
    action: 'rules.reject_call',
    objectType: 'item',
    objectId: 'A-1031',
    screen: 'automation.approvals',
  }),
];
