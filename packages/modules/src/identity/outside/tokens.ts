import { randomBytes } from 'node:crypto';
import { signInSettings } from '@buffcore/config';
import { SIGN_IN_PROVIDERS } from '@buffcore/contracts/identity';
import { decrypt, encrypt } from '@buffcore/db';
import { AppError, type Ctx } from '@buffcore/server';
import { storedServiceConfig } from '../../ops/index.ts';
import { AuthAccount, AuthPasskey, User } from '../entities.ts';
import { activeOperator } from '../staff-sign-in.ts';
import {
  declaredOutside,
  heldHttp,
  type OutsideProviderDef,
  outsideFields,
  outsideOn,
  outsideProvider,
} from './provider.ts';

/**
 * An outside provider's tokens: sealed (AES-256-GCM, `APE_ENCRYPTION_KEY`) before the sign-in
 * library writes them, so the database, its backups and exports never hold one in the clear.
 * Only server code reads one, through `outsideToken(ctx, provider)`; none is ever sent to a
 * client, logged or put in an audit row.
 */

export const outsideNotConnected = new AppError({
  code: 'outside_not_connected',
  status: 409,
  messageKey: 'identity.errors.outsideNotConnected',
});

export const lastSignIn = new AppError({
  code: 'last_sign_in',
  status: 409,
  messageKey: 'identity.errors.lastSignIn',
});

/**
 * The sign-in library's own token and unlink endpoints stay closed: a token never reaches a
 * client, and a disconnect revokes it with the provider (`DELETE /v1/me/identities/:provider`).
 */
export const OUTSIDE_AUTH_PATHS = [
  '/get-access-token',
  '/refresh-token',
  '/account-info',
  '/unlink-account',
];

/**
 * The signed-in person behind a call: a member or operator, in their own request. Not through a
 * machine door, and not in a flow, a job or an approved call run later: those run as the person
 * without the person being there to use their account, so they get no token.
 */
function personOf(ctx: Ctx): string | null {
  const actor = ctx.actor;
  if (!actor || (actor.kind !== 'member' && actor.kind !== 'operator') || actor.via) return null;
  if (ctx.flow || ctx.job || ctx.approval) return null;
  return actor.id;
}

const audit = (ctx: Ctx, provider: string, userId: string | null, result: 'ok' | 'denied') =>
  ctx.app.hooks
    .call('server.audit', ctx, {
      action: 'identity.outside_token',
      ...(userId ? { objectType: 'user', objectId: userId } : {}),
      result,
      detail: { provider },
    })
    .catch(() => undefined);

/** Renew this many seconds before the provider's expiry. */
const EARLY_SECONDS = 60;

type AccountRow = { id: string; accessToken?: string | null; accessTokenExpiresAt?: Date | null };
const expiring = (row: AccountRow) => {
  const expires = row.accessTokenExpiresAt?.getTime();
  return expires !== undefined && expires - EARLY_SECONDS * 1000 <= Date.now();
};

/** Longer than an outbound call may take (10 s) with the reads and the write around it. */
export const LOCK_MS = 30_000;
const WAIT_MS = 50;
export const refreshLockKey = (app: Ctx['app'], id: string) =>
  `${app.keyPrefix}outside-refresh:${id}`;

/** Release the lock only while it is still this call's own (compare and delete). */
const RELEASE =
  "if redis.call('get', KEYS[1]) == ARGV[1] then return redis.call('del', KEYS[1]) end return 0";

/**
 * Renew one identity's token, one call at a time across servers (a provider's refresh token is
 * often single-use): the call holding the lock renews; the others wait for it and read its result.
 * Null when it can't be renewed.
 */
async function renewed(ctx: Ctx, def: OutsideProviderDef, id: string) {
  const { app } = ctx;
  const key = refreshLockKey(app, id);
  const mine = randomBytes(16).toString('hex');
  for (let waited = 0; waited < LOCK_MS; waited += WAIT_MS) {
    if (await app.redis.set(key, mine, 'PX', LOCK_MS, 'NX')) {
      try {
        const em = app.orm.em.fork();
        const row = await em.findOne(AuthAccount, { id });
        if (!row || !expiring(row)) return row;
        const fields = await outsideFields(app, def);
        if (!def.refresh || !row.refreshToken || !fields) return null;
        const fresh = await def.refresh(heldHttp(app, def), fields, decrypt(row.refreshToken));
        if (!fresh.accessToken) return null;
        row.accessToken = encrypt(fresh.accessToken);
        if (fresh.refreshToken) row.refreshToken = encrypt(fresh.refreshToken);
        row.accessTokenExpiresAt = fresh.accessTokenExpiresAt ?? null;
        row.updatedAt = new Date();
        await em.flush();
        return row;
      } catch {
        return null;
      } finally {
        await app.redis.eval(RELEASE, 1, key, mine);
      }
    }
    await new Promise((resolve) => setTimeout(resolve, WAIT_MS));
  }
  return null;
}

/** A sign-in row that still lets its person in: a password, or a provider that is on now. */
async function usable(app: Ctx['app'], providerId: string): Promise<boolean> {
  if ((SIGN_IN_PROVIDERS as readonly string[]).includes(providerId))
    return (await storedServiceConfig({ app }, providerId)) !== null;
  if (declaredOutside(app).some((p) => p.id === providerId))
    return (await outsideOn(app)).includes(providerId);
  return true;
}

/**
 * Whether the person still has a way in without this identity: another sign-in row (a password,
 * another provider that is on), an operator's passkey, or an emailed code (the product offers it, the
 * address is confirmed, and they're not staff).
 */
async function otherWayIn(ctx: Ctx, userId: string, rowId: string): Promise<boolean> {
  const em = ctx.app.orm.em.fork();
  const others = await em.find(
    AuthAccount,
    { userId, id: { $ne: rowId } },
    { fields: ['providerId'] },
  );
  for (const { providerId } of others) if (await usable(ctx.app, providerId)) return true;
  if (await em.count(AuthPasskey, { userId })) return true;
  const methods = signInSettings(ctx.app.product).methods as readonly string[];
  if (!methods.includes('email-code')) return false;
  const user = await em.findOne(User, { id: userId }, { fields: ['emailVerified'] });
  return Boolean(user?.emailVerified) && !(await activeOperator(ctx.app, userId));
}

/**
 * The provider's access token for the signed-in person, for server code to call the provider
 * with (`await outsideToken(ctx, 'github')`). Audited, without the token. Renewed with the
 * refresh token when it is about to expire and the provider allows; refused (`outside_not_connected`)
 * when the person hasn't connected, has disconnected, or it expired with no way to renew.
 */
export async function outsideToken(ctx: Ctx, provider: string): Promise<string> {
  const userId = personOf(ctx);
  const def = outsideProvider(ctx.app, provider);
  const em = ctx.app.orm.em.fork();
  const row =
    userId && def ? await em.findOne(AuthAccount, { userId, providerId: provider }) : null;
  if (!def || !row?.accessToken) {
    await audit(ctx, provider, userId, 'denied');
    throw outsideNotConnected;
  }
  const current = expiring(row) ? await renewed(ctx, def, row.id) : row;
  if (!current?.accessToken) {
    await audit(ctx, provider, userId, 'denied');
    throw outsideNotConnected;
  }
  await audit(ctx, provider, userId, 'ok');
  return decrypt(current.accessToken);
}

/** A person's linked outside identities: never a token. */
export async function listIdentities(ctx: Pick<Ctx, 'app'>, userId: string) {
  const ids = declaredOutside(ctx.app).map((p) => p.id);
  const rows = ids.length
    ? await ctx.app.orm.em
        .fork()
        .find(AuthAccount, { userId, providerId: { $in: ids } }, { orderBy: { createdAt: 'asc' } })
    : [];
  return rows.map((r) => ({
    provider: r.providerId,
    subject: r.accountId,
    scopes: (r.scope ?? '').split(',').filter(Boolean),
    linkedAt: r.createdAt.toISOString(),
  }));
}

/**
 * Unlink one outside identity: the token is revoked with the provider where it allows (a refusal
 * there is logged, without the token, and the unlink goes on), then deleted here. Refused when it
 * is the person's only way to sign in.
 */
export async function unlinkIdentity(ctx: Ctx, userId: string, provider: string): Promise<void> {
  const def = declaredOutside(ctx.app).find((p) => p.id === provider);
  const em = ctx.app.orm.em.fork();
  const row = def ? await em.findOne(AuthAccount, { userId, providerId: provider }) : null;
  if (!def || !row) throw new AppError('not_found');
  if (!(await otherWayIn(ctx, userId, row.id))) throw lastSignIn;
  const fields = await outsideFields(ctx.app, def);
  if (def.revoke && fields && row.accessToken) {
    try {
      await def.revoke(heldHttp(ctx.app, def), fields, decrypt(row.accessToken));
    } catch (error) {
      ctx.log.warn({ provider, reason: (error as Error).message }, 'outside token not revoked');
    }
  }
  await em.nativeDelete(AuthAccount, { id: row.id });
}
