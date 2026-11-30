// Without a host's sign-in: only this computer (the server listens on 127.0.0.1), only by its
// own address (any other Host header is refused, which stops DNS rebinding), and on the API only
// with this run's token, which is in the address `ape ui` opened (so another page open on this
// computer can't run commands: it can't read the token).
import { randomBytes, timingSafeEqual } from 'node:crypto';

/** A new token for one run of `ape ui`. */
export const newToken = (): string => randomBytes(24).toString('base64url');

/** The Host headers this computer's own browser sends to the workbench. */
export function allowedHost(
  host: string | undefined,
  port: number,
  scheme: 'http:' | 'https:' = 'http:',
): boolean {
  const suffix = port === (scheme === 'https:' ? 443 : 80) ? '' : `:${port}`;
  return host === `127.0.0.1${suffix}` || host === `localhost${suffix}`;
}

/** The request carries this run's token. */
export function allowedToken(given: string | string[] | undefined, token: string): boolean {
  if (typeof given !== 'string') return false;
  const a = Buffer.from(given);
  const b = Buffer.from(token);
  return a.length === b.length && timingSafeEqual(a, b);
}
