import type { AiClientGrant } from '@buffcore/contracts/connect';
import { type Ctx, notFound } from '@buffcore/server';
import { findAccount } from '../identity/index.ts';
import { MemberKeyEntity } from './entities.ts';
import { memberIn } from './member-keys.ts';
import { OAuthAccessToken, OAuthConsent, OAuthRefreshToken } from './oauth-entities.ts';

/**
 * A member's AI clients (the user door, CONNECT.md): the grants they gave members' clients, one
 * account each (the library's consents, the account their reference ID), and disconnecting one,
 * which ends its tokens in that account at once. Deleting an account ends its grants and keys.
 */

interface GrantRow {
  client_id: string;
  name: string | null;
  created_at: Date;
  last_acted: Date | null;
}

/** The accounts' names (their display IDs), by ID. */
async function accountNames(ctx: Ctx, ids: readonly string[]): Promise<Map<string, string>> {
  const found = await Promise.all([...new Set(ids)].map((id) => findAccount(ctx.em, id)));
  return new Map(found.flatMap((a) => (a ? [[a.id, a.displayId] as const] : [])));
}

/** The members' clients the member allowed in this account, newest first. */
export async function listMemberClients(ctx: Ctx, accountId: string): Promise<AiClientGrant[]> {
  const userId = memberIn(ctx, accountId);
  const rows = await ctx.em.execute<GrantRow[]>(
    `select g.client_id, c.name, g.created_at,
       (select max(t.created_at) from oauth_access_tokens t
        where t.client_id = g.client_id and t.user_id = g.user_id
          and t.reference_id = g.reference_id) as last_acted
     from oauth_consents g join oauth_clients c on c.client_id = g.client_id
     where g.user_id = ? and g.reference_id = ? and coalesce(c.disabled, false) = false
       and c.metadata->>'audience' = 'members'
     order by g.created_at desc`,
    [userId, accountId],
  );
  if (rows.length === 0) return [];
  const all = await ctx.em.find(OAuthConsent, {
    userId,
    clientId: { $in: rows.map((r) => r.client_id) },
  });
  const names = await accountNames(
    ctx,
    all.flatMap((g) => (g.referenceId ? [g.referenceId] : [])),
  );
  return rows.map((r) => ({
    id: r.client_id,
    name: r.name ?? '',
    accounts: all
      .filter((g) => g.clientId === r.client_id && g.referenceId)
      .flatMap((g) => names.get(g.referenceId ?? '') ?? []),
    connectedAt: new Date(r.created_at).toISOString(),
    lastActedAt: r.last_acted ? new Date(r.last_acted).toISOString() : null,
  }));
}

/** End a grant's tokens: those of this client and member in this account, or all of an account's. */
async function endTokens(ctx: Ctx, where: Record<string, string>): Promise<void> {
  const live = { ...where, revoked: null };
  const now = new Date();
  await ctx.em.nativeUpdate(OAuthAccessToken, live, { revoked: now });
  await ctx.em.nativeUpdate(OAuthRefreshToken, live, { revoked: now });
}

/** Disconnect a client from this account: its grant goes, and its tokens here stop at once. */
export async function revokeMemberClient(
  ctx: Ctx,
  accountId: string,
  clientId: string,
): Promise<void> {
  const userId = memberIn(ctx, accountId);
  const where = { clientId, userId, referenceId: accountId };
  const removed = await ctx.em.nativeDelete(OAuthConsent, where);
  if (removed === 0) throw notFound();
  await endTokens(ctx, where);
  await ctx.app.hooks.call('server.audit', ctx, {
    action: 'connect.revoke_my_ai_client',
    objectType: 'client',
    objectId: clientId,
    result: 'ok',
    detail: { accountId },
  });
}

/** A deleted account's grants and member keys go with it (connect's part of its deletion). */
export async function forgetMemberDoor(ctx: Ctx, accountId: string): Promise<void> {
  await ctx.em.nativeDelete(OAuthConsent, { referenceId: accountId });
  await ctx.em.nativeDelete(OAuthAccessToken, { referenceId: accountId });
  await ctx.em.nativeDelete(OAuthRefreshToken, { referenceId: accountId });
  await ctx.em.nativeDelete(MemberKeyEntity, { accountId });
}
