import { type Ctx, enqueue, type JobDef } from '@buffcore/server';
import { privacySettings } from './config.ts';
import { PrivacyRequest } from './entities.ts';
import { onRetention } from './points.ts';
import { DELETE_JOB } from './requests.ts';

/**
 * The daily job, as the system at 03:30 UTC. First, deletions whose hold is over but that haven't
 * run (their job was lost, or failed) are queued again. Then every module deletes what is past
 * its retention (`onRetention`), with the product's days over BuffCore's defaults. Each
 * module runs on its own, so one that fails doesn't stop the others; the first failure is thrown
 * after, so it reaches Operations › Errors.
 */
export const dailyJob: JobDef = {
  name: 'privacy.daily',
  every: '30 3 * * *',
  async run(_payload, ctx) {
    await queueDueDeletions(ctx);
    const days = privacySettings(ctx.app).retention;
    const failures: unknown[] = [];
    for (const [module, retain] of onRetention.answers(ctx.app)) {
      try {
        await retain({ ...ctx, em: ctx.app.orm.em.fork() }, days);
      } catch (error) {
        ctx.log.error({ module }, 'a module’s retention failed');
        failures.push(error);
      }
    }
    if (failures.length) throw failures[0];
  },
};

/**
 * Queue each deletion past its hold that hasn't run. Its first job may still be queued (a worker
 * that was down): either run waits on the request's row and finds it ended, so two are harmless.
 */
async function queueDueDeletions(ctx: Ctx): Promise<void> {
  const due = await ctx.em.find(
    PrivacyRequest,
    { type: 'deletion', status: { $in: ['waiting', 'failed'] }, holdUntil: { $lte: new Date() } },
    { fields: ['id'], orderBy: { id: 'asc' } },
  );
  for (const { id } of due) await enqueue(ctx, DELETE_JOB, { requestId: id });
}
