import type { App, HttpRequest, HttpResponse, ServiceFields } from '@buffcore/server';
import { classify, errorType, SesCallError, sesRefusal } from './ses-errors.ts';
import { signV4 } from './ses-sigv4.ts';

/**
 * One signed call to SES's API v2 through BuffCore's own outbound helper, shared by the send, the
 * tenants and the domain identities. The decisions behind it: docs/plans/ses-email.md.
 */
export const SES_REGION = /^[a-z]{2}(-[a-z]+)+-\d$/;

/** The endpoint, built from the region alone (checked again here, not only in Admin). */
export function hostOf(region: string): string {
  if (!SES_REGION.test(region)) throw new Error('The SES region is not a valid AWS region name');
  return `https://email.${region}.amazonaws.com`;
}

export type Call = {
  method: 'GET' | 'POST' | 'PUT' | 'DELETE';
  path: string;
  query?: string;
  body?: unknown;
  max: number;
  /** The mail's recipient, so SES's "not verified" can be told from an unverified sender. */
  recipient?: string;
  /** SES error types that are an answer, not a failure: returned as they are, with their status. */
  tolerate?: readonly string[];
};

/**
 * One signed call. Never follows a redirect; anything that goes wrong in transit is one sentence;
 * a refusal is a `SesCallError` whose message is one of the closed set.
 */
export async function call(
  app: Pick<App, 'http'>,
  fields: ServiceFields,
  { method, path, query, body, max, recipient, tolerate }: Call,
): Promise<HttpResponse & { tolerated?: string }> {
  const url = `${hostOf(fields.region ?? '')}${path}${query ? `?${query}` : ''}`;
  const json = body === undefined ? undefined : JSON.stringify(body);
  const headers: Record<string, string> =
    json === undefined ? {} : { 'content-type': 'application/json' };
  const signed = signV4({
    method,
    url,
    headers,
    ...(json === undefined ? {} : { body: json }),
    region: fields.region ?? '',
    service: 'ses',
    accessKeyId: fields.accessKeyId ?? '',
    secretAccessKey: fields.secretAccessKey ?? '',
    now: new Date(),
  });
  const request: HttpRequest = {
    method,
    url,
    headers: { ...headers, ...signed },
    ...(json === undefined ? {} : { body: json }),
    redirect: 'error',
    maxBytes: max,
    // One try each: a send is never repeated (SES has no idempotency key), and a failed read
    // refuses the mail, which the product's next send tries again.
    retries: 0,
  };
  let res: HttpResponse;
  try {
    res = await app.http.request(request);
  } catch {
    throw new SesCallError(
      'Amazon SES could not be reached (no answer, a redirect or too large an answer)',
      'other',
      0,
      '',
    );
  }
  if (res.status < 300) return res;
  const type = errorType(res.headers, res.text.slice(0, 2048));
  if (tolerate?.includes(type)) return Object.assign(res, { tolerated: type });
  const text = res.text.slice(0, 2048);
  throw new SesCallError(
    sesRefusal(res.status, res.headers, text, recipient),
    classify(res.status, res.headers, text, recipient),
    res.status,
    type,
  );
}

/** The JSON of an answer, or a plain sentence when it is not JSON. */
export function jsonOf<T>(res: HttpResponse): T {
  try {
    return res.json<T>();
  } catch {
    throw new Error('Amazon SES answered with something that is not JSON');
  }
}
