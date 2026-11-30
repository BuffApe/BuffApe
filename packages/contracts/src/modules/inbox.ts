import { z } from 'zod';
import { cursorQuery, ok, page, zId } from '../common.ts';
import { route } from '../route.ts';
import { Report } from './reports.ts';

/** A conversation's messages, read from its extension, oldest first. */
export const ConversationMessage = z.object({
  id: z.string(),
  from: z.enum(['contact', 'team']),
  text: z.string(),
  at: z.iso.datetime({ offset: true }),
});
export type ConversationMessage = z.infer<typeof ConversationMessage>;

export const Conversation = z.object({ messages: z.array(ConversationMessage) });

export const INBOX_PRIORITIES = ['normal', 'high'] as const;
export const INBOX_STATUSES = ['open', 'resolved'] as const;
export type InboxPriority = (typeof INBOX_PRIORITIES)[number];

/** An item's severity (`safety`'s flags have one): Safety lists the gravest first. */
export const FLAG_SEVERITIES = ['low', 'medium', 'high'] as const;
export type FlagSeverity = (typeof FLAG_SEVERITIES)[number];

/** How a person decides a flag; it is the flag's `resolution`. Each needs a note. */
export const FLAG_DECISIONS = ['resolved', 'not_a_concern'] as const;
export type FlagDecisionKind = (typeof FLAG_DECISIONS)[number];

/** The list's order: newest first, or Safety's (highest severity first, then oldest). */
export const INBOX_ORDERS = ['newest', 'severity'] as const;

/** One line in the inbox list. The `kind` is a string: BuffCore and products both register kinds. */
export const InboxRow = z.object({
  id: zId,
  displayId: z.string(),
  kind: z.string(),
  /** Never names a person: the list may be offered to machines. */
  subject: z.string(),
  priority: z.enum(INBOX_PRIORITIES),
  /** A flag's severity; other kinds have none. */
  severity: z.enum(FLAG_SEVERITIES).optional(),
  status: z.enum(INBOX_STATUSES),
  assigneeId: zId.nullable(),
  /** What the item is about, as `<type>:<id>`, e.g. `content_set:<id>`. */
  ref: z.string(),
  accountId: zId.nullable(),
  /** The profile it is about: kept until the inbox screens' prototype, which shows it. */
  profileId: zId.nullable(),
  createdAt: z.iso.datetime(),
  resolvedAt: z.iso.datetime().nullable(),
  resolvedBy: z.string().nullable(),
  resolution: z.string().nullable(),
});
export type InboxRow = z.infer<typeof InboxRow>;

/**
 * An item with its `detail`, which the owning module writes and its screen reads. A flag's detail
 * holds its `type` and what the product's panel needs; a report's, its `category`.
 */
export const InboxItem = InboxRow.extend({
  conversation: Conversation.optional(),
  detail: z.record(z.string(), z.unknown()),
  /** A decided flag's or a closed report's note (marked sensitive: `content`). Others have none. */
  note: z.string().optional(),
});
export type InboxItem = z.infer<typeof InboxItem>;

export const listInbox = route({
  method: 'GET',
  path: '/v1/admin/inbox',
  query: cursorQuery.extend({
    cursor: zId.optional(),
    kind: z.string().optional(),
    status: z.enum(INBOX_STATUSES).optional(),
    accountId: zId.optional(),
    ref: z.string().min(1).max(200).optional(),
    severity: z.enum(FLAG_SEVERITIES).optional(),
    order: z.enum(INBOX_ORDERS).default('newest'),
  }),
  response: page(InboxRow),
  roles: ['owner'],
  name: 'list_items',
  mcp: true,
  description:
    "Everything that needs a person, newest first, or with `order=severity` in Safety's order: highest severity first, then oldest. Filter by kind (`flag` for Safety), status, account, ref (what an item is about, e.g. `content_set:<id>`) or a flag's severity. Rows hold subjects, never notes.",
});

export const getInboxItem = route({
  method: 'GET',
  path: '/v1/admin/inbox/:itemId',
  params: z.object({ itemId: zId }),
  response: InboxItem.extend({
    /** Opening this kind (a flag, a report) is an audited read: it was recorded in the audit log. */
    audited: z.boolean(),
    /** The report it is (`report:<id>`): in Support, or a flag by its category. */
    report: Report.optional(),
  }),
  roles: ['owner'],
  name: 'get_item',
  carries: ['content'],
  description:
    "One inbox item with its detail, a decided flag's or closed report's note, and a report's text. Opening a flag or a report is an audited read.",
  closedBecause: "An operator's console action",
});

export const decideInboxFlag = route({
  method: 'POST',
  path: '/v1/admin/inbox/:itemId/decide',
  params: z.object({ itemId: zId }),
  body: z.object({
    decision: z.enum(FLAG_DECISIONS),
    /** Why: required. Marked sensitive (`content`), so it stays in the inbox. */
    note: z.string().trim().min(1).max(2000),
  }),
  response: ok,
  roles: ['owner'],
  name: 'decide_flag',
  action: { risk: 'high', alwaysHuman: true },
  carries: ['content'],
  description:
    'Decide an open flag, resolved or not a concern, with a note saying why. It closes the flag, and the product hears the decision (`safety.onFlagDecided`). Served by the `safety` package: its key is `safety.decide_flag`.',
  closedBecause: "An operator's console action",
});

export const assignInboxItem = route({
  method: 'POST',
  path: '/v1/admin/inbox/:itemId/assign',
  params: z.object({ itemId: zId }),
  body: z.object({ assigneeId: zId.nullable() }),
  response: ok,
  roles: ['owner'],
  name: 'assign_item',
  action: { risk: 'low' },
  description: 'Assign an inbox item to an active operator, or pass null to unassign it.',
  closedBecause: "An operator's console action",
});

/**
 * Why no reply draft waits for an open report (`automation` writes it on the report's item):
 * drafting is off (automation or the reply's dial), the draft's class doesn't receive what reports
 * hold (`kept`), drafting ended without a draft (`declined`: left to a person, the input check
 * refused, or the AI call failed), or a person rejected the draft (`rejected`).
 */
export const NO_DRAFT_REASONS = ['off', 'kept', 'declined', 'rejected'] as const;
export type NoDraftReason = (typeof NO_DRAFT_REASONS)[number];

/** A report in Support: who sent it, its category and language, and its item's state; never its text. */
export const ReportRow = Report.omit({ text: true, ref: true }).extend({
  itemId: zId,
  displayId: z.string(),
  status: z.enum(INBOX_STATUSES),
  /** `replied` (a person sent a reply) or `closed` (by a person, without one). */
  resolution: z.string().nullable(),
  resolvedAt: z.iso.datetime().nullable(),
  resolvedBy: z.string().nullable(),
  /** A reply is being drafted (`automation`); it will wait in AI drafts. */
  drafting: z.boolean(),
  /** Why no reply draft waits, when `automation` knows; null otherwise. */
  noDraft: z.enum(NO_DRAFT_REASONS).nullable(),
});
export type ReportRow = z.infer<typeof ReportRow>;

export const listReports = route({
  method: 'GET',
  path: '/v1/admin/reports',
  query: cursorQuery.extend({
    cursor: zId.optional(),
    status: z.enum(INBOX_STATUSES).optional(),
    order: z.enum(['oldest', 'newest']).default('oldest'),
  }),
  response: page(ReportRow),
  roles: ['owner'],
  name: 'list_reports',
  description:
    'Support: the reports that landed in Support, oldest first (or `order=newest`), with who sent each, its category and language. Never the text: open the item for that (an audited read). Reports that landed as flags are in Safety.',
  closedBecause: "An operator's console action",
});

export const closeReport = route({
  method: 'POST',
  path: '/v1/admin/inbox/:itemId/close',
  params: z.object({ itemId: zId }),
  body: z.object({
    /** Why it closes without a reply: required. Marked sensitive (`content`), so it stays in the inbox. */
    note: z.string().trim().min(1).max(2000),
  }),
  response: ok,
  roles: ['owner'],
  name: 'close_report',
  action: { risk: 'high', alwaysHuman: true },
  carries: ['content'],
  description:
    'Close an open report in Support without replying, with a note saying why. The reporter hears nothing.',
  closedBecause: "An operator's console action",
});

/** The longest reply to a report, in characters. */
export const REPLY_TEXT_MAX = 4000;

export const replyToReport = route({
  method: 'POST',
  path: '/v1/admin/inbox/:itemId/reply',
  params: z.object({ itemId: zId }),
  body: z.object({
    /** The reply, in the reporter's language: emailed as it is, never kept on the report. */
    text: z
      .string()
      .trim()
      .min(1)
      .max(REPLY_TEXT_MAX)
      .refine((text) => !text.includes('\u0000')),
  }),
  response: ok,
  roles: ['owner'],
  name: 'reply_to_report',
  action: { risk: 'high' },
  mcp: true,
  description:
    "Reply to an open report in Support: the reply is emailed to the member who sent it, in their language (for a profile's report, to the account's members, each in theirs), and the report closes as replied. A machine's or an agent's reply waits in AI drafts for a person to edit and send.",
});

export * from './reports.ts';
