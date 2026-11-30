import type { CoreEnv } from '@buffcore/config';
import { type App, createApp } from './app.ts';
import type { Composition } from './compose.ts';
import { startHeartbeat } from './heartbeat.ts';
import { runNext } from './job-run.ts';
import { declaredJobs, scheduleJobs } from './jobs.ts';

/** Jobs being taken from the queue and run; `stop` waits for the running ones to finish. */
export interface JobRunner {
  stop(): Promise<void>;
}

/** How long an idle worker waits before it looks at the queue again. */
const POLL_MS = 1000;

/**
 * Take ready jobs from the app's queue and run them, `concurrency` at a time: each slot runs the
 * next ready job, and with none ready waits `pollMs` before it looks again.
 */
export function runJobs(
  app: App,
  options: { concurrency: number; onFailed?: (error: Error) => void; pollMs?: number },
): JobRunner {
  let stopping = false;
  const waking = new Set<() => void>();
  const idle = () =>
    new Promise<void>((resolve) => {
      let timer: ReturnType<typeof setTimeout> | undefined;
      const wake = () => {
        clearTimeout(timer);
        waking.delete(wake);
        resolve();
      };
      timer = setTimeout(wake, options.pollMs ?? POLL_MS);
      waking.add(wake);
    });
  const slot = async () => {
    while (!stopping) {
      const result = await runNext(app).catch((error: unknown) => {
        // The queue couldn't be read (the database restarting): look again after a wait.
        app.log.warn({ error: { message: String(error) } }, 'worker');
        return null;
      });
      if (result?.failed) options.onFailed?.(result.failed);
      if (!result && !stopping) await idle();
    }
  };
  const slots = Array.from({ length: options.concurrency }, slot);
  return {
    async stop() {
      stopping = true;
      for (const wake of [...waking]) wake();
      await Promise.all(slots);
    },
  };
}

/**
 * Start the worker process: keep the schedules of jobs that declare `every`, run the
 * composition's jobs (`APE_WORKER_CONCURRENCY` at a time) and long-lived services. On SIGINT
 * or SIGTERM stop the services, let running jobs finish, and exit. It beats as `name` (`worker`
 * unless given) for Operations › Status, saying it runs jobs, so the API watches it.
 */
export async function startWorker(
  composition: Composition,
  env: CoreEnv,
  options: { name?: string } = {},
): Promise<{ app: App; stop: () => Promise<void> }> {
  const app = await createApp({ ...composition, env });
  const report = (error: unknown) => {
    app.log.error({ error: { message: String(error) } }, 'process error');
    void app.hooks
      .call('server.onError', error, { source: 'process', release: env.APE_RELEASE }, app)
      .catch(() => undefined);
  };
  const services: JobRunner[] = [];
  try {
    await scheduleJobs(app);
    for (const module of app.modules) {
      if (module.worker && !module.extension) services.push(module.worker(app));
    }
  } catch (error) {
    await Promise.allSettled(services.map(async (service) => service.stop()));
    await app.close();
    throw error;
  }
  const runner = runJobs(app, { concurrency: env.APE_WORKER_CONCURRENCY });
  const heartbeat = startHeartbeat(app, options.name ?? 'worker', { jobs: true });
  const exit = () => void stop().then(() => process.exit(0));
  const shutdown = async () => {
    process.off('SIGINT', exit).off('SIGTERM', exit);
    process.off('uncaughtException', report).off('unhandledRejection', report);
    const ended = await Promise.allSettled([
      runner.stop(),
      ...services.map(async (service) => service.stop()),
    ]);
    await heartbeat.stop();
    await app.close();
    for (const result of ended) if (result.status === 'rejected') throw result.reason;
  };
  let stopping: Promise<void> | undefined;
  const stop = () => (stopping ??= shutdown());
  process.on('uncaughtException', report).on('unhandledRejection', report);
  process.once('SIGINT', exit).once('SIGTERM', exit);
  app.log.info(`${app.name} worker: ${declaredJobs(app).size} jobs`);
  return { app, stop };
}
