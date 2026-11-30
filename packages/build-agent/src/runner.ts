// Runs one job: unpack its archive in its workspace, run its engine, and write the build beside a
// `build.json` sidecar. The answer is the job's outcome; a failure carries its exit code, its last
// error lines and a sentence, never a bare "failed".
import { existsSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import { delimiter, join } from 'node:path';
import { type Build, ENGINE, type Run, StepFailed, versionOf } from './engines.ts';
import type { Job, Store } from './jobs.ts';
import { errorLines, openLog } from './log.ts';
import type { Spawn } from './spawn.ts';

/** Why a queue stops a running job: a person canceled it, the agent is stopping, or (any other reason) it ran past its time. */
export const CANCELED = 'canceled';
export const STOPPED = 'stopped';

/** The environment every step gets: the agent's, the job's, and the tools it installed. */
function envOf(job: Job, secrets: Record<string, string>, work: string, app: string) {
  const root = join(work, 'src');
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    CI: '1',
    COREPACK_ENABLE_DOWNLOAD_PROMPT: '0',
    // A project that names no package manager gets Corepack's pinned default (README), never
    // the newest from the network in the middle of a job.
    COREPACK_DEFAULT_TO_LATEST: '0',
    // The archive isn't a git checkout: EAS packs the folder as it is.
    EAS_NO_VCS: '1',
    EAS_PROJECT_ROOT: root,
    // EAS builds (Xcode's build data included) inside the workspace, which goes when the job ends.
    EAS_LOCAL_BUILD_WORKINGDIR: join(work, 'eas'),
    ...job.env,
    ...secrets,
    ...(job.buildNumber ? { BUILD_NUMBER: job.buildNumber } : {}),
  };
  const bins = [join(app, 'node_modules', '.bin'), join(root, 'node_modules', '.bin')];
  env.PATH = [...bins, env.PATH].join(delimiter);
  delete env.BUILD_AGENT_TOKEN; // the agent's own, when it came from the environment
  return env;
}

export async function runJob(
  job: Job,
  store: Store,
  spawn: Spawn,
  signal: AbortSignal,
): Promise<Partial<Job>> {
  const folder = store.folder(job.id);
  const secrets = await store.secrets(job.id);
  const log = openLog(join(folder, 'log.txt'), secrets);
  const work = join(folder, 'work');
  const root = join(work, 'src');
  const app = join(root, job.app);
  const env = envOf(job, secrets, work, app);
  const run: Run = async (step, argv, cwd, capture) => {
    if (!capture) log.write(`\n> ${step}: ${argv.join(' ')}\n`);
    let said = '';
    const output = capture
      ? (text: string) => {
          said += text;
        }
      : log.write;
    const code = await spawn(argv, { cwd, env, output, signal });
    if (signal.aborted) throw signal.reason;
    if (code !== 0) {
      if (capture) log.write(said);
      throw new StepFailed(step, code);
    }
    return said;
  };
  const b: Build = {
    run,
    params: { ...job, secrets },
    root,
    app,
    out: join(folder, 'files'),
    derived: join(work, 'derived'),
    scratch: join(work, 'scratch'),
  };
  log.write(`Job ${job.id}: ${job.engine}, app ${job.app}, on ${new Date().toISOString()}\n`);
  try {
    for (const dir of [root, b.out, b.scratch]) await mkdir(dir, { recursive: true });
    await run('unpack', ['tar', '-xf', join(folder, 'source.tar'), '-C', root], root);
    if (!existsSync(join(app, 'package.json')))
      throw new Error(`The archive has no app at ${job.app}: no package.json there.`);
    const made = await ENGINE[job.engine](b);
    const sidecar = { file: made.file, ...(await versionOf(b, made.plist)), engine: job.engine };
    if (job.commit) Object.assign(sidecar, { commit: job.commit });
    await writeFile(join(b.out, 'build.json'), `${JSON.stringify(sidecar, null, 2)}\n`);
    log.write(`\nBuilt ${made.file}: version ${sidecar.version}, build ${sidecar.buildNumber}.\n`);
    return { state: 'succeeded', files: [made.file, 'build.json'] };
  } catch (error) {
    const outcome = failure(error, signal);
    log.write(`\n${outcome.summary}\n`);
    return outcome.state === 'failed' ? { ...outcome, errorLines: errorLines(log.tail) } : outcome;
  } finally {
    await log.close();
  }
}

/** How a job that didn't make its build ended. */
function failure(error: unknown, signal: AbortSignal): Partial<Job> {
  if (signal.aborted && signal.reason === CANCELED)
    return { state: 'canceled', exitCode: null, summary: 'Canceled.' };
  if (signal.aborted && signal.reason === STOPPED)
    return { state: 'failed', exitCode: null, summary: 'The agent stopped during the build.' };
  if (signal.aborted) return { state: 'failed', exitCode: null, summary: 'It ran out of time.' };
  if (error instanceof StepFailed)
    return { state: 'failed', exitCode: error.code, summary: error.message };
  const message = error instanceof Error ? error.message : String(error);
  return { state: 'failed', exitCode: null, summary: message };
}
