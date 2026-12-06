import { passkey } from '@better-auth/passkey';
import { type MemberPasskeys, type OperatorPasskeys, signInSettings } from '@buffcore/config';
import type { App } from '@buffcore/server';
import type { BetterAuthPlugin } from 'better-auth';
import { APIError, createAuthMiddleware, getSessionFromCtx } from 'better-auth/api';
import { AuthPasskey } from './entities.ts';
import { twoStepOperator } from './lookups.ts';

/**
 * Operators' passkeys (IDENTITY_ACCESS.md), as the sign-in library's passkey plugin with BuffCore's
 * rules on its paths:
 * - only an active operator with two-step sign-in on adds one (its backup codes are the way back),
 *   named in 1 to 60 characters, and two-step sign-in stays on while they hold one;
 * - signing in with one counts as two-step sign-in for operators; the person confirms on the
 *   device (a PIN, a fingerprint), never the key alone;
 * - members' passkeys only with `signIn.members.passkeys: 'offer'`: added while signed in, the same
 *   confirmation on the device, at the app (`APE_APP_URL`), beside their other ways in;
 * - the relying party is the console's host (`APE_ADMIN_URL`), so a member's passkey works where
 *   the app's host is that host or one under it; an operator's ceremony happens in the console,
 *   a member's in the app;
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

const policyOf = (app: App): OperatorPasskeys => signInSettings(app.product).operators.passkeys;
export const memberPasskeys = (app: App): MemberPasskeys =>
  signInSettings(app.product).members.passkeys;

/** Members' passkeys work only where the app's host is the console's (the relying party) or under it. */
export const passkeyHostFits = (admin: URL, appUrl: URL): boolean =>
  appUrl.hostname === admin.hostname || appUrl.hostname.endsWith(`.${admin.hostname}`);

/** At start, in the product's first language: members' passkeys offered where they can't work. */
export function warnPasskeyHost(app: App): void {
  const admin = new URL(app.env.APE_ADMIN_URL);
  const appUrl = new URL(app.env.APE_APP_URL);
  if (memberPasskeys(app) !== 'offer' || passkeyHostFits(admin, appUrl)) return;
  const t = app.i18n.forLocale(app.product.locales[0] ?? 'en');
  app.log.warn(
    t('identity.warnings.passkeyHost', { app: appUrl.hostname, console: admin.hostname }),
  );
}

/** Whether this person is staff: any operator row, active or not; everyone else is a member. */
async function isStaff(app: App, userId: string): Promise<boolean> {
  const rows = await app.orm.em
    .fork()
    .execute('select 1 from operators where user_id = ?', [userId]);
  return rows.length > 0;
}

/** An operator's ceremony happens in the console, a member's in the app. */
function checkOrigin(origin: string, staff: boolean, admin: URL, appUrl: URL): void {
  if (origin === (staff ? admin.origin : appUrl.origin)) return;
  throw refuse('WRONG_ORIGIN', 'Use your passkey where you sign in.');
}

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

/** One audit row for a passkey added or removed, as its operator or member, naming it. */
export async function auditPasskey(
  app: App,
  action: string,
  userId: string,
  name: string,
  kind: 'operator' | 'member' = 'operator',
) {
  const ctx = app.ctx({ actor: { kind, id: userId }, locale: 'en' });
  await app.hooks.call('server.audit', ctx, {
    action,
    objectType: kind,
    objectId: userId,
    result: 'ok',
    detail: { passkey: name },
  });
}

/** The sign-in library's plugins: its passkeys, and BuffCore's rules on their paths. */
export function operatorPasskeys(app: App): BetterAuthPlugin[] {
  const admin = new URL(app.env.APE_ADMIN_URL);
  const appUrl = new URL(app.env.APE_APP_URL);
  const members = memberPasskeys(app) === 'offer';
  warnPasskeyHost(app);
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
            const staff = await isStaff(app, session.user.id);
            if (!staff && !members) {
              throw refuse('PASSKEYS_ARE_FOR_STAFF', 'Passkeys are for staff sign-in.');
            }
            if (staff && !(await twoStepOperator(app, session.user.id))) {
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
            const kind = (await isStaff(app, added.userId)) ? 'operator' : 'member';
            await auditPasskey(app, 'identity.add_passkey', added.userId, added.name ?? '', kind);
          }),
        },
      ],
    },
  } satisfies BetterAuthPlugin;
  return [
    passkey({
      rpID: admin.hostname,
      rpName: app.product.name,
      // The app too while members' passkeys are offered; each person's own place is checked below.
      origin: members ? [admin.origin, appUrl.origin] : admin.origin,
      authenticatorSelection: { userVerification: 'required' },
      registration: {
        async afterVerification({ verification, user }) {
          const info = verification.registrationInfo;
          if (!info?.userVerified) {
            throw refuse('CONFIRM_ON_DEVICE', 'Confirm on your device to add a passkey.');
          }
          checkOrigin(info.origin, await isStaff(app, user.id), admin, appUrl);
        },
      },
      authentication: {
        // An active operator's, or a member's while offered, confirmed on the device, in their
        // own place; its last use is kept for "Your sign-in".
        async afterVerification({ verification, clientData }) {
          if (!verification.authenticationInfo.userVerified) {
            throw refuse('CONFIRM_ON_DEVICE', 'Confirm on your device to sign in.');
          }
          const [owner] = await em().execute<{ staff: boolean; active: boolean }[]>(
            `select exists (select 1 from operators o where o.user_id = k.user_id) as staff,
                    exists (select 1 from operators o where o.user_id = k.user_id
                             and o.status = 'active') as active
               from auth_passkeys k where k.credential_id = ?`,
            [String(clientData.id)],
          );
          if (!owner || (owner.staff ? !owner.active : !members)) {
            throw refuse('PASSKEYS_ARE_FOR_STAFF', 'Passkeys are for staff sign-in.');
          }
          checkOrigin(verification.authenticationInfo.origin, owner.staff, admin, appUrl);
          await em().execute(
            'update auth_passkeys set last_used_at = now() where credential_id = ?',
            [String(clientData.id)],
            'run',
          );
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
