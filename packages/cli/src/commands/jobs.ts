// `ape jobs`: the dead-letter list (jobs that failed their last try and wait for a person), and a
// decision on one: run it again or drop it, audited as the CLI. Not development-only: an Owner
// runs it on the server too. The console's view waits for a prototype.
import { type App, type DeadJob, deadJobs, dropJob, retryJob } from '@buffcore/server';
import type { Command } from 'commander';
import { openApp } from '../project.ts';
import { printJson } from './json.ts';

/** What `ape jobs --json` prints: the dead jobs, the most recent failure first. */
export interface JobsListResult {
  ok: true;
  jobs: DeadJob[];
}

/** What `ape jobs retry|drop <id> --json` prints: the job as it was in the list. */
export interface JobDecisionResult {
  ok: true;
  action: 'retry' | 'drop';
  job: DeadJob;
}

export interface JobsDeps {
  open?: () => Promise<App>;
  log?: (line: string) => void;
}

async function withApp<T>(deps: JobsDeps, work: (app: App) => Promise<T>): Promise<T> {
  const app = await (deps.open ?? (() => openApp()))();
  try {
    return await work(app);
  } finally {
    await app.close();
  }
}

const listed = (deps: JobsDeps): Promise<JobsListResult> =>
  withApp(deps, async (app) => ({ ok: true, jobs: await deadJobs(app) }));

/** `ape jobs [--json]`: the dead-letter list. */
export async function jobsList(options: { json?: boolean } = {}, deps: JobsDeps = {}) {
  if (options.json) return printJson(() => listed(deps));
  const log = deps.log ?? console.log;
  const { jobs } = await listed(deps);
  if (!jobs.length) log('No job waits in the dead-letter list.');
  for (const job of jobs) {
    log(`${job.id}  ${job.name}  ${job.attempts} tries  ${job.failedAt ?? ''}`);
    if (job.lastError) log(`    ${job.lastError.split('\n')[0]}`);
  }
}

const decided = (action: 'retry' | 'drop', id: string, deps: JobsDeps) =>
  withApp(deps, async (app): Promise<JobDecisionResult> => {
    const job = action === 'retry' ? await retryJob(app, id) : await dropJob(app, id);
    const ctx = app.ctx();
    await app.hooks.call('server.audit', ctx, {
      action: `ape jobs ${action}`,
      objectType: 'job',
      objectId: job.id,
      result: 'ok',
      via: 'cli',
      detail: { name: job.name },
    });
    return { ok: true, action, job };
  });

/** `ape jobs [--json]`, `ape jobs retry <id>` and `ape jobs drop <id>`. */
export function addJobsCommand(program: Command): void {
  const jobs = program
    .command('jobs')
    .description('Jobs that failed their last try and wait in the dead-letter list')
    .option(
      '--json',
      'the result as JSON (here, and after retry and drop); exit 0 done, 2 could not run',
    )
    .action((flags: { json?: boolean }) => jobsList(flags));
  jobs
    .command('retry <id>')
    .description('Run a dead job again now, with its tries afresh (audited)')
    .action((id: string) => jobsDecide('retry', id, jobs.opts()));
  jobs
    .command('drop <id>')
    .description('Drop a dead job: it never runs (audited)')
    .action((id: string) => jobsDecide('drop', id, jobs.opts()));
}

/** `ape jobs retry|drop <id> [--json]`: run a dead job again now, or drop it. */
export async function jobsDecide(
  action: 'retry' | 'drop',
  id: string,
  options: { json?: boolean } = {},
  deps: JobsDeps = {},
) {
  if (options.json) return printJson(() => decided(action, id, deps));
  const { job } = await decided(action, id, deps);
  (deps.log ?? console.log)(
    action === 'retry'
      ? `${job.name} (${job.id}) runs again now.`
      : `Dropped ${job.name} (${job.id}).`,
  );
}
