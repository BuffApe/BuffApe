import { createHash } from 'node:crypto';
import { PASSWORD_LOCK_MINUTES, PASSWORD_TRIES } from '@buffcore/contracts/identity';
import type { App } from '@buffcore/server';
import type { BetterAuthPlugin } from 'better-auth';
import { createAuthMiddleware } from 'better-auth/api';

/**
 * Wrong passwords pause password sign-in for an address: after `PASSWORD_TRIES` wrong ones within
 * `PASSWORD_LOCK_MINUTES`, for `PASSWORD_LOCK_MINUTES`. Any address alike, one with no account
 * too, so the pause says nothing about it. A right password clears the count, and a password reset
 * ends the pause at once. Kept in Redis by a hash of the address, never the address.
 */

const LOCK_SECONDS = PASSWORD_LOCK_MINUTES * 60;

export const passwordLockKey = (app: App, kind: 'tries' | 'lock', email: string) =>
  `${app.keyPrefix}password-${kind}:${createHash('sha256').update(email.trim().toLowerCase()).digest('hex')}`;

const emailOf = (ctx: { body?: unknown }) => {
  const email = (ctx.body as { email?: unknown } | undefined)?.email;
  return typeof email === 'string' ? email : null;
};

/** The answer while paused: 429 `PASSWORD_LOCKED`, with the minutes left. */
function locked(seconds: number): Response {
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
            const tries = passwordLockKey(app, 'tries', email);
            if (returned?.body?.code !== 'INVALID_EMAIL_OR_PASSWORD') {
              if (!(returned instanceof Error) && !(returned instanceof Response))
                await redis.del(tries);
              return;
            }
            const counted = await redis
              .multi()
              .incr(tries)
              .expire(tries, LOCK_SECONDS, 'NX')
              .exec();
            if (Number(counted?.[0]?.[1] ?? 0) < PASSWORD_TRIES) return;
            await redis
              .multi()
              .set(passwordLockKey(app, 'lock', email), '1', 'EX', LOCK_SECONDS)
              .del(tries)
              .exec();
            return locked(LOCK_SECONDS);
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
