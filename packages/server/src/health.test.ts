import { afterEach, describe, expect, it, vi } from 'vitest';
import { check } from './health.ts';
import { createTestApp, type TestApp } from './testing.ts';

describe('/health', () => {
  let t: TestApp | undefined;
  afterEach(async () => {
    await t?.close();
    t = undefined;
  });

  it('says what it checked: the database, Redis and the bucket', async () => {
    t = await createTestApp({ modules: [] });
    const res = await t.server.inject({ url: '/health' });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({
      status: 'ok',
      checks: { database: 'ok', redis: 'ok', storage: 'ok' },
      release: 'dev',
      queue: { waiting: 0, oldestWaitSeconds: 0 },
    });
  });

  it("says how many ready jobs wait for a worker and how long the oldest has, never a running or later one's", async () => {
    t = await createTestApp({ modules: [] });
    const em = t.app.orm.em.fork();
    const job = (runAt: string, state = 'waiting') =>
      em.execute(
        `insert into buffcore_jobs (id, name, payload, locale, state, run_at) values (gen_random_uuid(), 'made-up', '{}', 'en', ?, ${runAt})`,
        [state],
      );
    await job("now() - interval '90 seconds'");
    await job("now() - interval '5 seconds'");
    // Later (a retry's wait, or a claimed job's), and the dead-letter list: not waiting for a worker.
    await job("now() + interval '1 minute'");
    await job("now() - interval '1 hour'", 'dead');
    const { queue } = (await t.server.inject({ url: '/health' })).json();
    expect(queue.waiting).toBe(2);
    expect(queue.oldestWaitSeconds).toBeGreaterThanOrEqual(90);
    expect(queue.oldestWaitSeconds).toBeLessThan(120);
    // Unknown when it can't be read, and never unhealthy for it.
    await em.execute('alter table buffcore_jobs rename to buffcore_jobs_away');
    const unknown = await t.server.inject({ url: '/health' });
    await em.execute('alter table buffcore_jobs_away rename to buffcore_jobs');
    expect(unknown.statusCode).toBe(200);
    expect(unknown.json().queue).toBeNull();
  });

  it('is down, with 503, when the bucket is not there; no bucket set up is not checked', async () => {
    t = await createTestApp({ modules: [], env: { APE_S3_BUCKET: 'no-such-bucket-for-health' } });
    const down = await t.server.inject({ url: '/health' });
    expect(down.statusCode).toBe(503);
    expect(down.json()).toMatchObject({
      status: 'down',
      checks: { database: 'ok', redis: 'ok', storage: 'down' },
    });
    await t.close();
    t = await createTestApp({ modules: [], env: { APE_S3_ACCESS_KEY: '' } });
    expect((await t.server.inject({ url: '/health' })).json().checks).toEqual({
      database: 'ok',
      redis: 'ok',
    });
    // Two apps, each on its own new database: setup's room (hookTimeout), not a test's.
  }, 30_000);

  it('is down when a check fails or does not answer in time, never ok', async () => {
    t = await createTestApp({ modules: [] });
    vi.spyOn(t.app.redis, 'ping').mockImplementation(() => new Promise(() => {}) as never);
    const res = await t.server.inject({ url: '/health' });
    expect(res.statusCode).toBe(503);
    expect(res.json().checks).toMatchObject({ database: 'ok', redis: 'down' });
    vi.restoreAllMocks();
  }, 10_000);
});

describe('a health check', () => {
  it('is ok only when it ran and passed in time', async () => {
    expect(await check(async () => 'yes')).toBe('ok');
    expect(await check(async () => Promise.reject(new Error('no')))).toBe('down');
    expect(await check(() => new Promise(() => {}), 10)).toBe('down');
  });
});
