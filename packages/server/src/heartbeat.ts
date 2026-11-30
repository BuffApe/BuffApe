import type { App } from './app.ts';

/**
 * Heartbeats (Operations › Status): each running process (the API, the worker, a product's side
 * service) writes the time every `HEARTBEAT_EVERY_MS` into one Redis hash, a field per process
 * name. A beat counts for `HEARTBEAT_EXPIRES_MS`: a process whose last beat is older is Down, one
 * with no field was never seen (Unknown). The hash keeps the last beat after it expires, which is
 * how Down and Unknown differ. A clean stop writes `stopped`, so it shows Down at once.
 */

export const HEARTBEAT_EVERY_MS = 15_000;
export const HEARTBEAT_EXPIRES_MS = 45_000;

/** One process's last beat, as stored. */
export interface Beat {
  /** When it beat, ISO. */
  at: string;
  release: string;
  /** It stopped cleanly with this beat. */
  stopped?: true;
  /** It runs jobs (`startWorker`), so the API watches it (`server.everyMinute`). */
  jobs?: true;
}

export const heartbeatKey = (app: Pick<App, 'keyPrefix'>) => `${app.keyPrefix}heartbeats`;

/** Every process's last beat, by name. */
export async function readBeats(app: Pick<App, 'keyPrefix' | 'redis'>): Promise<Map<string, Beat>> {
  const fields = await app.redis.hgetall(heartbeatKey(app));
  const beats = new Map<string, Beat>();
  for (const [name, value] of Object.entries(fields)) {
    try {
      beats.set(name, JSON.parse(value) as Beat);
    } catch {
      // not a beat: the process shows as never seen
    }
  }
  return beats;
}

/** Whether a beat still counts at `now`. */
export const isAlive = (beat: Beat, now = Date.now()): boolean =>
  !beat.stopped && now - Date.parse(beat.at) <= HEARTBEAT_EXPIRES_MS;

/**
 * Beat now and every `HEARTBEAT_EVERY_MS` as `name` (e.g. `api`, `worker`), saying whether it runs
 * jobs. A failed write is logged and the next one tries again. `stop` writes a last beat marked
 * stopped.
 */
export function startHeartbeat(
  app: App,
  name: string,
  options: { jobs?: true } = {},
): { stop(): Promise<void> } {
  const write = (stopped?: true) =>
    app.redis.hset(
      heartbeatKey(app),
      name,
      JSON.stringify({
        at: new Date().toISOString(),
        release: app.env.APE_RELEASE,
        ...(stopped ? { stopped } : {}),
        ...options,
      } satisfies Beat),
    );
  let last: Promise<unknown> = Promise.resolve();
  const beat = () => {
    last = write().catch((error: unknown) =>
      app.log.warn({ error: { message: String(error) } }, `heartbeat ${name}`),
    );
  };
  beat();
  // Node's timer, also when a package with screens checks this file with the DOM's library.
  const timer = setInterval(beat, HEARTBEAT_EVERY_MS) as unknown as NodeJS.Timeout;
  timer.unref();
  return {
    async stop() {
      clearInterval(timer);
      // After the beat in flight, so the stopped one is the last.
      await last;
      await write(true).catch(() => undefined);
    },
  };
}
