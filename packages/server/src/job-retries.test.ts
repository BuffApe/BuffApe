// Durable jobs: a job's writes commit with its done mark or not at all, a failing job tries again
// after a wait (five tries by default) and then waits in the dead-letter list, where it is run
// again or dropped, and two workers never run one job, or one tick of a schedule, twice.
import { defineMigration } from '@buffcore/db';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type App, createApp } from './app.ts';
import {
  DEAD_JOB_DAYS,
  deadJobs,
  dropDeadJobsNaming,
  dropJob,
  dropOldDeadJobs,
  retryJob,
} from './dead-jobs.ts';
import { enqueue, scheduleJobs } from './jobs.ts';
import { RETRY_WAITS_S } from './jobs-table.ts';
import { defineModule } from './module.ts';
import { createTestApp, drainJobs, queuedJobs, type TestApp } from './testing.ts';
import { runJobs } from './worker.ts';

let failWrites = true;
const counted: string[] = [];
const ticks: { key: string; second: number }[] = [];

const retry = defineModule({
  key: 'retry',
  description: 'Jobs that write, fail and count, for testing durable jobs.',
  migrations: [
    defineMigration({
      name: '0001-writes',
      up: 'create table "test_writes" ("job_key" text not null, "note" text not null);',
      down: 'drop table if exists "test_writes";',
    }),
  ],
  jobs: [
    {
      name: 'retry.write',
      async run(payload, ctx) {
        await ctx.em.execute('insert into test_writes (job_key, note) values (?, ?)', [
          ctx.job?.key,
          (payload as { note: string }).note,
        ]);
        if (failWrites) throw new Error('the write failed');
      },
    },
    {
      name: 'retry.twice',
      tries: 2,
      async run() {
        throw new Error('never works, mail to ann@example.com');
      },
    },
    { name: 'retry.count', run: async (_payload, ctx) => void counted.push(ctx.job?.key ?? '') },
  ],
});

const ticker = defineModule({
  key: 'ticker',
  description: 'A job every second, for testing schedules with two workers.',
  jobs: [
    {
      name: 'ticker.tick',
      every: '* * * * * *',
      run: async (_payload, ctx) =>
        void ticks.push({ key: ctx.job?.key ?? '', second: Math.floor(Date.now() / 1000) }),
    },
  ],
});

/** Time passes: every waiting job may run now. */
const due = (app: App) =>
  app.orm.em.fork().execute(`update buffcore_jobs set run_at = now() where state = 'waiting'`);
const writes = (app: App) =>
  app.orm.em.fork().execute<{ job_key: string }[]>('select job_key from test_writes');
const seconds = (from: Date, to: Date) => Math.round((to.getTime() - from.getTime()) / 1000);

describe('durable jobs', () => {
  let t: TestApp;
  beforeAll(async () => {
    t = await createTestApp({ modules: [retry] });
  });
  afterAll(() => t.close());

  it("commits a job's writes with its done mark, and rolls them back when it fails", async () => {
    failWrites = true;
    await enqueue(t.app.ctx(), 'retry.write', { note: 'once' });
    await expect(drainJobs(t.app)).rejects.toThrow('the write failed');
    expect(await writes(t.app)).toEqual([]);
    const [waiting] = await queuedJobs(t.app, 'retry.write');
    expect(waiting).toMatchObject({ state: 'waiting', attempts: 1 });
    failWrites = false;
    await due(t.app);
    await drainJobs(t.app);
    // One write, under the key the job had on its first try.
    expect(await writes(t.app)).toEqual([{ job_key: waiting?.id }]);
    expect(await queuedJobs(t.app, 'retry.write')).toEqual([]);
  });

  it('queues a job with the write that caused it: never when that rolls back', async () => {
    const ctx = t.app.ctx();
    await ctx.em
      .transactional(async (em) => {
        await enqueue({ ...ctx, em }, 'retry.count');
        throw new Error('the request failed');
      })
      .catch(() => undefined);
    expect(await queuedJobs(t.app, 'retry.count')).toEqual([]);
    await ctx.em.transactional((em) => enqueue({ ...ctx, em }, 'retry.count'));
    expect(await queuedJobs(t.app, 'retry.count')).toHaveLength(1);
    await drainJobs(t.app);
  });

  it('tries five times, waiting longer each time, then waits in the dead-letter list', async () => {
    failWrites = true;
    await enqueue(t.app.ctx(), 'retry.write', { note: 'never' }, { key: 'w1' });
    const waits: number[] = [];
    for (let attempt = 1; attempt <= 5; attempt++) {
      const before = new Date();
      await expect(drainJobs(t.app)).rejects.toThrow('the write failed');
      const [job] = await queuedJobs(t.app, 'retry.write');
      expect(job?.attempts).toBe(attempt);
      if (job?.state === 'waiting') waits.push(seconds(before, job.runAt));
      await due(t.app);
    }
    // A minute, 5, 30 and 120 (give or take the database's clock against this one's).
    expect(waits.map((w, i) => Math.abs(w - (RETRY_WAITS_S[i] ?? 0)) < 5)).toEqual([
      true,
      true,
      true,
      true,
    ]);
    const [dead] = await deadJobs(t.app);
    expect(dead).toMatchObject({
      name: 'retry.write',
      key: 'w1',
      payload: { note: 'never' },
      attempts: 5,
      lastError: 'the write failed',
    });
    // Dead jobs never run; nothing was written.
    await drainJobs(t.app);
    expect(await writes(t.app)).toHaveLength(1);

    // Run again: it is waiting, with its tries afresh, and this time it works.
    failWrites = false;
    expect(await retryJob(t.app, dead?.id ?? '')).toMatchObject({ id: dead?.id });
    expect(await queuedJobs(t.app, 'retry.write')).toMatchObject([
      { state: 'waiting', attempts: 0 },
    ]);
    await drainJobs(t.app);
    expect((await writes(t.app)).map((w) => w.job_key)).toContain(dead?.id);
    expect(await deadJobs(t.app)).toEqual([]);
  });

  it('takes a job’s own number of tries, keeps its error scrubbed, and drops it', async () => {
    await enqueue(t.app.ctx(), 'retry.twice', {}, { key: 'k' });
    await expect(drainJobs(t.app)).rejects.toThrow('never works');
    await due(t.app);
    await expect(drainJobs(t.app)).rejects.toThrow('never works');
    const [dead] = await deadJobs(t.app);
    expect(dead).toMatchObject({ attempts: 2, lastError: 'never works, mail to [email]' });
    // Queued again meanwhile: running the dead one again is refused, dropping it isn't.
    await enqueue(t.app.ctx(), 'retry.twice', {}, { key: 'k' });
    await expect(retryJob(t.app, dead?.id ?? '')).rejects.toThrow('drop');
    expect(await dropJob(t.app, dead?.id ?? '')).toMatchObject({ id: dead?.id });
    await expect(dropJob(t.app, dead?.id ?? '')).rejects.toThrow('No job with ID');
    await expect(retryJob(t.app, 'not-an-id')).rejects.toThrow('No job with ID');
    await t.app.orm.em.fork().execute('delete from buffcore_jobs');
  });

  it(`drops dead jobs ${DEAD_JOB_DAYS} days after their last try, and those that name an ID`, async () => {
    const person = '01928c6e-7b52-7cc4-9a51-0f4f2a1b3c4d';
    const asked = t.app.ctx({ actor: { kind: 'member', id: person } });
    for (const key of ['old', 'kept']) await enqueue(t.app.ctx(), 'retry.twice', {}, { key });
    await enqueue(asked, 'retry.twice', {}, { key: 'theirs' });
    await expect(drainJobs(t.app)).rejects.toThrow('never works');
    await due(t.app);
    await expect(drainJobs(t.app)).rejects.toThrow('never works');
    const em = t.app.orm.em.fork();
    await em.execute(
      `update buffcore_jobs set failed_at = now() - ? * interval '1 day' where key = 'old'`,
      [DEAD_JOB_DAYS + 1],
    );
    await dropOldDeadJobs(em);
    await expect(dropDeadJobsNaming(em, ['not-an-id'])).rejects.toThrow('is not one');
    await dropDeadJobsNaming(em, [person.toUpperCase()]);
    expect((await deadJobs(t.app)).map((j) => j.key)).toEqual(['kept']);
    await em.execute('delete from buffcore_jobs');
  });

  it('drops a dead job that carries a deleted account', async () => {
    const account = '01928c6e-7b52-7cc4-9a51-0f4f2a1b3c4e';
    for (const key of ['bound', 'free']) await enqueue(t.app.ctx(), 'retry.twice', {}, { key });
    await expect(drainJobs(t.app)).rejects.toThrow('never works');
    await due(t.app);
    await expect(drainJobs(t.app)).rejects.toThrow('never works');
    const em = t.app.orm.em.fork();
    await em.execute('update buffcore_jobs set account_id = ? where key = ?', [account, 'bound']);
    await dropDeadJobsNaming(em, [account]);
    expect((await deadJobs(t.app)).map((j) => j.key)).toEqual(['free']);
    await em.execute('delete from buffcore_jobs');
  });

  it('sends a job whose worker stopped during its last try to the dead-letter list', async () => {
    await enqueue(t.app.ctx(), 'retry.count');
    // Its fifth try was claimed, and its worker never finished it.
    await t.app.orm.em.fork().execute(`update buffcore_jobs set attempts = 5, run_at = now()`);
    counted.length = 0;
    await expect(drainJobs(t.app)).rejects.toThrow('The worker stopped while job "retry.count"');
    expect(counted).toEqual([]);
    const [dead] = await deadJobs(t.app);
    expect(dead).toMatchObject({ name: 'retry.count', attempts: 6 });
    await dropJob(t.app, dead?.id ?? '');
  });
});

describe('two workers', () => {
  let t: TestApp;
  let other: App;
  beforeAll(async () => {
    t = await createTestApp({ modules: [retry, ticker] });
    // A second worker: its own process would have its own connections to the same database.
    other = await createApp({ product: t.app.product, env: t.app.env, modules: [retry, ticker] });
  });
  afterAll(async () => {
    await other.close();
    await t.close();
  });

  it('never run the same job twice', async () => {
    counted.length = 0;
    const ctx = t.app.ctx();
    await ctx.em.transactional(async (em) => {
      for (let i = 0; i < 40; i++) await enqueue({ ...ctx, em }, 'retry.count');
    });
    const runners = [t.app, other].map((app) => runJobs(app, { concurrency: 3, pollMs: 10 }));
    for (let i = 0; i < 300 && counted.length < 40; i++)
      await new Promise((resolve) => setTimeout(resolve, 20));
    await Promise.all(runners.map((r) => r.stop()));
    expect(counted).toHaveLength(40);
    expect(new Set(counted).size).toBe(40);
  }, 20_000);

  it('never run the same tick of a schedule twice', async () => {
    await Promise.all([scheduleJobs(t.app), scheduleJobs(other)]);
    expect(await queuedJobs(t.app, 'ticker.tick')).toHaveLength(1);
    ticks.length = 0;
    const runners = [t.app, other].map((app) => runJobs(app, { concurrency: 2, pollMs: 10 }));
    await new Promise((resolve) => setTimeout(resolve, 3500));
    await Promise.all(runners.map((r) => r.stop()));
    expect(ticks.length).toBeGreaterThanOrEqual(2);
    expect(new Set(ticks.map((tick) => tick.key)).size).toBe(ticks.length);
    expect(new Set(ticks.map((tick) => tick.second)).size).toBe(ticks.length);
    // One tick still waits for the next second.
    expect(await queuedJobs(t.app, 'ticker.tick')).toHaveLength(1);
  }, 20_000);
});
