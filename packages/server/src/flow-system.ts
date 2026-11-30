import { zId } from '@buffcore/contracts';
import type { ActionInput } from './action-input.ts';
import { AppError, forbidden } from './errors.ts';
import { boundAccountOf } from './extension-handler.ts';
import { type FlowStopReason, flowScope } from './flow-context.ts';
import { type FlowRun, runFlowStep } from './flow-run.ts';
import { beginFlowJob } from './job-context.ts';
import type { Actor, Ctx } from './module.ts';
import { isSystemContext } from './system-context.ts';

/** Dispatch a step from a product-owned run and its stored action declarations. */
export async function runAsFlowSystem<T = unknown>(
  ctx: Ctx,
  run: FlowRun,
  key: string,
  input?: ActionInput,
): Promise<T | { stopped: FlowStopReason }> {
  if (
    !isSystemContext(ctx) ||
    ctx.flow ||
    flowScope(ctx) ||
    (ctx.job && ctx.extension && !beginFlowJob(ctx))
  ) {
    throw forbidden();
  }
  const { accountId } = run;
  if (!zId.safeParse(accountId).success) throw new AppError('bad_request');
  const bound = boundAccountOf(ctx) ?? ctx.accountId ?? ctx.pathAccountId;
  if (bound !== undefined && bound !== accountId) throw forbidden();
  const actor: Actor = { kind: 'system', id: ctx.app.name, accountId };
  return runFlowStep<T>(ctx, run, actor, key, input);
}
