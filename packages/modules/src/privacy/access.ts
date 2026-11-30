import { type Actor, AppError, type Ctx, forbidden } from '@buffcore/server';
import { accountMembers, OWNER, signedInWithin, signInAgain } from '../identity/index.ts';

/**
 * Who may use privacy's actions. The app asks for a recent sign-in; the console checks `roles`
 * and audits writes. The app's whole-account requests and downloads need account ownership;
 * a member may still delete one profile. Profiles, devices and previews never come through either door.
 */

/** Asking for an export or a deletion needs a sign-in this recent. */
export const RECENT_SIGN_IN_MINUTES = 10;

/** A signed-in person (a member, or an operator who is one): never a device, profile or preview. */
export function requirePerson(actor: Actor | null): Actor {
  if (!actor) throw new AppError('unauthenticated');
  if ((actor.kind !== 'member' && actor.kind !== 'operator') || actor.preview) throw forbidden();
  return actor;
}

/** Whether the person is a member of the account: their memberships, read on each request. */
export const isMemberOf = (actor: Actor, accountId: string) =>
  Boolean(actor.accountIds?.includes(accountId));

/** The member's door to an account's routes. */
export function requireMemberOf(ctx: Ctx, accountId: string): void {
  if (!isMemberOf(requirePerson(ctx.actor), accountId)) throw forbidden();
}

/** The member door's whole-account exports and deletions belong to its live account Owner. */
export async function requireAccountOwner(ctx: Ctx, accountId: string): Promise<void> {
  const actor = requirePerson(ctx.actor);
  const members = await accountMembers(ctx.em.fork(), accountId);
  if (!members.some((member) => member.userId === actor.id && member.role === OWNER)) {
    throw forbidden();
  }
}

/** The Owner's door outside the route schemas (a download), as the server checks `roles`. */
export function requireOwner(actor: Actor | null): void {
  if (!actor) throw new AppError('unauthenticated');
  if (actor.kind !== 'operator' || actor.preview) throw forbidden();
  if (actor.needsTwoFactor) throw new AppError('two_factor_required');
  if (!actor.roles?.includes('owner')) throw forbidden();
}

/** Refuse unless this request's person signed in within the last 10 minutes (identity's check). */
export function requireRecentSignIn(ctx: Ctx): void {
  if (!signedInWithin(ctx, RECENT_SIGN_IN_MINUTES)) throw signInAgain;
}
