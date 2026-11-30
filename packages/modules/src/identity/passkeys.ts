import { passkey } from '@better-auth/passkey';
import { type OperatorPasskeys, signInSettings } from '@buffcore/config';
import type { OperatorPasskey, YourSignIn } from '@buffcore/contracts/identity';
import { type App, AppError, type Ctx, forbidden, notFound } from '@buffcore/server';
import type { BetterAuthPlugin } from 'better-auth';
import { APIError, createAuthMiddleware, getSessionFromCtx } from 'better-auth/api';
import { getAuth } from './auth.ts';
import { AuthPasskey } from './entities.ts';
import { twoStepOperator } from './lookups.ts';

/**
 * Operators' passkeys (IDENTITY_ACCESS.md), as the sign-in library's passkey plugin with BuffCore's
 * rules on its paths:
 * - only an active operator with two-step sign-in on adds one (its backup codes are the way back),
 *   named in 1 to 60 characters, and two-step sign-in stays on while they hold one;
 * - signing in with one counts as two-step sign-in, for operators only (members' come later);
 *   the person confirms on the device (a PIN, a fingerprint), never the key alone;
 * - the relying party is the console's host (`APE_ADMIN_URL`);
 * - with `signIn.operators.passkeys: 'require'`, a sign-in that didn't use a passkey waits for one
 *   (`passkeyNeeded`, `authenticate`) until the operator adds one, and an operator who holds one
 *   finishes the password route only with a backup code.
 * Adding, removing and an Owner's reset each write one audit row, naming the passkey, never a key.
 */

/** The library's paths for signing in with a passkey and adding one. */
const SIGN_IN = '/passkey/verify-authentication';
const ADD_PATHS = new Set(['/passkey/generate-register-options', '/passkey/verify-registration']);

/** The library's own list, rename and delete: BuffCore's routes list and remove instead. */
export const CLOSED_PASSKEY_PATHS = [
  '/passkey/list-user-passkeys',
  '/passkey/update-passkey',
  '/passkey/delete-passkey',
];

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

const refuse = (code: string, message: string) => new APIError('FORBIDDEN', { code, message });

/** The library's model, as BuffCore's table and columns (`AuthPasskey`). */
const schema = {
  passkey: {
    modelName: 'auth_passkeys',
    fields: {
      publicKey: 'public_key',
      userId: 'user_id',
      credentialID: 'credential_id',
      deviceType: 'device_type',
      backedUp: 'backed_up',
      createdAt: 'created_at',
    },
  },
};

/** One audit row for a passkey added or removed, as the operator, naming it. */
async function auditPasskey(app: App, action: string, userId: string, name: string) {
  const ctx = app.ctx({ actor: { kind: 'operator', id: userId }, locale: 'en' });
  await app.hooks.call('server.audit', ctx, {
    action,
    objectType: 'operator',
    objectId: userId,
    result: 'ok',
    detail: { passkey: name },
  });
}

/** The sign-in library's plugins: its passkeys, and BuffCore's rules on their paths. */
export function operatorPasskeys(app: App): BetterAuthPlugin[] {
  const admin = new URL(app.env.APE_ADMIN_URL);
  const em = () => app.orm.em.fork();
  const rules = {
    id: 'buffcore-passkeys',
    hooks: {
      before: [
        {
          matcher: (ctx) => ADD_PATHS.has(ctx.path ?? ''),
          handler: createAuthMiddleware(async (ctx) => {
            const session = await getSessionFromCtx(ctx);
            if (!session) return; // the library answers 401
            if (!(await twoStepOperator(app, session.user.id))) {
              throw refuse(
                'TWO_STEP_FIRST',
                'Staff turn on two-step sign-in before adding a passkey.',
              );
            }
            if (ctx.path !== '/passkey/verify-registration') return;
            const name = String((ctx.body as { name?: unknown } | undefined)?.name ?? '').trim();
            if (name.length < 1 || name.length > 60) {
              throw new APIError('BAD_REQUEST', {
                code: 'PASSKEY_NAME',
                message: 'Name the passkey in 1 to 60 characters.',
              });
            }
          }),
        },
        {
          // Backup codes are the way back from a lost passkey: they stay while one is held.
          matcher: (ctx) => ctx.path === '/two-factor/disable',
          handler: createAuthMiddleware(async (ctx) => {
            const session = await getSessionFromCtx(ctx);
            if (!session || !(await em().count(AuthPasskey, { userId: session.user.id }))) return;
            throw refuse(
              'REMOVE_PASSKEYS_FIRST',
              'Remove your passkeys before turning off two-step sign-in.',
            );
          }),
        },
      ],
      after: [
        {
          matcher: (ctx) => ctx.path === '/passkey/verify-registration',
          handler: createAuthMiddleware(async (ctx) => {
            const added = ctx.context.returned as { name?: string; userId?: string } | undefined;
            if (added instanceof Error || added instanceof Response || !added?.userId) return;
            // This sign-in has its passkey now: the console opens.
            const session = await getSessionFromCtx(ctx);
            if (session?.session.token) {
              await ctx.context.internalAdapter.updateSession(session.session.token, {
                passkeyNeeded: false,
              });
            }
            await auditPasskey(app, 'identity.add_passkey', added.userId, added.name ?? '');
          }),
        },
      ],
    },
  } satisfies BetterAuthPlugin;
  return [
    passkey({
      rpID: admin.hostname,
      rpName: app.product.name,
      origin: admin.origin,
      authenticatorSelection: { userVerification: 'required' },
      registration: {
        async afterVerification({ verification }) {
          if (!verification.registrationInfo?.userVerified) {
            throw refuse('CONFIRM_ON_DEVICE', 'Confirm on your device to add a passkey.');
          }
        },
      },
      authentication: {
        // Operators only, and confirmed on the device; its last use is kept for "Your sign-in".
        async afterVerification({ verification, clientData }) {
          if (!verification.authenticationInfo.userVerified) {
            throw refuse('CONFIRM_ON_DEVICE', 'Confirm on your device to sign in.');
          }
          const updated = await em().execute(
            `update auth_passkeys k set last_used_at = now() from operators o
             where k.credential_id = ? and o.user_id = k.user_id and o.status = 'active'`,
            [String(clientData.id)],
            'run',
          );
          if (!(updated as { affectedRows?: number }).affectedRows) {
            throw refuse('PASSKEYS_ARE_FOR_STAFF', 'Passkeys are for staff sign-in.');
          }
        },
      },
      schema,
    }),
    rules,
  ];
}

/**
 * The sign-in library's `session.create.before` for every new sign-in but a code's: with
 * `require`, an operator's sign-in that didn't use a passkey waits for one, and one who holds a
 * passkey finishes the password route only with a backup code (a lost passkey).
 */
export async function passkeySession<S extends { userId: string }>(
  app: App,
  session: S,
  path: string | undefined,
): Promise<{ data: S & { passkeyNeeded: true } } | undefined> {
  if (path === SIGN_IN || policyOf(app) !== 'require') return undefined;
  const [operator] = await app.orm.em.fork().execute<{ passkeys: number }[]>(
    `select (select count(*)::int from auth_passkeys k where k.user_id = o.user_id) as passkeys
       from operators o where o.user_id = ? and o.status = 'active'`,
    [session.userId],
  );
  if (!operator) return undefined;
  if (path === '/two-factor/verify-totp' && operator.passkeys > 0) {
    throw refuse('USE_PASSKEY', 'Sign in with your passkey, or a backup code if you lost it.');
  }
  return { data: { ...session, passkeyNeeded: true } };
}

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
