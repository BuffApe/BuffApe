// The Safety, Support, AI drafts and Alerts routes' answers as the views show them (version P1):
// IDs become names (never an ID on screen), keys become words, a draft's input becomes fields.
// Plain functions: the screens pass in what they looked up.
import type {
  DraftCaller as CallerAnswer,
  Draft as DraftAnswer,
  DraftRow as DraftRowAnswer,
} from '@buffcore/contracts/automation';
import {
  type InboxItem,
  type InboxRow,
  NO_DRAFT_REASONS,
  type NoDraftReason,
  type Report,
  type ReportRow as ReportRowAnswer,
} from '@buffcore/contracts/inbox';
import type {
  AlertRow,
  DraftCaller,
  DraftDetail,
  DraftField,
  DraftRow,
  FlagDecision,
  FlagDetail,
  FlagRow,
  ReportDetail,
  ReportReply,
  ReportRow,
} from './queue-types.ts';

/** What the screens looked up, as functions; each gives null (or a word) when it can't say. */
export interface Lookup {
  /** An operator by user ID; "someone else" when the list can't say. */
  operator: (id: string) => string;
  /** A managed profile's name or label. */
  profile: (id: string | null) => string | null;
  /** An account by its holder's name (only on audited pages). */
  account: (id: string | null) => string | null;
  /** A member by user ID (only on audited pages). */
  member: (id: string | null) => string | null;
  /** A product key in words: a flag type, a report category, an input's field. */
  word: (kind: 'flagTypes' | 'categories' | 'fields' | 'refs', key: string) => string;
  /** Who it is when no name can be shown: "A member", "A profile", "An account". */
  someone: (kind: 'member' | 'profile' | 'account') => string;
}

/** Who an item is about: the holder where the page may name them, else "An account" beside no profile. */
function about(row: Pick<InboxRow, 'accountId' | 'profileId'>, l: Lookup) {
  const profile = l.profile(row.profileId);
  const account =
    l.account(row.accountId) ?? (row.accountId && !profile ? l.someone('account') : null);
  return { account, profile };
}

/** One flag in Safety's list (the list holds no detail, so no type). */
export function flagRow(row: InboxRow, l: Lookup): FlagRow {
  const decided = row.status === 'resolved';
  return {
    id: row.id,
    displayId: row.displayId,
    type: '',
    severity: row.severity ?? 'low',
    subject: row.subject,
    about: about(row, l),
    assignee: row.assigneeId ? l.operator(row.assigneeId) : null,
    raisedAt: row.createdAt,
    decision: decided ? ((row.resolution ?? 'resolved') as FlagDecision) : null,
    decidedBy: decided && row.resolvedBy ? l.operator(row.resolvedBy) : null,
    decidedAt: decided ? row.resolvedAt : null,
  };
}

/** A flag's page, with who was paged and when (`detail.paged`, written by paging), by name. */
export function flagDetail(item: InboxItem, l: Lookup): FlagDetail {
  return {
    ...flagRow(item, l),
    type: l.word('flagTypes', String(item.detail.type ?? '')),
    paged: pagedOf(item.detail.paged, l),
    note: item.note ?? null,
  };
}

function pagedOf(value: unknown, l: Lookup): FlagDetail['paged'] {
  const paged = value as { at?: unknown; to?: unknown } | null | undefined;
  if (typeof paged?.at !== 'string' || !Array.isArray(paged.to)) return null;
  return { at: paged.at, to: paged.to.map((id) => l.operator(String(id))) };
}

/** Why no draft waits, from a report item's `detail.noDraft`; null when it says nothing. */
const noDraftOf = (value: unknown): NoDraftReason | null =>
  NO_DRAFT_REASONS.find((why) => why === value) ?? null;

/**
 * A report's reply: sent or closed by a person, a draft waiting in AI drafts, one being drafted
 * (`drafting`, while `automation` writes it), or none, and why (`off` when the server doesn't say:
 * `automation` isn't on).
 */
export function replyOf(
  item: Pick<
    ReportRowAnswer,
    'status' | 'resolution' | 'resolvedAt' | 'resolvedBy' | 'drafting' | 'noDraft'
  >,
  waiting: { id: string; displayId: string } | undefined,
  l: Lookup,
  note: string | null = null,
): ReportReply {
  if (item.status === 'resolved') {
    const at = item.resolvedAt ?? '';
    const by = item.resolvedBy ? l.operator(item.resolvedBy) : l.operator('');
    return item.resolution === 'closed'
      ? { state: 'closed', at, by, note }
      : { state: 'sent', at, by };
  }
  if (waiting) return { state: 'drafted', draftId: waiting.id, displayId: waiting.displayId };
  return item.drafting ? { state: 'drafting' } : { state: 'none', why: item.noDraft ?? 'off' };
}

/** Who sent a report: a member or a profile by name where the page may name them. */
const fromOf = (r: Pick<Report, 'userId' | 'profileId'>, l: Lookup) =>
  r.profileId
    ? (l.profile(r.profileId) ?? l.someone('profile'))
    : (l.member(r.userId) ?? l.someone('member'));

export function reportRow(
  row: ReportRowAnswer,
  waiting: { id: string; displayId: string } | undefined,
  l: Lookup,
): ReportRow {
  return {
    id: row.itemId,
    displayId: row.displayId,
    category: l.word('categories', row.category),
    from: fromOf(row, l),
    locale: row.locale,
    receivedAt: row.createdAt,
    status: row.status,
    reply: replyOf(row, waiting, l),
  };
}

/** A report's page, from its inbox item (an audited read) and the report on it. */
export function reportDetail(
  item: InboxItem & { report: Report },
  waiting: { id: string; displayId: string } | undefined,
  l: Lookup,
  aboutText: string | null,
): ReportDetail {
  const { report } = item;
  return {
    id: item.id,
    displayId: item.displayId,
    category: l.word('categories', report.category),
    from: fromOf(report, l),
    locale: report.locale,
    receivedAt: report.createdAt,
    status: item.status,
    reply: replyOf(
      { ...item, drafting: item.detail.drafting === true, noDraft: noDraftOf(item.detail.noDraft) },
      waiting,
      l,
      item.note ?? null,
    ),
    text: report.text,
    about: aboutText,
    byProfile: report.profileId != null,
  };
}

/** Who asked for a draft, by name: an agent's purpose, an API key's name, an MCP client's person. */
export function callerOf(
  caller: CallerAnswer,
  l: Lookup,
  keys: Readonly<Record<string, string>>,
  words: { keyGone: string; mcpClient: string },
): DraftCaller {
  if (caller.via === 'mcp')
    return { via: 'mcp', name: words.mcpClient, for: l.operator(caller.id) };
  if (caller.via === 'api-key') {
    const name = caller.credentialId ? keys[caller.credentialId] : undefined;
    return { via: 'api-key', name: name ?? words.keyGone };
  }
  return { via: 'agent', name: caller.kind === 'agent' ? caller.id : l.operator(caller.id) };
}

export function draftRow(row: DraftRowAnswer, caller: DraftCaller, l: Lookup): DraftRow {
  return {
    id: row.id,
    displayId: row.displayId,
    action: row.title,
    dial: row.dial,
    caller,
    askedAt: row.createdAt,
    resolution: (row.resolution as DraftRow['resolution']) ?? null,
    resolvedBy: row.resolvedBy ? l.operator(row.resolvedBy) : null,
    resolvedAt: row.resolvedAt,
  };
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);
const text = (v: unknown) => (typeof v === 'string' ? v : JSON.stringify(v));

/**
 * A draft's input as fields: its path and query values (record IDs left out: the effect lines
 * name what it changes), then its body's, a text value editable. A finished draft that was edited
 * shows the body that ran.
 */
export function draftFields(draft: DraftAnswer, l: Lookup): DraftField[] {
  const fixed = (where: string, values: unknown): DraftField[] =>
    Object.entries(isObject(values) ? values : {})
      .filter(([, v]) => !(typeof v === 'string' && UUID.test(v)))
      .map(([k, v]) => ({ key: `${where}.${k}`, label: l.word('fields', k), value: text(v) }));
  const body = draft.edited ?? draft.input.body;
  const bodyFields: DraftField[] = isObject(body)
    ? Object.entries(body).map(([k, v]) => ({
        key: `body.${k}`,
        label: l.word('fields', k),
        value: text(v),
        ...(typeof v === 'string'
          ? { editable: true, long: v.length > 80 || v.includes('\n') }
          : {}),
      }))
    : body === undefined
      ? []
      : [{ key: 'body', label: l.word('fields', 'body'), value: text(body) }];
  return [
    ...fixed('params', draft.input.params),
    ...fixed('query', draft.input.query),
    ...bodyFields,
  ];
}

/** The body to send when the person edited a text field, else undefined (run as drafted). */
export function editedBody(
  draft: DraftAnswer,
  values: Readonly<Record<string, string>>,
): Record<string, unknown> | undefined {
  const body = draft.input.body;
  if (!isObject(body)) return undefined;
  const changed = Object.entries(body).filter(
    ([k, v]) =>
      typeof v === 'string' && values[`body.${k}`] !== undefined && values[`body.${k}`] !== v,
  );
  if (!changed.length) return undefined;
  return { ...body, ...Object.fromEntries(changed.map(([k]) => [k, values[`body.${k}`]])) };
}

export function draftDetail(draft: DraftAnswer, caller: DraftCaller, l: Lookup): DraftDetail {
  return {
    ...draftRow(draft, caller, l),
    rule: draft.rule,
    fields: draftFields(draft, l),
    effects: draft.effects,
    undo: draft.undo,
    audited: draft.audited,
  };
}

/** The purpose a daily-cap alert is about (`daily_cap:<purpose>`), or null for another alert. */
export const capPurpose = (ref: string) =>
  ref.startsWith('daily_cap:') ? ref.slice('daily_cap:'.length) : null;

/**
 * One alert. A daily-cap alert says its purpose and day in the reader's language (`words`); another
 * kind shows its subject. It closed by itself when `resolvedBy` is `system`.
 */
export function alertRow(
  row: InboxRow,
  l: Lookup,
  words: (purpose: string, raisedAt: string) => { title: string; detail: string },
): AlertRow {
  const purpose = capPurpose(row.ref);
  const said = purpose ? words(purpose, row.createdAt) : { title: row.subject, detail: '' };
  const closed = row.status === 'resolved';
  return {
    id: row.id,
    displayId: row.displayId,
    ...said,
    raisedAt: row.createdAt,
    closedAt: closed ? row.resolvedAt : null,
    closedBy:
      closed && row.resolvedBy && row.resolvedBy !== 'system' ? l.operator(row.resolvedBy) : null,
  };
}
