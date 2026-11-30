import { createHash } from 'node:crypto';
import { approvalSchema } from '@buffcore/contracts/approvals';
import type { AssistantPlanStep } from '@buffcore/contracts/automation';
import { uuidv7 } from '@buffcore/db';
import { type Ctx, enqueue, notFound } from '@buffcore/server';
import { AI_SQL } from '../ai/index.ts';
import { approvalItem } from '../rules/index.ts';
import { asker } from './asker.ts';
import { checkPlan } from './plan.ts';
import { checkEditedInput, checkTime } from './plan-limits.ts';
import {
  type AskRow,
  approvalMatches,
  editable,
  fingerprint,
  planArtifact,
  planConflict,
  RUN_PLAN,
} from './plan-record.ts';
import { ASSISTANT } from './purpose.ts';
import { stepFacts } from './step-facts.ts';

export async function make(ctx: Ctx, row: AskRow) {
  if (row.askPlan) return editable(row);
  const draft = row.askAnswer && !('failure' in row.askAnswer) ? row.askAnswer.plan : null;
  if (row.state !== 'answered' || !draft) throw planConflict('not_ready');
  const checked = checkPlan(ctx, draft);
  if (!checked) throw planConflict('not_ready');
  const [cost] = row.callId
    ? await ctx.em.execute<{ total: string | null }[]>(
        `select sum(cost_micro_usd) as total from ${AI_SQL.calls} as calls where purpose = ? and refs->>'ask' = ?`,
        [ASSISTANT, row.id],
      )
    : [];
  row.askPlan = {
    title: checked.title,
    stage: 'planned',
    steps: checked.steps.map((s) => stepFacts(ctx, s)),
    approval: null,
    approvalId: null,
    aiMicro: cost?.total === null || cost?.total === undefined ? null : Number(cost.total),
  };
  return row.askPlan;
}

export function edit(
  ctx: Ctx,
  row: AskRow,
  stepId: string,
  change: Pick<AssistantPlanStep, 'input' | 'when'>,
) {
  const plan = editable(row);
  const i = plan.steps.findIndex((s) => s.id === stepId);
  const step = plan.steps[i];
  if (!step) throw notFound();
  checkTime(row, change.when);
  checkEditedInput(step, change.input);
  const checked = checkPlan(ctx, { title: plan.title, steps: [{ ...step, ...change }] })?.steps[0];
  if (!checked) throw planConflict('not_ready');
  plan.steps[i] = stepFacts(ctx, checked, step.id);
}

export function remove(row: AskRow, stepId: string) {
  const plan = editable(row);
  if (!plan.steps.some((s) => s.id === stepId)) throw notFound();
  plan.steps = plan.steps.filter((s) => s.id !== stepId);
}

export async function approve(ctx: Ctx, row: AskRow) {
  const plan = editable(row);
  for (const step of plan.steps) checkTime(row, step.when);
  const actor = await asker(ctx, row);
  if (!actor) throw planConflict('refused');
  const checked = checkPlan({ ...ctx, actor }, plan);
  if (!checked?.steps.length || checked.steps.some((s) => s.reason)) throw planConflict('refused');
  // Do not replace the input with parsed/transformed data: sign exactly what was displayed.
  plan.approval = approvalSchema.parse({
    kind: 'plan',
    signatures: [
      {
        by: row.operatorId,
        at: new Date().toISOString(),
        fingerprint: fingerprint(plan),
        // A product plan has no Git commit: SHA1 of its immutable artifact occupies BR27's slot.
        commit: createHash('sha1').update(planArtifact(plan)).digest('hex'),
      },
    ],
  });
  plan.approvalId = uuidv7();
  plan.steps = plan.steps.map((s) => ({ ...s, state: 'not-run' }));
  plan.stage = 'running';
  await enqueue({ ...ctx, actor }, RUN_PLAN, { askId: row.id }, { key: `${row.id}:approved` });
}

export async function continueRun(ctx: Ctx, row: AskRow) {
  const plan = row.askPlan;
  if (plan?.stage !== 'waiting' || plan.stoppedBy || !approvalMatches(row))
    throw planConflict('not_ready');
  const step = plan.steps.find((s) => s.state === 'waiting');
  if (!step?.waiting) throw planConflict('not_ready');
  // Rules' resolution is the decision signal. Its successful action audit is the completion
  // signal: rules closes the item BEFORE running it, and reopens it if execution fails.
  const item = await approvalItem(ctx, step.waiting.itemId);
  if (item.status === 'open') throw planConflict('not_decided');
  if (item.resolution !== 'approved' && item.resolution !== 'edited') {
    step.state = 'failed';
    step.failure = 'decision_rejected';
    plan.stage = 'stopped';
    return;
  }
  if (!step.decided) throw planConflict('not_decided');
  step.state = 'done';
  plan.stage = 'running';
  await enqueue(ctx, RUN_PLAN, { askId: row.id }, { key: `${row.id}:${step.id}:continue` });
}
