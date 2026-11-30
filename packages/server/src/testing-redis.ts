import { Command, type Redis } from 'ioredis';

const touched = new WeakMap<Redis, Set<string>>();

/** Record actual, prefixed command keys, including pipelines, scripts and duplicates. */
export function trackTestRedis(redis: Redis, prefix: string, sharedWith?: Redis): void {
  if (touched.has(redis)) return;
  const keys = (sharedWith && touched.get(sharedWith)) || new Set<string>();
  touched.set(redis, keys);
  const send = redis.sendCommand.bind(redis);
  redis.sendCommand = (command, ...args) => {
    for (const key of command.getKeys()) {
      const name = key.toString();
      if (name.startsWith(prefix)) keys.add(name);
    }
    return send(command, ...args);
  };
  const duplicate = redis.duplicate.bind(redis);
  redis.duplicate = (...args) => {
    const child = duplicate(...args);
    trackTestRedis(child, prefix, redis);
    return child;
  };
}

/** Live keys touched by this test's connections; `*` matches any part of a key. No keyspace scan. */
export async function testRedisKeys(redis: Redis, pattern = '*'): Promise<string[]> {
  const match = new RegExp(
    `^${pattern
      .split('*')
      .map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
      .join('.*')}$`,
  );
  const keys = [...(touched.get(redis) ?? [])].filter((key) => match.test(key));
  const live = await Promise.all(
    keys.map((key) => redis.sendCommand(new Command('exists', [key]))),
  );
  return keys.filter((_, i) => live[i] === 1);
}

/** Delete only this test's recorded keys, using their wire names even with ioredis keyPrefix. */
export async function clearTestRedis(redis: Redis): Promise<void> {
  const keys = [...(touched.get(redis) ?? [])];
  for (let i = 0; i < keys.length; i += 500) {
    await redis.sendCommand(new Command('del', keys.slice(i, i + 500)));
  }
}
