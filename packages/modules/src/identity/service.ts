import { sessionHours, signInSettings } from '@buffcore/config';
import { API_KEY_HEADER } from '@buffcore/contracts/connect';
import { PREVIEW_HEADER } from '@buffcore/contracts/content';
import type { EntityManager } from '@buffcore/db';
import { type Actor, type App, AppError, type Ctx, type Subject } from '@buffcore/server';
import { authHeaders, getAuth } from './auth.ts';
import { Account, AccountMember, Operator, User } from './entities.ts';
import { actorKinds, approves, previewSubject } from './kinds.ts';
import { actionsHeld } from './me-rights.ts';
import { identityOptions } from './options.ts';
import { endSessions } from './staff-sign-in.ts';

/** There is always at least one active Owner. */
export const lastOwner = new AppError({
  code: 'last_owner',
  status: 409,
  messageKey: 'identity.errors.lastOwner',
});

/** A sign-in too old for what is asked (`signedInWithin`): the app asks the person to sign in again. */
export const signInAgain = new AppError({
  code: 'sign_in_again',
  status: 403,
  messageKey: 'identity.errors.signInAgain',
});

/**
 * When the session behind an actor signed in: the session's creation time, which renewing an
 * "until sign-out" session never moves. Private metadata survives account selection and stays out
 * of JSON and ordinary actor copies (including an approval's stored requester).
 */
const SIGNED_IN_AT = Symbol('identity.signedInAt');
type SessionActor = Actor & { [SIGNED_IN_AT]?: number };

/** Operators whose sign-in waits for a passkey (`passkeys.ts`), for `getMe`. */
const waitingForPasskey = new WeakSet<Actor>();

/** Whether this request's person signed in within the last `minutes` (e.g. to change a PIN). */
export function signedInWithin(ctx: Ctx, minutes: number): boolean {
  const at = (ctx.actor as SessionActor | null)?.[SIGNED_IN_AT];
  return at !== undefined && Date.now() - at <= minutes * 60_000;
}

const membershipOrder = { isPrimary: 'desc', createdAt: 'asc', id: 'asc' } as const;

/**
 * The accounts a person's call carries, read on every request: those where they hold an account
 * role (`accountIds`, their own primary account first) and those where they hold single rights
 * only (`rightsOnlyAccountIds`, an invitation to one part), which only the rights checks read.
 */
export async function carriedAccounts(
  em: EntityManager,
  userId: string,
): Promise<Pick<Actor, 'accountIds' | 'rightsOnlyAccountIds'>> {
  const memberships = await em.find(AccountMember, { userId }, { orderBy: membershipOrder });
  const rightsOnly = memberships.filter((m) => m.role === '').map((m) => m.accountId);
  return {
    accountIds: memberships.filter((m) => m.role !== '').map((m) => m.accountId),
    ...(rightsOnly.length ? { rightsOnlyAccountIds: rightsOnly } : {}),
  };
}

/**
 * The server's `server.authenticate` hook: who is behind this request, as IDs and roles.
 * A session past the product's length for its kind, or of a person who no longer exists, no longer
 * counts. When the sign-in library renews a session, the renewed cookie goes back with the response.
 */
export async function authenticate(
  request: { headers: Record<string, string | string[] | undefined>; ip?: string },
  app: App,
  reply?: { header(name: string, value: string[]): unknown },
): Promise<Actor | null> {
  // A preview's request is the preview's (content), and one with an added kind's header that
  // kind's (`devices`' grant), even with a session cookie: a device in profile mode never acts as
  // the member stored on it.
  if (request.headers[PREVIEW_HEADER] !== undefined) return null;
  for (const { header } of actorKinds.entries(app).values()) {
    if (header && request.headers[header] !== undefined) return null;
  }
  // A key's request is the key's (connect), even with a session cookie.
  if (app.product.features.includes('api-keys') && request.headers[API_KEY_HEADER] !== undefined)
    return null;
  if (!request.ip) throw new Error('identity.authenticate requires request.ip');
  const { headers, response: session } = await getAuth(app).api.getSession({
    headers: authHeaders(request.headers, request.ip),
    returnHeaders: true,
  });
  const cookies = headers.getSetCookie();
  if (cookies.length > 0) reply?.header('set-cookie', cookies);
  if (!session) return null;
  const { user } = session;
  const em = app.orm.em.fork();
  const [operator, accounts, person] = await Promise.all([
    em.findOne(Operator, { userId: user.id, status: 'active' }),
    carriedAccounts(em, user.id),
    em.findOne(User, { id: user.id }, { fields: ['id'] }),
  ]);
  // The sign-in library's cached session outlives its person (a reset database): no session.
  if (!person) return null;
  const { sessions, operators } = signInSettings(app.product);
  const limit = sessionHours(operator ? sessions.operators : sessions.members);
  const signedIn = new Date(session.session.createdAt).getTime();
  if (limit !== null && (Date.now() - signedIn) / 3_600_000 > limit) return null;

  const locale = (user as { locale?: string | null }).locale ?? undefined;
  const base = {
    id: user.id,
    ...accounts,
    ...(locale ? { locale } : {}),
  };
  if (operator) {
    const touched = await app.redis.set(
      `${app.keyPrefix}op-active:${user.id}`,
      '1',
      'EX',
      300,
      'NX',
    );
    if (touched) await em.nativeUpdate(Operator, { userId: user.id }, { lastActiveAt: new Date() });
  }
  // While passkeys are required, a sign-in that didn't use one is held as before two-step setup.
  const passkeyNeeded =
    operators.passkeys === 'require' &&
    Boolean((session.session as { passkeyNeeded?: boolean | null }).passkeyNeeded);
  const twoStep = Boolean((user as { twoFactorEnabled?: boolean | null }).twoFactorEnabled);
  const actor: Actor = operator
    ? {
        kind: 'operator',
        ...base,
        roles: operator.roles,
        ...(twoStep && !passkeyNeeded ? {} : { needsTwoFactor: true }),
      }
    : { kind: 'member', ...base };
  Object.defineProperty(actor, SIGNED_IN_AT, { value: signedIn });
  if (operator && passkeyNeeded) waitingForPasskey.add(actor);
  return actor;
}

/**
 * What a preview shows, for its app: the set whose drafts it reads, and its subject as the package
 * that owns its type shows it (`previewSubject`; the app reads a test profile as `profile`).
 */
async function previewOf(ctx: Ctx, { setId, subject }: NonNullable<Actor['preview']>) {
  const shown = subject ? await previewSubject.call(ctx.app, ctx, subject) : null;
  return { ...(setId ? { setId } : {}), ...(shown ? { profile: shown } : {}) };
}

export async function getMe(ctx: Ctx, part?: Subject) {
  const actor = ctx.actor;
  if (!actor) throw new AppError('unauthenticated');
  const user = await ctx.em.findOneOrFail(User, { id: actor.id });
  // A preview acts as its operator's user without their accounts.
  const memberships = actor.preview
    ? []
    : await ctx.em.find(
        AccountMember,
        { userId: actor.id },
        {
          orderBy: membershipOrder,
        },
      );
  const accounts = memberships.length
    ? await ctx.em.find(Account, { id: { $in: memberships.map((m) => m.accountId) } })
    : [];
  const held = memberships.length ? await actionsHeld(ctx, actor.id, part) : undefined;
  const roles = actor.roles ?? [];
  const passkeyNeeded = waitingForPasskey.has(actor);
  return {
    user: {
      id: user.id,
      name: user.name,
      email: user.email,
      emailVerified: user.emailVerified,
      locale: user.locale ?? null,
      twoFactorEnabled: Boolean(user.twoFactorEnabled),
    },
    operator:
      actor.kind === 'operator'
        ? {
            roles: [...roles],
            // While a passkey is needed, two-step setup comes first only if it's off.
            needsTwoFactor: passkeyNeeded ? !user.twoFactorEnabled : Boolean(actor.needsTwoFactor),
            approves:
              roles.includes('owner') || (await approves.call(ctx.app, ctx, roles)) === true,
            ...(passkeyNeeded ? { passkeyNeeded: true as const } : {}),
          }
        : null,
    accounts: memberships.map((m) => ({
      id: m.accountId,
      displayId: accounts.find((a) => a.id === m.accountId)?.displayId ?? '',
      role: m.role,
      isPrimary: m.isPrimary,
      ...(held?.get(m.accountId) ?? { can: [] }),
    })),
    ...(actor.preview ? { preview: await previewOf(ctx, actor.preview) } : {}),
  };
}

/**
 * Change the signed-in person's name or language through the sign-in library, which also
 * refreshes the copy of the person each of their sessions keeps in Redis: their sign-ins in use
 * see the change on their next request.
 */
export async function updateMe(
  ctx: Ctx,
  changes: { name?: string | undefined; locale?: string | undefined },
) {
  if (!ctx.actor) throw new AppError('unauthenticated');
  const set = Object.fromEntries(Object.entries(changes).filter(([, v]) => v !== undefined));
  if (!Object.keys(set).length) return;
  const { internalAdapter } = await getAuth(ctx.app).$context;
  await internalAdapter.updateUser(ctx.actor.id, set);
}

/** The roles an operator can have here: the core Owner and the product's. */
export const availableRoles = (ctx: Ctx) => ['owner', ...identityOptions(ctx.app).roles];

export async function listOperators(ctx: Ctx) {
  const operators = await ctx.em.find(Operator, {}, { orderBy: { createdAt: 'asc' } });
  const users = await ctx.em.find(User, { id: { $in: operators.map((o) => o.userId) } });
  const items = operators.map((o) => {
    const user = users.find((u) => u.id === o.userId);
    return {
      userId: o.userId,
      name: user?.name ?? '',
      email: user?.email ?? '',
      roles: [...o.roles],
      status: o.status,
      twoFactorEnabled: Boolean(user?.twoFactorEnabled),
      lastActiveAt: o.lastActiveAt?.toISOString() ?? null,
    };
  });
  const counts = await ctx.em.execute<{ user_id: string; n: number }[]>(
    'select user_id, count(*)::int as n from auth_passkeys group by user_id',
  );
  const passkeyCounts = Object.fromEntries(
    items.map((o) => [o.userId, counts.find((c) => c.user_id === o.userId)?.n ?? 0]),
  );
  return { items, passkeyCounts };
}

/** Only the core Owner role and the product's roles exist. */
function checkRoles(ctx: Ctx, roles: readonly string[]): void {
  const known = new Set(['owner', ...identityOptions(ctx.app).roles]);
  const unknown = roles.filter((r) => !known.has(r));
  if (unknown.length)
    throw new AppError('validation_failed', { unknownRoles: unknown, roles: [...known] });
}

export async function addOperator(ctx: Ctx, email: string, roles: string[]) {
  checkRoles(ctx, roles);
  const user = await ctx.em.findOne(User, { email });
  if (!user) throw new AppError('not_found', { email: 'no user with this email' });
  await ctx.em.upsert(Operator, { userId: user.id, roles, status: 'active' });
  await endSessions(ctx, user.id);
}

export async function updateOperator(
  ctx: Ctx,
  userId: string,
  changes: { roles?: string[] | undefined; status?: 'active' | 'disabled' | undefined },
) {
  if (changes.roles) checkRoles(ctx, changes.roles);
  const losesOwner =
    changes.status === 'disabled' || (changes.roles && !changes.roles.includes('owner'));
  if (losesOwner) {
    const owners = await ctx.em.find(Operator, {
      status: 'active',
      roles: { $contains: ['owner'] },
    });
    if (owners.length === 1 && owners[0]?.userId === userId) throw lastOwner;
  }
  const set = Object.fromEntries(Object.entries(changes).filter(([, v]) => v !== undefined));
  const before = await ctx.em.findOne(Operator, { userId }, { fields: ['status'] });
  const updated = await ctx.em.nativeUpdate(Operator, { userId }, set);
  if (!updated) throw new AppError('not_found');
  // Turned back on: sessions made meanwhile (a code, a provider) end (staff-sign-in.ts).
  if (changes.status === 'active' && before?.status !== 'active') await endSessions(ctx, userId);
}

/** Owners' email addresses, for alerts. */
export async function ownerEmails(app: App): Promise<{ email: string; locale: string | null }[]> {
  return app.orm.em.fork().execute(
    `select u.email, u.locale from operators o join users u on u.id = o.user_id
     where o.status = 'active' and 'owner' = any(o.roles)`,
  );
}
