// Test data for Safety, Support, AI drafts and Alerts: route answers checked against the routes'
// own response schemas, so a fixture can't drift from what the server sends.
import type { RouteDef, RouteOutput } from '@buffcore/contracts';
import type { Draft } from '@buffcore/contracts/automation';
import { getInboxItem, type InboxItem } from '@buffcore/contracts/inbox';
import type { z } from 'zod';
import { MAX, ME } from './inbox.tsx';
import { account, profile } from './people.tsx';

const uuid = (n: number) => `01928c6e-0000-7000-8000-${String(n).padStart(12, '0')}`;
export const AT = '2026-10-12T09:42:00.000Z';
export const MIA = account.members[0]?.userId as string;
export const REPORT_ID = uuid(900);
export const KEY_ID = uuid(800);

/** `{ body }` for a handler, checked against the route's response schema. */
export const answer = <R extends RouteDef>(route: R, body: RouteOutput<R>) => ({
  body: (route.response as z.ZodType).parse(body),
});
export const key = (route: RouteDef, params: Record<string, string> = {}) =>
  `${route.method} ${Object.entries(params).reduce<string>((p, [k, v]) => p.replace(`:${k}`, v), route.path)}`;
export const paged = <R extends RouteDef>(route: R, items: unknown[]) =>
  answer(route, { items, nextCursor: null } as RouteOutput<R>);

const base = {
  priority: 'normal' as const,
  status: 'open' as const,
  assigneeId: null,
  accountId: account.id,
  profileId: profile.id,
  createdAt: AT,
  resolvedAt: null,
  resolvedBy: null,
  resolution: null,
};

export const highFlag: InboxItem = {
  ...base,
  id: uuid(501),
  displayId: 'IN-FLG001',
  kind: 'flag',
  subject: 'A note matched the test phrase',
  severity: 'high',
  ref: 'note:1',
  detail: { type: 'test_phrase' },
};

export const lowFlag: InboxItem = {
  ...highFlag,
  id: uuid(502),
  displayId: 'IN-FLG002',
  subject: 'A suggestion was blocked',
  severity: 'low',
  profileId: null,
  accountId: null,
};

export const decidedFlag: InboxItem = {
  ...highFlag,
  id: uuid(503),
  displayId: 'IN-FLG000',
  status: 'resolved',
  resolvedAt: AT,
  resolvedBy: ME,
  resolution: 'not_a_concern',
  note: 'Looked at it; nothing to do.',
};

export const flagItem = (item: InboxItem, more: object = {}) =>
  answer(getInboxItem, { ...item, audited: true, ...more });

/** A report in Support, from the account's holder, as its item and as its list row. */
export const reportItem: InboxItem = {
  ...base,
  id: uuid(601),
  displayId: 'IN-SUP001',
  kind: 'report',
  subject: 'Report: problem',
  profileId: null,
  ref: `report:${REPORT_ID}`,
  detail: { category: 'problem' },
};

export const report = {
  id: REPORT_ID,
  category: 'problem',
  text: 'The title disappears when I go back.',
  ref: 'session:abc',
  locale: 'es',
  userId: MIA,
  profileId: null,
  accountId: account.id,
  createdAt: AT,
};

export const reportRow = {
  ...report,
  itemId: reportItem.id,
  displayId: reportItem.displayId,
  status: 'open' as const,
  resolution: null,
  resolvedAt: null,
  resolvedBy: null,
  drafting: false,
  noDraft: null,
};

/** A reply drafted for the report, waiting in AI drafts. */
export const replyItem: InboxItem = {
  ...base,
  id: uuid(701),
  displayId: 'IN-DRF001',
  kind: 'ai_draft',
  subject: 'Reply to a report',
  profileId: null,
  ref: `item:${reportItem.id}`,
  detail: {},
};

export const drafts = {
  reply: {
    id: replyItem.id,
    displayId: replyItem.displayId,
    action: 'inbox.reply_to_report',
    title: 'Reply to a report',
    dial: 'draft',
    heldBy: { who: ['machines', 'agents'], do: 'approve', edit: true },
    caller: { kind: 'client', id: ME, via: 'api-key', credentialId: KEY_ID },
    createdAt: AT,
    status: 'open',
    resolution: null,
    resolvedBy: null,
    resolvedAt: null,
    rule: { playbook: 'support', text: 'Answer in the reporter’s language.' },
    input: {
      params: { itemId: reportItem.id },
      query: {},
      body: { text: 'Hola, gracias por avisarnos.', urgent: false },
    },
    effects: ['Emails the reply in Spanish.', 'Closes the report.'],
    undo: null,
    audited: true,
  } satisfies Draft,
  pause: {
    id: uuid(702),
    displayId: 'IN-DRF002',
    action: 'profiles.pause',
    title: 'Pause a profile',
    dial: 'ask_first',
    heldBy: { who: ['machines', 'agents'], do: 'approve' },
    caller: { kind: 'operator', id: MAX, via: 'mcp', credentialId: uuid(801) },
    createdAt: AT,
    status: 'open',
    resolution: null,
    resolvedBy: null,
    resolvedAt: null,
    rule: null,
    input: { params: { profileId: profile.id }, query: {}, body: { reason: 'Asked by email.' } },
    effects: ['The profile is paused.'],
    undo: 'Resume the profile in People.',
    audited: false,
  } satisfies Draft,
};

export const draftRow = ({
  rule: _r,
  input: _i,
  effects: _e,
  undo: _u,
  audited: _a,
  ...row
}: Draft) => row;
