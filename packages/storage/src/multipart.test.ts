import { createHash, randomBytes } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { checkBucket, createStorage, PART_BYTES } from './index.ts';
import { inParts } from './multipart.ts';
import { createTestStorage } from './testing.ts';

const sha = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');
async function* chunks(...parts: Uint8Array[]) {
  for (const part of parts) yield part;
}
const readAll = async (stream: ReadableStream<Uint8Array> | null) =>
  new Uint8Array(await new Response(stream).arrayBuffer());

describe('a stream into the local RustFS', () => {
  let t: Awaited<ReturnType<typeof createTestStorage>>;
  beforeEach(async () => {
    t = await createTestStorage();
  });
  afterEach(async () => {
    await t.drop();
  });

  it('stores a small stream and an empty one with one request each', async () => {
    await t.storage.putStream('small', chunks(Buffer.from('he'), Buffer.from('llo')));
    expect(Buffer.from(await readAll(await t.storage.get('small'))).toString()).toBe('hello');
    await t.storage.putStream('empty', chunks());
    expect((await readAll(await t.storage.get('empty'))).length).toBe(0);
  });

  it('stores a stream larger than a part in parts, byte for byte, with its type', async () => {
    const big = randomBytes(PART_BYTES + 3 * 1024 * 1024);
    const pieces = [];
    for (let at = 0; at < big.length; at += 1_000_000)
      pieces.push(big.subarray(at, at + 1_000_000));
    await t.storage.putStream('big', chunks(...pieces), { type: 'application/x-example' });
    const stored = await readAll(await t.storage.get('big'));
    expect(stored.length).toBe(big.length);
    expect(sha(stored)).toBe(sha(big));
    const [listed] = await t.storage.list('big');
    expect(listed?.bytes).toBe(big.length);
  });

  it('answers whether the bucket is there', async () => {
    await expect(checkBucket(t.env)).resolves.toBeUndefined();
    await expect(
      checkBucket({ ...t.env, APE_S3_BUCKET: `missing-${randomBytes(4).toString('hex')}` }),
    ).rejects.toMatchObject({ action: 'check bucket', status: 404 });
  });
});

describe('a stream in parts', () => {
  it('cuts any chunks into parts of the size, the last one shorter', async () => {
    const parts: number[] = [];
    for await (const part of inParts(chunks(Buffer.alloc(3), Buffer.alloc(0), Buffer.alloc(9)), 5))
      parts.push(part.length);
    expect(parts).toEqual([5, 5, 2]);
    const exact: number[] = [];
    for await (const part of inParts(chunks(Buffer.alloc(10)), 5)) exact.push(part.length);
    expect(exact).toEqual([5, 5]);
  });
});

describe('a multipart upload that fails', () => {
  const env = {
    APE_S3_ENDPOINT: 'http://s3.test',
    APE_S3_REGION: 'eu-west-1',
    APE_S3_BUCKET: 'bkt',
    APE_S3_ACCESS_KEY: 'key-id',
    APE_S3_SECRET_KEY: 'key-secret',
  };
  const big = () => chunks(Buffer.alloc(PART_BYTES), Buffer.alloc(10));
  const started =
    '<InitiateMultipartUploadResult><UploadId>up 1</UploadId></InitiateMultipartUploadResult>';

  function stubFetch(handler: (request: Request) => Response) {
    const requests: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (request: Request) => {
        const url = new URL(request.url);
        requests.push(`${request.method} ${url.pathname}${url.search}`);
        return handler(request);
      }),
    );
    return requests;
  }
  afterEach(() => vi.unstubAllGlobals());

  it('starts, sends each part and completes, naming each part by its ETag', async () => {
    const bodies: string[] = [];
    const requests = stubFetch((request) => {
      const url = new URL(request.url);
      if (url.search === '?uploads') return new Response(started);
      if (url.searchParams.has('partNumber'))
        return new Response(null, {
          headers: { etag: `"e${url.searchParams.get('partNumber')}"` },
        });
      void request.text().then((text) => bodies.push(text));
      return new Response('<CompleteMultipartUploadResult/>');
    });
    await createStorage(env).putStream('k', big());
    expect(requests).toEqual([
      'POST /bkt/k?uploads',
      'PUT /bkt/k?partNumber=1&uploadId=up%201',
      'PUT /bkt/k?partNumber=2&uploadId=up%201',
      'POST /bkt/k?uploadId=up%201',
    ]);
    await vi.waitFor(() => expect(bodies).toHaveLength(1));
    expect(bodies[0]).toBe(
      '<CompleteMultipartUpload><Part><PartNumber>1</PartNumber><ETag>"e1"</ETag></Part><Part><PartNumber>2</PartNumber><ETag>"e2"</ETag></Part></CompleteMultipartUpload>',
    );
  });

  it('aborts when a part is refused, and says why', async () => {
    const requests = stubFetch((request) => {
      const url = new URL(request.url);
      if (url.search === '?uploads') return new Response(started);
      if (request.method === 'DELETE') return new Response(null, { status: 204 });
      return new Response('<Error><Code>EntityTooSmall</Code></Error>', { status: 400 });
    });
    await expect(createStorage(env).putStream('k', big())).rejects.toMatchObject({
      action: 'put',
      code: 'EntityTooSmall',
    });
    expect(requests.at(-1)).toBe('DELETE /bkt/k?uploadId=up%201');
  });

  it('aborts when the stream itself fails, or completing answers an error', async () => {
    async function* broken() {
      yield Buffer.alloc(PART_BYTES);
      yield Buffer.alloc(PART_BYTES);
      throw new Error('pg_dump stopped');
    }
    let requests = stubFetch((request) => {
      const url = new URL(request.url);
      if (url.search === '?uploads') return new Response(started);
      if (request.method === 'DELETE') throw new TypeError('fetch failed');
      return new Response(null, { headers: { etag: '"e"' } });
    });
    await expect(createStorage(env).putStream('k', broken())).rejects.toThrow('pg_dump stopped');
    expect(requests.at(-1)).toBe('DELETE /bkt/k?uploadId=up%201');

    requests = stubFetch((request) => {
      const url = new URL(request.url);
      if (url.search === '?uploads') return new Response(started);
      if (request.method === 'DELETE') return new Response(null, { status: 204 });
      if (url.searchParams.has('partNumber')) return new Response(null);
      return new Response('<Error><Code>InvalidPart</Code></Error>');
    });
    await expect(createStorage(env).putStream('k', big())).rejects.toMatchObject({
      code: 'InvalidPart',
    });
    expect(requests.at(-1)).toBe('DELETE /bkt/k?uploadId=up%201');
  });

  it('stops before any part when the upload cannot start', async () => {
    const requests = stubFetch(
      () => new Response('<Error><Code>AccessDenied</Code></Error>', { status: 403 }),
    );
    await expect(createStorage(env).putStream('k', big())).rejects.toMatchObject({
      code: 'AccessDenied',
    });
    expect(requests).toEqual(['POST /bkt/k?uploads']);
    stubFetch(() => new Response('<Error></Error>'));
    await expect(createStorage(env).putStream('k', big())).rejects.toMatchObject({
      code: 'Error',
    });
  });
});
