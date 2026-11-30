import { randomBytes } from 'node:crypto';
import { MEMBER_KEY_PREFIX, type MemberKey } from '@buffcore/contracts/connect';
import type { InferEntity } from '@buffcore/db';
import { type Actor, type App, type Ctx, forbidden, notFound, throughDoor } from '@buffcore/server';
import { IDENTITY_SQL } from '../identity/index.ts';
import { hashKey } from './api-keys.ts';
import { MemberKeyEntity } from './entities.ts';

/**
 * A member's API keys (the user door, CONNECT.md): a member makes one for an account they belong
 * to, sees it once (kept only as its hash in `member_keys`), and revokes it. Sent in `x-api-key`
 * (`sk_mb_…`), it signs the request in as that member, through the machine door `api-key`, in
 * that one account, while they still belong to it and it isn't revoked or expired. Making and
 * revoking one is audited.
 */

const DAY_MS = 86_400_000;
/** Random characters kept in `prefix` after `sk_mb_`: enough to tell keys apart. */
const SHOWN = 6;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type Key = InferEntity<typeof MemberKeyEntity>;

const toView = (key: Key): MemberKey => ({
  id: key.id,
  name: key.name,
  prefix: key.prefix,
  expiresAt: key.expiresAt.toISOString(),
  lastUsedAt: key.lastUsedAt?.toISOString() ?? null,
});

/** The member's own routes answer only with `user-door` on. */
export function requireUserDoor(ctx: Ctx): void {
  if (!ctx.app.product.features.includes('user-door')) throw notFound({ feature: 'user-door' });
}

/**
 * The member asking, in this account of theirs, signed in in the app: never through a door, nor a
 * preview. `forbidden` otherwise.
 */
export function memberIn(ctx: Ctx, accountId: string): string {
  requireUserDoor(ctx);
  const actor = ctx.actor;
  const own = actor?.kind === 'member' && !throughDoor(actor) && !actor.preview;
  if (!own || !actor.accountIds?.includes(accountId)) throw forbidden();
  return actor.id;
}

const audit = (ctx: Ctx, action: string, key: Key) =>
  ctx.app.hooks.call('server.audit', ctx, {
    action: `connect.${action}`,
    objectType: 'member_key',
    objectId: key.id,
    result: 'ok',
    detail: { accountId: key.accountId },
  });

/** The member's keys for this account that aren't revoked, newest first. */
export async function listMemberKeys(ctx: Ctx, accountId: string): Promise<MemberKey[]> {
  const userId = memberIn(ctx, accountId);
  const keys = await ctx.em.find(
    MemberKeyEntity,
    { userId, accountId, revokedAt: null },
    { orderBy: { id: 'desc' } },
  );
  return keys.map(toView);
}

/** A key acting as the member in this account; the answer holds the key, which nothing keeps. */
export async function createMemberKey(
  ctx: Ctx,
  accountId: string,
  input: { name: string; expiresInDays: number },
): Promise<{ key: MemberKey; secret: string }> {
  const userId = memberIn(ctx, accountId);
  const secret = `${MEMBER_KEY_PREFIX}${randomBytes(32).toString('base64url')}`;
  const key = ctx.em.create(MemberKeyEntity, {
    name: input.name,
    prefix: secret.slice(0, MEMBER_KEY_PREFIX.length + SHOWN),
    keyHash: hashKey(secret),
    userId,
    accountId,
    expiresAt: new Date(Date.now() + input.expiresInDays * DAY_MS),
  });
  await ctx.em.flush();
  await audit(ctx, 'create_my_key', key);
  return { key: toView(key), secret };
}

/** Revoke one of the member's keys for this account; a second revoke keeps the first time. */
export async function revokeMemberKey(ctx: Ctx, accountId: string, keyId: string): Promise<void> {
  const userId = memberIn(ctx, accountId);
  const where = { id: keyId, userId, accountId };
  const key = UUID.test(keyId) ? await ctx.em.findOne(MemberKeyEntity, where) : null;
  if (!key) throw notFound();
  if (key.revokedAt) return;
  key.revokedAt = new Date();
  await ctx.em.flush();
  await audit(ctx, 'revoke_my_key', key);
}

/** A key's row while it works: not revoked or expired, its member still in its live account. */
const LIVE = `from member_keys k
  join ${IDENTITY_SQL.members} m on m.user_id = k.user_id and m.account_id = k.account_id
  join ${IDENTITY_SQL.liveAccounts} a on a.id = k.account_id
  where k.revoked_at is null and k.expires_at > now()`;

/**
 * The member a live key signs in as (`key-auth.ts`); null when it doesn't work. `last_used_at`
 * moves at most once a minute.
 */
export async function memberOfKey(app: App, key: string): Promise<Actor | null> {
  if (!app.product.features.includes('user-door') || key.length > 200) return null;
  const em = app.orm.em.fork();
  const [row] = await em.execute<
    { id: string; user_id: string; account_id: string; stale: boolean }[]
  >(
    `select k.id, k.user_id, k.account_id,
       (k.last_used_at is null or k.last_used_at < now() - interval '1 minute') as stale
     ${LIVE} and k.key_hash = ?`,
    [hashKey(key)],
  );
  if (!row) return null;
  if (row.stale) {
    await em.execute('update member_keys set last_used_at = now() where id = ?', [row.id]);
  }
  return {
    kind: 'member',
    id: row.user_id,
    accountIds: [row.account_id],
    via: 'api-key',
    credentialId: row.id,
  };
}

/** Whether a member's key still works, as its check on a request reads it (`requesterLive`). */
export async function memberKeyIsLive(ctx: Ctx, keyId: string): Promise<boolean> {
  if (!UUID.test(keyId)) return false;
  return (await ctx.em.execute(`select 1 ${LIVE} and k.id = ?`, [keyId])).length > 0;
}

/** A key's name by its ID, for what asks first; null when there is none. */
export async function memberKeyName(ctx: Ctx, keyId: string): Promise<string | null> {
  if (!UUID.test(keyId)) return null;
  return (await ctx.em.findOne(MemberKeyEntity, { id: keyId }))?.name ?? null;
}
