// The admin screens F2 left behind (E5) as scenes and a flow, with the made-up data in
// `data/approvals.ts`: Approvals, the rules editor, the failed jobs (dead letters) and the audit
// log's requester, as approved and as built. Added to the
// prototype in `scenes.ts`.
import type { Flow, SceneInput } from '@buffcore/config';
import type * as admin from '../admin/src/prototype/views.ts';
import {
  approvedId,
  decided,
  editedReply,
  editingRefund,
  editingRights,
  evidenceExamples,
  refundId,
  replyId,
  rules,
  waiting,
} from './data/approvals.ts';
import { auditRows, deadJobs, droppingId } from './data/dead-jobs.ts';

type Scene = SceneInput<{ admin: typeof admin }>;

const approvals = (key: string, title: string, props: admin.ApprovalsSceneProps): Scene => ({
  key,
  title,
  surface: 'admin',
  view: 'ApprovalsScene',
  props,
});
const rulesScene = (key: string, title: string, props: admin.RulesSceneProps): Scene => ({
  key,
  title,
  surface: 'admin',
  view: 'RulesScene',
  props,
});
const jobs = (key: string, title: string, props: admin.DeadJobsSceneProps): Scene => ({
  key,
  title,
  surface: 'admin',
  view: 'DeadJobsScene',
  props,
});

export const approvalsScenes: Scene[] = [
  approvals('e5-approvals', 'Approvals · calls waiting for a person, from every door', waiting),
  approvals('e5-approval-open', 'Approvals · a refund an AI assistant asked for, opened', {
    ...waiting,
    open: refundId,
  }),
  approvals('e5-approval-edit', 'Approvals · an agent’s reply, edited before approving', {
    ...waiting,
    open: replyId,
    editing: editedReply,
  }),
  approvals('e5-approval-asking', 'Approvals · approving asks first: it runs as who asked', {
    ...waiting,
    open: refundId,
    asking: true,
  }),
  approvals('e5-approvals-decided', 'Approvals › Decided · approved, edited, declined', decided),
  approvals('e5-approval-approved', 'Approvals › Decided · ran as who asked, approved by Marco', {
    ...decided,
    open: approvedId,
  }),
  approvals('e5-approvals-empty', 'Approvals · nothing waits', { ...waiting, rows: [] }),
  rulesScene('e5-rules', 'Rules · each action: package defaults or the Owner’s own', rules),
  rulesScene('e5-rule-open', 'Rules · a refund’s rules, one open: who, when, do, approvers', {
    ...rules,
    editing: editingRefund,
  }),
  rulesScene('e5-rule-always-human', 'Rules · an always-human action never offers “run”', {
    ...rules,
    editing: editingRights,
  }),
  rulesScene('e5-rule-asking', 'Rules · saving asks first, saying the rules in order', {
    ...rules,
    editing: editingRefund,
    asking: true,
  }),
  jobs('e5-jobs', 'Failed jobs · failed after their retries, kept 30 days', { jobs: deadJobs }),
  jobs('e5-jobs-asking', 'Failed jobs · dropping one asks first', {
    jobs: deadJobs,
    asking: { action: 'drop', id: droppingId },
  }),
  jobs('e5-jobs-empty', 'Failed jobs · none failed', { jobs: [] }),
  {
    key: 'e5-audit-requester',
    title: 'Audit log · an approved call names who asked and who approved',
    surface: 'admin',
    view: 'AuditLogScene',
    props: { rows: auditRows },
  },
];

export const approvalsFlows: Flow[] = [
  {
    key: 'e5-approve-a-refund',
    title: 'A held refund, approved, and the rule behind it',
    steps: [
      { scene: 'e5-approvals', caption: 'Calls a rule held wait here, from every door.' },
      { scene: 'e5-approval-open', caption: 'Dee’s assistant asked for a refund above $100.' },
      { scene: 'e5-approval-asking', caption: 'Approving asks first; it runs as who asked.' },
      { scene: 'e5-approval-approved', caption: 'Decided: ran as who asked, approved by Marco.' },
      { scene: 'e5-audit-requester', caption: 'The audit log names both.' },
      { scene: 'e5-rules', caption: 'The rule that held it is the Owner’s own.' },
      { scene: 'e5-rule-open', caption: 'Marco raises the amount to 150.' },
    ],
  },
];

export const approvalEvidenceScenes = evidenceExamples.flatMap(([key, title, props]) =>
  [undefined, 'phone'].map((frame) => ({
    key: `e14-${key}${frame ? '-phone' : ''}`,
    title: `${title}${frame ? ' · at 390 px' : ''}`,
    surface: 'admin' as const,
    group: 'Approvals',
    view: 'ApprovalEvidenceScene' as const,
    props,
    ...(frame ? { frame: 'phone' as const } : {}),
  })),
) satisfies Scene[];
