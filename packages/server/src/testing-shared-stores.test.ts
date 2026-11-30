import { randomBytes } from 'node:crypto';
import { ok, route } from '@buffcore/contracts';
import { MikroORM } from '@buffcore/db';
import { createTestDatabase } from '@buffcore/db/testing';
import { Redis } from 'ioredis';
import { beforeAll, expect, it, vi } from 'vitest';
import { enqueue } from './jobs.ts';
import { defineModule, handle } from './module.ts';
import {
  anotherInstance,
  clearTestRedis,
  createTestApp,
  drainJobs,
  type TestApp,
  testEnv,
  testRedisKeys,
  trackTestRedis,
} from './testing.ts';

// Exercise the first-call sweep on an empty simulated catalog, not other lanes' leftovers.
// The database tests cover sweep decisions; these integration tests cover shared Redis.
beforeAll(async () => {
  const execute = vi.fn().mockResolvedValue([]);
  const init = vi.spyOn(MikroORM, 'init').mockResolvedValue({
    em: { execute },
    close: vi.fn(),
  } as never);
  try {
    await (await createTestDatabase(testEnv().DATABASE_URL)).drop();
  } finally {
    init.mockRestore();
  }
});

const ping = route({
  name: 'ping',
  method: 'GET',
  path: '/v1/ping',
  access: 'public',
  response: ok,
});
const shared = defineModule({
  key: 'shared',
  description: 'Exercises shared test stores.',
  routes: [handle(ping, async () => ({ ok: true }))],
  jobs: [
    {
      name: 'shared.write',
      run: async (_, ctx) => {
        await ctx.app.redis.set(`${ctx.app.keyPrefix}job`, 'done');
      },
    },
  ],
});

async function closeSharedRedisTest(
  admin: Redis,
  user: string,
  prefix: string,
  t?: Pick<TestApp, 'close'>,
  second?: Pick<TestApp, 'close'>,
): Promise<void> {
  try {
    try {
      await second?.close();
    } finally {
      await t?.close();
    }
  } finally {
    try {
      await admin.del(`${prefix}sibling`);
    } finally {
      try {
        await admin.call('ACL', 'DELUSER', user);
      } finally {
        admin.disconnect();
      }
    }
  }
}

it.each(['first', 'second'])(
  'removes the Redis ACL user even when the %s app fails to close',
  async (which) => {
    const error = new Error('close failed');
    const first = { close: vi.fn().mockResolvedValue(undefined) };
    const second = { close: vi.fn().mockResolvedValue(undefined) };
    (which === 'first' ? first : second).close.mockRejectedValueOnce(error);
    const admin = { del: vi.fn(), call: vi.fn(), disconnect: vi.fn() };
    await expect(
      closeSharedRedisTest(admin as unknown as Redis, 'throwaway-user', 'test:', first, second),
    ).rejects.toBe(error);
    expect(first.close).toHaveBeenCalledOnce();
    expect(second.close).toHaveBeenCalledOnce();
    expect(admin.call).toHaveBeenCalledWith('ACL', 'DELUSER', 'throwaway-user');
    expect(admin.disconnect).toHaveBeenCalledOnce();
  },
);

it('takes the product prefix from the environment, with explicit test overrides first', () => {
  vi.stubEnv('APE_REDIS_PREFIX', 'shared-process:');
  try {
    expect(testEnv().APE_REDIS_PREFIX).toBe('shared-process:');
    expect(testEnv({ APE_REDIS_PREFIX: 'explicit:' }).APE_REDIS_PREFIX).toBe('explicit:');
  } finally {
    vi.unstubAllEnvs();
  }
});

it('stays beneath a restricted Redis user prefix and removes every touched key', async () => {
  const admin = new Redis(testEnv().REDIS_URL);
  const id = randomBytes(8).toString('hex');
  // The longest allowed product prefix still leaves room for test isolation.
  const prefix = `shared:${id}:${'x'.repeat(39)}:`;
  const user = `test-${id}`;
  const password = randomBytes(16).toString('hex');
  let t: TestApp | undefined;
  let second: TestApp | undefined;
  try {
    await admin.call(
      'ACL',
      'SETUSER',
      user,
      'on',
      `>${password}`,
      `~${prefix}*`,
      `&${prefix}*`,
      '+@all',
      '-keys',
      '-scan',
      '-flushdb',
      '-flushall',
      '-config',
      '-debug',
      '-script|flush',
    );
    const url = new URL(testEnv().REDIS_URL);
    url.username = user;
    url.password = password;
    await admin.set(`${prefix}sibling`, 'keep');
    t = await createTestApp({
      modules: [shared],
      env: { REDIS_URL: url.href, APE_REDIS_PREFIX: prefix },
    });
    const { app } = t;
    expect(app.keyPrefix).toMatch(new RegExp(`^${prefix}test:[a-f0-9]{8}:$`));
    const isolated = await createTestApp({
      modules: [],
      env: { REDIS_URL: url.href, APE_REDIS_PREFIX: prefix },
    });
    expect(isolated.app.keyPrefix).not.toBe(app.keyPrefix);
    await isolated.close();
    await app.redis.set(`${app.keyPrefix}direct`, 'yes');
    await app.redis.pipeline().set(`${app.keyPrefix}pipeline`, 'yes').exec();
    await app.redis.multi().set(`${app.keyPrefix}transaction`, 'yes').exec();
    await app.redis.eval("return redis.call('set', KEYS[1], 'yes')", 1, `${app.keyPrefix}script`);
    const child = app.redis.duplicate({ keyPrefix: app.keyPrefix });
    await child.set(Buffer.from('duplicate'), 'yes');
    expect(await app.redis.get(`${prefix}sibling`)).toBe('keep');
    child.disconnect();
    second = await anotherInstance(t, [shared]);
    await second.app.redis.set(`${app.keyPrefix}second`, 'yes');
    await second.close();
    second = undefined;
    expect((await t.server.inject({ url: '/v1/ping' })).statusCode).toBe(200);
    await enqueue(app.ctx(), 'shared.write');
    await drainJobs(app);
    const keys = await testRedisKeys(app.redis, `${app.keyPrefix}*`);
    expect(keys).toEqual(
      expect.arrayContaining(
        ['direct', 'pipeline', 'transaction', 'script', 'duplicate', 'second', 'job'].map(
          (suffix) => `${app.keyPrefix}${suffix}`,
        ),
      ),
    );
    const testPrefix = app.keyPrefix;
    await t.close();
    t = undefined;
    const remaining: string[] = [];
    let cursor = '0';
    do {
      const [next, found] = await admin.scan(cursor, 'MATCH', `${testPrefix}*`, 'COUNT', 1000);
      remaining.push(...found);
      cursor = next;
    } while (cursor !== '0');
    expect(remaining).toEqual([]);
    expect(await admin.get(`${prefix}sibling`)).toBe('keep');
  } finally {
    await closeSharedRedisTest(admin, user, prefix, t, second);
  }
}, 30_000);

it('clears recorded keys in batches and handles empty, expired and unmatched keys', async () => {
  const redis = new Redis(testEnv().REDIS_URL);
  const prefix = `test:${randomBytes(8).toString('hex')}:`;
  await clearTestRedis(redis);
  expect(await testRedisKeys(redis)).toEqual([]);
  trackTestRedis(redis, prefix);
  trackTestRedis(redis, prefix);
  const send = vi.spyOn(redis, 'sendCommand');
  try {
    await clearTestRedis(redis);
    expect(send).not.toHaveBeenCalled();
    await redis.mset(...Array.from({ length: 501 }, (_, i) => [`${prefix}${i}`, 'yes']).flat());
    await redis.set(`${prefix}expired`, 'yes');
    await redis.del(`${prefix}expired`);
    expect(await testRedisKeys(redis, `${prefix}missing*`)).toEqual([]);
    expect(await testRedisKeys(redis)).toHaveLength(501);
    send.mockClear();
    await clearTestRedis(redis);
    expect(send.mock.calls.filter(([cmd]) => cmd.name === 'del')).toHaveLength(2);
    expect(await testRedisKeys(redis)).toEqual([]);
  } finally {
    await clearTestRedis(redis);
    redis.disconnect();
  }
});
