import type { AssistantPlanStep } from '@buffcore/contracts/automation';
import { type Ctx, findRoute, isWaiting, runAction } from '@buffcore/server';
import { toolInput } from '../automation/index.ts';
import { requestApproval, ruleFor } from '../rules/index.ts';
import type { AskRow } from './plan-record.ts';
import { settle } from './run-state.ts';

async function call(ctx: Ctx, step: AssistantPlanStep) {
  const found = findRoute(ctx.app, step.actionKey);
  if (!found) throw new Error('Action unavailable');
  const parsed = toolInput(found.route).parse(step.input);
  const input = { params: parsed.params ?? {}, query: parsed.query ?? {}, body: parsed.body };
  const mark = found.route.action;
  if (mark?.alwaysHuman) {
    const decision = await ruleFor(ctx, { action: found.key, mark, input }, 'people');
    if (decision.do !== 'refuse')
      return {
        waiting: await requestApproval(ctx, {
          action: found.key,
          input,
          ...(decision.do === 'approve'
            ? { approvers: decision.approvers, edit: decision.edit }
            : {}),
        }),
      };
  }
  return runAction(ctx, found.key, step.input);
}

/** One stable step key also follows the action to providers using ctx.job for idempotency. */
export async function runStep(ctx: Ctx, row: AskRow, step: AssistantPlanStep) {
  const plan = row.askPlan;
  if (!plan?.approvalId) return;
  try {
    const result = await ctx.em.transactional(async (em) => {
      const result = await call(
        {
          ...ctx,
          em,
          job: { name: 'assistant.run_plan', key: `${plan.approvalId}:${step.id}` },
          // Audit provenance without bypassing the action's own rules.
          approval: {
            itemId: plan.approvalId ?? '',
            action: 'assistant.approved_plan',
            approvedBy: row.operatorId,
          },
        },
        step,
      );
      if (isWaiting(result)) {
        step.state = 'waiting';
        step.waiting = result.waiting;
        await settle({ ...ctx, em }, row.id, step);
      }
      return result;
    });
    if (isWaiting(result)) {
      plan.stage = 'waiting';
    } else step.state = 'done';
  } catch {
    // Never copy exception text or action inputs into an audit, error report or response.
    step.state = 'failed';
    step.failure = 'action_failed';
    plan.stage = 'stopped';
  }
}

export async function auditStep(ctx: Ctx, row: AskRow, step: AssistantPlanStep) {
  await ctx.app.hooks.call('server.audit', ctx, {
    action: 'assistant.plan_step',
    objectType: 'ask',
    objectId: row.id,
    result: step.state === 'refused' ? 'denied' : step.state === 'failed' ? 'error' : 'ok',
    detail: {
      step: step.id,
      action: step.actionKey,
      approval: row.askPlan?.approvalId,
      operator: row.operatorId,
      state: step.state,
    },
  });
}
