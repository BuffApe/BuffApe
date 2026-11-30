import { ACCOUNT_ID, type Ctx, callerAccountId, forbidden, throughDoor } from '@buffcore/server';
import { IDENTITY_SQL } from '../identity/index.ts';
import {
  checkIdentityForAccount,
  createIdentityForAccount,
  type DomainIdentity,
  type DomainStatus,
  removeIdentityForAccount,
} from './domain-identities.ts';

/**
 * A person's own session and a current membership that carries the whole account. Any member role
 * passes: the product decides which roles reach these functions (a screen or action of its own).
 */
async function requireMemberAccount(ctx: Ctx): Promise<{ accountId: string; memberId: string }> {
  const actor = ctx.actor;
  if (
    !actor ||
    (actor.kind !== 'member' && actor.kind !== 'operator') ||
    throughDoor(actor) ||
    actor.preview ||
    actor.needsTwoFactor ||
    ctx.flow ||
    ctx.job
  ) {
    throw forbidden();
  }
  const accountId = callerAccountId(ctx);
  if (!accountId || !ACCOUNT_ID.test(accountId)) throw forbidden();

  const [membership] = await ctx.em.execute<{ user_id: string }[]>(
    `select m.user_id from ${IDENTITY_SQL.members} m
     join ${IDENTITY_SQL.liveAccounts} a on a.id = m.account_id
     where m.account_id = ? and m.user_id = ?`,
    [accountId, actor.id],
  );
  if (!membership) throw forbidden();
  return { accountId, memberId: membership.user_id };
}

/** Set up a sending domain for the caller's account and return the DNS records. */
export async function createMemberDomainIdentity(
  ctx: Ctx,
  domain: string,
  options: { mailFrom?: string } = {},
): Promise<DomainIdentity> {
  const { accountId, memberId } = await requireMemberAccount(ctx);
  return createIdentityForAccount(ctx, accountId, domain, options, memberId);
}

/** Read verification status for a sending domain of the caller's account. */
export async function checkMemberDomainIdentity(ctx: Ctx, domain: string): Promise<DomainStatus> {
  const { accountId } = await requireMemberAccount(ctx);
  return checkIdentityForAccount(ctx, accountId, domain);
}

/** Remove a sending domain of the caller's account while it is unverified. */
export async function removeMemberDomainIdentity(ctx: Ctx, domain: string): Promise<void> {
  const { accountId, memberId } = await requireMemberAccount(ctx);
  return removeIdentityForAccount(ctx, accountId, domain, memberId);
}
