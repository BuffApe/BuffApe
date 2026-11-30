// A subscriber survives a crash and a retry without a double effect, on a real worker process: the
// worker is killed in the middle of the job, after its database write and its outside call; a new
// worker runs the job again. Its database effect commits once (the first try's rolled back with
// the crash) and its outside effect happens once (both tries asked under the same `ctx.job.key`).
import { type ChildProcess, spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { uuidv7 } from '@buffcore/db';
import { clearTestRedis, createTestApp, queuedJobs, type TestApp } from '@buffcore/server/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import events from './manifest.ts';
import { emit } from './service.ts';
import { crashModule, linesOf } from './test/crash-module.ts';

const dir = mkdtempSync(join(tmpdir(), 'ape-crash-'));
const WORKER = resolve(import.meta.dirname, 'test', 'crash-worker.ts');

/** Wait until `done` answers true, looking every 100 ms, for at most `ms`. */
async function until(what: string, done: () => boolean | Promise<boolean>, ms = 30_000) {
  for (const end = Date.now() + ms; Date.now() < end; ) {
    if (await done()) return;
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error(`Gave up waiting: ${what}`);
}

describe('a subscriber on a real worker', () => {
  let t: TestApp;
  let observer: TestApp['app']['redis'];
  const parentPrefix = `crash:${randomBytes(4).toString('hex')}:`;
  const workers: ChildProcess[] = [];
  /** A worker process of its own, on this test's database. */
  const startWorker = () => {
    const child = spawn(process.execPath, ['--import', 'tsx', WORKER], {
      cwd: resolve(import.meta.dirname, '..', '..'),
      env: {
        ...process.env,
        DATABASE_URL: t.app.env.DATABASE_URL,
        CRASH_DIR: dir,
        APE_REDIS_PREFIX: parentPrefix,
        CRASH_REDIS_PREFIX: t.app.keyPrefix,
      },
      stdio: 'ignore',
    });
    workers.push(child);
    return child;
  };
  /** Kill it outright, as a crash or a pulled plug would: no shutdown runs. */
  const kill = (child: ChildProcess) =>
    new Promise<void>((done) => {
      if (child.exitCode !== null || child.signalCode !== null) return done();
      child.once('exit', () => done());
      child.kill('SIGKILL');
    });
  const effects = () =>
    t.app.orm.em
      .fork()
      .execute<{ job_key: string; thing_id: string }[]>('select * from crash_effects');

  beforeAll(async () => {
    t = await createTestApp({
      modules: [events, crashModule(dir)],
      env: { APE_REDIS_PREFIX: parentPrefix },
    });
    vi.spyOn(t.app.redis, 'keys').mockRejectedValue(new Error('KEYS is refused'));
    observer = t.app.redis.duplicate();
    await observer.hset(`${parentPrefix}heartbeats`, 'development', 'keep');
  });
  afterAll(async () => {
    for (const child of workers) await kill(child);
    try {
      // Reading the known worker key records it for the same cleanup as in-process commands.
      expect(await t.app.redis.hexists(`${t.app.keyPrefix}heartbeats`, 'worker')).toBe(1);
      await clearTestRedis(t.app.redis);
      await t.close();
      expect(await observer.hgetall(`${parentPrefix}heartbeats`)).toEqual({ development: 'keep' });
      expect(await observer.exists(`${t.app.keyPrefix}heartbeats`)).toBe(0);
    } finally {
      await observer.del(`${parentPrefix}heartbeats`);
      observer.disconnect();
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('runs again after a crash, and its database and outside effects happen once', async () => {
    const thing = uuidv7();
    await emit(t.app.ctx(), 'thing_done', { subject: { type: 'thing', id: thing } });
    const [delivery] = await queuedJobs(t.app, 'crash.on_done');
    const key = delivery?.id as string;

    // The first worker writes, asks the outside service, and dies before its transaction ends.
    const first = startWorker();
    await until('the first try to hang', () => existsSync(join(dir, 'hung')));
    await kill(first);
    expect(linesOf(dir, 'sent.log')).toEqual([key]);
    expect(await effects()).toEqual([]);
    expect(await queuedJobs(t.app, 'crash.on_done')).toMatchObject([
      { id: key, state: 'waiting', attempts: 1 },
    ]);

    // Its wait passes; a new worker runs it again, under the same key.
    await t.app.orm.em.fork().execute('update buffcore_jobs set run_at = now()');
    const second = startWorker();
    await until('the second try to finish', async () => !(await queuedJobs(t.app)).length);
    await kill(second);

    expect(linesOf(dir, 'runs.log')).toEqual([key, key]);
    expect(await effects()).toEqual([{ job_key: key, thing_id: thing }]);
    expect(linesOf(dir, 'sent.log')).toEqual([key]);
  }, 90_000);
});
