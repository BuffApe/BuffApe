import { type Ctx, forbidden, throughDoor } from '@buffcore/server';

/**
 * Who may call (docs/plans/mailbox-connector.md): a member of the account that owns the mailbox,
 * or an operator. Credentials a person types are never a key's, an agent's or an added kind's to
 * set, nor a preview's or an unfinished two-step sign-in's: every other actor, and no actor, is
 * refused before anything is read. A mailbox with no account is an operator's alone.
 */
function person(ctx: Pick<Ctx, 'actor'>) {
  const actor = ctx.actor;
  if (!actor || throughDoor(actor) || actor.preview || actor.needsTwoFactor) return null;
  return actor.kind === 'member' || actor.kind === 'operator' ? actor : null;
}

/** Refused with `forbidden` unless the caller is a person who may act on this account's mailboxes. */
export function requireCaller(ctx: Ctx, account: string | null): void {
  const actor = person(ctx);
  const allowed =
    actor?.kind === 'operator' ||
    (actor?.kind === 'member' && account !== null && actor.accountIds?.includes(account) === true);
  if (!allowed) throw forbidden();
}

/** The counts also answer a job (a product's metering), and nothing else without a person. */
export function requireCounter(ctx: Ctx, account: string | null): void {
  if (ctx.job && !ctx.actor) return;
  requireCaller(ctx, account);
}
