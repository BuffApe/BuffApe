import { type EntityManager, uuidv7 } from '@buffcore/db';
import { CronExpressionParser } from 'cron-parser';
import type { App } from './app.ts';
import { boundAccountOf } from './extension-handler.ts';
import { JOBS } from './jobs-table.ts';
import type { Actor, Ctx, JobDef } from './module.ts';
import { isSystemContext } from './system-context.ts';

export interface EnqueueOptions {
  /** One job per key: enqueueing the same name and key again while it waits or runs does nothing. */
  key?: string;
  /** Wait this many milliseconds before the job may run. */
  delay?: number;
}

/** Every job the composed modules declare, by name. */
export const declaredJobs = (app: Pick<App, 'composition'>): ReadonlyMap<string, JobDef> =>
  app.composition.jobs;

/** A row for the queue: who asked, in which language and request; when it may run. */
interface NewJob {
  name: string;
  key: string | null;
  payload: unknown;
  actor: Actor | null;
  flowStart: boolean;
  /** The account an extension's handler was bound to when it queued this; null when none was. */
  accountId?: string | null;
  locale: string;
  requestId: string | null;
  /** A schedule's tick; else now, plus `delayMs`. */
  at?: Date;
  delayMs?: number;
}

/** Write a job, or find the one waiting under its name and key: its ID either way. */
async function insertJob(em: EntityManager, job: NewJob): Promise<string> {
  const [made] = await em.execute<{ id: string }[]>(
    `insert into ${JOBS} (id, name, key, payload, actor, flow_start, account_id, locale, request_id, run_at)
     values (?, ?, ?, ?::jsonb, ?::jsonb, ?, ?, ?, ?, coalesce(?::timestamptz, now()) + ? * interval '1 millisecond')
     on conflict (name, key) where state = 'waiting' do nothing returning id`,
    [
      uuidv7(),
      job.name,
      job.key,
      JSON.stringify(job.payload ?? {}),
      job.actor ? JSON.stringify(job.actor) : null,
      job.flowStart,
      job.accountId ?? null,
      job.locale,
      job.requestId,
      job.at ?? null,
      job.delayMs ?? 0,
    ],
  );
  if (made) return made.id;
  const [waiting] = await em.execute<{ id: string }[]>(
    `select id from ${JOBS} where name = ? and key = ? and state = 'waiting'`,
    [job.name, job.key],
  );
  return waiting?.id ?? '';
}

/**
 * Queue a job a module declares, to run on the worker as the same actor, in the same language,
 * under the same request ID. It is written through `ctx.em`: inside a transaction, it is queued
 * when that commits, and never if it rolls back. The payload waits in the database until the job
 * runs: IDs, not content. Queued from inside an extension's handler bound to an account, it carries
 * that account (never one the caller names), the job's own handler is bound to it too, and it
 * cannot be changed after. A job that throws runs again later (`DEFAULT_TRIES`), then waits in
 * the dead-letter list. Answers the job's ID.
 */
export async function enqueue(
  ctx: Ctx,
  name: string,
  payload: unknown = {},
  options: EnqueueOptions = {},
): Promise<string> {
  if (!declaredJobs(ctx.app).has(name)) {
    throw new Error(`Job "${name}" is not declared by any module in the composition`);
  }
  return insertJob(ctx.em, {
    name,
    key: options.key ?? null,
    payload,
    actor: ctx.flow ? null : ctx.actor,
    flowStart: !ctx.flow && isSystemContext(ctx),
    accountId: boundAccountOf(ctx),
    locale: ctx.locale,
    requestId: ctx.requestId,
    delayMs: options.delay ?? 0,
  });
}

/** The next time a cron pattern names after `after`, in UTC. Throws on a pattern it can't read. */
export const nextTick = (pattern: string, after = new Date()): Date =>
  CronExpressionParser.parse(pattern, { currentDate: after, tz: 'UTC' }).next().toDate();

/** A schedule's row has its pattern as its key, so a changed pattern is a new schedule. */
const scheduleKey = (job: JobDef) => `every ${job.every}`;

/**
 * Queue a scheduled job's next tick, as the system, in the product's first language, with an
 * empty payload. One waits at a time: the tick ends by queueing the next in its own transaction.
 */
export async function scheduleNext(em: EntityManager, app: App, job: JobDef): Promise<void> {
  if (!job.every) return;
  await insertJob(em, {
    name: job.name,
    key: scheduleKey(job),
    payload: {},
    actor: { kind: 'system', id: 'system' },
    flowStart: true,
    locale: app.product.locales[0] ?? 'en',
    requestId: null,
    at: nextTick(job.every),
  });
}

/**
 * Keep the queue's schedules to the jobs that declare `every` (a cron pattern, in UTC): each has
 * one tick waiting; the waiting ticks of jobs no longer scheduled, or scheduled on another
 * pattern, go. The worker calls this when it starts; two workers starting at once queue one tick.
 */
export async function scheduleJobs(app: App): Promise<void> {
  const em = app.orm.em.fork();
  const scheduled = [...declaredJobs(app).values()].filter((job) => job.every);
  await em.execute(
    `delete from ${JOBS} where id in (
       select id from ${JOBS} where state = 'waiting' and key like 'every %'
         and name || ' ' || key not in (select jsonb_array_elements_text(?::jsonb))
       for update skip locked)`,
    [JSON.stringify(scheduled.map((job) => `${job.name} ${scheduleKey(job)}`))],
  );
  for (const job of scheduled) await scheduleNext(em, app, job);
}
