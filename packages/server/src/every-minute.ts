import type { App } from './app.ts';
import { redactText } from './redact.ts';

/**
 * Every minute on the API (`startServer` serving every module), one of its instances calls
 * `server.everyMinute`: work that can't wait for the worker, such as `notifications` watching the
 * processes that run jobs. A tick first takes a short Redis lock, so two instances never both
 * answer in the same minute. An answer that fails is logged and never reaches the API.
 */

const EVERY_MS = 60_000;
/** Shorter than a minute, so the next tick takes it again, on this instance or another. */
const LOCK_MS = 55_000;

/** One tick: this instance calls the answers when it takes the lock. Never throws. */
export async function everyMinute(app: App): Promise<void> {
  try {
    const lock = `${app.keyPrefix}every-minute`;
    if (!(await app.redis.set(lock, '1', 'PX', LOCK_MS, 'NX'))) return;
    await app.hooks.call('server.everyMinute', app);
  } catch (error) {
    app.log.warn({ reason: redactText(String(error)) }, 'every minute');
  }
}

/** Tick every minute until `stop`, which waits for the tick in flight. */
export function startEveryMinute(app: App): { stop(): Promise<void> } {
  let last = Promise.resolve();
  const tick = () => {
    last = everyMinute(app);
  };
  // Node's timer, also when a package with screens checks this file with the DOM's library.
  const timer = setInterval(tick, EVERY_MS) as unknown as NodeJS.Timeout;
  timer.unref();
  return {
    async stop() {
      clearInterval(timer);
      await last;
    },
  };
}
