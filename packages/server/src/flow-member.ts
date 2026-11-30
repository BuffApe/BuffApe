import type { ActionInput } from './action-input.ts';
import { forbidden } from './errors.ts';
import type { FlowStopReason } from './flow-context.ts';
import { type FlowRun, runFlowStep } from './flow-run.ts';
import { beginFlowJob } from './job-context.ts';
import type { Ctx } from './module.ts';
import { currentFlowContext } from './system-context.ts';

export interface FlowMemberRun extends FlowRun {
  memberId: string;
}

/** Use the owning extension's worker context and an activation read from its own records. */
export async function runAsFlowMember<T = unknown>(
  ctx: Ctx,
  run: FlowMemberRun,
  key: string,
  input?: ActionInput,
): Promise<T | { stopped: FlowStopReason }> {
  if (ctx.flow || currentFlowContext() || !beginFlowJob(ctx)) throw forbidden();
  const actor = {
    kind: 'member' as const,
    id: run.memberId,
    accountIds: Object.freeze([run.accountId]),
  };
  return runFlowStep<T>(ctx, run, actor, key, input);
}
