import type { EntityManager } from '@buffcore/db';
import type { App } from './app.ts';
import { withExtensionHandler } from './extension-handler.ts';
import { withJobOwner } from './job-context.ts';
import { declaredJobs, scheduleNext } from './jobs.ts';
import { DEFAULT_TRIES, JOBS, RETRY_WAITS_S } from './jobs-table.ts';
import type { Actor, Ctx, JobDef } from './module.ts';
import { redactText } from './redact.ts';
import { inJob } from './system-context.ts';

/** A job as the worker claimed it: `attempts` counts this try. */
interface Claimed {
  id: string;
  name: string;
  payload: unknown;
  actor: Actor | null;
  flow_start: boolean;
  account_id: string | null;
  locale: string;
  request_id: string | null;
  attempts: number;
}

/**
 * Claim the next ready job, in a statement of its own: count the try and set when it may run
 * again, the wait for that try. A job whose worker stops mid-run (a crash, a kill) is claimed
 * again after that wait, and a running job is never claimed twice: its row stays locked by the
 * transaction running it, which `SKIP LOCKED` passes over.
 */
const CLAIM = `update ${JOBS} set attempts = attempts + 1,
    run_at = now() + (array[${RETRY_WAITS_S.join(', ')}])[least(attempts + 1, ${RETRY_WAITS_S.length})] * interval '1 second'
  where id = (select id from ${JOBS} where state = 'waiting' and run_at <= now()
    order by run_at limit 1 for update skip locked)
  returning id, name, payload, actor, flow_start, account_id, locale, request_id, attempts`;

/** What `runNext` did: nothing (null), a job done, or a job that failed with `failed`. */
export type RunResult = { failed?: Error } | null;

const asError = (error: unknown) => (error instanceof Error ? error : new Error(String(error)));

/** Run the job's function in a context like its request's, on the transaction's entity manager. */
async function run(app: App, job: Claimed, def: JobDef | undefined, em: EntityManager) {
  if (!def) throw new Error(`Job "${job.name}" is not declared by any module in the composition`);
  const reference = { name: job.name, key: job.id };
  await inJob(reference, job.flow_start, async () => {
    const base = app.ctx({
      actor: job.actor,
      locale: job.locale,
      ...(job.request_id ? { requestId: job.request_id } : {}),
    });
    const ctx: Ctx = {
      ...base,
      em,
      job: reference,
      log: base.log.child({ job: job.name, jobId: job.id, try: job.attempts }),
    };
    const owner = app.composition.jobOwners.get(job.name) ?? '';
    await withExtensionHandler(
      ctx,
      owner,
      (owned) => withJobOwner(owned, owner, () => def.run(job.payload, owned)),
      job.account_id,
    );
  });
}

/** Report a failed try to Operations › Errors, as a worker error with its request and actor. */
async function report(app: App, job: Claimed, error: unknown): Promise<void> {
  app.log.error(
    { job: job.name, jobId: job.id, try: job.attempts, error: { message: String(error) } },
    'job failed',
  );
  await app.hooks
    .call(
      'server.onError',
      error,
      {
        source: 'worker',
        ...(job.request_id ? { requestId: job.request_id } : {}),
        ...(job.actor ? { actorId: job.actor.id } : {}),
        where: job.name,
        release: app.env.APE_RELEASE,
      },
      app,
    )
    .catch(() => undefined);
}

/**
 * A failed try, after its transaction rolled back: keep why, and after its last try move it to
 * the dead-letter list (a scheduled job queues its next tick, so its schedule goes on).
 */
async function fail(app: App, job: Claimed, def: JobDef | undefined, error: unknown) {
  const dead = job.attempts >= (def?.tries ?? DEFAULT_TRIES);
  const why = redactText(asError(error).message).slice(0, 2000);
  await app.orm.em.fork().transactional(async (em) => {
    await em.execute(
      `update ${JOBS} set last_error = ?, failed_at = now()${dead ? ", state = 'dead'" : ''}
       where id = ?`,
      [why, job.id],
    );
    if (dead && def) await scheduleNext(em, app, def);
  });
  await inJob({ name: job.name, key: job.id }, false, () => report(app, job, error));
}

/**
 * Claim the next ready job and run it. Its writes through `ctx.em` and its done mark (the row's
 * delete) commit in one transaction, which holds the row, so a crash or a failure leaves neither.
 * Answers null when no job is ready.
 */
export async function runNext(app: App): Promise<RunResult> {
  const [job] = await app.orm.em.fork().execute<Claimed[]>(CLAIM);
  if (!job) return null;
  const def = declaredJobs(app).get(job.name);
  if (job.attempts > (def?.tries ?? DEFAULT_TRIES)) {
    // Its last try never ended: the worker stopped while it ran.
    const stopped = new Error(`The worker stopped while job "${job.name}" ran its last try`);
    await fail(app, { ...job, attempts: job.attempts - 1 }, def, stopped);
    return { failed: stopped };
  }
  try {
    await app.orm.em.fork().transactional(async (em) => {
      const [held] = await em.execute(`select id from ${JOBS} where id = ? for update`, [job.id]);
      if (!held) return; // gone since the claim: a schedule that changed
      await run(app, job, def, em);
      await em.execute(`delete from ${JOBS} where id = ?`, [job.id]);
      if (def) await scheduleNext(em, app, def);
    });
    return {};
  } catch (error) {
    await fail(app, job, def, error);
    return { failed: asError(error) };
  }
}
