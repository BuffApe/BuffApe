/**
 * `@buffcore/storage`: private object storage over S3 (RustFS in development, a bucket in
 * production). Objects are never public: the API reads them and serves them to who may see them.
 * Every request is signed with the environment's keys; there are no public or presigned URLs.
 */
import { putStream } from './multipart.ts';
import { connect, errorOf, expectOk, listPages, type StorageEnv, type StoredObject } from './s3.ts';

export { PART_BYTES } from './multipart.ts';
export { type StorageEnv, StorageError, type StoredObject } from './s3.ts';

export interface Storage {
  /** Store an object under a key, e.g. `uploads/<id>/processed`, replacing any earlier one. */
  put(key: string, body: Uint8Array, options?: { type?: string }): Promise<void>;
  /**
   * Store a stream of unknown length under a key, holding one part (`PART_BYTES`) in memory at a
   * time, e.g. a backup. A failed one leaves no part behind.
   */
  putStream(
    key: string,
    body: AsyncIterable<Uint8Array>,
    options?: { type?: string },
  ): Promise<void>;
  /** The object as a stream, or null when there is none. */
  get(key: string): Promise<ReadableStream<Uint8Array> | null>;
  /** Remove an object; one that isn't there is not an error. */
  remove(key: string): Promise<void>;
  /**
   * Every object whose key starts with the prefix, in key order: its key, size and when the bucket
   * stored it. End the prefix with `/`, or `uploads/1` also lists `uploads/10`.
   */
  list(prefix: string): Promise<StoredObject[]>;
  /**
   * Remove every object whose key starts with the prefix, e.g. `accounts/<id>/`. End the prefix
   * with `/`, or `uploads/1` also takes `uploads/10`. An empty prefix is refused.
   */
  removePrefix(prefix: string): Promise<void>;
}

/** Objects removed at once while clearing a prefix. */
const AT_ONCE = 16;

/**
 * Storage for the bucket in the environment. A request that fails throws a `StorageError`; a
 * missing object is the only failure that isn't one (`get` returns null).
 */
export function createStorage(env: StorageEnv): Storage {
  const send = connect(env);

  const storage: Storage = {
    async put(key, body, options) {
      await expectOk('put', await send('put', 'PUT', key, { body, type: options?.type }));
    },

    putStream: (key, body, options) => putStream(send, key, body, options?.type),

    async get(key) {
      const res = await send('get', 'GET', key);
      if (res.ok) return res.body ?? new Blob([]).stream();
      const error = await errorOf('get', res);
      // A missing bucket is also a 404; it must not look like a missing object.
      if (error.code === 'NoSuchKey') return null;
      throw error;
    },

    async remove(key) {
      const res = await send('remove', 'DELETE', key);
      if (res.ok) return void (await res.body?.cancel());
      // S3 answers 204 for an object that isn't there; some services answer 404 NoSuchKey.
      const error = await errorOf('remove', res);
      if (error.code !== 'NoSuchKey') throw error;
    },

    async list(prefix) {
      const objects: StoredObject[] = [];
      for await (const page of listPages(send, prefix)) objects.push(...page);
      return objects;
    },

    async removePrefix(prefix) {
      if (!prefix)
        throw new Error('removePrefix needs a prefix: an empty one would clear the bucket.');
      for await (const page of listPages(send, prefix)) {
        for (let i = 0; i < page.length; i += AT_ONCE) {
          await Promise.all(page.slice(i, i + AT_ONCE).map((o) => storage.remove(o.key)));
        }
      }
    },
  };
  return storage;
}

/** Whether the bucket answers to the environment's keys: `/health` asks this. Throws when not. */
export async function checkBucket(env: StorageEnv): Promise<void> {
  await expectOk('check bucket', await connect(env)('check bucket', 'HEAD', null));
}

/**
 * Create the bucket if it isn't there. Development and tests call this (a fresh RustFS has no
 * bucket); production's bucket comes with its infrastructure, and a missing one is an error.
 */
export async function ensureBucket(env: StorageEnv): Promise<void> {
  const send = connect(env);
  const exists = async () => {
    const res = await send('check bucket', 'HEAD', null);
    await res.body?.cancel();
    return res.ok;
  };
  if (await exists()) return;
  const res = await send('create bucket', 'PUT', null);
  if (res.ok) return void (await res.body?.cancel());
  const error = await errorOf('create bucket', res);
  // Another process may have created it a moment ago.
  if (!(await exists())) throw error;
}
