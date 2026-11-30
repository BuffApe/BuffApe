import { createHash, createHmac } from 'node:crypto';

/**
 * AWS Signature Version 4, only what BuffCore's own calls to AWS need: no session token, no
 * chunked payloads, and the signed headers are `host`, `x-amz-date` and the ones given. Pure: the
 * clock is passed in. https://docs.aws.amazon.com/IAM/latest/UserGuide/reference_sigv4-create-signed-request.html
 */
export interface SignInput {
  method: 'GET' | 'POST' | 'PUT' | 'DELETE';
  /** An absolute https URL; its path must be plain (letters, digits and `/_.~-`). */
  url: string;
  /** Headers that are sent and signed (the same ones, as given). */
  headers?: Record<string, string>;
  body?: string;
  region: string;
  service: string;
  accessKeyId: string;
  secretAccessKey: string;
  now: Date;
}

const sha256 = (data: string) => createHash('sha256').update(data, 'utf8').digest('hex');
const hmac = (key: string | Buffer, data: string) =>
  createHmac('sha256', key).update(data, 'utf8').digest();

/** RFC 3986 percent-encoding, as SigV4 wants it (`encodeURIComponent` leaves `!'()*`). */
const encode = (text: string) =>
  encodeURIComponent(text).replace(
    /[!'()*]/g,
    (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`,
  );

/** The signing key for one day, region and service. */
export function signingKey(secret: string, day: string, region: string, service: string): Buffer {
  return hmac(hmac(hmac(hmac(`AWS4${secret}`, day), region), service), 'aws4_request');
}

/** The headers to add to the request: `x-amz-date` and `authorization`. */
export function signV4(input: SignInput): { 'x-amz-date': string; authorization: string } {
  const url = new URL(input.url);
  if (url.protocol !== 'https:') throw new Error('Signed requests go over https only');
  if (!/^[\w./~-]*$/.test(url.pathname)) throw new Error('Signed request path must be plain');
  const stamp = input.now.toISOString().replace(/[:-]|\.\d{3}/g, '');
  const day = stamp.slice(0, 8);
  const headers = new Map<string, string>([
    ['host', url.host],
    ['x-amz-date', stamp],
  ]);
  for (const [name, value] of Object.entries(input.headers ?? {})) {
    headers.set(name.toLowerCase(), value.trim().replace(/\s+/g, ' '));
  }
  const names = [...headers.keys()].sort();
  const query = [...url.searchParams.entries()]
    .map(([k, v]) => [encode(k), encode(v)] as const)
    .sort((a, b) => (a[0] === b[0] ? (a[1] < b[1] ? -1 : 1) : a[0] < b[0] ? -1 : 1))
    .map(([k, v]) => `${k}=${v}`)
    .join('&');
  const request = [
    input.method,
    url.pathname || '/',
    query,
    names.map((n) => `${n}:${headers.get(n)}\n`).join(''),
    names.join(';'),
    sha256(input.body ?? ''),
  ].join('\n');
  const scope = `${day}/${input.region}/${input.service}/aws4_request`;
  const toSign = ['AWS4-HMAC-SHA256', stamp, scope, sha256(request)].join('\n');
  const key = signingKey(input.secretAccessKey, day, input.region, input.service);
  const signature = createHmac('sha256', key).update(toSign, 'utf8').digest('hex');
  return {
    'x-amz-date': stamp,
    authorization: `AWS4-HMAC-SHA256 Credential=${input.accessKeyId}/${scope}, SignedHeaders=${names.join(';')}, Signature=${signature}`,
  };
}
