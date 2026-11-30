import { AppError, type Ctx, forbidden, notFound, type Subject } from '@buffcore/server';
import { AccountMember } from './entities.ts';
import {
  auditChange,
  changed,
  lockAccount,
  memberOf,
  person,
  requireOwner,
  requirePart,
  requireRemovePartRight,
} from './membership-checks.ts';
import type { MembershipChange, MembershipStep } from './membership-points.ts';
import { actionsOn, OWNER, samePart } from './rights.ts';
import { accountOwnerNeeded, ownAccount } from './rights-edit.ts';

async function removeMembership(ctx: Ctx, accountId: string, userId: string, step: MembershipStep) {
  person(ctx);
  await ctx.em.transactional(async (em) => {
    const tx = { ...ctx, em };
    await lockAccount(tx, accountId);
    if (step === 'remove_member') await requireOwner(tx, accountId);
    else await memberOf(tx, accountId);
    const target = await em.findOne(AccountMember, { accountId, userId }, { refresh: true });
    if (!target) throw notFound();
    // The account a person signed up with stays theirs: no other Owner removes them from it.
    if (step === 'remove_member' && target.isPrimary) throw ownAccount;
    if (
      target.role === OWNER &&
      (await em.count(AccountMember, { accountId, role: OWNER })) === 1
    ) {
      throw accountOwnerNeeded;
    }
    em.remove(target);
    await changed(tx, { step, accountId, userId });
  });
  await auditChange(ctx, { step, accountId, userId });
}

/** Leave only this account; no user, login or other account is deleted. */
export async function leaveAccount(ctx: Ctx, accountId: string): Promise<void> {
  await removeMembership(ctx, accountId, person(ctx), 'leave_account');
}

/** Only an account Owner removes a membership; a product's operator role gives no account access. */
export async function removeMember(ctx: Ctx, accountId: string, userId: string): Promise<void> {
  await removeMembership(ctx, accountId, userId, 'remove_member');
}

async function dropPart(
  ctx: Ctx,
  accountId: string,
  userId: string,
  part: Subject,
  step: MembershipStep,
) {
  person(ctx);
  const change = await ctx.em.transactional(async (em) => {
    const tx = { ...ctx, em };
    const account = await lockAccount(tx, accountId);
    const self =
      step === 'remove_part_rights' ? await requireRemovePartRight(tx, accountId, part) : undefined;
    if (!self) {
      await requirePart(tx, accountId, part);
      await memberOf(tx, accountId);
    }
    const target = await em.findOne(AccountMember, { accountId, userId }, { refresh: true });
    if (!target) throw notFound();
    if (self) {
      if (target.role === OWNER) throw forbidden();
      const mine = actionsOn(tx.app, { ...self, roles: account.roles }, part);
      const theirs = actionsOn(tx.app, { ...target, roles: account.roles }, part);
      if ([...theirs].some((key) => !mine.has(key))) throw forbidden();
    }
    const rights = target.rights.filter((r) => !r.part || !samePart(r.part, part));
    if (rights.length === target.rights.length) {
      throw new AppError('not_found');
    }
    target.rights = rights;
    const change: MembershipChange = { step, accountId, userId, part };
    if (!target.role && target.rights.length === 0 && !target.isPrimary) {
      em.remove(target);
      change.ended = true;
    }
    // The hook gets its own copy: a subscriber that changes it never changes the audit row.
    await changed(tx, { ...change });
    return change;
  });
  await auditChange(ctx, change);
}

/** Give up explicit rights here; rights inherited from an account role are untouched. */
export async function leavePart(ctx: Ctx, accountId: string, part: Subject): Promise<void> {
  await dropPart(ctx, accountId, person(ctx), part, 'leave_part');
}

/** The caller needs people-management rights on this part, without account-wide authority. */
export async function removePartRights(
  ctx: Ctx,
  accountId: string,
  userId: string,
  part: Subject,
): Promise<void> {
  await dropPart(ctx, accountId, userId, part, 'remove_part_rights');
}
