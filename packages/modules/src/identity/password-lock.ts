import { createHash } from 'node:crypto';
import { signInSettings } from '@buffcore/config';
import { PASSWORD_LOCK_MINUTES, PASSWORD_TRIES } from '@buffcore/contracts/identity';
import type { App } from '@buffcore/server';
import type { BetterAuthPlugin } from 'better-auth';
import { createAuthMiddleware } from 'better-auth/api';

/**
 * Wrong tries pause password sign-in for an address: after `PASSWORD_TRIES` wrong ones within
 * `PASSWORD_LOCK_MINUTES`, for `PASSWORD_LOCK_MINUTES`. A wrong password counts; with
 * `signIn.newDevice: 'confirm'`, so do a wrong emailed sign-in code and a wrong, expired or used
 * code that confirms a new device (`new-device-confirm.ts`), whose step the pause holds too. A code
 * sign-in itself is never paused, so a stranger's wrong passwords can't shut a member out of every
 * way in. Any address alike, one with no account too, so the pause says nothing about it. A
 * sign-in that gets through clears the count (a right password on a device still to confirm
 * doesn't); a password reset ends the pause at once. Kept in Redis by a hash of the address.
 */

const LOCK_SECONDS = PASSWORD_LOCK_MINUTES * 60;

export const passwordLockKey = (app: App, kind: 'tries' | 'lock', email: string) =>
  `${app.keyPrefix}password-${kind}:${createHash('sha256').update(email.trim().toLowerCase()).digest('hex')}`;

const emailOf = (ctx: { body?: unknown }) => {
  const email = (ctx.body as { email?: unknown } | undefined)?.email;
  return typeof email === 'string' ? email : null;
};

/** The answer while paused: 429 `PASSWORD_LOCKED`, with the minutes left. */
export function locked(seconds: number): Response {
  const minutes = Math.max(1, Math.ceil(seconds / 60));
  return new Response(
    JSON.stringify({
      code: 'PASSWORD_LOCKED',
      message: `Too many wrong passwords. Password sign-in is paused for ${minutes} min; a password reset works now.`,
      details: { minutes },
    }),
    { status: 429, headers: { 'Content-Type': 'application/json', 'Retry-After': `${seconds}` } },
  );
}

/** The seconds this address's pause has left; 0 when it isn't paused. */
export async function pausedFor(app: App, email: string): Promise<number> {
  return Math.max(0, await app.redis.ttl(passwordLockKey(app, 'lock', email)));
}

/** Clear the address's count of wrong tries: a sign-in that got through. */
export async function clearTries(app: App, email: string): Promise<void> {
  await app.redis.del(passwordLockKey(app, 'tries', email));
}

/** Count one wrong try; the try that reaches the limit starts the pause and answers it. */
export async function countWrong(app: App, email: string): Promise<Response | undefined> {
  const { redis } = app;
  const tries = passwordLockKey(app, 'tries', email);
  const counted = await redis.multi().incr(tries).expire(tries, LOCK_SECONDS, 'NX').exec();
  if (Number(counted?.[0]?.[1] ?? 0) < PASSWORD_TRIES) return undefined;
  await redis
    .multi()
    .set(passwordLockKey(app, 'lock', email), '1', 'EX', LOCK_SECONDS)
    .del(tries)
    .exec();
  return locked(LOCK_SECONDS);
}

/** A sign-in code's refusal: wrong, out of tries or out of time (`auth-rules.ts`). */
const WRONG_CODES = new Set(['INVALID_OTP', 'TOO_MANY_ATTEMPTS', 'OTP_EXPIRED']);
function wrongCodeAnswer(returned: unknown): boolean {
  if (returned instanceof Response) return returned.status === 400;
  const code = (returned as { body?: { code?: unknown } } | undefined)?.body?.code;
  return typeof code === 'string' && WRONG_CODES.has(code);
}

/** The sign-in library's plugin that holds the pause. */
export function passwordLock(app: App) {
  const { redis } = app;
  return {
    id: 'buffcore-password-lock',
    hooks: {
      before: [
        {
          // Checked before the password, so a right one waits too.
          matcher: (ctx) => ctx.path === '/sign-in/email',
          handler: createAuthMiddleware(async (ctx) => {
            const email = emailOf(ctx);
            if (!email) return;
            const left = await redis.ttl(passwordLockKey(app, 'lock', email));
            if (left > 0) return locked(left);
          }),
        },
      ],
      after: [
        {
          matcher: (ctx) => ctx.path === '/sign-in/email',
          handler: createAuthMiddleware(async (ctx) => {
            const email = emailOf(ctx);
            if (!email) return;
            const returned = ctx.context.returned as { body?: { code?: unknown } } | undefined;
            if (returned?.body?.code === 'INVALID_EMAIL_OR_PASSWORD') return countWrong(app, email);
            // A right password on a device still to confirm is no sign-in yet: the count stays.
            if (!(returned instanceof Error) && !(returned instanceof Response))
              await clearTries(app, email);
          }),
        },
        {
          // With `signIn.newDevice: 'confirm'`, a wrong sign-in code counts too; the code's own
          // answer stays as it is. With `off`, the pause is as it always was.
          matcher: (ctx) =>
            ctx.path === '/sign-in/email-otp' &&
            signInSettings(app.product).newDevice === 'confirm',
          handler: createAuthMiddleware(async (ctx) => {
            const email = emailOf(ctx);
            if (!email) return;
            const returned = ctx.context.returned;
            if (wrongCodeAnswer(returned)) await countWrong(app, email);
            else if (!(returned instanceof Error) && !(returned instanceof Response))
              await clearTries(app, email);
          }),
        },
        {
          matcher: (ctx) => ctx.path === '/email-otp/reset-password',
          handler: createAuthMiddleware(async (ctx) => {
            const email = emailOf(ctx);
            const done = ctx.context.returned;
            if (!email || !done || done instanceof Error || done instanceof Response) return;
            await redis.del(
              passwordLockKey(app, 'lock', email),
              passwordLockKey(app, 'tries', email),
            );
          }),
        },
      ],
    },
  } satisfies BetterAuthPlugin;
}
