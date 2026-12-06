import { createHash } from 'node:crypto';
import type { App } from '@buffcore/server';
import type { BetterAuthPlugin } from 'better-auth';
import { APIError, createAuthMiddleware } from 'better-auth/api';
import { sendPasswordChanged } from './emails.ts';

/**
 * What BuffCore adds on the sign-in library's own paths, as one plugin of the library:
 * - no answer says whether an address has an account: every path that takes an emailed code
 *   answers a code out of tries or time as a wrong one (the emails go out after the answer,
 *   `emails.ts`);
 * - an address gets three password reset codes an hour, and a reset code is taken only to reset
 *   (`POST /v1/auth/email-otp/request-password-reset { email }`, then
 *   `POST /v1/auth/email-otp/reset-password { email, otp, password }`);
 * - a person is emailed when their password changes, by a reset or signed in.
 */

/** How long an emailed code works. */
export const CODE_MINUTES = 10;

/** Tries one emailed code allows, as the sign-in library's own codes (its default). */
export const CODE_TRIES = 3;

/** Codes one address may be sent in an hour; the next request is refused, whatever it names. */
export const RESET_CODES_PER_HOUR = 3;

/** Where an address's count of codes of one kind this hour is kept: hashed, never the address. */
export const codesKey = (app: App, kind: string, email: string) =>
  `${app.keyPrefix}${kind}:${createHash('sha256').update(email.toLowerCase()).digest('hex')}`;

export const resetCodesKey = (app: App, email: string) => codesKey(app, 'reset-codes', email);

/** Every path that takes an emailed code. */
const CODE_PATHS = new Set([
  '/email-otp/check-verification-otp',
  '/email-otp/verify-email',
  '/sign-in/email-otp',
  '/email-otp/reset-password',
]);

/** The paths that set a new password: a reset, and a change while signed in. */
const PASSWORD_PATHS = new Set(['/email-otp/reset-password', '/change-password']);

const bodyOf = (ctx: { body?: unknown }) => (ctx.body ?? {}) as { email?: unknown; type?: unknown };

/**
 * The library's answer to a wrong code, byte for byte. A code that ran out of tries (or time)
 * answers the same, so its tries can't tell an address with an account from one without, which
 * never has a code.
 */
export const wrongCode = (): Response =>
  new Response(JSON.stringify({ message: 'Invalid OTP', code: 'INVALID_OTP' }), {
    status: 400,
    headers: { 'Content-Type': 'application/json' },
  });

/** The sign-in library's plugin that holds these rules. */
export function authRules(app: App) {
  return {
    id: 'buffcore-auth-rules',
    hooks: {
      before: [
        {
          // Counted for every address alike, before the library looks the address up.
          matcher: (ctx) => ctx.path === '/email-otp/request-password-reset',
          handler: createAuthMiddleware(async (ctx) => {
            const { email } = bodyOf(ctx);
            if (typeof email !== 'string') return;
            const key = resetCodesKey(app, email);
            const results = await app.redis.multi().incr(key).expire(key, 3_600, 'NX').exec();
            if (Number(results?.[0]?.[1] ?? 0) <= RESET_CODES_PER_HOUR) return;
            throw new APIError('TOO_MANY_REQUESTS', {
              code: 'TOO_MANY_CODES',
              message: `This address was sent ${RESET_CODES_PER_HOUR} codes this hour. Use the last one.`,
            });
          }),
        },
        {
          // A reset code only resets: it is never checked without being used.
          matcher: (ctx) =>
            ctx.path === '/email-otp/check-verification-otp' &&
            bodyOf(ctx).type === 'forget-password',
          handler: createAuthMiddleware(async () => {
            throw new APIError('NOT_FOUND');
          }),
        },
      ],
      after: [
        {
          matcher: (ctx) => CODE_PATHS.has(ctx.path ?? ''),
          handler: createAuthMiddleware(async (ctx) => {
            const code = (ctx.context.returned as { body?: { code?: unknown } } | undefined)?.body
              ?.code;
            if (code === 'TOO_MANY_ATTEMPTS' || code === 'OTP_EXPIRED') return wrongCode();
          }),
        },
        {
          matcher: (ctx) => PASSWORD_PATHS.has(ctx.path ?? ''),
          handler: createAuthMiddleware(async (ctx) => {
            const done = ctx.context.returned;
            if (!done || done instanceof Error || done instanceof Response) return;
            // A change answers the person; a reset names them in its body.
            const email = (done as { user?: { email?: unknown } }).user?.email ?? bodyOf(ctx).email;
            if (typeof email === 'string') sendPasswordChanged(app, email.toLowerCase());
          }),
        },
      ],
    },
  } satisfies BetterAuthPlugin;
}
