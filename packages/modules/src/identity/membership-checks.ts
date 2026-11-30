import type { Right } from '@buffcore/contracts/identity';
import type { EntityManager } from '@buffcore/db';
import {
  AppError,
  type Ctx,
  forbidden,
  notFound,
  type Subject,
  throughDoor,
} from '@buffcore/server';
import { Account, AccountMember } from './entities.ts';
import { type MembershipChange, onMembershipChanged } from './membership-points.ts';
import { accountOfPart, carries, holdsRight, OWNER, parts } from './rights.ts';

/** The function door is a person's too, even when called inside a product's action. */
export function person(ctx: Ctx): string {
  if (!ctx.actor) throw new AppError('unauthenticated');
  if (
    ctx.actor.preview ||
    throughDoor(ctx.actor) ||
    !['member', 'operator'].includes(ctx.actor.kind)
  )
    throw forbidden();
  return ctx.actor.id;
}

/** A link in the answer needs a member's own session. */
export function invitingPerson(ctx: Ctx, link?: true): string {
  if (
    link &&
    ctx.actor &&
    (ctx.actor.kind !== 'member' ||
      throughDoor(ctx.actor) ||
      ctx.actor.preview ||
      ctx.flow ||
      ctx.job)
  ) {
    throw new AppError({
      code: 'forbidden',
      status: 403,
      messageKey: 'identity.errors.inviteLinkMember',
    });
  }
  return person(ctx);
}

/** All membership writers lock the same account, before checking rights or counting Owners. */
export async function lockAccount(ctx: Ctx, accountId: string) {
  const rows = await ctx.em.execute<{ id: string }[]>(
    'select id from accounts where id = ? and deleted_at is null for update',
    [accountId],
  );
  if (!rows.length) throw notFound();
  return ctx.em.findOneOrFail(Account, { id: accountId }, { refresh: true });
}

export function addAccountMember(
  em: EntityManager,
  member: {
    accountId: string;
    userId: string;
    role: string;
    rights?: Right[];
    isPrimary?: boolean;
  },
): void {
  em.create(AccountMember, member);
}

export async function memberOf(ctx: Ctx, accountId: string, userId = person(ctx)) {
  const member = await ctx.em.findOne(AccountMember, { accountId, userId }, { refresh: true });
  if (!member) throw forbidden();
  if (userId === ctx.actor?.id && ctx.actor.kind === 'member' && !carries(ctx.actor, accountId))
    throw forbidden();
  return member;
}

export async function requireRight(ctx: Ctx, name: string, accountId: string, part?: Subject) {
  const member = await memberOf(ctx, accountId);
  if (!(await holdsRight(ctx, `identity.${name}`, part ?? { type: 'account', id: accountId }))) {
    throw new AppError('forbidden', { right: `identity.${name}` });
  }
  return member;
}

export const requireInviteRight = (ctx: Ctx, accountId: string, part?: Subject) =>
  requireRight(ctx, 'invite_member', accountId, part);

export const requireRevokeInviteRight = (ctx: Ctx, accountId: string, part?: Subject) =>
  requireRight(ctx, 'revoke_invite', accountId, part);

export async function requireRemovePartRight(ctx: Ctx, accountId: string, part?: Subject) {
  if (!part) throw forbidden();
  await requirePart(ctx, accountId, part);
  return requireRight(ctx, 'remove_part_rights', accountId, part);
}

export async function requirePart(ctx: Ctx, accountId: string, part: Subject) {
  if (!parts.entries(ctx.app).has(part.type) || (await accountOfPart(ctx, part)) !== accountId) {
    throw new AppError('validation_failed');
  }
}

export async function requireOwner(ctx: Ctx, accountId: string) {
  const member = await memberOf(ctx, accountId);
  if (member.role !== OWNER) throw forbidden();
  return member;
}

/** Hook work uses the transaction; the audit contains only object references. */
export async function changed(ctx: Ctx, change: MembershipChange) {
  await ctx.em.flush();
  await notifyMembershipChange(ctx, change);
}

export async function notifyMembershipChange(ctx: Ctx, change: MembershipChange) {
  const memberId = change.userId;
  await onMembershipChanged.call(ctx.app, ctx, { ...change, ...(memberId ? { memberId } : {}) });
}

export async function auditChange(ctx: Ctx, change: MembershipChange) {
  await ctx.app.hooks.call('server.audit', ctx, {
    action: `identity.${change.step}`,
    objectType: 'account',
    objectId: change.accountId,
    result: 'ok',
    detail: {
      ...(change.inviteId ? { inviteId: change.inviteId } : {}),
      ...(change.userId ? { userId: change.userId } : {}),
      ...(change.part ? { part: change.part } : {}),
      ...(change.ended ? { ended: change.ended } : {}),
    },
  });
}
