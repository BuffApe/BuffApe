import type { EntityManager } from '@buffcore/db';
import type { App } from './app.ts';
import { AppError, notFound } from './errors.ts';
import { JOBS } from './jobs-table.ts';

/**
 * The dead-letter list: jobs that failed their last try and wait for a person, who runs one again
 * (`retryJob`) or drops it (`dropJob`). `ape jobs` shows them; the console's view waits for a
 * prototype. A dead job keeps its payload and actor (IDs), so it doesn't wait forever: the
 * `privacy` module drops it after `DEAD_JOB_DAYS`, and with a deleted person's data (BC-D23).
 */

/** Days a dead job waits for a person after its last try, then it is dropped. */
export const DEAD_JOB_DAYS = 30;

/** A job in the dead-letter list, as `ape jobs --json` prints it. */
export interface DeadJob {
  id: string;
  name: string;
  /** Its key when it was queued with one (`enqueue`'s `key`), else null. */
  key: string | null;
  /** What it was queued with: IDs, not content. */
  payload: unknown;
  /** How many times it ran. */
  attempts: number;
  /** Why its last try failed, scrubbed of contact details and secrets. */
  lastError: string | null;
  failedAt: string | null;
  createdAt: string;
}

interface Row {
  id: string;
  name: string;
  key: string | null;
  payload: unknown;
  attempts: number;
  last_error: string | null;
  failed_at: Date | null;
  created_at: Date;
}

const COLUMNS = 'id, name, key, payload, attempts, last_error, failed_at, created_at';

const toDeadJob = (r: Row): DeadJob => ({
  id: r.id,
  name: r.name,
  key: r.key,
  payload: r.payload,
  attempts: r.attempts,
  lastError: r.last_error,
  failedAt: r.failed_at ? new Date(r.failed_at).toISOString() : null,
  createdAt: new Date(r.created_at).toISOString(),
});

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** An error a route answers by its code, and the CLI prints by its plain message. */
const said = (error: AppError, message: string) => Object.assign(error, { message });

/** The one dead job with this ID, or `not_found`, saying there is none. */
function only(id: string, rows: Row[]): DeadJob {
  const [row] = rows;
  if (!row)
    throw said(
      notFound({ jobId: id }),
      `No job with ID ${id} waits in the dead-letter list (ape jobs lists them)`,
    );
  return toDeadJob(row);
}

/** The dead-letter list, the most recent failure first. */
export async function deadJobs(app: App): Promise<DeadJob[]> {
  const rows = await app.orm.em
    .fork()
    .execute<Row[]>(`select ${COLUMNS} from ${JOBS} where state = 'dead' order by failed_at desc`);
  return rows.map(toDeadJob);
}

/**
 * Run a dead job again, now, with its tries counted afresh. Refused while a job with the same
 * name and key waits (it was queued again since): drop this one instead.
 */
export async function retryJob(app: App, id: string): Promise<DeadJob> {
  if (!UUID.test(id)) return only(id, []);
  try {
    const rows = await app.orm.em.fork().execute<Row[]>(
      `update ${JOBS} set state = 'waiting', attempts = 0, run_at = now()
       where id = ? and state = 'dead' returning ${COLUMNS}`,
      [id],
    );
    return only(id, rows);
  } catch (error) {
    if ((error as { code?: string }).code !== '23505') throw error;
    throw said(
      new AppError('conflict', { jobId: id }),
      `A job with the same name and key waits already: drop ${id} instead`,
    );
  }
}

/** Drop the dead jobs whose last try failed more than `DEAD_JOB_DAYS` ago (the daily retention). */
export async function dropOldDeadJobs(em: EntityManager): Promise<void> {
  await em.execute(
    `delete from ${JOBS} where state = 'dead'
       and coalesce(failed_at, created_at) < now() - ? * interval '1 day'`,
    [DEAD_JOB_DAYS],
  );
}

/**
 * Drop the dead jobs whose actor, bound account, payload or error names one of these IDs (a privacy deletion,
 * in its transaction). Each is a UUID, so together they are one plain pattern.
 */
export async function dropDeadJobsNaming(em: EntityManager, ids: readonly string[]): Promise<void> {
  if (!ids.length) return;
  const bad = ids.find((id) => !UUID.test(id));
  if (bad) throw new Error(`Dead jobs are dropped by UUIDs; "${bad}" is not one`);
  const pattern = ids.join('|');
  await em.execute(
    `delete from ${JOBS} where state = 'dead'
       and (coalesce(actor::text, '') ~* ? or coalesce(account_id, '') ~* ? or payload::text ~* ?
         or coalesce(last_error, '') ~* ?)`,
    [pattern, pattern, pattern, pattern],
  );
}

/** Drop a dead job: it never runs. */
export async function dropJob(app: App, id: string): Promise<DeadJob> {
  if (!UUID.test(id)) return only(id, []);
  const rows = await app.orm.em
    .fork()
    .execute<Row[]>(`delete from ${JOBS} where id = ? and state = 'dead' returning ${COLUMNS}`, [
      id,
    ]);
  return only(id, rows);
}
