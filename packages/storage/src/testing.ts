import { randomBytes } from 'node:crypto';
import { createStorage, ensureBucket, type Storage, type StorageEnv } from './index.ts';

/** The local RustFS from the Docker services, with its development keys. */
export function testStorageEnv(overrides: Partial<StorageEnv> = {}): StorageEnv {
  return {
    APE_S3_ENDPOINT: process.env.APE_S3_ENDPOINT ?? 'http://localhost:4390',
    APE_S3_REGION: 'us-east-1',
    APE_S3_BUCKET: process.env.APE_S3_BUCKET ?? 'buffcore',
    APE_S3_ACCESS_KEY: process.env.APE_S3_ACCESS_KEY ?? 'buffcore-dev',
    APE_S3_SECRET_KEY: process.env.APE_S3_SECRET_KEY ?? 'buffcore-dev-secret',
    ...overrides,
  };
}

/**
 * Storage for one test: the local bucket (made if it isn't there), every key under a random
 * prefix so tests sharing RustFS don't meet. `drop()` removes what the test left.
 */
export async function createTestStorage(env = testStorageEnv()) {
  await ensureBucket(env);
  const base = createStorage(env);
  const prefix = `test-${randomBytes(5).toString('hex')}/`;
  const storage: Storage = {
    put: (key, body, options) => base.put(prefix + key, body, options),
    putStream: (key, body, options) => base.putStream(prefix + key, body, options),
    get: (key) => base.get(prefix + key),
    remove: (key) => base.remove(prefix + key),
    list: async (p) =>
      (await base.list(prefix + p)).map((o) => ({ ...o, key: o.key.slice(prefix.length) })),
    removePrefix: (p) => base.removePrefix(prefix + p),
  };
  return { storage, env, prefix, drop: () => base.removePrefix(prefix) };
}
