import type { AuditEntry, Ctx } from '@buffcore/server';
import { AssistantAskEntity } from './entity.ts';
import { auditStep } from './run-step.ts';

/** Observe the pipeline's successful action audit through the public hook, never audit's store. */
export async function completeWaitingStep(ctx: Ctx, entry: AuditEntry): Promise<void> {
  const itemId = entry.detail?.approval;
  if (typeof itemId !== 'string' || !ctx.actor || ctx.approval?.action !== entry.action) return;
  try {
    const completed = await record(ctx, entry, itemId);
    if (completed?.row.askPlan?.stoppedBy)
      await auditStep(
        ctx,
        completed.row,
        entry.result === 'ok'
          ? completed.step
          : {
              ...completed.step,
              state: 'failed',
              failure: 'action_failed',
            },
      );
  } catch {
    ctx.log.warn({ approval: itemId }, 'Assistant plan completion could not be recorded');
  }
}

async function record(ctx: Ctx, entry: AuditEntry, itemId: string) {
  return ctx.app.orm.em.fork().transactional(async (em) => {
    const [found] = await em.execute<{ id: string }[]>(
      `select id from assistant_asks where operator_id = ? and plan->>'stage' = 'waiting'
       and exists (select 1 from jsonb_array_elements(plan->'steps') as step
         where step->'waiting'->>'itemId' = ? and step->>'actionKey' = ?)
       for update`,
      [ctx.actor?.id, itemId, entry.action],
    );
    if (!found) return;
    const row = await em.findOne(AssistantAskEntity, { id: found.id });
    const step = row?.askPlan?.steps.find(
      (s) => s.waiting?.itemId === itemId && s.actionKey === entry.action,
    );
    if (step?.state !== 'waiting') return;
    step.decided = entry.result === 'ok';
    if (row?.askPlan?.stoppedBy && entry.result === 'ok') {
      step.state = 'done';
      row.askPlan.stage = 'stopped';
    }
    await em.flush();
    if (row) return { row, step };
  });
}
