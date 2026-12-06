import { signInSettings } from '@buffcore/config';
import type { App } from '@buffcore/server';
import type { BetterAuthPlugin } from 'better-auth';
import { APIError, createAuthMiddleware } from 'better-auth/api';
import { wrongCode } from './auth-rules.ts';

/**
 * Members' passwords while the product lists no `password` method (`signIn.methods`): a member
 * neither signs in with one nor sets one by a reset, and is sent no reset code. Operators always
 * sign in with their password and authenticator app, so theirs are unchanged. Every refusal
 * answers as a wrong password or a wrong code does, so none says whether an address has an
 * account, or whose it is.
 */

export const passwordsOff = (app: App): boolean =>
  !signInSettings(app.product).methods.includes('password');

/** Whether this address is staff's (any operator row); the same one query for every address. */
export async function staffAddress(app: App, email: string): Promise<boolean> {
  const rows = await app.orm.em
    .fork()
    .execute('select 1 from users u join operators o on o.user_id = u.id where u.email = ?', [
      email.trim().toLowerCase(),
    ]);
  return rows.length > 0;
}

/** The library's paths that end a password sign-in with a session. */
export const PASSWORD_SESSION_PATHS = new Set([
  '/sign-in/email',
  '/two-factor/verify-totp',
  '/two-factor/verify-backup-code',
  '/two-factor/verify-otp',
]);

/**
 * The sign-in library's `session.create.before`: a member's right password gives no session
 * while passwords are off; it answers as a wrong one.
 */
export async function refuseMemberPassword(
  app: App,
  userId: string,
  path: string | undefined,
): Promise<void> {
  if (!passwordsOff(app) || !PASSWORD_SESSION_PATHS.has(path ?? '')) return;
  const staff = await app.orm.em
    .fork()
    .execute('select 1 from operators where user_id = ?', [userId]);
  if (staff.length > 0) return;
  throw new APIError('UNAUTHORIZED', {
    code: 'INVALID_EMAIL_OR_PASSWORD',
    message: 'Invalid email or password',
  });
}

/** The sign-in library's plugin: a member's reset answers as a wrong code while passwords are off. */
export function passwordOff(app: App) {
  return {
    id: 'buffcore-password-off',
    hooks: {
      before: [
        {
          matcher: (ctx) => ctx.path === '/email-otp/reset-password' && passwordsOff(app),
          handler: createAuthMiddleware(async (ctx) => {
            const email = (ctx.body as { email?: unknown } | undefined)?.email;
            if (typeof email !== 'string' || !(await staffAddress(app, email))) return wrongCode();
          }),
        },
      ],
    },
  } satisfies BetterAuthPlugin;
}
