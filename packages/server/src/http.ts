import http from 'node:http';
import https from 'node:https';
import { isIP, type LookupFunction } from 'node:net';
import type { Logger } from 'pino';

/** Every call to an outside service goes through this one helper: timeouts, retries, logging. */
export interface HttpRequest {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  url: string;
  headers?: Record<string, string>;
  /** Text or bytes are sent as they are; anything else as JSON. */
  body?: unknown;
  timeoutMs?: number;
  /** Retries on network errors and 5xx; only for GET unless asked. */
  retries?: number;
  /** Refuse redirects for signed deliveries: credentials must stay at their declared destination. */
  redirect?: 'error';
  /** Try only these checked IPs, keeping the URL's Host and TLS identity. Refuses redirects. */
  address?: string | readonly string[];
  /** Fail (never truncate) when the response body is longer than this many bytes. */
  maxBytes?: number;
}

export interface HttpResponse {
  status: number;
  headers: Headers;
  text: string;
  json<T = unknown>(): T;
}

export interface HttpClient {
  request(req: HttpRequest): Promise<HttpResponse>;
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function encodedBody(body: unknown): string | Uint8Array<ArrayBuffer> | undefined {
  if (body === undefined) return undefined;
  if (typeof body === 'string') return body;
  if (body instanceof Uint8Array) return body as Uint8Array<ArrayBuffer>;
  return JSON.stringify(body);
}

function pinnedLookup(input: HttpRequest['address'], host: string): LookupFunction {
  const addresses = (typeof input === 'string' ? [input] : (input ?? [])).map((address) => ({
    address,
    family: isIP(address),
  }));
  const first = addresses[0];
  if (!first || addresses.some(({ family }) => !family)) {
    throw new Error('Pinned HTTP addresses must be IPs');
  }
  // Node skips lookup for URL IP literals: never allow an unchecked literal through that path.
  if (isIP(host) && !addresses.some(({ address }) => address === host)) {
    throw new Error('Pinned HTTP addresses must include the URL IP');
  }
  return (_hostname, options, callback) => {
    if (options.all) callback(null, addresses);
    else callback(null, first.address, first.family);
  };
}

/** Fresh connections to checked IPs only: no second DNS lookup, shared socket or redirect. */
function sendPinned(req: HttpRequest): Promise<Pick<Response, 'status' | 'headers' | 'text'>> {
  const target = new URL(req.url);
  if (!['http:', 'https:'].includes(target.protocol)) throw new Error('Unsupported HTTP protocol');
  const host = target.hostname.replace(/^\[|\]$/g, '');
  const lookup = pinnedLookup(req.address, host);
  return new Promise((resolve, reject) => {
    const transport = target.protocol === 'https:' ? https : http;
    const options = {
      method: req.method,
      lookup,
      autoSelectFamily: true,
      servername: isIP(host) ? '' : host,
      agent: false,
      headers: {
        host: target.host,
        ...(req.body !== undefined ? { 'content-type': 'application/json' } : {}),
        ...req.headers,
      },
      signal: AbortSignal.timeout(req.timeoutMs ?? 10_000),
    };
    const request = transport.request(target, options, (response) => {
      const chunks: Buffer[] = [];
      response.on('error', reject);
      let total = 0;
      response.on('data', (chunk: Buffer) => {
        total += chunk.length;
        if (req.maxBytes !== undefined && total > req.maxBytes) {
          return response.destroy(new Error('HTTP response too large'));
        }
        chunks.push(chunk);
      });
      response.on('end', () => {
        const status = response.statusCode ?? 0;
        if (status >= 300 && status < 400) return reject(new Error('HTTP redirect refused'));
        const headers = new Headers();
        for (let i = 0; i < response.rawHeaders.length; i += 2) {
          headers.append(response.rawHeaders[i] ?? '', response.rawHeaders[i + 1] ?? '');
        }
        resolve({ status, headers, text: async () => Buffer.concat(chunks).toString('utf8') });
      });
    });
    request.on('error', reject);
    request.end(encodedBody(req.body));
  });
}

/** The body as text; with a cap, read as a stream and failed as soon as it is passed. */
async function readText(
  res: Pick<Response, 'text'> & { body?: ReadableStream<Uint8Array> | null },
  max?: number,
): Promise<string> {
  if (max === undefined || !res.body) return res.text();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for await (const chunk of res.body) {
    total += chunk.length;
    if (total > max) throw new Error('HTTP response too large');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString('utf8');
}

function send(req: HttpRequest) {
  if (req.address !== undefined) return sendPinned(req);
  const { method, url, headers, body, timeoutMs = 10_000, redirect } = req;
  return fetch(url, {
    method,
    ...(redirect ? { redirect } : {}),
    headers: body !== undefined ? { 'content-type': 'application/json', ...headers } : headers,
    body: encodedBody(body) ?? null,
    signal: AbortSignal.timeout(timeoutMs),
  });
}

export function createHttp(log: Logger): HttpClient {
  return {
    async request(req) {
      const { method = 'GET', url, retries } = req;
      const attempts = 1 + (retries ?? (method === 'GET' ? 2 : 0));
      const host = new URL(url).host;
      for (let attempt = 1; ; attempt++) {
        const started = Date.now();
        try {
          const res = await send({ ...req, method });
          const text = await readText(res as Parameters<typeof readText>[0], req.maxBytes);
          log.info(
            { http: { method, host, status: res.status, ms: Date.now() - started } },
            'outbound http',
          );
          if (res.status >= 500 && attempt < attempts) {
            await sleep(200 * 2 ** (attempt - 1));
            continue;
          }
          return {
            status: res.status,
            headers: res.headers,
            text,
            json: <T>() => JSON.parse(text) as T,
          };
        } catch (error) {
          log.warn(
            { http: { method, host, ms: Date.now() - started, attempt } },
            'outbound http failed',
          );
          if (attempt >= attempts) throw error;
          await sleep(200 * 2 ** (attempt - 1));
        }
      }
    },
  };
}

type FakeReply = { status?: number; body?: unknown; headers?: Record<string, string> };

/**
 * The test double: answers from a table of `'METHOD url'` → reply, records every call, and
 * refuses anything unlisted, so no test ever reaches a live outside service.
 */
export function fakeHttp(
  routes: Record<string, FakeReply | ((req: HttpRequest) => FakeReply)> = {},
) {
  const calls: HttpRequest[] = [];
  const client: HttpClient & { calls: HttpRequest[] } = {
    calls,
    async request(req) {
      calls.push(req);
      const reply = routes[`${req.method ?? 'GET'} ${req.url}`];
      if (!reply) throw new Error(`fakeHttp: no reply for ${req.method ?? 'GET'} ${req.url}`);
      const {
        status = 200,
        body = null,
        headers = {},
      } = typeof reply === 'function' ? reply(req) : reply;
      const text = typeof body === 'string' ? body : JSON.stringify(body);
      return { status, headers: new Headers(headers), text, json: <T>() => JSON.parse(text) as T };
    },
  };
  return client;
}
