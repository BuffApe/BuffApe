import { randomBytes } from 'node:crypto';
import { AwsClient } from 'aws4fetch';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createStorage, ensureBucket, StorageError } from './index.ts';
import { createTestStorage, testStorageEnv } from './testing.ts';

const bytes = (text: string) => new TextEncoder().encode(text);
const readAll = async (stream: ReadableStream<Uint8Array> | null) => {
  expect(stream).not.toBeNull();
  return new Uint8Array(await new Response(stream).arrayBuffer());
};
const readText = async (stream: ReadableStream<Uint8Array> | null) =>
  new TextDecoder().decode(await readAll(stream));

describe('storage on the local RustFS', () => {
  let t: Awaited<ReturnType<typeof createTestStorage>>;
  beforeEach(async () => {
    t = await createTestStorage();
  });
  afterEach(async () => {
    await t.drop();
  });

  const objectUrl = (key: string) =>
    `${t.env.APE_S3_ENDPOINT}/${t.env.APE_S3_BUCKET}/${t.prefix}${key}`;
  const signed = () =>
    new AwsClient({
      accessKeyId: t.env.APE_S3_ACCESS_KEY as string,
      secretAccessKey: t.env.APE_S3_SECRET_KEY as string,
      service: 's3',
      region: t.env.APE_S3_REGION,
    });

  it('puts an object, reads it back as a stream and removes it', async () => {
    await t.storage.put('uploads/1/processed', bytes('hello'));
    expect(await readText(await t.storage.get('uploads/1/processed'))).toBe('hello');
    await t.storage.put('uploads/1/processed', bytes('replaced'));
    expect(await readText(await t.storage.get('uploads/1/processed'))).toBe('replaced');
    await t.storage.remove('uploads/1/processed');
    expect(await t.storage.get('uploads/1/processed')).toBeNull();
  });

  it('keeps the type it is given, and says binary when it is given none', async () => {
    await t.storage.put('typed', bytes('a'), { type: 'application/x-example' });
    await t.storage.put('b', bytes('b'));
    const head = (key: string) => signed().fetch(objectUrl(key), { method: 'HEAD' });
    expect((await head('typed')).headers.get('content-type')).toBe('application/x-example');
    expect((await head('b')).headers.get('content-type')).toBe('application/octet-stream');
  });

  it('stores an empty object and a large one, byte for byte', async () => {
    await t.storage.put('empty', new Uint8Array(0));
    expect((await readAll(await t.storage.get('empty'))).length).toBe(0);

    const big = randomBytes(3 * 1024 * 1024);
    await t.storage.put('big', big);
    expect(Buffer.compare(Buffer.from(await readAll(await t.storage.get('big'))), big)).toBe(0);
  });

  it('handles keys with spaces, accents, plus signs and quotes', async () => {
    const keys = ["exports/o'brien (1) + niña.zip", 'a b/c+d/é.txt', 'x/100%/y&z=1'];
    for (const key of keys) {
      await t.storage.put(key, bytes(key));
      expect(await readText(await t.storage.get(key))).toBe(key);
    }
    await t.storage.removePrefix('exports/');
    expect(await t.storage.get(keys[0] as string)).toBeNull();
    expect(await t.storage.get(keys[1] as string)).not.toBeNull();
  });

  it('says null for a missing object, and removing one is no error', async () => {
    expect(await t.storage.get('never/was')).toBeNull();
    await expect(t.storage.remove('never/was')).resolves.toBeUndefined();
  });

  it('removes every object under a prefix and no others', async () => {
    for (const key of ['one/a', 'one/deep/b', 'one/deep/er/c', 'two/a', 'one2/a']) {
      await t.storage.put(key, bytes(key));
    }
    await t.storage.removePrefix('one/');
    for (const key of ['one/a', 'one/deep/b', 'one/deep/er/c']) {
      expect(await t.storage.get(key)).toBeNull();
    }
    expect(await readText(await t.storage.get('two/a'))).toBe('two/a');
    expect(await readText(await t.storage.get('one2/a'))).toBe('one2/a');
    // Without the slash the prefix reaches the neighbour too, as the docs say.
    await t.storage.removePrefix('one');
    expect(await t.storage.get('one2/a')).toBeNull();
    expect(await t.storage.get('two/a')).not.toBeNull();
  });

  it('lists the objects under a prefix in key order, with their size and when they were stored', async () => {
    const before = Date.now() - 60_000;
    for (const key of ['one/b', 'one/a', 'one/deep/c', 'two/a', 'one2/a']) {
      await t.storage.put(key, bytes(`${key}!`));
    }
    const listed = await t.storage.list('one/');
    expect(listed.map((o) => [o.key, o.bytes])).toEqual([
      ['one/a', 6],
      ['one/b', 6],
      ['one/deep/c', 11],
    ]);
    for (const { at } of listed) {
      expect(at.getTime()).toBeGreaterThan(before);
      expect(at.getTime()).toBeLessThan(Date.now() + 60_000);
    }
    expect(await t.storage.list('none/')).toEqual([]);
  });

  it('clears a prefix of more objects than it removes at once, and an empty one', async () => {
    const keys = Array.from({ length: 40 }, (_, i) => `many/${i}`);
    await Promise.all(keys.map((key) => t.storage.put(key, bytes(key))));
    await t.storage.removePrefix('many/');
    for (const key of keys) expect(await t.storage.get(key)).toBeNull();
    await expect(t.storage.removePrefix('nothing/here/')).resolves.toBeUndefined();
  });

  it('refuses an unsigned read: objects are private', async () => {
    await t.storage.put('secret', bytes('private'));
    const unsigned = await fetch(objectUrl('secret'));
    expect(unsigned.status).toBe(403);
    expect(await unsigned.text()).not.toContain('private');
    expect((await signed().fetch(objectUrl('secret'))).status).toBe(200);
  });

  it('refuses the wrong keys with a StorageError that names no secret', async () => {
    const wrong = createStorage({ ...t.env, APE_S3_SECRET_KEY: 'not-the-secret' });
    const error = await wrong.get('anything').catch((e: unknown) => e);
    expect(error).toBeInstanceOf(StorageError);
    expect(error).toMatchObject({ action: 'get', status: 403 });
    expect(String(error)).not.toContain('not-the-secret');
  });

  it('does not take a missing bucket for a missing object', async () => {
    const lost = createStorage({
      ...t.env,
      APE_S3_BUCKET: `missing-${randomBytes(4).toString('hex')}`,
    });
    await expect(lost.get('a')).rejects.toMatchObject({ code: 'NoSuchBucket', status: 404 });
    await expect(lost.put('a', bytes('a'))).rejects.toMatchObject({ code: 'NoSuchBucket' });
    await expect(lost.remove('a')).rejects.toMatchObject({ code: 'NoSuchBucket' });
    await expect(lost.removePrefix('a/')).rejects.toMatchObject({ code: 'NoSuchBucket' });
    await expect(lost.list('a/')).rejects.toMatchObject({ action: 'list', code: 'NoSuchBucket' });
  });

  it('creates a bucket that is missing, once, even when asked at the same moment', async () => {
    const env = { ...t.env, APE_S3_BUCKET: `test-bucket-${randomBytes(4).toString('hex')}` };
    try {
      await Promise.all([ensureBucket(env), ensureBucket(env), ensureBucket(env)]);
      await ensureBucket(env);
      const storage = createStorage(env);
      await storage.put('k', bytes('v'));
      expect(await readText(await storage.get('k'))).toBe('v');
      await storage.remove('k');
    } finally {
      await signed().fetch(`${env.APE_S3_ENDPOINT}/${env.APE_S3_BUCKET}`, { method: 'DELETE' });
    }
  });
});

describe('storage requests and failures', () => {
  const env = {
    APE_S3_ENDPOINT: 'http://s3.test/',
    APE_S3_REGION: 'eu-west-1',
    APE_S3_BUCKET: 'bkt',
    APE_S3_ACCESS_KEY: 'key-id',
    APE_S3_SECRET_KEY: 'key-secret',
  };

  /** Replace fetch; every request that reaches it is kept. */
  function stubFetch(handler: (request: Request) => Response | Promise<Response>) {
    const requests: Request[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (request: Request) => {
        requests.push(request);
        return handler(request);
      }),
    );
    return requests;
  }
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it('signs every request, puts the bucket in the path and sets no public access', async () => {
    const requests = stubFetch(() => new Response(null, { status: 200 }));
    await createStorage(env).put('a/b c', bytes('x'), { type: 'text/plain' });
    const [request] = requests;
    expect(request?.method).toBe('PUT');
    expect(request?.url).toBe('http://s3.test/bkt/a/b%20c');
    expect(request?.headers.get('authorization')).toMatch(
      /^AWS4-HMAC-SHA256 Credential=key-id\/\d{8}\/eu-west-1\/s3\/aws4_request/,
    );
    expect(request?.headers.get('x-amz-acl')).toBeNull();
  });

  it('uses the bucket on AWS when there is no endpoint', async () => {
    const requests = stubFetch(() => new Response(null, { status: 204 }));
    await createStorage({ ...env, APE_S3_ENDPOINT: undefined }).remove('k/1');
    expect(requests[0]?.url).toBe('https://bkt.s3.eu-west-1.amazonaws.com/k/1');
  });

  it('turns an empty answer into an empty stream', async () => {
    stubFetch(() => new Response(null, { status: 200 }));
    expect((await readAll(await createStorage(env).get('k'))).length).toBe(0);
  });

  it('refuses keys that a URL would fold into another path, before any request', async () => {
    const requests = stubFetch(() => new Response(null, { status: 200 }));
    const storage = createStorage(env);
    for (const key of ['', '/lead', '../up', 'a/../b', 'a/./b', 'a/..']) {
      await expect(storage.put(key, bytes('x'))).rejects.toThrow(/Storage keys/);
      await expect(storage.get(key)).rejects.toThrow(/Storage keys/);
      await expect(storage.remove(key)).rejects.toThrow(/Storage keys/);
    }
    await expect(storage.removePrefix('')).rejects.toThrow(/needs a prefix/);
    expect(requests).toHaveLength(0);
  });

  it('needs both keys', async () => {
    expect(() => createStorage({ ...env, APE_S3_SECRET_KEY: undefined })).toThrow(
      /APE_S3_SECRET_KEY/,
    );
    expect(() => createStorage({ ...env, APE_S3_ACCESS_KEY: '' })).toThrow(/APE_S3_ACCESS_KEY/);
    await expect(ensureBucket({ ...env, APE_S3_ACCESS_KEY: undefined })).rejects.toThrow(
      /APE_S3_ACCESS_KEY/,
    );
  });

  it('follows a listing across pages and reads the keys as S3 wrote them', async () => {
    const page = (keys: string[], next?: string) =>
      `<ListBucketResult>${keys.map((k) => `<Contents><Key>${k}</Key></Contents>`).join('')}<IsTruncated>${
        next ? 'true' : 'false'
      }</IsTruncated>${next ? `<NextContinuationToken>${next}</NextContinuationToken>` : ''}</ListBucketResult>`;
    const requests = stubFetch((request) => {
      if (request.method === 'DELETE') return new Response(null, { status: 204 });
      return new Response(
        new URL(request.url).searchParams.get('continuation-token')
          ? page(['a/c'])
          : page(['a/&amp;b', 'a/&#x41;&#66;', 'a/&lt;&gt;&quot;&apos;'], 'tok&amp;1'),
      );
    });
    await createStorage(env).removePrefix('a/');
    const lists = requests.filter((r) => r.method === 'GET').map((r) => new URL(r.url));
    expect(lists.map((u) => u.searchParams.get('prefix'))).toEqual(['a/', 'a/']);
    expect(lists.map((u) => u.searchParams.get('continuation-token'))).toEqual([null, 'tok&1']);
    const deleted = requests
      .filter((r) => r.method === 'DELETE')
      .map((r) => decodeURIComponent(new URL(r.url).pathname))
      .sort();
    expect(deleted).toEqual(['/bkt/a/&b', '/bkt/a/<>"\'', '/bkt/a/AB', '/bkt/a/c'].sort());
  });

  it('lists across pages, each object with its size and time', async () => {
    const object = (key: string, size: number, at: string) =>
      `<Contents><Key>${key}</Key><LastModified>${at}</LastModified><ETag>&quot;e&quot;</ETag><Size>${size}</Size><StorageClass>STANDARD</StorageClass></Contents>`;
    const requests = stubFetch((request) =>
      new URL(request.url).searchParams.get('continuation-token')
        ? new Response(
            `<ListBucketResult><Prefix>b/</Prefix><MaxKeys>1000</MaxKeys>${object('b/2', 0, '2026-10-12T06:10:00Z')}<IsTruncated>false</IsTruncated></ListBucketResult>`,
          )
        : new Response(
            `<ListBucketResult><Prefix>b/</Prefix><KeyCount>1</KeyCount>${object('b/&amp;1', 1234, '2026-10-13T06:10:00.250Z')}<IsTruncated>true</IsTruncated><NextContinuationToken>t1</NextContinuationToken></ListBucketResult>`,
          ),
    );
    expect(await createStorage(env).list('b/')).toEqual([
      { key: 'b/&1', bytes: 1234, at: new Date('2026-10-13T06:10:00.250Z') },
      { key: 'b/2', bytes: 0, at: new Date('2026-10-12T06:10:00Z') },
    ]);
    expect(requests.map((r) => r.method)).toEqual(['GET', 'GET']);
  });

  it('names the failure by action, status and S3 code', async () => {
    stubFetch(() => new Response('<Error><Code>AccessDenied</Code></Error>', { status: 403 }));
    const error = await createStorage(env)
      .put('k', bytes('x'))
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(StorageError);
    expect(error).toMatchObject({ action: 'put', status: 403, code: 'AccessDenied' });
    expect((error as Error).message).toBe('Storage put failed: AccessDenied (403)');
  });

  it('says Error when the answer has no code or cannot be read', async () => {
    stubFetch(() => new Response('<html>nope</html>', { status: 400 }));
    await expect(createStorage(env).get('k')).rejects.toMatchObject({ code: 'Error', status: 400 });
    stubFetch(() =>
      Object.assign(new Response(null, { status: 400 }), {
        text: () => Promise.reject(new Error('cut off')),
      }),
    );
    await expect(createStorage(env).remove('k')).rejects.toMatchObject({ code: 'Error' });
    stubFetch(() => new Response('<Error><Code>Slow</Code></Error>', { status: 400 }));
    await expect(createStorage(env).removePrefix('p/')).rejects.toMatchObject({
      action: 'list',
      code: 'Slow',
    });
  });

  it('tries a failing server a few times, then reports its error', async () => {
    const requests = stubFetch(
      () => new Response('<Error><Code>InternalError</Code></Error>', { status: 500 }),
    );
    await expect(createStorage(env).put('k', bytes('x'))).rejects.toMatchObject({
      code: 'InternalError',
      status: 500,
    });
    expect(requests).toHaveLength(4);
  });

  it('reports an unreachable service, and one that does not answer in time', async () => {
    stubFetch(() => Promise.reject(new TypeError('fetch failed')));
    const down = await createStorage(env)
      .get('k')
      .catch((e: unknown) => e);
    expect(down).toMatchObject({ action: 'get', status: 0, code: 'Unreachable' });
    expect((down as Error).message).toBe('Storage get failed: Unreachable');

    vi.useFakeTimers();
    stubFetch(
      (request) =>
        new Promise<Response>((_, reject) => {
          const stop = () => reject(new DOMException('aborted', 'AbortError'));
          if (request.signal.aborted) stop();
          request.signal.addEventListener('abort', stop);
        }),
    );
    const slow = expect(createStorage(env).get('k')).rejects.toMatchObject({
      code: 'Unreachable',
    });
    await vi.advanceTimersByTimeAsync(30_001);
    await slow;
  });

  it('fails ensureBucket when the bucket is not there and cannot be made', async () => {
    stubFetch((request) =>
      request.method === 'HEAD'
        ? new Response(null, { status: 404 })
        : new Response('<Error><Code>AccessDenied</Code></Error>', { status: 403 }),
    );
    await expect(ensureBucket(env)).rejects.toMatchObject({
      action: 'create bucket',
      code: 'AccessDenied',
    });
  });
});

describe('testStorageEnv', () => {
  it('points at the local RustFS and can be overridden', () => {
    expect(testStorageEnv({ APE_S3_BUCKET: 'other' })).toMatchObject({
      APE_S3_ENDPOINT: expect.stringContaining('localhost'),
      APE_S3_BUCKET: 'other',
    });
  });
});
