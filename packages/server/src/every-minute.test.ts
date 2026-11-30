// Every minute on the API, one instance answers `server.everyMinute` (a short Redis lock), and an
// answer that fails never reaches the API.
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { everyMinute, startEveryMinute } from './every-minute.ts';
import { defineModule } from './module.ts';
import { anotherInstance, createTestApp, type TestApp } from './testing.ts';

const calls: string[] = [];
const fails = { now: false };

const watcher = defineModule({
  key: 'watcher',
  description: 'Counts the minute ticks it answers, and may fail.',
  hooks: {
    'server.everyMinute': async (app) => {
      calls.push(app.keyPrefix);
      if (fails.now) throw new Error('the watch broke');
    },
  },
});

describe('every minute', () => {
  let a: TestApp;
  let b: TestApp;
  beforeAll(async () => {
    a = await createTestApp({ modules: [watcher] });
    b = await anotherInstance(a, [watcher]);
  });
  afterAll(async () => {
    await b?.close();
    await a?.close();
  });

  it('two API instances in the same minute: one answers', async () => {
    await Promise.all([everyMinute(a.app), everyMinute(b.app)]);
    await everyMinute(a.app);
    expect(calls).toEqual([a.app.keyPrefix]);
    // The lock lapses before the next minute's tick.
    await a.app.redis.del(`${a.app.keyPrefix}every-minute`);
    await everyMinute(b.app);
    expect(calls).toHaveLength(2);
  });

  it('an answer that throws is logged, never thrown into the API', async () => {
    await a.app.redis.del(`${a.app.keyPrefix}every-minute`);
    fails.now = true;
    await expect(everyMinute(a.app)).resolves.toBeUndefined();
    expect(calls).toHaveLength(3);
  });

  it('ticks every minute until stopped', async () => {
    await a.app.redis.del(`${a.app.keyPrefix}every-minute`);
    fails.now = false;
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    try {
      const minute = startEveryMinute(a.app);
      vi.advanceTimersByTime(60_000);
      await minute.stop();
      vi.advanceTimersByTime(60_000);
    } finally {
      vi.useRealTimers();
    }
    expect(calls).toHaveLength(4);
  });
});
