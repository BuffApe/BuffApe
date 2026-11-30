import type { AssistantPlanStep } from '@buffcore/contracts/automation';
import type { Ctx } from '@buffcore/server';
import { AssistantAskEntity } from './entity.ts';
import type { AskRow } from './plan-record.ts';
import { withdrawWaiting } from './stop-plan.ts';

/** Short row locks serialize stop and the runner's writes, without holding a lock over an action. */
export async function changeRun<T>(
  ctx: Ctx,
  askId: string,
  apply: (ctx: Ctx, row: AskRow) => Promise<T>,
) {
  return ctx.em.transactional(async (em) => {
    await em.execute('select id from assistant_asks where id = ? for update', [askId]);
    const row = await em.findOne(AssistantAskEntity, { id: askId }, { refresh: true });
    if (!row) return null;
    const result = await apply({ ...ctx, em }, row);
    await em.flush();
    return result;
  });
}

export async function settle(ctx: Ctx, askId: string, outcome: AssistantPlanStep) {
  return changeRun(ctx, askId, async (current, row) => {
    const plan = row.askPlan;
    const i = plan?.steps.findIndex((s) => s.id === outcome.id) ?? -1;
    if (!plan || i < 0) return null;
    const previous = plan.steps[i];
    const step =
      previous && ['done', 'failed', 'refused'].includes(previous.state)
        ? previous
        : {
            ...outcome,
            ...(previous?.decided !== undefined ? { decided: previous.decided } : {}),
          };
    plan.steps[i] = step;
    if (plan.stoppedBy) {
      plan.stage =
        step.state === 'waiting' && !(await withdrawWaiting(current, step)) ? 'waiting' : 'stopped';
    } else
      plan.stage =
        step.state === 'waiting'
          ? 'waiting'
          : ['failed', 'refused'].includes(step.state)
            ? 'stopped'
            : 'running';
    Object.assign(outcome, step);
    return row;
  });
}
