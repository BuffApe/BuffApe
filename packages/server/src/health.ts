import { checkBucket } from '@buffcore/storage';
import type { FastifyInstance } from 'fastify';
import type { App } from './app.ts';
import { JOBS } from './jobs-table.ts';

/** How long one check may take: one that hasn't answered by then is down. */
export const HEALTH_CHECK_MS = 3_000;

type Check = 'ok' | 'down';

/** What `work` answers in time; null when it failed or was late. */
async function timed<T>(work: () => Promise<T>, ms: number): Promise<T | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), ms);
  });
  try {
    return await Promise.race([work().catch(() => null), late]);
  } finally {
    clearTimeout(timer);
  }
}

/** A check's answer: `ok` only when it ran and passed in time; anything else is `down`. */
export async function check(work: () => Promise<unknown>, ms = HEALTH_CHECK_MS): Promise<Check> {
  const ran = await timed(async () => {
    await work();
    return 'ok' as const;
  }, ms);
  return ran ?? 'down';
}

/** The job queue: how many jobs are ready and wait for a worker, and how long the oldest has. */
export interface QueueNumbers {
  waiting: number;
  oldestWaitSeconds: number;
}

/**
 * Ready jobs no worker has claimed (a claim moves `run_at` to the try's retry time, so a running
 * job isn't counted), and the seconds since the oldest became ready.
 */
export async function queueNumbers(app: Pick<App, 'orm'>): Promise<QueueNumbers> {
  const [row] = await app.orm.em.fork().execute<{ waiting: number; oldest: number }[]>(
    `select count(*)::int as waiting, coalesce(floor(extract(epoch from now() - min(run_at))), 0)::int as oldest
     from ${JOBS} where state = 'waiting' and run_at <= now()`,
  );
  return { waiting: row?.waiting ?? 0, oldestWaitSeconds: row?.oldest ?? 0 };
}

/**
 * `GET /health`: what it checked and how each went (the database, Redis, and the bucket when one is
 * set up), the release, and the job queue's numbers (null when they couldn't be read in time:
 * unknown, which never makes it unhealthy). 200 only when every check passed; 503 otherwise, never
 * healthy on a check that could not run. Docker's health check and `ape deploy` read it, and a
 * host reads the queue's numbers to tell when workers fall behind.
 */
export function healthRoute(fastify: FastifyInstance, app: App): void {
  const { env } = app;
  const storage = Boolean(env.APE_S3_ACCESS_KEY && env.APE_S3_SECRET_KEY);
  fastify.get('/health', { config: { rateLimit: false } }, async (_request, reply) => {
    const [database, redis, bucket, queue] = await Promise.all([
      check(() => app.orm.em.fork().execute('select 1')),
      check(() => app.redis.ping()),
      storage ? check(() => checkBucket(env)) : undefined,
      timed(() => queueNumbers(app), HEALTH_CHECK_MS),
    ]);
    const checks = { database, redis, ...(bucket ? { storage: bucket } : {}) };
    const healthy = Object.values(checks).every((c) => c === 'ok');
    return reply
      .status(healthy ? 200 : 503)
      .send({ status: healthy ? 'ok' : 'down', checks, release: env.APE_RELEASE, queue });
  });
}
