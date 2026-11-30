// Automation (the `automation` feature, AUTOMATION.md): dials, AI drafts, the playbooks and the
// weekly summary. Dials and drafts read and write the `rules` package's rules and approvals.
import { z } from 'zod';
import { cursorQuery, page, zId } from '../common.ts';
import { route } from '../route.ts';
import { INBOX_STATUSES } from './inbox.ts';
import { ActionRule, APPROVAL, decisionNoteSchema } from './rules.ts';

export * from './automation-assistant.ts';
export * from './playbooks.ts';

/**
 * What a machine's or an agent's call to an action does, from least to most it may do alone. Each
 * is a rule for machines and agents on every input (`rules`): Off refuses it (`rule_refused`);
 * Draft waits for a person who may edit its input; Ask first waits for a person to approve it as
 * it is. An always-human action never goes past Ask first.
 */
export const DIALS = ['off', 'draft', 'ask_first'] as const;
export type Dial = (typeof DIALS)[number];

/** The dials a call waits under, as an AI draft. */
export const WAITING_DIALS = ['draft', 'ask_first'] as const;

/** The inbox kind of an AI draft: a call to an action waiting for a person (`rules`' approvals). */
export const AI_DRAFT = APPROVAL;

/** How a person ended a draft: run as drafted, run with their edits, or rejected (the dial's record). */
export const DRAFT_RESOLUTIONS = ['approved', 'edited', 'rejected'] as const;
export type DraftResolution = (typeof DRAFT_RESOLUTIONS)[number];

/** What people did with an action's drafts in the last 30 days. */
export const DialRecords = z.object({
  approved: z.number().int(),
  edited: z.number().int(),
  rejected: z.number().int(),
});
export type DialRecords = z.infer<typeof DialRecords>;

/**
 * One action machines and agents can reach, with its dial: the rule a machine's call meets when no
 * condition matches first. An action whose rules run machines' calls has no dial, so it isn't listed.
 */
export const DialRow = z.object({
  /** `<module>.<name>`: the dial's key. */
  action: z.string(),
  /** The action in the reader's language (its module's `<module>.actions.<name>`), else its key. */
  title: z.string(),
  risk: z.enum(['low', 'high']),
  alwaysHuman: z.boolean(),
  dial: z.enum(DIALS),
  /** Its dial until someone changes it: Draft for a high-risk action, Ask first for a low-risk one. */
  defaultDial: z.enum(DIALS),
  /** The dials it may have, in order. */
  dials: z.array(z.enum(DIALS)),
  /** The last change and the operator who made it; null while it never changed. */
  changedAt: z.iso.datetime().nullable(),
  changedBy: z.string().nullable(),
  records: DialRecords,
});
export type DialRow = z.infer<typeof DialRow>;

export const listDials = route({
  method: 'GET',
  path: '/v1/admin/automation/dials',
  response: z.object({ items: z.array(DialRow) }),
  roles: ['owner'],
  name: 'list_dials',
  mcp: true,
  description:
    'Every action machines and agents can reach, with its risk and its dial (off, draft or ask_first), and how many of its drafts people approved, edited and rejected in the last 30 days. An action whose rules let machines run it has no dial: its rules are listed by GET /v1/admin/rules.',
});

export const setDial = route({
  method: 'POST',
  path: '/v1/admin/automation/dials/:action',
  params: z.object({ action: z.string().min(1).max(200) }),
  body: z.object({ dial: z.enum(DIALS) }),
  response: DialRow,
  roles: ['owner'],
  name: 'set_dial',
  action: { risk: 'high', alwaysHuman: true },
  description:
    "Set an action's dial: what a machine's or an agent's call to it does from now on, kept as its rule for machines and agents. An always-human action goes no further than ask_first.",
  closedBecause: "An operator's console action",
});

/** Who asked: the actor, by IDs (an API key, an MCP client acting for its operator, an agent's purpose). */
export const DraftCaller = z.object({
  kind: z.string(),
  /** An agent's purpose key; an API key's ID; the operator an MCP client acts for. */
  id: z.string(),
  via: z.enum(['api-key', 'mcp']).optional(),
  /** The API key or OAuth client. */
  credentialId: z.string().optional(),
});
export type DraftCaller = z.infer<typeof DraftCaller>;

/** The playbook rule a draft cites. */
export const DraftRule = z.object({
  playbook: z.string().min(1).max(100),
  text: z.string().min(1).max(1000),
});
export type DraftRule = z.infer<typeof DraftRule>;

/** One AI draft in the list. */
export const DraftRow = z.object({
  /** The inbox item's ID. */
  id: zId,
  displayId: z.string(),
  /** `<module>.<name>`. */
  action: z.string(),
  title: z.string(),
  /** The dial it waits under: Draft (its input may be edited) or Ask first. */
  dial: z.enum(WAITING_DIALS),
  /** The rule that held it, for Automation › Approvals to say why it waits. */
  heldBy: ActionRule,
  caller: DraftCaller,
  createdAt: z.iso.datetime(),
  status: z.enum(INBOX_STATUSES),
  /** `approved`, `edited` or `rejected`; null while it waits. */
  resolution: z.string().nullable(),
  resolvedBy: z.string().nullable(),
  resolvedAt: z.iso.datetime().nullable(),
});
export type DraftRow = z.infer<typeof DraftRow>;

/** One draft in full: its input, the rule it cites, and what running it changes. */
export const Draft = DraftRow.extend({
  decisionNote: z.string().max(1000).optional(),
  rule: DraftRule.nullable(),
  /** What the caller sent, as the action's route checked it. */
  input: z.object({ params: z.unknown(), query: z.unknown(), body: z.unknown().optional() }),
  /** The body a person sent instead, when they edited it. */
  edited: z.unknown().optional(),
  /** What running it changes, one line each, in the action's words (none when it doesn't say). */
  effects: z.array(z.string()),
  /** How to undo it; null when it can't be undone or doesn't say. */
  undo: z.string().nullable(),
  /** Its action carries a sensitive kind, so this read was recorded in the audit log. */
  audited: z.boolean(),
});
export type Draft = z.infer<typeof Draft>;

export const listDrafts = route({
  method: 'GET',
  path: '/v1/admin/automation/drafts',
  query: cursorQuery.extend({
    cursor: zId.optional(),
    status: z.enum(INBOX_STATUSES).default('open'),
  }),
  response: page(DraftRow),
  name: 'list_drafts',
  description:
    'Calls waiting for a person, those you may decide: waiting ones oldest first, finished ones newest first. An Owner sees every one; another operator those whose approvers name one of their roles.',
  closedBecause: "An operator's console action",
});

const draftParams = z.object({ itemId: zId });

export const getDraft = route({
  method: 'GET',
  path: '/v1/admin/automation/drafts/:itemId',
  params: draftParams,
  response: Draft,
  name: 'get_draft',
  description:
    'One AI draft, for those who may decide it: who asked, the playbook rule it cites, its input, and what running it changes. Opening one whose action carries a sensitive kind is an audited read.',
  closedBecause: "An operator's console action",
});

export const approveDraft = route({
  method: 'POST',
  path: '/v1/admin/automation/drafts/:itemId/approve',
  params: draftParams,
  /** `{}` runs it as drafted; `{ body }`, the action's body as the person edited it (Draft dial only). */
  body: z.object({ body: z.unknown().optional(), decisionNote: decisionNoteSchema }),
  response: z.object({ resolution: z.enum(['approved', 'edited']) }),
  roles: ['owner'],
  name: 'approve_draft',
  action: { risk: 'high', alwaysHuman: true },
  description:
    "Run a waiting draft's action, as whoever asked, with you named as its approver: as drafted, or under the Draft dial with the body you edited. The draft closes as approved or edited; if the action fails, it stays open.",
  closedBecause: "An operator's console action",
});

export const rejectDraft = route({
  method: 'POST',
  path: '/v1/admin/automation/drafts/:itemId/reject',
  params: draftParams,
  body: z.object({ decisionNote: decisionNoteSchema }).default({}),
  response: z.object({ resolution: z.literal('rejected') }),
  roles: ['owner'],
  name: 'reject_draft',
  action: { risk: 'low', alwaysHuman: true },
  description: 'Close a waiting draft without running it.',
  closedBecause: "An operator's console action",
});

/** A week's numbers, as the weekly summary reports them: counts only, never a person. */
export const WeekNumbers = z.object({
  /** People active in the week (the `analytics` feature's activity events); null without it. */
  activeUsers: z.number().int().nullable(),
  /** Live sessions started in the week; null without `realtime` (or `analytics`). */
  sessions: z.number().int().nullable(),
  /** Reports sent in the week, to Support or as flags. */
  reports: z.number().int(),
  /** Flags raised in the week, and how many of them high. */
  flags: z.number().int(),
  highFlags: z.number().int(),
  /** Inbox items waiting for a person when the summary was written. */
  waiting: z.number().int(),
  /** What AI cost in the week, in millionths of a US dollar. */
  aiCostMicro: z.number().int(),
  /** Kinds of error first seen in the week. */
  newErrors: z.number().int(),
  /** Backups and restore tests run in the week: how many worked, how many failed. */
  backups: z.object({ ok: z.number().int(), failed: z.number().int() }),
  /** What people did with AI drafts in the week. */
  drafts: DialRecords,
});
export type WeekNumbers = z.infer<typeof WeekNumbers>;

/** A week's summary: its numbers and the page written in the reader's language. */
export const WeeklySummary = z.object({
  /** The week's first and last days (UTC). */
  from: z.iso.date(),
  to: z.iso.date(),
  numbers: WeekNumbers,
  writtenAt: z.iso.datetime(),
  /** The page in the reader's language; null when none was written in it (AI off: the numbers alone). */
  paragraphs: z.array(z.string()).nullable(),
});
export type WeeklySummary = z.infer<typeof WeeklySummary>;

export const getWeeklySummary = route({
  method: 'GET',
  path: '/v1/admin/automation/summary',
  response: z.object({ week: WeeklySummary.nullable() }),
  roles: ['owner'],
  name: 'get_weekly_summary',
  description:
    "The latest weekly summary: the last full week's numbers and the page written for it in your language. Null until the first week's summary is written.",
  closedBecause: "An operator's console action",
});
