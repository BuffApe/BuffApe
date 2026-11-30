// The one queue: a build at a time, first in first out, each stopped after its time is up.
import type { Job, Store } from './jobs.ts';
import { CANCELED, runJob, STOPPED } from './runner.ts';
import type { Spawn } from './spawn.ts';

/** How long a build may run before it is stopped. */
export const LIMIT_MINUTES = 120;

export class Queue {
  private current?: { id: string; stop: AbortController; done: Promise<void> };
  private stopping = false;
  private readonly store: Store;
  private readonly spawn: Spawn;
  private readonly limitMinutes: number;

  constructor(store: Store, spawn: Spawn, limitMinutes = LIMIT_MINUTES) {
    this.store = store;
    this.spawn = spawn;
    this.limitMinutes = limitMinutes;
  }

  /** The job running now. */
  get running(): string | null {
    return this.current?.id ?? null;
  }

  /** Starts the next job when none runs. */
  kick(): void {
    const job = this.current || this.stopping ? undefined : this.store.queued()[0];
    if (!job) return;
    const stop = new AbortController();
    const done = this.run(job, stop)
      .catch((error) => console.error(`Job ${job.id}: ${error}`))
      .finally(() => {
        this.current = undefined;
        this.kick();
      });
    this.current = { id: job.id, stop, done };
  }

  private async run(job: Job, stop: AbortController): Promise<void> {
    await this.store.update(job, { state: 'running', startedAt: new Date().toISOString() });
    const time = AbortSignal.timeout(this.limitMinutes * 60_000);
    const signal = AbortSignal.any([stop.signal, time]);
    const outcome = await runJob(job, this.store, this.spawn, signal).catch((error: unknown) => ({
      state: 'failed' as const,
      exitCode: null,
      summary: `The agent couldn't run the job: ${error}`,
    }));
    await this.store.finish(job, outcome);
  }

  /** Cancels a job that hasn't ended: `false` when it had. */
  async cancel(job: Job): Promise<boolean> {
    if (this.current?.id === job.id) {
      this.current.stop.abort(CANCELED);
      await this.current.done;
      return true;
    }
    if (job.state !== 'queued') return false;
    await this.store.finish(job, { state: 'canceled', exitCode: null, summary: 'Canceled.' });
    return true;
  }

  /**
   * The agent is stopping: its build is stopped too (the steps run in their own process group,
   * which launchd wouldn't stop), and waiting jobs stay queued for the next start.
   */
  async stop(): Promise<void> {
    this.stopping = true;
    this.current?.stop.abort(STOPPED);
    await this.current?.done;
  }
}
