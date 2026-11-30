import { randomBytes } from 'node:crypto';
import { defineProduct } from '@buffcore/config';
import { ok, route } from '@buffcore/contracts';
import { migrateDown, migrateUp } from '@buffcore/db';
import { createTestDatabase } from '@buffcore/db/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { BUFFCORE_VERSION, createApp } from './app.ts';
import { heartbeatKey } from './heartbeat.ts';
import { enqueue, nextTick, scheduleJobs } from './jobs.ts';
import { type Actor, type Ctx, defineModule, type ErrorReport, handle } from './module.ts';
import {
  actAs,
  clearTestRedis,
  createTestApp,
  drainJobs,
  queuedJobs,
  type TestApp,
  testEnv,
  trackTestRedis,
} from './testing.ts';
import { startWorker } from './worker.ts';

const later = route({
  name: 'post_later',
  method: 'POST',
  path: '/v1/later',
  body: z.object({ job: z.enum(['things.note', 'things.fail']), key: z.string().optional() }),
  response: ok,
});

const ran: { payload: unknown; ctx: Ctx }[] = [];
const errors: ErrorReport[] = [];
let releaseSlow: () => void = () => undefined;
let slowStarted: () => void = () => undefined;
let slowDone = false;

const things = defineModule({
  key: 'things',
  description: 'A module for testing jobs.',
  routes: [
    handle(later, async ({ body }, ctx) => {
      await enqueue(ctx, body.job, { thingId: 't1' }, body.key ? { key: body.key } : {});
      return { ok: true };
    }),
  ],
  jobs: [
    { name: 'things.note', run: async (payload, ctx) => void ran.push({ payload, ctx }) },
    { name: 'things.daily', every: '0 3 * * *', run: async () => undefined },
    {
      name: 'things.fail',
      run: async () => {
        throw new Error('the thing broke');
      },
    },
    {
      name: 'things.slow',
      run: async () => {
        slowStarted();
        await new Promise<void>((resolve) => {
          releaseSlow = resolve;
        });
        slowDone = true;
      },
    },
  ],
  hooks: {
    'server.onError': async (_error, report) => void errors.push(report),
  },
});

const member: Actor = { kind: 'member', id: 'm1', accountIds: ['a1'], locale: 'es' };
const post = (t: TestApp, body: Record<string, string>) =>
  t.server.inject({
    method: 'POST',
    url: '/v1/later',
    headers: { ...actAs(member), 'x-request-id': 'req-later-1' },
    payload: body,
  });

describe('jobs', () => {
  let t: TestApp;
  beforeAll(async () => {
    t = await createTestApp({ modules: [things] });
  });
  afterAll(() => t.close());

  it('round-trips flow-start provenance while preserving the actor of an existing job', async () => {
    const em = t.app.orm.em.fork();
    const migrations = t.app.migrationSets();
    const migration = 'kernel/0004-job-flow-start';
    expect(await migrateDown(em, migrations)).toBe(migration);
    const actor = { kind: 'system', id: 'system' };
    await em.execute(
      `insert into buffcore_jobs (id, name, key, payload, actor, locale, run_at)
       values (gen_random_uuid(), 'things.note', 'legacy', '{}', ?::jsonb, 'en', now())`,
      [JSON.stringify(actor)],
    );
    expect(await migrateUp(em, migrations)).toEqual([migration]);
    const rows = await em.execute(
      "select actor, flow_start from buffcore_jobs where key = 'legacy'",
    );
    expect(rows).toEqual([{ actor, flow_start: false }]);
    await em.execute("delete from buffcore_jobs where key = 'legacy'");
  }, 120_000);

  it('runs a job queued in a request on the worker, as the enqueuer, under its request ID', async () => {
    ran.length = 0;
    expect((await post(t, { job: 'things.note' })).statusCode).toBe(200);
    expect(ran).toHaveLength(0);
    const [queued] = await queuedJobs(t.app, 'things.note');
    await drainJobs(t.app);
    expect(ran).toHaveLength(1);
    const [{ payload, ctx }] = ran as [{ payload: unknown; ctx: Ctx }];
    expect(payload).toEqual({ thingId: 't1' });
    // Its key is the job's ID in the queue: the same on every try.
    expect(ctx.job).toEqual({ name: 'things.note', key: queued?.id });
    expect(ctx.actor).toEqual(member);
    expect(ctx.requestId).toBe('req-later-1');
    expect(ctx.locale).toBe('es');
    // Done: its row is gone.
    expect(await queuedJobs(t.app, 'things.note')).toEqual([]);
  });

  it('makes one job per key while it waits, and another once it ran', async () => {
    ran.length = 0;
    await post(t, { job: 'things.note', key: 'thing:t1' });
    await post(t, { job: 'things.note', key: 'thing:t1' });
    expect(await queuedJobs(t.app, 'things.note')).toHaveLength(1);
    await drainJobs(t.app);
    expect(ran).toHaveLength(1);
    await post(t, { job: 'things.note', key: 'thing:t1' });
    await drainJobs(t.app);
    expect(ran).toHaveLength(2);
  });

  it('holds a delayed job until its time', async () => {
    ran.length = 0;
    await enqueue(t.app.ctx(), 'things.note', {}, { delay: 60_000 });
    await drainJobs(t.app);
    expect(ran).toHaveLength(0);
    const [held] = await queuedJobs(t.app, 'things.note');
    expect(held?.runAt.getTime()).toBeGreaterThan(Date.now() + 50_000);
    await t.app.orm.em.fork().execute('delete from buffcore_jobs');
  });

  it('keeps one tick waiting for each job that declares every, run as the system', async () => {
    const em = t.app.orm.em.fork();
    // A schedule no longer declared, and one whose pattern changed, go.
    for (const [name, key] of [
      ['things.gone', 'every 0 1 * * *'],
      ['things.daily', 'every 0 4 * * *'],
    ])
      await em.execute(
        `insert into buffcore_jobs (id, name, key, payload, locale, run_at)
         values (gen_random_uuid(), ?, ?, '{}', 'en', now() + interval '1 hour')`,
        [name, key],
      );
    await scheduleJobs(t.app);
    await scheduleJobs(t.app); // a second worker starting: still one tick
    const ticks = await queuedJobs(t.app);
    expect(ticks.map((j) => [j.name, j.key, j.runAt.toISOString()])).toEqual([
      ['things.daily', 'every 0 3 * * *', nextTick('0 3 * * *').toISOString()],
    ]);
    const [row] = await em.execute<{ actor: Actor; locale: string }[]>(
      'select actor, locale from buffcore_jobs',
    );
    expect(row).toEqual({ actor: { kind: 'system', id: 'system' }, locale: 'en' });
    // Its tick comes: it runs, and queues the next one in the same transaction.
    await em.execute(`update buffcore_jobs set run_at = now() - interval '1 second'`);
    await drainJobs(t.app);
    const next = await queuedJobs(t.app);
    expect(next.map((j) => [j.name, j.runAt.toISOString()])).toEqual([
      ['things.daily', nextTick('0 3 * * *').toISOString()],
    ]);
    expect(next[0]?.id).not.toBe(ticks[0]?.id);
    await em.execute('delete from buffcore_jobs');
  });

  it('refuses a job no module declares', async () => {
    await expect(enqueue(t.app.ctx(), 'things.missing')).rejects.toThrow(/not declared/);
  });

  it('reports a failing job as a worker error with its request and actor', async () => {
    errors.length = 0;
    await post(t, { job: 'things.fail' });
    await expect(drainJobs(t.app)).rejects.toThrow('the thing broke');
    expect(errors).toEqual([
      {
        source: 'worker',
        requestId: 'req-later-1',
        actorId: 'm1',
        where: 'things.fail',
        release: 'dev',
      },
    ]);
    // It waits a minute for its next try.
    const [failed] = await queuedJobs(t.app, 'things.fail');
    expect(failed).toMatchObject({ state: 'waiting', attempts: 1, lastError: 'the thing broke' });
    await t.app.orm.em.fork().execute('delete from buffcore_jobs');
  });
});

describe('startWorker', () => {
  it('runs jobs, beats, and when stopped lets the running one finish', async () => {
    const db = await createTestDatabase(process.env.DATABASE_URL);
    const name = `w${randomBytes(4).toString('hex')}`;
    const product = defineProduct({
      name,
      buffcore: BUFFCORE_VERSION,
      platforms: ['web'],
      locales: ['en'],
      features: [],
    });
    const parentPrefix = `${name}:`;
    vi.stubEnv('APE_REDIS_PREFIX', parentPrefix);
    const env = testEnv({ DATABASE_URL: db.url, APE_WORKER_CONCURRENCY: '2' });
    env.APE_REDIS_PREFIX = `${env.APE_REDIS_PREFIX ?? ''}test:${randomBytes(4).toString('hex')}:`;
    const setup = await createApp({ product, env, modules: [things] });
    await migrateUp(setup.orm.em.fork(), setup.migrationSets());
    await setup.close();
    const serviceStop = vi.fn(async () => {});
    const service = vi.fn(() => ({ stop: serviceStop }));
    const { app, stop } = await startWorker(
      {
        product,
        modules: [{ ...things, worker: service }],
      },
      env,
    );
    trackTestRedis(app.redis, app.keyPrefix);
    const redis = app.redis.duplicate();
    try {
      expect(service).toHaveBeenCalledExactlyOnceWith(app);
      await redis.hset(`${parentPrefix}heartbeats`, 'development', 'keep');
      expect(app.keyPrefix).toMatch(new RegExp(`^${parentPrefix}test:[a-f0-9]{8}:$`));
      const started = new Promise<void>((resolve) => {
        slowStarted = resolve;
      });
      await enqueue(app.ctx(), 'things.slow');
      await started;
      let stopped = false;
      const stopping = stop().then(() => {
        stopped = true;
      });
      await new Promise((resolve) => setTimeout(resolve, 50));
      expect(stopped).toBe(false);
      releaseSlow();
      await stopping;
      expect(slowDone).toBe(true);
      await stop();
      expect(serviceStop).toHaveBeenCalledOnce();
      // It beat as `worker` for Operations › Status, saying it runs jobs (the API watches it),
      // and its last beat says it stopped.
      const beat = await redis.hget(heartbeatKey(app), 'worker');
      expect(JSON.parse(beat ?? '{}')).toMatchObject({
        release: env.APE_RELEASE,
        stopped: true,
        jobs: true,
      });
    } finally {
      try {
        await stop();
        await clearTestRedis(redis);
        expect(await redis.hgetall(`${parentPrefix}heartbeats`)).toEqual({ development: 'keep' });
      } finally {
        await redis.del(`${parentPrefix}heartbeats`);
        redis.disconnect();
        await db.drop();
        vi.unstubAllEnvs();
      }
    }
    // Its own database and app: give setup room when the machine is busy.
  }, 30_000);
});
