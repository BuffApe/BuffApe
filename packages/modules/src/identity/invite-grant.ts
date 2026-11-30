import type { InviteMemberInput, Right } from '@buffcore/contracts/identity';
import type { App, Ctx, Subject } from '@buffcore/server';
import { actionsOn, type Holding, holdingOf, OWNER } from './rights.ts';

/**
 * Nobody gives more than they hold (IDENTITY_ACCESS.md): an invitation, or a change of a person's
 * rights, may give only actions the giver holds where they would hold, and Owner only from an
 * Owner.
 */

/** What an invitation gives: an account role, single rights on one part, or both. */
export interface Grant {
  role?: string | undefined;
  scope?: InviteMemberInput['scope'];
}

/** Whether the membership `held` holds everything `given` would give, wherever it would give it. */
function holdsAll(app: App, held: Holding, given: { role: string; rights: readonly Right[] }) {
  if (given.role === OWNER || given.rights.some((r) => r.gives === OWNER)) {
    return held.role === OWNER;
  }
  const account: Subject = { type: 'account', id: held.account_id };
  const wheres = [account, ...given.rights.flatMap((r) => (r.part ? [r.part] : []))];
  return wheres.every((part) => {
    const mine = actionsOn(app, held, part);
    const theirs = actionsOn(app, { ...given, roles: held.roles }, part);
    return [...theirs].every((key) => mine.has(key));
  });
}

/** Whether `userId`, a member of the account, holds everything a role and rights would give there. */
export async function givesOnlyHeld(
  ctx: Ctx,
  accountId: string,
  userId: string,
  given: { role: string; rights: readonly Right[] },
): Promise<boolean> {
  const held = await holdingOf(ctx, userId, accountId);
  return held !== null && holdsAll(ctx.app, held, given);
}

/**
 * Whether the inviter, still a member, may invite where the invitation gives (the account for a
 * role, else its part) and holds all of it. Read when inviting and again when accepting, so an
 * inviter who left or lost a right can no longer bring anyone in.
 */
export async function inviterHolds(
  ctx: Ctx,
  accountId: string,
  inviterId: string,
  { role, scope }: Grant,
): Promise<boolean> {
  const held = await holdingOf(ctx, inviterId, accountId);
  const where = role || !scope ? { type: 'account', id: accountId } : scope.part;
  if (!held || !actionsOn(ctx.app, held, where).has('identity.invite_member')) return false;
  const rights = scope?.rights.map((gives) => ({ gives, part: scope.part })) ?? [];
  return holdsAll(ctx.app, held, { role: role ?? '', rights });
}
