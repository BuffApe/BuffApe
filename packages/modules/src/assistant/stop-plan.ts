import type { AssistantPlanStep } from '@buffcore/contracts/automation';
import type { Ctx } from '@buffcore/server';
import { closeItem } from '../inbox/index.ts';
import { approvalItem } from '../rules/index.ts';
import { type AskRow, planConflict } from './plan-record.ts';

/** Withdraw a held call before it starts; a decision already running finishes on its own. */
export async function withdrawWaiting(ctx: Ctx, step: AssistantPlanStep): Promise<boolean> {
  if (!step.waiting) return true;
  if (await closeItem(ctx, step.waiting.itemId, { resolution: 'rejected' })) {
    step.state = 'not-run';
    return true;
  }
  const item = await approvalItem(ctx, step.waiting.itemId);
  if (item.resolution === 'approved' || item.resolution === 'edited') {
    if (!step.decided) return false;
    step.state = 'done';
  } else step.state = 'not-run';
  return true;
}

export async function stop(ctx: Ctx, row: AskRow) {
  const plan = row.askPlan;
  if (!plan?.approval || !['running', 'waiting'].includes(plan.stage))
    throw planConflict('not_ready');
  plan.stoppedBy ??= { id: row.operatorId, at: new Date().toISOString() };
  if (plan.steps.some((s) => s.state === 'running')) return;
  const waiting = plan.steps.find((s) => s.state === 'waiting');
  if (!waiting || (await withdrawWaiting(ctx, waiting))) plan.stage = 'stopped';
}
