import { createHash } from 'node:crypto';
import type { App } from '@buffcore/server';
import type { BetterAuthPlugin } from 'better-auth';
import { APIError, createAuthMiddleware } from 'better-auth/api';

/**
 * Whether a password shows up in known leaks. Have I Been Pwned's range API today; another source
 * is another function of this shape.
 */
export type LeakCheck = (app: App, password: string) => Promise<boolean>;

export const PWNED_RANGE_URL = 'https://api.pwnedpasswords.com/range/';

/**
 * Have I Been Pwned's range for `prefix`, the first 5 hex characters of a SHA-1: the suffixes found
 * in leaks (the other 35, uppercase), the padding's zero counts dropped; padding hides how many
 * matched on the way. When it can't be read, the outage is logged and nothing is found: it never
 * stops anyone. Sign-up, a reset and a change ask it on the server; screens through
 * `GET /v1/sign-in/leaks/:prefix`.
 */
export async function pwnedRange(app: App, prefix: string): Promise<string[]> {
  try {
    const res = await app.http.request({
      url: `${PWNED_RANGE_URL}${prefix}`,
      headers: { 'add-padding': 'true' },
      timeoutMs: 3_000,
    });
    if (res.status !== 200) throw new Error(`status ${res.status}`);
    return res.text.split('\n').flatMap((line) => {
      const [suffix = '', count] = line.trim().split(':');
      return /^[0-9A-F]{35}$/.test(suffix) && Number(count) > 0 ? [suffix] : [];
    });
  } catch (error) {
    app.log.warn({ error: { message: String(error) } }, 'leaked password check unavailable');
    return [];
  }
}

/** Have I Been Pwned, by k-anonymity: only the first 5 characters of the password's SHA-1 leave. */
export const pwnedPasswords: LeakCheck = async (app, password) => {
  const sha1 = createHash('sha1').update(password).digest('hex').toUpperCase();
  return (await pwnedRange(app, sha1.slice(0, 5))).includes(sha1.slice(5));
};

/** The sign-in library's paths that set a password, and where each carries it. */
const NEW_PASSWORD: Record<string, 'password' | 'newPassword'> = {
  '/sign-up/email': 'password',
  '/email-otp/reset-password': 'password',
  '/change-password': 'newPassword',
};

/**
 * The sign-in library's plugin that refuses a new password found in known leaks, on sign-up, a
 * reset and a change alike (`PASSWORD_LEAKED`). Every address gets the same answer.
 */
export function refuseLeaked(app: App, isLeaked: LeakCheck = pwnedPasswords) {
  return {
    id: 'buffcore-leaked-passwords',
    hooks: {
      before: [
        {
          matcher: (ctx) => Object.hasOwn(NEW_PASSWORD, ctx.path ?? ''),
          handler: createAuthMiddleware(async (ctx) => {
            const field = NEW_PASSWORD[ctx.path] ?? 'password';
            const password = (ctx.body as Record<string, unknown> | undefined)?.[field];
            if (typeof password !== 'string' || !(await isLeaked(app, password))) return;
            throw new APIError('BAD_REQUEST', {
              code: 'PASSWORD_LEAKED',
              message: 'This password has shown up in leaks from other sites. Choose another.',
            });
          }),
        },
      ],
    },
  } satisfies BetterAuthPlugin;
}
