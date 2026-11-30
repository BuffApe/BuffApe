import { type DeadJobRow, dropDeadJob, listDeadJobs, retryDeadJob } from '@buffcore/contracts/ops';
import { type DeadJob, deadJobs, dropJob, handle, retryJob } from '@buffcore/server';

/**
 * Operations › Failed jobs: the dead-letter list (`deadJobs`, as `ape jobs` reads it), and running
 * one again or dropping it, one function at every door. The payload stays on the server.
 */
const rowOf = (job: DeadJob): DeadJobRow => ({
  id: job.id,
  name: job.name,
  attempts: job.attempts,
  lastError: job.lastError,
  failedAt: job.failedAt ?? job.createdAt,
});

export const deadJobRoutes = [
  handle(listDeadJobs, async (_req, ctx) => ({ items: (await deadJobs(ctx.app)).map(rowOf) })),
  handle(retryDeadJob, async ({ params }, ctx) => rowOf(await retryJob(ctx.app, params.jobId)), {
    describe: async (_input, ctx) => ({ effects: [ctx.t('ops.effects.retryJob')], undo: null }),
  }),
  handle(dropDeadJob, async ({ params }, ctx) => rowOf(await dropJob(ctx.app, params.jobId)), {
    describe: async (_input, ctx) => ({ effects: [ctx.t('ops.effects.dropJob')], undo: null }),
  }),
];
