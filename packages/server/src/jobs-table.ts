import { defineMigration, type Migration, migrationPackages } from '@buffcore/db';

/**
 * The kernel's one table: the job queue. A row waits until `run_at`; the worker claims it with
 * `SKIP LOCKED` and deletes it in the transaction of the job's own writes, so a job is done
 * exactly when its writes commit. A row that failed its last try stays as `dead`, the
 * dead-letter list (`ape jobs`).
 */
export const JOBS = 'buffcore_jobs';

/** Waits after a failed try, in seconds: 1 minute, 5, 30, then 2 hours for each try after. */
export const RETRY_WAITS_S = [60, 300, 1800, 7200] as const;

/** A job runs this many times before it waits in the dead-letter list, unless it sets `tries`. */
export const DEFAULT_TRIES = 5;

const jobs = defineMigration({
  name: '0001-jobs',
  up: `create table "${JOBS}" ("id" uuid not null, "name" text not null, "key" text null, "payload" jsonb not null, "actor" jsonb null, "locale" text not null, "request_id" text null, "state" text not null default 'waiting', "attempts" int not null default 0, "run_at" timestamptz not null, "last_error" text null, "failed_at" timestamptz null, "created_at" timestamptz not null default now(), primary key ("id"));
create index "${JOBS}_ready_index" on "${JOBS}" ("run_at") where "state" = 'waiting';
create unique index "${JOBS}_key_unique" on "${JOBS}" ("name", "key") where "state" = 'waiting';`,
  down: `drop table if exists "${JOBS}";`,
});

/**
 * The account an extension's handler was bound to when it queued the job, so the job's own handler
 * is bound to it too (`enqueue`). A column, not a field of the payload: the payload is the job's
 * own input and must not be able to name it. Null for a job queued with no bound account.
 */
const jobAccount = defineMigration({
  name: '0003-job-account',
  up: `alter table "${JOBS}" add column "account_id" text null;`,
  down: `alter table "${JOBS}" drop column if exists "account_id";`,
});

// Existing jobs keep their actor. Only new jobs from an eligible source get flow-start access.
const jobFlowStart = defineMigration({
  name: '0004-job-flow-start',
  up: `alter table "${JOBS}" add column "flow_start" boolean not null default false;`,
  down: `alter table "${JOBS}" drop column "flow_start";`,
});

/** The kernel's migrations, applied before every package's (`app.migrationSets()`). */
export const kernelMigrations: readonly Migration[] = [
  jobs,
  migrationPackages,
  jobAccount,
  jobFlowStart,
];
