import type { ApprovalEvidenceSceneProps } from '../../admin/src/prototype/ApprovalEvidenceScene.tsx';
// Made-up actions, rules, held calls, failed jobs and audit rows for the E5 scenes: Riverbend
// Bakery's console, where Marco is the Owner, Priya does support and Sam edits content. Every
// name, amount and ID here is invented.
import type * as admin from '../../admin/src/prototype/views.ts';

const id = (n: number) => `01928c6e-9500-7000-8000-${String(n).padStart(12, '0')}`;

export const roles: admin.RuleRole[] = [
  { key: 'owner', title: 'Owner' },
  { key: 'support', title: 'Support' },
  { key: 'editor', title: 'Editor' },
];

const refundFields: admin.RuleField[] = [
  { key: 'body.amount', label: 'Amount (USD)', type: 'number' },
  { key: 'body.reason', label: 'Reason', type: 'text' },
];

/** Above 100, Support or an Owner approves; otherwise machines and agents run it at once. */
const refundRules: admin.ActionRule[] = [
  { when: [['body.amount', '>', 100]], do: 'approve', approvers: ['support'] },
  { who: ['machines', 'agents'], do: 'run' },
];
const replyRule: admin.ActionRule = { who: ['agents'], do: 'approve', edit: true };
const publishRule: admin.ActionRule = { do: 'approve', approvers: ['editor'] };

const refund: admin.RuleAction = {
  key: 'billing.refund',
  title: 'Refund a payment',
  group: 'Billing',
  risk: 'high',
  alwaysHuman: false,
  rules: refundRules,
  defaults: [{ who: ['machines', 'agents'], do: 'approve', edit: true }],
  changed: { by: 'Marco Bellini', at: '2026-10-19T16:05:00.000Z' },
  fields: refundFields,
};

const setRights: admin.RuleAction = {
  key: 'identity.set_rights',
  title: 'Change a person’s rights',
  group: 'People',
  risk: 'high',
  alwaysHuman: true,
  rules: [{ who: ['machines', 'agents'], do: 'refuse' }],
  defaults: [{ who: ['machines', 'agents'], do: 'refuse' }],
  changed: null,
  fields: [{ key: 'params.userId', label: 'Person', type: 'text' }],
};

export const rules: admin.RulesData = {
  roles,
  actions: [
    refund,
    {
      key: 'inbox.reply_to_report',
      title: 'Reply to a report',
      group: 'Support',
      risk: 'high',
      alwaysHuman: false,
      rules: [replyRule],
      defaults: [replyRule],
      changed: null,
      fields: [{ key: 'body.text', label: 'Reply', type: 'text' }],
    },
    {
      key: 'content.publish_set',
      title: 'Publish a set',
      group: 'Content',
      risk: 'high',
      alwaysHuman: true,
      rules: [publishRule],
      defaults: [publishRule],
      changed: null,
      fields: [{ key: 'body.note', label: 'Note', type: 'text' }],
    },
    setRights,
    {
      key: 'notes.archive',
      title: 'Archive a note',
      group: 'Notes',
      risk: 'low',
      alwaysHuman: false,
      rules: [],
      defaults: [],
      changed: null,
      fields: [],
    },
  ],
};

/** The refund's first rule open, its amount being raised to 150. */
export const editingRefund = {
  action: 'billing.refund',
  open: 0,
  draft: [
    { when: [['body.amount', '>', 150]], do: 'approve', approvers: ['support'] },
    refundRules[1],
  ] as admin.ActionRule[],
};

/** A rule for machines and agents on an always-human action: "run" is never offered. */
export const editingRights = {
  action: 'identity.set_rights',
  open: 0,
  draft: [{ who: ['machines', 'agents'], do: 'approve' }] as admin.ActionRule[],
};

const asked = (rest: Omit<admin.ApprovalRow, 'decided'>): admin.ApprovalRow => ({
  ...rest,
  decided: null,
});

const refundCall = asked({
  id: id(1),
  displayId: 'A-1042',
  action: 'Refund a payment',
  actionKey: 'billing.refund',
  caller: { name: 'Desk assistant', door: 'mcp', for: 'Dee Okafor' },
  askedAt: '2026-10-22T08:41:00.000Z',
  rule: refundRules[0] as admin.ActionRule,
  ruleFields: refundFields,
  fields: [
    { key: 'amount', label: 'Amount (USD)', value: '$140.00' },
    { key: 'payment', label: 'Payment', value: 'Order R-2291, 3 October' },
    { key: 'reason', label: 'Reason', value: 'The wedding cake arrived damaged.' },
  ],
  effects: [
    'Refunds $140.00 to the card that paid order R-2291.',
    'Emails the customer a receipt for the refund.',
  ],
});

const replyCall = asked({
  id: id(2),
  displayId: 'A-1043',
  action: 'Reply to a report',
  actionKey: 'inbox.reply_to_report',
  caller: { name: 'Support replies', door: 'agent' },
  askedAt: '2026-10-22T09:05:00.000Z',
  rule: replyRule,
  ruleFields: [{ key: 'body.text', label: 'Reply', type: 'text' }],
  fields: [
    { key: 'report', label: 'Report', value: 'R-318: “The order page froze at checkout.”' },
    {
      key: 'text',
      label: 'Reply',
      long: true,
      value:
        'Thank you for telling us. We fixed the checkout page this morning; your order went through, and nothing was charged twice.',
    },
  ],
  effects: ['Emails the reply to the person who reported it.', 'Closes the report as replied.'],
});

const publishCall = asked({
  id: id(3),
  displayId: 'A-1044',
  action: 'Publish a set',
  actionKey: 'content.publish_set',
  caller: { name: 'Sam Rivera', door: 'console' },
  askedAt: '2026-10-22T10:30:00.000Z',
  rule: publishRule,
  ruleFields: [],
  fields: [
    { key: 'set', label: 'Set', value: 'Autumn menu, 12 items' },
    { key: 'note', label: 'Note', value: 'Pumpkin loaf and the new prices.' },
  ],
  effects: ['Shows the 12 items to every customer in the app.'],
});

const keyRefund = asked({
  ...refundCall,
  id: id(4),
  displayId: 'A-1045',
  caller: { name: 'Bookkeeping sync', door: 'api-key' },
  askedAt: '2026-10-22T11:12:00.000Z',
  fields: [
    { key: 'amount', label: 'Amount (USD)', value: '$320.00' },
    { key: 'payment', label: 'Payment', value: 'Order R-2307, 9 October' },
    { key: 'reason', label: 'Reason', value: 'Catering order cancelled two days ahead.' },
  ],
  effects: [
    'Refunds $320.00 to the card that paid order R-2307.',
    'Emails the customer a receipt for the refund.',
  ],
});

export const waiting: admin.ApprovalsData = {
  tab: 'waiting',
  roles,
  rows: [refundCall, replyCall, publishCall, keyRefund],
};

const approvedRefund: admin.ApprovalRow = {
  ...keyRefund,
  id: id(5),
  displayId: 'A-1038',
  askedAt: '2026-10-21T14:02:00.000Z',
  decided: { resolution: 'approved', by: 'Marco Bellini', at: '2026-10-21T14:20:00.000Z' },
};

export const decided: admin.ApprovalsData = {
  tab: 'decided',
  roles,
  rows: [
    approvedRefund,
    {
      ...replyCall,
      id: id(6),
      displayId: 'A-1036',
      askedAt: '2026-10-21T09:40:00.000Z',
      decided: { resolution: 'edited', by: 'Priya Shah', at: '2026-10-21T10:02:00.000Z' },
    },
    {
      ...publishCall,
      id: id(7),
      displayId: 'A-1031',
      askedAt: '2026-10-20T15:10:00.000Z',
      decided: { resolution: 'declined', by: 'Marco Bellini', at: '2026-10-20T17:45:00.000Z' },
    },
  ],
};

export const approvedId = approvedRefund.id;
export const refundId = refundCall.id;
export const replyId = replyCall.id;

/** The reply's text, as Priya is editing it. */
export const editedReply = {
  text: 'Thank you for telling us, and sorry for the scare. We fixed the checkout page this morning; your order went through, and nothing was charged twice.',
};

const row: admin.ApprovalRow = {
  id: 'action-review',
  displayId: 'A-014',
  action: 'Update a setting',
  actionKey: 'settings.update',
  caller: { name: 'Alex Rivera', door: 'console' },
  askedAt: '2026-11-06T14:20:00.000Z',
  rule: { do: 'approve' },
  ruleFields: [],
  fields: [{ key: 'value', label: 'New value', value: 'Weekly' }],
  effects: ['Changes the setting from Daily to Weekly.'],
  decided: null,
};
const evidenceRoles = [{ key: 'owner', title: 'Owner' }];
const evidenceFacts = [
  { id: 'setting', fact: 'Setting', value: 'Summary schedule' },
  { id: 'current', fact: 'Current value', value: 'Daily' },
  { id: 'proposed', fact: 'Proposed value', value: 'Weekly' },
];
const evidenceWaiting: ApprovalEvidenceSceneProps = {
  tab: 'waiting',
  rows: [row],
  roles: evidenceRoles,
  open: row.id,
  decisionNote: '',
};
const evidenceDecided = (
  resolution: 'approved' | 'declined',
  decisionNote: string,
): ApprovalEvidenceSceneProps => ({
  tab: 'decided',
  roles: evidenceRoles,
  open: row.id,
  rows: [
    {
      ...row,
      decided: { resolution, by: 'Sam Chen', at: '2026-11-06T14:25:00.000Z', decisionNote },
    },
  ],
});
export const evidenceExamples: readonly [string, string, ApprovalEvidenceSceneProps][] = [
  ['evidence', 'Approvals · synthetic evidence', { ...evidenceWaiting, evidenceFacts }],
  ['no-evidence', 'Approvals · no evidence panel', evidenceWaiting],
  [
    'reason',
    'Approvals · typing a reason before approving',
    {
      ...evidenceWaiting,
      evidenceFacts,
      decisionNote: 'The weekly schedule gives us time to review',
    },
  ],
  [
    'rejected',
    'Approvals · rejected with a reason',
    evidenceDecided('declined', 'Keep the daily schedule until the review is complete.'),
  ],
  [
    'approved',
    'Approvals · approved with a reason',
    evidenceDecided('approved', 'The weekly schedule matches the agreed review window.'),
  ],
];
