import { type StudioLease, takeStudioLock } from './studio-lock.ts';

/** Construction stays synchronous; recovery and mutations wait for exclusive ownership. */
export class StudioSession {
  readonly ready: Promise<void>;
  private owner?: StudioLease;
  private error?: unknown;

  constructor(root: string, recover: () => void) {
    const acquired = (owner: StudioLease) => {
      this.owner = owner;
      try {
        recover();
      } catch {
        /* The next read retries a temporary storage failure. */
      }
    };
    try {
      const pending: StudioLease | Promise<StudioLease> = takeStudioLock(root);
      if ('then' in pending) this.ready = pending.then(acquired);
      else {
        acquired(pending);
        this.ready = Promise.resolve();
      }
    } catch (error) {
      this.ready = Promise.reject(error);
    }
    void this.ready.catch((error) => {
      this.error = error;
    });
  }

  acquired(): boolean {
    if (this.error) throw this.error;
    return this.owner !== undefined;
  }

  async release(): Promise<void> {
    try {
      await this.ready;
    } catch {
      return;
    }
    this.owner?.release();
    this.owner = undefined;
  }
}
