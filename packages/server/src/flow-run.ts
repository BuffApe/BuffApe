import { zId } from '@buffcore/contracts';
import { z } from 'zod';
import type { ActionInput } from './action-input.ts';
import { runAction } from './doors.ts';
import { AppError } from './errors.ts';
import {
  auditFlowCall,
  type FlowScope,
  type FlowStopReason,
  isFlowStop,
  withFlow,
} from './flow-context.ts';
import type { Actor, Ctx } from './module.ts';
import { inFlow } from './system-context.ts';

const flowId = z.union([zId, z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_-]{0,31}$/)]);

export interface FlowRun {
  accountId: string;
  flow: { id: string; name: string; runId: string; activationId: string };
  allowed: readonly string[];
  /** A stable ID for this step, including across retries. */
  stepId: string;
}

export async function runFlowStep<T>(
  ctx: Ctx,
  run: FlowRun,
  actor: Actor,
  key: string,
  input?: ActionInput,
): Promise<T | { stopped: FlowStopReason }> {
  const { accountId, flow, stepId } = run;
  if (
    ![flow?.id, flow?.runId, flow?.activationId, stepId].every((id) => flowId.safeParse(id).success)
  ) {
    throw new AppError('bad_request');
  }
  const scope: FlowScope = {
    accountId,
    actor: Object.freeze(actor),
    reference: Object.freeze({
      flowId: flow.id,
      runId: flow.runId,
      activationId: flow.activationId,
      name: flow.name,
    }),
    allowed: new Set(run.allowed),
    active: true,
  };
  if (ctx.em.isInTransaction()) return dispatchStep<T>(ctx, scope, key, stepId, input);
  return ctx.em.transactional((em) => dispatchStep<T>({ ...ctx, em }, scope, key, stepId, input));
}

async function dispatchStep<T>(
  ctx: Ctx,
  scope: FlowScope,
  key: string,
  stepId: string,
  input?: ActionInput,
): Promise<T | { stopped: FlowStopReason }> {
  const bound = withFlow(ctx, scope);
  return inFlow(bound, async () => {
    try {
      // A stop in a nested dispatch rolls back the whole step, including queued work.
      return (await ctx.em.transactional((em) => {
        const step = { ...bound, em };
        return inFlow(step, async () => {
          try {
            const result = await runAction(step, key, input);
            if (scope.stop) throw scope.stop;
            return result;
          } finally {
            scope.active = false;
          }
        });
      })) as T;
    } catch (error) {
      scope.active = false;
      if (!isFlowStop(error)) {
        await auditFlowCall(bound, scope.failedAction ?? key, 'error').catch(() => undefined);
        throw error;
      }
      await auditFlowCall(bound, error.action, 'denied', {
        ...error.object,
        flowStop: { reason: error.reason, stepId },
      });
      return { stopped: error.reason };
    }
  });
}
