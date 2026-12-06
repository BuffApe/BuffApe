import type { App, Ctx } from '@buffcore/server';
import { APIError } from 'better-auth/api';
import { AuthSession } from './entities.ts';

/** Whether the person is active staff. */
export async function activeOperator(app: App, userId: string): Promise<boolean> {
  const rows = await app.orm.em
    .fork()
    .execute("select 1 from operators where user_id = ? and status = 'active'", [userId]);
  return rows.length > 0;
}

/**
 * Operators always sign in with their password and authenticator: never with a code alone, nor
 * with Apple, Google or an outside provider (its callback would skip two-step sign-in). Asked once
 * the code or the provider's answer is right, so a wrong one answers alike for everyone.
 */
export const STAFF_REFUSED_PATHS = ['/sign-in/email-otp', '/callback/:id'];

export async function refuseStaff(app: App, userId: string, path: string | undefined) {
  if (!path || !STAFF_REFUSED_PATHS.includes(path) || !(await activeOperator(app, userId))) return;
  throw new APIError('FORBIDDEN', {
    code: 'USE_PASSWORD',
    message: 'Staff sign in with their password and authenticator app.',
  });
}

/**
 * End every session of a person who becomes an active operator (added, or turned back on): a
 * session made by an emailed code or a provider must never become an operator's. They sign in
 * again with password and authenticator.
 */
export async function endSessions(ctx: Pick<Ctx, 'app' | 'em'>, userId: string): Promise<void> {
  const sessions = await ctx.em.find(AuthSession, { userId }, { fields: ['token'] });
  const prefix = `${ctx.app.keyPrefix}auth:`;
  await ctx.app.redis.del(
    ...sessions.map((s) => prefix + s.token),
    `${prefix}active-sessions-${userId}`,
  );
  await ctx.em.nativeDelete(AuthSession, { userId });
}
