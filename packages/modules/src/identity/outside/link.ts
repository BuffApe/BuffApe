import type { App } from '@buffcore/server';
import type { BetterAuthPlugin } from 'better-auth';
import { APIError, createAuthMiddleware } from 'better-auth/api';
import { activeOperator } from '../staff-sign-in.ts';
import { listedOutside } from './provider.ts';

/** How recent a sign-in must be to link an outside identity to it. */
export const LINK_FRESH_MINUTES = 10;

/**
 * Linking an outside identity to the signed-in person (`POST /v1/auth/link-social`, then the
 * provider's callback): only an outside provider the product lists, and only within
 * `LINK_FRESH_MINUTES` of signing in (`SIGN_IN_AGAIN` otherwise), so a session left open can't
 * quietly gain a way in. An identity linked to someone else is refused at the callback
 * (`account_already_linked_to_different_user`).
 */
export function outsideLinks(app: App) {
  return {
    id: 'buffcore-outside-links',
    hooks: { before: [linkRules(app)] },
  } satisfies BetterAuthPlugin;
}

function linkRules(app: App) {
  return {
    matcher: (ctx: { path?: string }) => ctx.path === '/link-social',
    handler: createAuthMiddleware(async (ctx) => {
      const provider = (ctx.body as { provider?: unknown } | undefined)?.provider;
      if (!listedOutside(app).some((p) => p.id === provider))
        throw new APIError('NOT_FOUND', { code: 'PROVIDER_NOT_FOUND', message: 'Not linkable.' });
      // Asked as its own call, so a phone's bearer token counts as the cookie does.
      const { getAuth } = await import('../auth.ts');
      const session = ctx.headers
        ? await getAuth(app).api.getSession({ headers: ctx.headers })
        : null;
      if (!session) throw new APIError('UNAUTHORIZED');
      // Staff sign in with password and authenticator only: no way around two-step sign-in.
      if (await activeOperator(app, session.user.id))
        throw new APIError('FORBIDDEN', { code: 'USE_PASSWORD', message: 'Not for staff.' });
      const at = new Date(session.session.createdAt).getTime();
      if (Date.now() - at > LINK_FRESH_MINUTES * 60_000)
        throw new APIError('FORBIDDEN', {
          code: 'SIGN_IN_AGAIN',
          message: 'Sign in again to link an account.',
        });
    }),
  };
}
