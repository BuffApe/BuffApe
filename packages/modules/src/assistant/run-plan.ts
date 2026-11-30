import type { AssistantPlanStep } from '@buffcore/contracts/automation';
import { type Ctx, enqueue, type JobDef } from '@buffcore/server';
import { AssistantAskEntity } from './entity.ts';
import { stepContext } from './plan-guard.ts';
import { approvalMatches, RUN_PLAN } from './plan-record.ts';
import { changeRun, settle } from './run-state.ts';
import { auditStep, runStep } from './run-step.ts';

async function claim(ctx: Ctx, askId: string, stepId: string) {
  return changeRun(ctx, askId, async (current, row) => {
    const plan = row.askPlan;
    if (plan?.stage !== 'running') return null;
    const step = plan.steps.find((s) => s.id === stepId);
    if (!step) return null;
    if (step.state === 'running') {
      step.state = 'failed';
      step.failure = 'interrupted';
      plan.stage = 'stopped';
      return { row, step, actor: null };
    }
    if (step.state !== 'not-run' || plan.stoppedBy) return null;
    const checked = await stepContext(current, row, step);
    step.ranAt = new Date().toISOString();
    if (checked) step.state = 'running';
    else plan.stage = 'stopped';
    return { row, step, actor: checked?.actor ?? null };
  });
}

async function advance(ctx: Ctx, askId: string, step: AssistantPlanStep) {
  const claimed = await claim(ctx, askId, step.id);
  if (!claimed) return false;
  if (claimed.actor) await runStep({ ...ctx, actor: claimed.actor }, claimed.row, claimed.step);
  const saved = await settle(ctx, askId, claimed.step);
  if (saved) await auditStep({ ...ctx, actor: claimed.actor ?? ctx.actor }, saved, claimed.step);
  return saved?.askPlan?.stage === 'running' && claimed.step.state === 'done';
}

async function run(ctx: Ctx, queue: Ctx, askId: string) {
  for (;;) {
    ctx.em.clear();
    const row = await ctx.em.findOne(AssistantAskEntity, { id: askId });
    const plan = row?.askPlan;
    if (!row || plan?.stage !== 'running') return;
    if (plan.stoppedBy && !plan.steps.some((s) => s.state === 'running')) return;
    const next = plan.steps.find((s) => s.state !== 'done');
    if (!next) {
      await changeRun(ctx, askId, async (_current, fresh) => {
        if (fresh.askPlan) fresh.askPlan.stage = fresh.askPlan.stoppedBy ? 'stopped' : 'done';
      });
      return;
    }
    const delay =
      next.state === 'not-run' && approvalMatches(row) && next.when.kind === 'at'
        ? Date.parse(next.when.at) - Date.now()
        : 0;
    if (delay > 0) {
      // Same transaction as the worker's lock. No key: a job may requeue itself before its
      // current queue row is deleted, and duplicate jobs re-read after this transaction publishes the next job.
      await enqueue(queue, RUN_PLAN, { askId }, { delay });
      return;
    }
    if (!(await advance(ctx, askId, next))) return;
  }
}

export const planJob: JobDef = {
  name: RUN_PLAN,
  async run(payload, ctx) {
    const { askId } = payload as { askId: string };
    await ctx.em.transactional(async (lock) => {
      const [held] = await lock.execute<{ locked: boolean }[]>(
        'select pg_try_advisory_xact_lock(hashtextextended(?, 0)) as locked',
        [`assistant:${askId}`],
      );
      if (held?.locked)
        await run(
          { ...ctx, em: ctx.app.orm.em.fork(), screen: RUN_PLAN },
          { ...ctx, em: lock },
          askId,
        );
    });
  },
};
