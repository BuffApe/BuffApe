// What Inbox › Safety, Support, AI drafts and Alerts show (v0.6, version P1): the shapes the views
// take. The routes (S1 flags, S14 reports, S15 drafts, S23 alerts) return their own records; the
// containers (S18) map them to these, putting words where the records hold IDs and keys: a person
// shows by name, a child by the first name or label the product gives, never by a full name.
import type { FlagSeverity, NoDraftReason } from '@buffcore/contracts/inbox';

export type { FlagSeverity };

/** Who an item is about, as the console may name them. */
export interface About {
  /** The account, by its holder's name. */
  account: string | null;
  /** The profile by the first name or label the product shows (a tutoring app: "Mia", "Learner 2"). */
  profile: string | null;
}

/** How a flag was decided. */
export type FlagDecision = 'resolved' | 'not_a_concern';

/** One flag in Safety: open ones by severity, then oldest first (the server's order). */
export interface FlagRow {
  id: string;
  displayId: string;
  /** The product's flag type, in the reader's language. */
  type: string;
  severity: FlagSeverity;
  /** Never names a person (the list is offered to MCP clients). */
  subject: string;
  about: About;
  /** Who has it, by name; null when nobody does. */
  assignee: string | null;
  raisedAt: string;
  /** Null while open. */
  decision: FlagDecision | null;
  decidedBy: string | null;
  decidedAt: string | null;
}

/** One flag's page (an audited read): the row, and what happened since it was raised. */
export interface FlagDetail extends FlagRow {
  /** When the Owners were paged, and who; null when its severity doesn't page. */
  paged: { at: string; to: readonly string[] } | null;
  /** The decision's note (a sensitive column), once decided. */
  note: string | null;
}

/**
 * Why no draft waits for an open report: drafting replies is switched off, the product keeps what
 * reports hold from AI (the draft's class doesn't receive it), a person rejected the draft, or the
 * model left the report to a person.
 */
export type NoDraftWhy = NoDraftReason;

/**
 * A Support report's reply: drafting, waiting in AI drafts, sent, no draft (and why), or closed by
 * a person without one, with their note.
 */
export type ReportReply =
  | { state: 'drafting' }
  | { state: 'drafted'; draftId: string; displayId: string }
  | { state: 'sent'; at: string; by: string }
  | { state: 'closed'; at: string; by: string; note: string | null }
  | { state: 'none'; why: NoDraftWhy };

/** One report in Support, newest first. */
export interface ReportRow {
  id: string;
  displayId: string;
  /** The product's category, in the reader's language. */
  category: string;
  /** Who sent it: a member by name, a child's profile by its first name or label. */
  from: string;
  /** The reporter's language: the reply is written in it. */
  locale: string;
  receivedAt: string;
  status: 'open' | 'resolved';
  reply: ReportReply;
}

/** One report's page (an audited read): the row, the text, and what it is about. */
export interface ReportDetail extends ReportRow {
  /** What the person wrote (up to 2,000 characters; never in a log or event). */
  text: string;
  /** What it points at, in words ("A session on 11 Oct"); null when nothing. */
  about: string | null;
  /**
   * Sent from a child's profile: a reply goes to the account's members, each email around it in
   * their own language, the reply itself in the report's.
   */
  byProfile: boolean;
}

/** How an AI draft is governed: Draft (the person edits, then sends) or Ask first (approve as is). */
export type DraftDial = 'draft' | 'ask_first';

/** Who asked for an action: an agent run, an API key, or an MCP client acting for an operator. */
export type DraftCaller =
  | { via: 'agent'; name: string }
  | { via: 'api-key'; name: string }
  | { via: 'mcp'; name: string; for: string };

/** How a draft ended. */
export type DraftResolution = 'approved' | 'edited' | 'rejected';

/** One AI draft in the list, oldest first. */
export interface DraftRow {
  id: string;
  displayId: string;
  /** The action, in words ("Reply to a report"). */
  action: string;
  dial: DraftDial;
  caller: DraftCaller;
  askedAt: string;
  /** Null while it waits. */
  resolution: DraftResolution | null;
  resolvedBy: string | null;
  resolvedAt: string | null;
}

/** One input the action takes, as the draft fills it. */
export interface DraftField {
  key: string;
  label: string;
  value: string;
  /** Several lines (a reply's text). */
  long?: boolean;
  /** The person may change it (Draft dial only). */
  editable?: boolean;
}

/** One draft's page: what it does, the rule it cites, and its input. */
export interface DraftDetail extends DraftRow {
  /** The playbook rule it cites; null when none. */
  rule: { playbook: string; text: string } | null;
  fields: readonly DraftField[];
  /** What running it changes, one line each, in the action's own words. */
  effects: readonly string[];
  /** How to undo it, in the action's words; null when it can't be undone. */
  undo: string | null;
  /** Its input holds a sensitive kind, so opening it is recorded (the server says). */
  audited: boolean;
}

/** One alert: an operations problem that closes by itself once it is over. */
export interface AlertRow {
  id: string;
  displayId: string;
  /** What happened, in the reader's language ("Daily cap reached: Suggest a title"). */
  title: string;
  /** What it means and what ends it, in a line. */
  detail: string;
  raisedAt: string;
  /** Null while open. */
  closedAt: string | null;
  /** The person who closed it, by name; null while open, or when it closed by itself. */
  closedBy: string | null;
}
