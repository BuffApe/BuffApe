import { type OperatorPasskeys, signInSettings } from '@buffcore/config';
import type { OperatorPasskey, YourSignIn } from '@buffcore/contracts/identity';
import { type App, AppError, type Ctx, forbidden, notFound } from '@buffcore/server';
import { getAuth } from './auth.ts';
import { auditPasskey } from './passkeys.ts';

/**
 * "Your sign-in" in the console: the signed-in operator's two-step sign-in and passkeys, removing
 * one, and an Owner's reset of another operator's sign-in (`passkeys.ts` holds the passkey rules).
 */

/** The last passkey stays while passkeys are required. */
export const lastPasskey = new AppError({
  code: 'last_passkey',
  status: 409,
  messageKey: 'identity.errors.lastPasskey',
});

/** An Owner resets other operators' sign-in, never their own. */
export const ownSignIn = new AppError({
  code: 'own_sign_in',
  status: 409,
  messageKey: 'identity.errors.ownSignIn',
});

const policyOf = (app: App): OperatorPasskeys => signInSettings(app.product).operators.passkeys;

/** The signed-in operator's own sign-in; a member, or a preview, has none here. */
function operatorOf(ctx: Ctx): string {
  if (ctx.actor?.kind !== 'operator' || ctx.actor.preview) throw forbidden();
  return ctx.actor.id;
}

interface PasskeyRow {
  id: string;
  name: string | null;
  created_at: Date | null;
  last_used_at: Date | null;
}

const passkeysOf = (ctx: Ctx, userId: string) =>
  ctx.em.execute<PasskeyRow[]>(
    `select id, name, created_at, last_used_at from auth_passkeys
      where user_id = ? order by created_at, id`,
    [userId],
  );

const iso = (at: Date | null) => (at ? new Date(at).toISOString() : null);

/** "Your sign-in": the policy, two-step sign-in with its backup codes left, and the passkeys. */
export async function yourSignIn(ctx: Ctx): Promise<YourSignIn> {
  const userId = operatorOf(ctx);
  const [[user], rows] = await Promise.all([
    ctx.em.execute<{ two_factor_enabled: boolean | null }[]>(
      'select two_factor_enabled from users where id = ?',
      [userId],
    ),
    passkeysOf(ctx, userId),
  ]);
  const enabled = Boolean(user?.two_factor_enabled);
  const codes = enabled
    ? await getAuth(ctx.app)
        .api.viewBackupCodes({ body: { userId } })
        .then((r) => r.backupCodes.length)
        .catch(() => 0)
    : 0;
  const passkeys: OperatorPasskey[] = rows.map((r) => ({
    id: r.id,
    name: r.name || '—',
    createdAt: iso(r.created_at) ?? new Date(0).toISOString(),
    lastUsedAt: iso(r.last_used_at),
  }));
  return { policy: policyOf(ctx.app), twoFactor: { enabled, backupCodesLeft: codes }, passkeys };
}

/** Remove one of the signed-in operator's passkeys; the last one stays while they're required. */
export async function removeYourPasskey(ctx: Ctx, passkeyId: string): Promise<void> {
  const userId = operatorOf(ctx);
  const rows = await passkeysOf(ctx, userId);
  const gone = rows.find((r) => r.id === passkeyId);
  if (!gone) throw notFound();
  if (rows.length === 1 && policyOf(ctx.app) === 'require') throw lastPasskey;
  await ctx.em.execute('delete from auth_passkeys where id = ? and user_id = ?', [
    passkeyId,
    userId,
  ]);
  await auditPasskey(ctx.app, 'identity.remove_your_passkey', userId, gone.name ?? '');
}

/**
 * An Owner's reset of another operator's sign-in, while passkeys are required: their passkeys and
 * two-step sign-in go, and so do their sessions; they set both up again at their next sign-in.
 * The server audits the route.
 */
export async function resetSignIn(ctx: Ctx, operatorId: string): Promise<void> {
  if (policyOf(ctx.app) !== 'require') throw notFound();
  if (operatorId === ctx.actor?.id) throw ownSignIn;
  const [operator] = await ctx.em.execute('select 1 from operators where user_id = ?', [
    operatorId,
  ]);
  if (!operator) throw notFound();
  await ctx.em.execute('delete from auth_passkeys where user_id = ?', [operatorId]);
  await ctx.em.execute('delete from auth_two_factors where user_id = ?', [operatorId]);
  const { internalAdapter } = await getAuth(ctx.app).$context;
  await internalAdapter.updateUser(operatorId, { twoFactorEnabled: false });
  await internalAdapter.deleteUserSessions(operatorId);
}
