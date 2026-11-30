import { createHmac, timingSafeEqual } from 'node:crypto';

/**
 * Incoming webhooks: one helper checks that a provider signed the request. Svix's scheme first
 * (Resend's delivery events); Stripe's joins it when billing needs it. It is a check, not a
 * connection manager: the caller keeps the secret (a service's field) and reads the event.
 */

export type WebhookScheme = 'svix' | 'standard';

/** How far a signed timestamp may be from now, either way, before the request is refused. */
export const WEBHOOK_TOLERANCE_S = 5 * 60;

export interface WebhookRequest {
  /** The request's headers as the server read them (lower-case names). */
  headers: Readonly<Record<string, string | readonly string[] | undefined>>;
  /** The body exactly as it arrived: a parsed and re-serialized body no longer matches. */
  body: string;
}

const header = (request: WebhookRequest, name: string) => {
  const value = request.headers[name];
  return typeof value === 'string' ? value : undefined;
};

const sameBytes = (a: Buffer, b: Buffer) => a.length === b.length && timingSafeEqual(a, b);

/**
 * Svix: `svix-id`, `svix-timestamp` (seconds) and `svix-signature` (`v1,<base64>`, space
 * separated, one per secret while one rotates), an HMAC-SHA256 of `id.timestamp.body` keyed by the
 * secret's bytes (`whsec_<base64>`).
 */
function verifySvix(request: WebhookRequest, secret: string, now: number): boolean {
  const id = header(request, 'svix-id');
  const timestamp = header(request, 'svix-timestamp');
  const signatures = header(request, 'svix-signature');
  if (!id || !timestamp || !signatures || !/^\d+$/.test(timestamp)) return false;
  if (Math.abs(now / 1000 - Number(timestamp)) > WEBHOOK_TOLERANCE_S) return false;
  const key = Buffer.from(secret.replace(/^whsec_/, ''), 'base64');
  if (key.length === 0) return false;
  const expected = createHmac('sha256', key).update(`${id}.${timestamp}.${request.body}`).digest();
  return signatures.split(' ').some((entry) => {
    const [version, signature] = entry.split(',');
    return version === 'v1' && !!signature && sameBytes(Buffer.from(signature, 'base64'), expected);
  });
}

/**
 * True when the request carries a valid signature by `secret` under `scheme`, made within
 * `WEBHOOK_TOLERANCE_S` of now; false for anything else (missing headers, a bad or old signature,
 * an empty secret), so a caller refuses on false and never reads an unsigned body.
 */
export function verifyWebhook(
  scheme: WebhookScheme,
  request: WebhookRequest,
  secret: string,
  now: number = Date.now(),
): boolean {
  if (!secret) return false;
  switch (scheme) {
    case 'standard':
      return verifySvix(
        {
          body: request.body,
          headers: {
            'svix-id': header(request, 'webhook-id'),
            'svix-timestamp': header(request, 'webhook-timestamp'),
            'svix-signature': header(request, 'webhook-signature'),
          },
        },
        secret,
        now,
      );
    case 'svix':
      return verifySvix(request, secret, now);
  }
}

/** Standard Webhooks uses the same signed bytes and key as Svix, with webhook-* headers. */
export function signWebhook(body: string, secret: string, id: string): Record<string, string> {
  const signed = signSvix(body, secret, { id });
  return {
    'webhook-id': signed['svix-id'] as string,
    'webhook-timestamp': signed['svix-timestamp'] as string,
    'webhook-signature': signed['svix-signature'] as string,
  };
}

/** Sign as Svix does, for tests and fixtures: the headers a signed request carries. */
export function signSvix(
  body: string,
  secret: string,
  { id = 'msg_made_up', at = Date.now() }: { id?: string; at?: number } = {},
): Record<string, string> {
  const timestamp = String(Math.floor(at / 1000));
  const key = Buffer.from(secret.replace(/^whsec_/, ''), 'base64');
  const signature = createHmac('sha256', key).update(`${id}.${timestamp}.${body}`).digest('base64');
  return { 'svix-id': id, 'svix-timestamp': timestamp, 'svix-signature': `v1,${signature}` };
}
