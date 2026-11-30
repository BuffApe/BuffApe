import type { PartOffer as OfferView } from '@buffcore/contracts/identity';
import type { InferEntity } from '@buffcore/db';
import { AppError, type Ctx, type Subject } from '@buffcore/server';
import { AccountInvite } from './account-invite-entity.ts';
import { AccountMember } from './entities.ts';
import { lockAccount, notifyMembershipChange, requirePart } from './membership-checks.ts';
import type { PartOffer } from './part-offer-entity.ts';
import { parts, samePart } from './rights.ts';

export const offerError = (code: string, key: string) =>
  new AppError({ code, status: 409, messageKey: `identity.errors.${key}` });
export const invalidOffer = () => offerError('part_offer_invalid', 'partOfferInvalid');
export const offerPartOf = (row: InferEntity<typeof PartOffer>): Subject => ({
  type: row.partType,
  id: row.partId,
});
export const toOffer = (row: InferEntity<typeof PartOffer>): OfferView => ({
  id: row.id,
  accountId: row.accountId,
  offeredBy: row.offeredBy,
  part: offerPartOf(row),
  email: row.offerEmail,
  expiresAt: row.expiresAt.toISOString(),
  createdAt: row.createdAt.toISOString(),
});

export async function movable(ctx: Ctx, accountId: string, part: Subject) {
  await requirePart(ctx, accountId, part);
  const entry = parts.entries(ctx.app).get(part.type);
  const moveTo = entry?.moveTo;
  if (!moveTo) throw offerError('part_not_movable', 'partNotMovable');
  await entry?.checkMove?.(ctx, part.id);
  return moveTo;
}

export function requireOpen(row: InferEntity<typeof PartOffer>) {
  if (row.acceptedAt || row.revokedAt || row.expiresAt <= new Date()) throw invalidOffer();
}

/** Same order for opposing moves, and the same locks all other membership writers use. */
export async function lockMove(ctx: Ctx, from: string, to: string) {
  if (from === to) throw offerError('part_same_account', 'partSameAccount');
  for (const id of [from, to].sort()) await lockAccount(ctx, id);
}

/** Drop explicit rights rather than transplanting source-account roles to the destination.
 * Inherited source rights end because the part now resolves to its destination account.
 */
export async function clearPartRights(ctx: Ctx, accountId: string, part: Subject) {
  const members = await ctx.em.find(AccountMember, { accountId }, { refresh: true });
  const affected: string[] = [];
  for (const member of members) {
    const rights = member.rights.filter((r) => !r.part || !samePart(r.part, part));
    if (rights.length === member.rights.length) continue;
    member.rights = rights;
    affected.push(member.userId);
  }
  // A pending old invitation must not restore access if the part is moved back later.
  const invites = await ctx.em.find(AccountInvite, {
    accountId,
    acceptedAt: null,
    revokedAt: null,
  });
  for (const invite of invites)
    if (invite.scope && samePart(invite.scope.part, part)) invite.revokedAt = new Date();
  if (affected.length) {
    await ctx.em.flush();
    for (const userId of affected) {
      await notifyMembershipChange(ctx, { step: 'remove_part_rights', accountId, userId, part });
    }
  }
}

export async function auditOffer(
  ctx: Ctx,
  step: string,
  row: InferEntity<typeof PartOffer>,
  toAccountId?: string,
) {
  const detail = {
    offerId: row.id,
    part: offerPartOf(row),
    fromAccountId: row.accountId,
    ...(toAccountId ? { toAccountId } : {}),
  };
  for (const accountId of toAccountId ? [row.accountId, toAccountId] : [row.accountId])
    await ctx.app.hooks.call('server.audit', ctx, {
      action: `identity.${step}`,
      objectType: 'account',
      objectId: accountId,
      result: 'ok',
      detail,
    });
}
