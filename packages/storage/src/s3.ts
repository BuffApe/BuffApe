import { AwsClient } from 'aws4fetch';

/** The environment storage reads (`APE_S3_*`); a product's `CoreEnv` has these. */
export interface StorageEnv {
  APE_S3_ENDPOINT?: string | undefined;
  APE_S3_REGION: string;
  APE_S3_BUCKET: string;
  APE_S3_ACCESS_KEY?: string | undefined;
  APE_S3_SECRET_KEY?: string | undefined;
}

/**
 * A storage request failed. It says what was being done, the HTTP status (0 when the service was
 * unreachable) and S3's error code, never a key, a body or a credential.
 */
export class StorageError extends Error {
  override name = 'StorageError';
  readonly action: string;
  readonly status: number;
  readonly code: string;
  // Plain fields, not parameter properties: a product type-checks this source (linked) with
  // erasableSyntaxOnly.
  constructor(action: string, status: number, code: string, options?: ErrorOptions) {
    super(`Storage ${action} failed: ${code}${status ? ` (${status})` : ''}`, options);
    this.action = action;
    this.status = status;
    this.code = code;
  }
}

/** How long a request may wait for the service to answer (a download's body is not timed). */
const WAIT_MS = 30_000;

/** The options of one request: a query string, a body and its type. */
export interface SendOptions {
  query?: string;
  body?: Uint8Array;
  type?: string;
}

/** A signed request to the bucket (`key` null) or to one object. */
export type Send = (
  action: string,
  method: string,
  key: string | null,
  options?: SendOptions,
) => Promise<Response>;

/**
 * Sign requests for the bucket in the environment. Any HTTP answer comes back as it is; only an
 * unreachable service throws. With an endpoint (RustFS, R2, MinIO) the bucket is in the path; with
 * none it is AWS S3.
 */
export function connect(env: StorageEnv): Send {
  const accessKeyId = env.APE_S3_ACCESS_KEY;
  const secretAccessKey = env.APE_S3_SECRET_KEY;
  if (!accessKeyId || !secretAccessKey) {
    throw new Error('Storage needs APE_S3_ACCESS_KEY and APE_S3_SECRET_KEY.');
  }
  const client = new AwsClient({
    accessKeyId,
    secretAccessKey,
    service: 's3',
    region: env.APE_S3_REGION,
    retries: 3,
  });
  const root = env.APE_S3_ENDPOINT
    ? `${env.APE_S3_ENDPOINT.replace(/\/+$/, '')}/${env.APE_S3_BUCKET}`
    : `https://${env.APE_S3_BUCKET}.s3.${env.APE_S3_REGION}.amazonaws.com`;

  return async (action, method, key, { query, body, type } = {}) => {
    const url = `${root}${key === null ? '' : `/${encodePath(key)}`}${query ? `?${query}` : ''}`;
    const wait = new AbortController();
    const timer = setTimeout(() => wait.abort(), WAIT_MS);
    try {
      return await client.fetch(url, {
        method,
        // Bytes from memory sit on an ArrayBuffer; some lib versions type fetch's body that narrowly.
        body: body as Uint8Array<ArrayBuffer> | undefined,
        headers: body || type ? { 'content-type': type ?? 'application/octet-stream' } : {},
        signal: wait.signal,
      });
    } catch (cause) {
      throw new StorageError(action, 0, 'Unreachable', { cause });
    } finally {
      clearTimeout(timer);
    }
  };
}

/**
 * A key as a URL path, one segment at a time. A key must not be empty or start with `/`, and must
 * not hold a `.` or `..` segment: a URL would fold it into another object's path.
 */
function encodePath(key: string): string {
  const segments = key.split('/');
  if (!key || key.startsWith('/') || segments.some((s) => s === '.' || s === '..')) {
    throw new Error(
      'Storage keys are paths like "uploads/<id>/processed": not empty, no leading "/", no "." or ".." parts.',
    );
  }
  return segments.map(encodeURIComponent).join('/');
}

/** The error for a response that wasn't ok; its body (S3's error XML) is read for the code. */
export async function errorOf(action: string, res: Response): Promise<StorageError> {
  const xml = await res.text().catch(() => '');
  return new StorageError(action, res.status, tags(xml, 'Code')[0] ?? 'Error');
}

/** Throw if the response wasn't ok; otherwise let go of its (empty) body. */
export async function expectOk(action: string, res: Response): Promise<void> {
  if (!res.ok) throw await errorOf(action, res);
  await res.body?.cancel();
}

/** An object in a listing: its key, its size in bytes, and when the bucket stored it. */
export interface StoredObject {
  key: string;
  bytes: number;
  at: Date;
}

/**
 * The objects under a prefix, a page (up to 1,000) at a time, in key order. An object S3 gives no
 * time for would have an invalid date, which no comparison counts as old.
 */
export async function* listPages(send: Send, prefix: string): AsyncGenerator<StoredObject[]> {
  let token: string | undefined;
  do {
    const query = `list-type=2&prefix=${encodeURIComponent(prefix)}${
      token ? `&continuation-token=${encodeURIComponent(token)}` : ''
    }`;
    const res = await send('list', 'GET', null, { query });
    if (!res.ok) throw await errorOf('list', res);
    const xml = await res.text();
    yield [...xml.matchAll(/<Contents>([\s\S]*?)<\/Contents>/g)].map(([, part]) => {
      const first = (name: string) => tags(part as string, name)[0] as string;
      return {
        key: first('Key'),
        bytes: Number(first('Size')),
        at: new Date(first('LastModified')),
      };
    });
    token =
      tags(xml, 'IsTruncated')[0] === 'true' ? tags(xml, 'NextContinuationToken')[0] : undefined;
  } while (token);
}

/** Every `<name>…</name>` in an S3 answer, with XML escapes undone. S3's answers are flat. */
export function tags(xml: string, name: string): string[] {
  return [...xml.matchAll(new RegExp(`<${name}>([^<]*)</${name}>`, 'g'))].map((m) =>
    (m[1] ?? '').replace(/&(#x?[0-9a-fA-F]+|amp|lt|gt|quot|apos);/g, (_, e: string) => {
      if (e.startsWith('#')) {
        const code = e[1] === 'x' ? Number.parseInt(e.slice(2), 16) : Number(e.slice(1));
        return String.fromCodePoint(code);
      }
      return { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }[e] as string;
    }),
  );
}
